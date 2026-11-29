import { AnchorProvider, BN, Program, type Idl } from "@coral-xyz/anchor";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import type { AnchorWallet } from "@solana/wallet-adapter-react";
import idl from "./idl.json";
import {
  ARCHIVE_STATE_PDA,
  SHARD_MINT_PDA,
  TREASURY_PDA,
  getArenaPda,
  getCollectorPda,
  getProposalEscrowPda,
  getProposalPda,
  getVoteReceiptPda,
} from "./config";

export const MISS_CARD_ID = 65535; // u16::MAX

export interface ArchiveStateView {
  admin: string;
  shardMint: string;
  pullPriceLamports: number;
  pullPriceSol: number;
  pullFivePriceSol: number;
  proposalDepositLamports: number;
  proposalDepositSol: number;
  totalPulls: number;
  totalCrafts: number;
  proposalCount: number;
  paused: boolean;
  treasurySol: number;
}

export interface BatchPullEntry {
  cardId: number; // 65535 (u16::MAX) if miss
  rarity: number; // 0 = Miss, 1 = R, 2 = SR, 3 = SSR
  isDuplicate: boolean;
}

export interface CollectorProfileView {
  owner: string;
  unlockedBitmap: number[];
  totalPulls: number;
  pityCounter: number;
  lastCardId: number;
  lastRarity: number;
  lastWasDuplicate: boolean;
  lastShardsEarned: number;
  craftedCount: number;
  votesCast: number;
  freeTickets: number;
  missStreak: number;
  totalMisses: number;
  lastDailyTs: number;
  dailyStreak: number;
  lastBatch: BatchPullEntry[];
  lastBatchShards: number;
}

export interface LeaderboardEntry {
  owner: string;
  unlockedCount: number;
  totalPulls: number;
  craftedCount: number;
  dailyStreak: number;
}

export interface ArenaRecordView {
  owner: string;
  wins: number;
  totalShardsWon: number;
  lastBossTier: number;
  lastClaimTs: number;
}

export interface NovelProposalView {
  id: number;
  pubkey: string;
  proposer: string;
  title: string;
  genre: string;
  chapters: number;
  pitch: string;
  depositSol: number;
  votes: number;
  status: number; // 0 Pending, 1 Approved, 2 Rejected, 3 Refunded
  createdAt: number;
  hasVoted: boolean;
}

const dummyWallet: AnchorWallet = {
  publicKey: PublicKey.default,
  signTransaction: async (tx) => tx,
  signAllTransactions: async (txs) => txs,
};

export function getProgram(connection: Connection, wallet?: AnchorWallet | null): Program {
  const provider = new AnchorProvider(connection, wallet ?? dummyWallet, {
    commitment: "confirmed",
  });
  return new Program(idl as Idl, provider);
}

export function isCardUnlocked(bitmap: number[] | Uint8Array, cardId: number): boolean {
  const byteIdx = Math.floor(cardId / 8);
  const bitIdx = cardId % 8;
  if (byteIdx < 0 || byteIdx >= bitmap.length) return false;
  return (((bitmap[byteIdx] ?? 0) >>> bitIdx) & 1) === 1;
}

