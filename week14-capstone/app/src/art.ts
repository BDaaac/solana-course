/** Облегчённые портреты из tools/optimize_art.py. */
export const cardArt = (cardId: number, small = false) => `/cards/${cardId}${small ? "-s" : ""}.webp`;
