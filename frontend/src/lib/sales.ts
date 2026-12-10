/** Revenue estimate from recorded grid export and a tariff in matching currency units per kWh. */
export function salesIncome(exportKwh: number | null, tariffPerKwh: number | null): number | null {
  return exportKwh === null || tariffPerKwh === null ? null : exportKwh * tariffPerKwh;
}