export function countUnlockedCards(bitmap: number[] | Uint8Array, total: number): number {
  let count = 0;
  for (let i = 0; i < total; i++) {
    if (isCardUnlocked(bitmap, i)) count++;
  }
  return count;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapProfile(acc: any): CollectorProfileView {
  const batchCount = Number(acc.lastBatchCount ?? 0);
  const rawCards: number[] = Array.from(acc.lastBatchCards ?? []).map((x) => Number(x));
  const rawRarities: number[] = Array.from(acc.lastBatchRarities ?? []).map((x) => Number(x));
  const dupMask = Number(acc.lastBatchDups ?? 0);

  const lastBatch: BatchPullEntry[] = [];
  for (let i = 0; i < Math.min(batchCount, 5); i++) {
    lastBatch.push({
      cardId: rawCards[i] ?? MISS_CARD_ID,
      rarity: rawRarities[i] ?? 0,
      isDuplicate: ((dupMask >>> i) & 1) === 1,
    });
  }

  return {
    owner: acc.owner.toBase58(),
    unlockedBitmap: Array.from(acc.unlockedBitmap as number[]),
    totalPulls: Number(acc.totalPulls),
    pityCounter: Number(acc.pityCounter),
    lastCardId: Number(acc.lastCardId),
    lastRarity: Number(acc.lastRarity ?? 0),
    lastWasDuplicate: Boolean(acc.lastWasDuplicate),
    lastShardsEarned: Number(acc.lastShardsEarned.toString()),
    craftedCount: Number(acc.craftedCount),
    votesCast: Number(acc.votesCast),
    freeTickets: Number(acc.freeTickets ?? 0),
    missStreak: Number(acc.missStreak ?? 0),
    totalMisses: Number(acc.totalMisses ?? 0),
    lastDailyTs: Number(acc.lastDailyTs?.toString() ?? "0"),
    dailyStreak: Number(acc.dailyStreak ?? 0),
    lastBatch,
    lastBatchShards: Number(acc.lastBatchShards?.toString() ?? "0"),
  };
}

export async function fetchArchiveState(connection: Connection): Promise<ArchiveStateView | null> {
  const program = getProgram(connection, null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const acc = await (program.account as any).archiveState.fetch(ARCHIVE_STATE_PDA);
    const treasuryLamports = await connection.getBalance(TREASURY_PDA);
    const pullPriceLamports = Number(acc.pullPrice.toString());
    const proposalDepositLamports = Number(acc.proposalDeposit.toString());
    return {
      admin: acc.admin.toBase58(),
      shardMint: acc.shardMint.toBase58(),
      pullPriceLamports,
      pullPriceSol: pullPriceLamports / LAMPORTS_PER_SOL,
      pullFivePriceSol: ((pullPriceLamports * 9) / 2) / LAMPORTS_PER_SOL,
      proposalDepositLamports,
      proposalDepositSol: proposalDepositLamports / LAMPORTS_PER_SOL,
      totalPulls: Number(acc.totalPulls.toString()),
      totalCrafts: Number(acc.totalCrafts.toString()),
      proposalCount: Number(acc.proposalCount.toString()),
      paused: Boolean(acc.paused),
      treasurySol: treasuryLamports / LAMPORTS_PER_SOL,
    };
  } catch {
    return null;
  }
}

export async function fetchUserBalancesAndProfile(
  connection: Connection,
  user: PublicKey
): Promise<{ sol: number; shards: number; profile: CollectorProfileView | null }> {
  const program = getProgram(connection, null);
  const solLamports = await connection.getBalance(user);
  const shardAta = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);
  let shards = 0;
  try {
    const bal = await connection.getTokenAccountBalance(shardAta);
    shards = Number(bal.value.amount);
  } catch {
    shards = 0;
  }

  let profile: CollectorProfileView | null = null;
  try {
    const pda = getCollectorPda(user);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const acc = await (program.account as any).collectorProfile.fetch(pda);
    profile = mapProfile(acc);
  } catch {
    profile = null;
  }

  return {
    sol: solLamports / LAMPORTS_PER_SOL,
    shards,
    profile,
  };
}

export async function fetchLeaderboard(
  connection: Connection,
  totalCards: number
): Promise<LeaderboardEntry[]> {
  const program = getProgram(connection, null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const all = await (program.account as any).collectorProfile.all();
    const list: LeaderboardEntry[] = all
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((item: any) => {
        const p = mapProfile(item.account);
        return {
          owner: p.owner,
          unlockedCount: countUnlockedCards(p.unlockedBitmap, totalCards),
          totalPulls: p.totalPulls,
          craftedCount: p.craftedCount,
          dailyStreak: p.dailyStreak,
        };
      })
      .filter((e: LeaderboardEntry) => e.totalPulls > 0 || e.unlockedCount > 0 || e.dailyStreak > 0)
      .sort(
        (a: LeaderboardEntry, b: LeaderboardEntry) =>
          b.unlockedCount - a.unlockedCount || b.totalPulls - a.totalPulls
      );
    return list.slice(0, 20);
  } catch {
    return [];
  }
}

