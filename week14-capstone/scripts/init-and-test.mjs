import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
// Resolve Solana/Anchor packages from app/node_modules so no duplicate install is needed
const require = createRequire(path.resolve(scriptDir, "../app/package.json"));
const anchor = require("@coral-xyz/anchor");
const { AnchorProvider, BN, Program, Wallet } = anchor;
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
const {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} = require("@solana/spl-token");

const RPC = "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("HPNZSca7gw485NhgM7VsckLnKPsP4aYihxTwFXPQnP9D");

const idlPath = path.resolve(scriptDir, "../idl/novel_archive.json");
const stateOutPath = path.resolve(scriptDir, "../state.json");

const walletPath =
  process.env.WALLET_PATH || path.join(os.homedir(), ".config", "solana", "id.json");
const secret = Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")));
const adminKp = Keypair.fromSecretKey(secret);

const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
const connection = new Connection(RPC, "confirmed");
const provider = new AnchorProvider(connection, new Wallet(adminKp), {
  commitment: "confirmed",
});
const program = new Program(idl, provider);

const [archiveStatePda] = PublicKey.findProgramAddressSync([Buffer.from("archive")], PROGRAM_ID);
const [treasuryPda] = PublicKey.findProgramAddressSync([Buffer.from("treasury")], PROGRAM_ID);
const [shardMintPda] = PublicKey.findProgramAddressSync([Buffer.from("shard_mint")], PROGRAM_ID);

function collectorPda(user) {
  return PublicKey.findProgramAddressSync([Buffer.from("collector_v3"), user.toBuffer()], PROGRAM_ID)[0];
}
function proposalPda(id) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(id));
  return PublicKey.findProgramAddressSync([Buffer.from("proposal"), b], PROGRAM_ID)[0];
}
function proposalEscrowPda(id) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(id));
  return PublicKey.findProgramAddressSync([Buffer.from("proposal_escrow"), b], PROGRAM_ID)[0];
}
function voteReceiptPda(proposal, voter) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vote"), proposal.toBuffer(), voter.toBuffer()],
    PROGRAM_ID
  )[0];
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function expectError(fn, expectedSubstring, label) {
  try {
    await fn();
    throw new Error(`Expected failure (${label}), but succeeded!`);
  } catch (err) {
    const text = err?.message || String(err);
    if (!text.includes(expectedSubstring)) {
      throw new Error(`Unexpected error for ${label}: ${text}`);
    }
    console.log(`  [PASS negative] ${label} -> ${expectedSubstring}`);
  }
}

const report = {
  cluster: "devnet",
  programId: PROGRAM_ID.toBase58(),
  admin: adminKp.publicKey.toBase58(),
  pdas: {
    archiveState: archiveStatePda.toBase58(),
    treasury: treasuryPda.toBase58(),
    shardMint: shardMintPda.toBase58(),
  },
  transactions: {},
  testsPassed: [],
};

