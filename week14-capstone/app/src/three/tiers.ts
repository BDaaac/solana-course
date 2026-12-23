import type { ExtractionTier } from "../data/types";

export const TIER_RANK: Record<ExtractionTier, number> = { MISS: 0, R: 1, SR: 2, SSR: 3 };

/** Цвет света каждой редкости: общий для 3D-сцены и вёрстки. */
export const TIER_COLOR: Record<ExtractionTier, string> = {
  MISS: "#8d93a6",
  R: "#5fd6c4",
  SR: "#ff4d74",
  SSR: "#ffbe3d",
};

export const TIER_STARS: Record<ExtractionTier, number> = { MISS: 0, R: 3, SR: 4, SSR: 5 };

/**
 * Свет поднимается по ступеням до лучшей редкости: зритель до последнего не знает,
 * остановится ли он. Времена — секунды от раскрытия тома.
 */
export function openingPlan(best: ExtractionTier) {
  if (best === "SSR") return { steps: [{ at: 1.15, tier: "SR" }, { at: 2.15, tier: "SSR" }], burst: 3.35 } as const;
  if (best === "SR") return { steps: [{ at: 1.15, tier: "SR" }], burst: 2.35 } as const;
  return { steps: [], burst: 1.7 } as const;
}
