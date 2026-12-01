import assert from "node:assert/strict";
import test from "node:test";
import { preferredPurchaseOrderUnitType } from "../src/purchase-order-units";

test("purchase orders default to bundles when a product has a bundle size", () => {
  assert.equal(
    preferredPurchaseOrderUnitType({ bundleUnit: "carton", bundleSize: 12 }),
    "bundle",
  );
});

test("purchase orders use base units when no real bundle is configured", () => {
  assert.equal(
    preferredPurchaseOrderUnitType({ bundleUnit: "carton", bundleSize: 1 }),
    "unit",
  );
  assert.equal(preferredPurchaseOrderUnitType(), "unit");
});