async function main() {
  console.log("Admin wallet:", adminKp.publicKey.toBase58());
  console.log("Devnet SOL:", (await connection.getBalance(adminKp.publicKey)) / LAMPORTS_PER_SOL);

  // 1. Initialize archive if needed
  let archiveAcc = await connection.getAccountInfo(archiveStatePda);
  if (!archiveAcc) {
    const pullPrice = new BN(20_000_000); // 0.02 SOL
    const proposalDeposit = new BN(50_000_000); // 0.05 SOL
    const tx = await program.methods
      .initializeArchive(pullPrice, proposalDeposit)
      .accounts({
        archiveState: archiveStatePda,
        shardMint: shardMintPda,
        treasury: treasuryPda,
        admin: adminKp.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    console.log("[PASS] initialize_archive:", tx);
    report.transactions.initializeArchive = tx;
    report.testsPassed.push("initialize_archive");
  } else {
    console.log("[SKIP] Archive already initialized.");
  }

  // 2. Claim daily bonus (grants +25 SHARD + 1 Free Extraction Ticket on first claim!) + verify cooldown!
  const userProfile = collectorPda(adminKp.publicKey);
  const userShardAta = getAssociatedTokenAddressSync(shardMintPda, adminKp.publicKey);

  const profInfo = await connection.getAccountInfo(userProfile);
  if (!profInfo) {
    const dailySig = await program.methods
      .claimDaily()
      .accounts({
        archiveState: archiveStatePda,
        shardMint: shardMintPda,
        collectorProfile: userProfile,
        userShardAccount: userShardAta,
        user: adminKp.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const pAfterDaily = await program.account.collectorProfile.fetch(userProfile);
    assert(pAfterDaily.freeTickets >= 1, "First daily claim should award 1 free ticket");
    console.log(`[PASS] claim_daily -> streak=${pAfterDaily.dailyStreak} tickets=${pAfterDaily.freeTickets} tx=${dailySig}`);
    report.transactions.claimDaily = dailySig;
    report.testsPassed.push("claim_daily_with_free_ticket");

    // Second daily claim within 24h must fail
    await expectError(
      () =>
        program.methods
          .claimDaily()
          .accounts({
            archiveState: archiveStatePda,
            shardMint: shardMintPda,
            collectorProfile: userProfile,
            userShardAccount: userShardAta,
            user: adminKp.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      "DailyAlreadyClaimed",
      "second claim_daily within 24h"
    );
  }

  // 2b. Free ticket pull (0 SOL!) + negative NoFreeTickets check + Paid pull x5 (0.09 SOL, guarantees SSR + may include Miss/Empty Shard!)
  const profBeforePull = await program.account.collectorProfile.fetch(userProfile);
  if (profBeforePull.freeTickets > 0) {
    const treasuryBeforeTicket = await connection.getBalance(treasuryPda);
    const freeSig = await program.methods
      .pullCharacter(0, true)
      .accounts({
        archiveState: archiveStatePda,
        treasury: treasuryPda,
        shardMint: shardMintPda,
        collectorProfile: userProfile,
        userShardAccount: userShardAta,
        user: adminKp.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const treasuryAfterTicket = await connection.getBalance(treasuryPda);
    assert(treasuryAfterTicket === treasuryBeforeTicket, "Ticket pull should spend 0 SOL");
    console.log(`[PASS] pull_character(novel=0, use_ticket=true) spent 0 SOL tx=${freeSig}`);
    report.transactions.freeTicketPull = freeSig;
  }

  const profCheckTickets = await program.account.collectorProfile.fetch(userProfile);
  if (profCheckTickets.freeTickets === 0) {
    await expectError(
      () =>
        program.methods
          .pullCharacter(0, true)
          .accounts({
            archiveState: archiveStatePda,
            treasury: treasuryPda,
            shardMint: shardMintPda,
            collectorProfile: userProfile,
            userShardAccount: userShardAta,
            user: adminKp.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      "NoFreeTickets",
      "pull with use_ticket=true when 0 tickets"
    );
  }

  const treasuryBeforeFive = await connection.getBalance(treasuryPda);
  const fiveSig = await program.methods
    .pullFive(6) // Avatar King x5!
    .accounts({
      archiveState: archiveStatePda,
      treasury: treasuryPda,
      shardMint: shardMintPda,
      collectorProfile: userProfile,
      userShardAccount: userShardAta,
      user: adminKp.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  const treasuryAfterFive = await connection.getBalance(treasuryPda);
  assert(treasuryAfterFive - treasuryBeforeFive === 90_000_000, "pull_five should transfer 0.09 SOL");
  const profAfterFive = await program.account.collectorProfile.fetch(userProfile);
  console.log(
    `[PASS] pull_five(novel=6) batch=${JSON.stringify(Array.from(profAfterFive.lastBatchCards))} rarities=${JSON.stringify(Array.from(profAfterFive.lastBatchRarities))} +${profAfterFive.lastBatchShards} SHARD tx=${fiveSig}`
  );
  report.transactions.pullFive = fiveSig;
  report.testsPassed.push("pull_ticket_and_pull_five_with_miss_mechanic");

  // 3. Craft an unowned R card from Novel 5 (slot 0 -> cardId 139, burns 20 SHARD via Token Program CPI)
  const profBeforeCraft = await program.account.collectorProfile.fetch(userProfile);
  const bm = profBeforeCraft.unlockedBitmap;
  const isOwned = (cid) => (((bm[Math.floor(cid / 8)] ?? 0) >>> (cid % 8)) & 1) === 1;
  const novelStarts = [
    [0, 0, 12],
    [1, 20, 16],
    [2, 47, 16],
    [3, 74, 21],
    [4, 109, 18],
    [5, 139, 16],
    [6, 167, 14],
    [7, 192, 10],
  ];
  let craftNovel = 5;
  let craftSlot = 0;
  outer: for (const [nid, off, rCnt] of novelStarts) {
    for (let s = 0; s < rCnt; s++) {
      if (!isOwned(off + s)) {
        craftNovel = nid;
        craftSlot = s;
        break outer;
      }
    }
  }
  const shardBeforeCraft = Number((await connection.getTokenAccountBalance(userShardAta)).value.amount);
  const craftSig = await program.methods
    .craftCharacter(craftNovel, craftSlot)
    .accounts({
      archiveState: archiveStatePda,
      shardMint: shardMintPda,
      collectorProfile: userProfile,
      userShardAccount: userShardAta,
      user: adminKp.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  const shardAfterCraft = Number((await connection.getTokenAccountBalance(userShardAta)).value.amount);
  assert(shardBeforeCraft - shardAfterCraft === 20, "Craft R card should burn 20 SHARD");
  console.log(`[PASS] craft_character(novel=${craftNovel}, slot=${craftSlot}) burned 20 SHARD tx=${craftSig}`);
  report.transactions.craftCharacter = craftSig;
  report.testsPassed.push("craft_character_burn_cpi");

  // 4. Negative tests: craft already owned & invalid novel ID
  await expectError(
    () =>
      program.methods
        .craftCharacter(craftNovel, craftSlot)
        .accounts({
          archiveState: archiveStatePda,
          shardMint: shardMintPda,
          collectorProfile: userProfile,
          userShardAccount: userShardAta,
          user: adminKp.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
    "CardAlreadyOwned",
    "craft already owned card"
  );
  await expectError(
    () =>
      program.methods
        .pullCharacter(99, false)
        .accounts({
          archiveState: archiveStatePda,
          treasury: treasuryPda,
          shardMint: shardMintPda,
          collectorProfile: userProfile,
          userShardAccount: userShardAta,
          user: adminKp.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
    "InvalidNovelId",
    "pull invalid novelId=99"
  );
  report.testsPassed.push("negative_card_already_owned_and_invalid_novel");

  // 5. Propose 2 real demo novels (left Pending for Demo Day voting!) + 1 test proposal for Reject & Refund!
  let archiveState = await program.account.archiveState.fetch(archiveStatePda);
  if (Number(archiveState.proposalCount) === 0) {
    const demoProposals = [
      {
        title: "Аватар короля",
        genre: "Киберспорт",
        chapters: 1728,
        pitch: "История про-игрока Е Сю и команды «Счастье». Карточки героев и классов «Славы»!",
      },
      {
        title: "Всеведущий Читатель",
        genre: "Фэнтези",
        chapters: 551,
        pitch: "Ким Докча — единственный читатель романа, ставшего реальностью. Созвездия и досье.",
      },
    ];
    for (const dp of demoProposals) {
      const id = Number((await program.account.archiveState.fetch(archiveStatePda)).proposalCount);
      const sig = await program.methods
        .proposeNovel(dp.title, dp.genre, dp.chapters, dp.pitch)
        .accounts({
          archiveState: archiveStatePda,
          proposal: proposalPda(id),
          proposalEscrow: proposalEscrowPda(id),
          proposer: adminKp.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      console.log(`[PASS] propose_novel #${id} (${dp.title}) tx=${sig}`);
      if (id === 0) report.transactions.proposeNovel = sig;
    }
    report.testsPassed.push("propose_demo_novels");
  }

  // 6. Test secondary wallet: vote + duplicate vote failure + unauthorized admin failure + propose/reject/refund!
  const tester = Keypair.generate();
  const fundTx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: adminKp.publicKey,
      toPubkey: tester.publicKey,
      lamports: 120_000_000, // 0.12 SOL
    })
  );
  await sendAndConfirmTransaction(connection, fundTx, [adminKp]);
  const testerProvider = new AnchorProvider(connection, new Wallet(tester), { commitment: "confirmed" });
  const testerProgram = new Program(idl, testerProvider);

  // Vote on proposal #0
  const prop0 = proposalPda(0);
  const voteSig = await testerProgram.methods
    .voteProposal(new BN(0))
    .accounts({
      archiveState: archiveStatePda,
      shardMint: shardMintPda,
      proposal: prop0,
      voteReceipt: voteReceiptPda(prop0, tester.publicKey),
      collectorProfile: collectorPda(tester.publicKey),
      voterShardAccount: getAssociatedTokenAddressSync(shardMintPda, tester.publicKey),
      voter: tester.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  console.log(`[PASS] vote_proposal(#0) by tester tx=${voteSig}`);
  report.transactions.voteProposal = voteSig;

  // Duplicate vote must fail
  await expectError(
    () =>
      testerProgram.methods
        .voteProposal(new BN(0))
        .accounts({
          archiveState: archiveStatePda,
          shardMint: shardMintPda,
          proposal: prop0,
          voteReceipt: voteReceiptPda(prop0, tester.publicKey),
          collectorProfile: collectorPda(tester.publicKey),
          voterShardAccount: getAssociatedTokenAddressSync(shardMintPda, tester.publicKey),
          voter: tester.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
    "already in use",
    "duplicate vote on same proposal"
  );

  // Unauthorized pause by non-admin must fail
  await expectError(
    () =>
      testerProgram.methods
        .setPaused(true)
        .accounts({
          archiveState: archiveStatePda,
          admin: tester.publicKey,
        })
        .rpc(),
    "Unauthorized",
    "non-admin set_paused"
  );
  report.testsPassed.push("vote_once_and_admin_only_guards");

  // Tester creates proposal -> Admin rejects -> Tester refunds 0.05 SOL from escrow PDA!
  const testPropId = Number((await program.account.archiveState.fetch(archiveStatePda)).proposalCount);
  await testerProgram.methods
    .proposeNovel(
      "Тест возврата эскроу",
      "Демо",
      42,
      "Проверка PDA-эскроу: админ отклоняет заявку, автор возвращает 0.05 SOL."
    )
    .accounts({
      archiveState: archiveStatePda,
      proposal: proposalPda(testPropId),
      proposalEscrow: proposalEscrowPda(testPropId),
      proposer: tester.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();

  const rejectSig = await program.methods
    .resolveProposal(new BN(testPropId), false)
    .accounts({
      archiveState: archiveStatePda,
      proposal: proposalPda(testPropId),
      proposalEscrow: proposalEscrowPda(testPropId),
      treasury: treasuryPda,
      admin: adminKp.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  console.log(`[PASS] resolve_proposal(#${testPropId}, approve=false) tx=${rejectSig}`);

  const balBeforeRefund = await connection.getBalance(tester.publicKey);
  const refundSig = await testerProgram.methods
    .refundProposal(new BN(testPropId))
    .accounts({
      proposal: proposalPda(testPropId),
      proposalEscrow: proposalEscrowPda(testPropId),
      proposer: tester.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  const balAfterRefund = await connection.getBalance(tester.publicKey);
  assert(balAfterRefund > balBeforeRefund + 45_000_000, "Refund should return ~0.05 SOL to proposer");
  console.log(`[PASS] refund_proposal(#${testPropId}) returned 0.05 SOL tx=${refundSig}`);
  report.transactions.refundProposal = refundSig;
  report.testsPassed.push("proposal_reject_and_escrow_refund");

  // Double refund must fail
  await expectError(
    () =>
      testerProgram.methods
        .refundProposal(new BN(testPropId))
        .accounts({
          proposal: proposalPda(testPropId),
          proposalEscrow: proposalEscrowPda(testPropId),
          proposer: tester.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
    "ProposalNotRefundable",
    "double refund on proposal"
  );
  report.testsPassed.push("negative_double_refund");

  fs.writeFileSync(stateOutPath, JSON.stringify(report, null, 2));
  console.log("\nALL DEVNET INTEGRATION TESTS PASSED! Saved report to state.json");
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
