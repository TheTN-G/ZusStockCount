type OrderProductUnits = {
  bundleSize: number;
  bundleUnit: string;
};

export function preferredPurchaseOrderUnitType(
  product?: OrderProductUnits,
): 'unit' | 'bundle' {
  return product?.bundleUnit.trim() && product.bundleSize > 1 ? 'bundle' : 'unit';
}
