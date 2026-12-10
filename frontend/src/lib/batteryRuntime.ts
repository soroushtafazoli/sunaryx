/** AC energy available from stored charge. Efficiency is a planning assumption, not battery health. */
export const DISCHARGE_EFFICIENCY = 0.9;
export const DEMO_BACKUP_LIMIT_KW = 3;

interface RuntimeInput {
  soc: number | null;
  reserve: number | null;
  capacityKwh: number | null;
  loadKw: number | null;
  maxOutputKw: number | null;
}

export function batteryRuntime({ soc, reserve, capacityKwh, loadKw, maxOutputKw }: RuntimeInput) {
  const availableKwh =
    soc !== null &&
    Number.isFinite(soc) &&
    soc >= 0 &&
    soc <= 1 &&
    reserve !== null &&
    Number.isFinite(reserve) &&
    reserve >= 0 &&
    reserve <= 1 &&
    capacityKwh !== null &&
    Number.isFinite(capacityKwh) &&
    capacityKwh > 0
      ? Math.max(0, soc - reserve) * capacityKwh * DISCHARGE_EFFICIENCY
      : null;
  const exceedsLimit = loadKw !== null && maxOutputKw !== null && loadKw > maxOutputKw;
  const hours =
    availableKwh !== null && loadKw !== null && Number.isFinite(loadKw) && loadKw > 0 && !exceedsLimit
      ? availableKwh / loadKw
      : null;
  return { availableKwh, hours, exceedsLimit };
}
