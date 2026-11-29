import { PublicKey } from "@solana/web3.js";

export const RPC_ENDPOINT = "https://api.devnet.solana.com";
export const PROGRAM_ID = new PublicKey("HPNZSca7gw485NhgM7VsckLnKPsP4aYihxTwFXPQnP9D");

export const [ARCHIVE_STATE_PDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("archive")],
  PROGRAM_ID
);

export const [TREASURY_PDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("treasury")],
  PROGRAM_ID
);

export const [SHARD_MINT_PDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("shard_mint")],
  PROGRAM_ID
);

export function getCollectorPda(user: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("collector_v3"), user.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function getProposalPda(proposalId: number | bigint): PublicKey {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(proposalId));
  return PublicKey.findProgramAddressSync([Buffer.from("proposal"), buf], PROGRAM_ID)[0];
}

export function getProposalEscrowPda(proposalId: number | bigint): PublicKey {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(proposalId));
  return PublicKey.findProgramAddressSync(
    [Buffer.from("proposal_escrow"), buf],
    PROGRAM_ID
  )[0];
}

export function getVoteReceiptPda(proposal: PublicKey, voter: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vote"), proposal.toBuffer(), voter.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function getArenaPda(user: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("arena"), user.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAddr(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

/** Live Museum / Novel Archive website deployed on GitHub Pages */
export const ARCHIVE_SITE_URL = "https://bdaaac.github.io/my_fav_novel/";

export const NOVEL_ARCHIVE_ROUTES: Record<number, string> = {
  0: "books/lord-of-mysteries/",
  1: "books/passivki/",
  2: "books/baccano/",
  3: "books/my-house-of-horrors/",
  4: "books/reverend-gu/",
  5: "books/escape-hotel/",
  6: "books/avatar-king/",
  7: "books/ghost-work/",
};

export function getNovelArchiveUrl(novelId: number): string {
  const rel = NOVEL_ARCHIVE_ROUTES[novelId];
  return rel ? `${ARCHIVE_SITE_URL}${rel}` : ARCHIVE_SITE_URL;
}
