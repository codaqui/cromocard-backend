const FULL_PERCENTAGE = 100;
const DECIMAL_PLACES = 2;

/** Cartas possuídas (as repetidas contam uma vez) sobre o total do álbum, com 2 casas (R9, L8). */
export function albumProgress(ownedCards: number, totalCards: number): number {
  if (totalCards <= 0) return 0;
  const percentage = Math.min((ownedCards * FULL_PERCENTAGE) / totalCards, FULL_PERCENTAGE);
  return Number(percentage.toFixed(DECIMAL_PLACES));
}
