export interface StockCountMovementTotals {
  unit: string;
  increases: number;
  decreases: number;
  net: number;
}

export function summarizeStockCountMovements<T extends { quantityDelta: number }>(
  movements: readonly T[],
  unitForMovement: (movement: T) => string,
  initialUnits: readonly string[] = [],
): StockCountMovementTotals[] {
  const totalsByUnit = new Map<string, StockCountMovementTotals>();

  const ensureUnit = (rawUnit: string) => {
    const unit = rawUnit.trim() || 'units';
    const key = unit.toLocaleLowerCase();
    let totals = totalsByUnit.get(key);
    if (!totals) {
      totals = { unit, increases: 0, decreases: 0, net: 0 };
      totalsByUnit.set(key, totals);
    }
    return totals;
  };

  for (const unit of initialUnits) ensureUnit(unit);

  for (const movement of movements) {
    const totals = ensureUnit(unitForMovement(movement));
    if (movement.quantityDelta > 0) totals.increases += movement.quantityDelta;
    if (movement.quantityDelta < 0) totals.decreases += Math.abs(movement.quantityDelta);
    totals.net += movement.quantityDelta;
  }

  return [...totalsByUnit.values()].sort((a, b) => a.unit.localeCompare(b.unit));
}
