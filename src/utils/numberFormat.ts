/**
 * Format potongan nilai sesuai DESIGN.md: tanda minus asli "−" (U+2212), dua desimal,
 * dan nol ditulis "0.00" tanpa tanda minus.
 */
export function formatDeduction(value: number | null | undefined): string {
  const n = Math.abs(Number(value) || 0);
  if (n < 0.005) return '0.00';
  return `−${n.toFixed(2)}`;
}