export async function fetchProposals(
  connection: Connection,
  proposalCount: number,
  user?: PublicKey | null
): Promise<NovelProposalView[]> {
  if (proposalCount <= 0) return [];
  const program = getProgram(connection, null);
  const ids = Array.from({ length: proposalCount }, (_, i) => i);
  const pdas = ids.map((id) => getProposalPda(id));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const accounts = await (program.account as any).novelProposal.fetchMultiple(pdas);

  let votedFlags: boolean[] = ids.map(() => false);
  if (user) {
    const receiptPdas = pdas.map((p) => getVoteReceiptPda(p, user));
    const infos = await connection.getMultipleAccountsInfo(receiptPdas);
    votedFlags = infos.map((info) => info !== null);
  }

  const out: NovelProposalView[] = [];
  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    if (!acc) continue;
    out.push({
      id: Number(acc.id.toString()),
      pubkey: pdas[i].toBase58(),
      proposer: acc.proposer.toBase58(),
      title: acc.title,
      genre: acc.genre,
      chapters: Number(acc.chapters),
      pitch: acc.pitch,
      depositSol: Number(acc.deposit.toString()) / LAMPORTS_PER_SOL,
      votes: Number(acc.votes),
      status: Number(acc.status),
      createdAt: Number(acc.createdAt.toString()),
      hasVoted: votedFlags[i],
    });
  }
  return out.sort((a, b) => b.votes - a.votes || b.id - a.id);
}

export async function claimDailyTx(
  connection: Connection,
  wallet: AnchorWallet
): Promise<{ signature: string; profile: CollectorProfileView }> {
  const program = getProgram(connection, wallet);
  const user = wallet.publicKey;
  const collectorProfile = getCollectorPda(user);
  const userShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);

  const signature = await program.methods
    .claimDaily()
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      shardMint: SHARD_MINT_PDA,
      collectorProfile,
      userShardAccount,
      user,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const acc = await (program.account as any).collectorProfile.fetch(collectorProfile, "confirmed");
  return { signature, profile: mapProfile(acc) };
}

export async function pullCharacterTx(
  connection: Connection,
  wallet: AnchorWallet,
  novelId: number,
  useTicket = false
): Promise<{ signature: string; profile: CollectorProfileView }> {
  const program = getProgram(connection, wallet);
  const user = wallet.publicKey;
  const collectorProfile = getCollectorPda(user);
  const userShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);

  const signature = await program.methods
    .pullCharacter(novelId, useTicket)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      treasury: TREASURY_PDA,
      shardMint: SHARD_MINT_PDA,
      collectorProfile,
      userShardAccount,
      user,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const acc = await (program.account as any).collectorProfile.fetch(collectorProfile, "confirmed");
  return { signature, profile: mapProfile(acc) };
}

export async function pullFiveTx(
  connection: Connection,
  wallet: AnchorWallet,
  novelId: number
): Promise<{ signature: string; profile: CollectorProfileView }> {
  const program = getProgram(connection, wallet);
  const user = wallet.publicKey;
  const collectorProfile = getCollectorPda(user);
  const userShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);

  const signature = await program.methods
    .pullFive(novelId)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      treasury: TREASURY_PDA,
      shardMint: SHARD_MINT_PDA,
      collectorProfile,
      userShardAccount,
      user,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const acc = await (program.account as any).collectorProfile.fetch(collectorProfile, "confirmed");
  return { signature, profile: mapProfile(acc) };
}

