import type { ExtractionTier } from "./data/types";

export interface PullRecord {
  at: number;
  owner: string;
  novelId: number;
  signature: string;
  items: { cardId: number | null; rarity: ExtractionTier; isDuplicate: boolean }[];
}

const STORE = "archive-pulls";
const LIMIT = 200;

function readAll(): PullRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export const readPulls = (owner: string) => readAll().filter((r) => r.owner === owner);

export function recordPull(record: PullRecord) {
  try {
    localStorage.setItem(STORE, JSON.stringify([record, ...readAll()].slice(0, LIMIT)));
  } catch {
    /* история не критична: сами карты записаны в блокчейне */
  }
}
