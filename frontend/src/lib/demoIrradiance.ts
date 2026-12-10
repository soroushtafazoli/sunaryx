// Cloud banks pass the array around noon and in the early afternoon.
// The simulator can resolve deeper, sharper dips than the demo estimate.
export function cloudTransmission(hour: number, estimated = false): number {
  const width = estimated ? 0.28 : 0.18;
  const bank = (start: number, end: number) =>
    1 / (1 + Math.exp(-(hour - start) / width)) / (1 + Math.exp((hour - end) / width));
  return 0.6 - (estimated ? 0.29 : 0.37) * bank(11.6, 12.85) - (estimated ? 0.17 : 0.22) * bank(14.1, 15);
}
