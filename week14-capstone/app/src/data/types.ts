export type Rarity = "R" | "SR" | "SSR";

export interface NovelInfo {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  genre: string;
  chapters: number;
  blurb: string;
  cover: string;
  scene: string;
  accent: string;
  bg: string;
}

export interface CharacterFact {
  label: string;
  value: string;
}

export interface CharacterCard {
  cardId: number;
  novelId: number;
  slot: number;
  slug: string;
  name: string;
  title: string;
  affiliation: string;
  rarity: Rarity;
  craftCost: number;
  image: string;
  summary: string;
  facts: CharacterFact[];
  abilities: string[];
}

export interface CatalogData {
  novels: NovelInfo[];
  cards: CharacterCard[];
}

/** Исход одного извлечения; MISS — том не откликнулся. */
export type ExtractionTier = "MISS" | Rarity;