export async function craftCharacterTx(
  connection: Connection,
  wallet: AnchorWallet,
  novelId: number,
  slotIndex: number
): Promise<string> {
  const program = getProgram(connection, wallet);
  const user = wallet.publicKey;
  const collectorProfile = getCollectorPda(user);
  const userShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);

  return program.methods
    .craftCharacter(novelId, slotIndex)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      shardMint: SHARD_MINT_PDA,
      collectorProfile,
      userShardAccount,
      user,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function proposeNovelTx(
  connection: Connection,
  wallet: AnchorWallet,
  proposalCount: number,
  title: string,
  genre: string,
  chapters: number,
  pitch: string
): Promise<string> {
  const program = getProgram(connection, wallet);
  const proposer = wallet.publicKey;
  const proposal = getProposalPda(proposalCount);
  const proposalEscrow = getProposalEscrowPda(proposalCount);

  return program.methods
    .proposeNovel(title.trim(), genre.trim(), chapters, pitch.trim())
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      proposal,
      proposalEscrow,
      proposer,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function voteProposalTx(
  connection: Connection,
  wallet: AnchorWallet,
  proposalId: number
): Promise<string> {
  const program = getProgram(connection, wallet);
  const voter = wallet.publicKey;
  const proposal = getProposalPda(proposalId);
  const voteReceipt = getVoteReceiptPda(proposal, voter);
  const collectorProfile = getCollectorPda(voter);
  const voterShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, voter);

  return program.methods
    .voteProposal(new BN(proposalId))
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      shardMint: SHARD_MINT_PDA,
      proposal,
      voteReceipt,
      collectorProfile,
      voterShardAccount,
      voter,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function resolveProposalTx(
  connection: Connection,
  wallet: AnchorWallet,
  proposalId: number,
  approve: boolean
): Promise<string> {
  const program = getProgram(connection, wallet);
  const proposal = getProposalPda(proposalId);
  const proposalEscrow = getProposalEscrowPda(proposalId);

  return program.methods
    .resolveProposal(new BN(proposalId), approve)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      proposal,
      proposalEscrow,
      treasury: TREASURY_PDA,
      admin: wallet.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function refundProposalTx(
  connection: Connection,
  wallet: AnchorWallet,
  proposalId: number
): Promise<string> {
  const program = getProgram(connection, wallet);
  const proposal = getProposalPda(proposalId);
  const proposalEscrow = getProposalEscrowPda(proposalId);

  return program.methods
    .refundProposal(new BN(proposalId))
    .accounts({
      proposal,
      proposalEscrow,
      proposer: wallet.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function setPausedTx(
  connection: Connection,
  wallet: AnchorWallet,
  paused: boolean
): Promise<string> {
  const program = getProgram(connection, wallet);
  return program.methods
    .setPaused(paused)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      admin: wallet.publicKey,
    })
    .rpc({ commitment: "confirmed" });
}

export async function withdrawTreasuryTx(
  connection: Connection,
  wallet: AnchorWallet,
  lamports: number
): Promise<string> {
  const program = getProgram(connection, wallet);
  return program.methods
    .withdrawTreasury(new BN(lamports))
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      treasury: TREASURY_PDA,
      admin: wallet.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });
}

export async function fetchArenaRecord(
  connection: Connection,
  user: PublicKey
): Promise<ArenaRecordView | null> {
  const program = getProgram(connection, null);
  try {
    const pda = getArenaPda(user);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const acc = await (program.account as any).arenaRecord.fetch(pda);
    return {
      owner: acc.owner.toBase58(),
      wins: Number(acc.wins ?? 0),
      totalShardsWon: Number(acc.totalShardsWon?.toString() ?? "0"),
      lastBossTier: Number(acc.lastBossTier ?? 0),
      lastClaimTs: Number(acc.lastClaimTs?.toString() ?? "0"),
    };
  } catch {
    return null;
  }
}

export async function claimArenaRewardTx(
  connection: Connection,
  wallet: AnchorWallet,
  bossTier: number
): Promise<{ signature: string; record: ArenaRecordView | null }> {
  const program = getProgram(connection, wallet);
  const user = wallet.publicKey;
  const arenaRecord = getArenaPda(user);
  const userShardAccount = getAssociatedTokenAddressSync(SHARD_MINT_PDA, user);

  const signature = await program.methods
    .claimArenaReward(bossTier)
    .accounts({
      archiveState: ARCHIVE_STATE_PDA,
      shardMint: SHARD_MINT_PDA,
      arenaRecord,
      userShardAccount,
      user,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc({ commitment: "confirmed" });

  const record = await fetchArenaRecord(connection, user);
  return { signature, record };
}
