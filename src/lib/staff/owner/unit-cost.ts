// The supplier's price of a bouquet, typed per bouquet or for all of them.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Only the price of one is saved, to the agora. */
export const unitFromTotal = (total: number, qty: number) => (qty > 0 ? round2(total / qty) : 0);

/** The sum of a line. ₪100 for 19 is saved as 5.26 each: it is shown as 100 again, not 99.94. */
export function lineTotal(unit: number, qty: number): number {
  const exact = round2(unit * qty);
  const whole = Math.round(exact);
  return qty > 0 && unitFromTotal(whole, qty) === unit ? whole : exact;
}
