import assert from "node:assert/strict";
import test from "node:test";
import { summarizeStockCountMovements } from "../src/lib/stock-count-movement-summary";

test("summarizes increases, decreases, and net movement separately by unit", () => {
  const totals = summarizeStockCountMovements(
    [
      { quantityDelta: 12, unit: "pack" },
      { quantityDelta: -3, unit: "pack" },
      { quantityDelta: 2.5, unit: "kg" },
      { quantityDelta: -4, unit: "kg" },
    ],
    (movement) => movement.unit,
  );

  assert.deepEqual(totals, [
    { unit: "kg", increases: 2.5, decreases: 4, net: -1.5 },
    { unit: "pack", increases: 12, decreases: 3, net: 9 },
  ]);
});

test("includes zero totals for count units with no movements", () => {
  const totals = summarizeStockCountMovements(
    [{ quantityDelta: 2, unit: "pack" }],
    (movement) => movement.unit,
    ["pack", "kg", "kg"],
  );

  assert.deepEqual(totals, [
    { unit: "kg", increases: 0, decreases: 0, net: 0 },
    { unit: "pack", increases: 2, decreases: 0, net: 2 },
  ]);
});

test("uses a readable fallback for movements without a unit", () => {
  const totals = summarizeStockCountMovements(
    [{ quantityDelta: -2 }],
    () => "",
  );

  assert.deepEqual(totals, [
    { unit: "units", increases: 0, decreases: 2, net: -2 },
  ]);
});
