import ExcelJS from "exceljs";
import type { CountDraft } from "./stock-count-entry";

export const STOCKTAKE_HEADERS = [
  "Product ID",
  "Product Name",
  "Category",
  "Bundle Count",
  "Bundle Unit",
  "Loose Count",
  "Base Unit",
  "Stock Section",
  "Section ID",
  "Count Session ID",
  "Bundle Size",
] as const;

export type WorkbookCountLine = {
  productId: number;
  productName?: string;
  sectionId: number | null;
  sectionName?: string | null;
  unit?: string;
};

export type WorkbookProductDetails = {
  id: number;
  name: string;
  unit?: string;
  bundleSize?: number | null;
  bundleUnit?: string | null;
};

export type WorkbookCountImport = {
  counts: Record<string, CountDraft>;
  validRows: Array<{
    key: string;
    productName: string;
    sectionName: string;
    quantity: number;
  }>;
  issues: string[];
  rowCount: number;
  exceededLimit: boolean;
};

export type WorkbookImportOptions = {
  countId?: number;
  outletId?: number;
  products?: WorkbookProductDetails[];
};

export type StockCountTemplateGroups<T> = Array<{
  sectionName: string;
  categories: Array<{
    categoryName: string;
    lines: T[];
  }>;
}>;

export function groupCountTemplateLines<
  T extends { productName?: string; sectionName?: string | null },
>(
  lines: readonly T[],
  categoryFor: (line: T) => string | null | undefined,
): StockCountTemplateGroups<T> {
  const sections = new Map<string, Map<string, { categoryName: string; lines: T[] }>>();
  for (const line of lines) {
    const sectionName = line.sectionName?.trim() || "Outlet total";
    const categoryName = categoryFor(line)?.trim() || "Uncategorised";
    let categories = sections.get(sectionName);
    if (!categories) {
      categories = new Map();
      sections.set(sectionName, categories);
    }
    const categoryKey = categoryName.toLocaleLowerCase();
    let group = categories.get(categoryKey);
    if (!group) {
      group = { categoryName, lines: [] };
      categories.set(categoryKey, group);
    }
    group.lines.push(line);
  }

  return [...sections].map(([sectionName, categoryGroups]) => ({
    sectionName,
    categories: [...categoryGroups.values()]
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName))
      .map((group) => ({
        ...group,
        lines: [...group.lines].sort((a, b) =>
          (a.productName || "").localeCompare(b.productName || ""),
        ),
      })),
  }));
}

const keyFor = (productId: number, sectionId: number | null) =>
  `${productId}:${sectionId ?? "outlet"}`;

const normalizeHeader = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .replace(/[_/-]+/g, " ")
    .replace(/\s+/g, " ");

const normalizeMatch = (value: unknown) =>
  String(value ?? "").trim().toLocaleLowerCase();

const isBlank = (value: unknown) =>
  value === null ||
  value === undefined ||
  (typeof value === "string" && !value.trim());

function cellValue(row: ExcelJS.Row, column: number): unknown {
  const value = row.getCell(column).value;
  if (value && typeof value === "object") {
    if ("result" in value) return value.result;
    if ("text" in value) return value.text;
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
  }
  return value;
}

function cellText(row: ExcelJS.Row, column: number): string {
  const text = row.getCell(column).text;
  return String(text || cellValue(row, column) || "").trim();
}

function wholeCount(value: unknown): number | null {
  if (isBlank(value)) return null;
  if (typeof value === "boolean" || value instanceof Date) return Number.NaN;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && number <= 1_000_000
    ? number
    : Number.NaN;
}

function sectionLabelFromSheet(sheetName: string, lineNames: Set<string>): string {
  const name = sheetName.replace(/^(area|section|stock section)\s*-\s*/i, "").trim();
  return lineNames.has(normalizeMatch(name)) ? name : "";
}

export async function parseStockCountWorkbook(
  buffer: ArrayBuffer,
  countLines: WorkbookCountLine[],
  options: WorkbookImportOptions = {},
): Promise<WorkbookCountImport> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const issues: string[] = [];
  const counts: Record<string, CountDraft> = {};
  const validRows: WorkbookCountImport["validRows"] = [];
  const seen = new Set<string>();
  const productById = new Map((options.products ?? []).map((product) => [product.id, product]));
  const linesByProductId = new Map<number, WorkbookCountLine[]>();
  const linesByProductName = new Map<string, WorkbookCountLine[]>();
  for (const line of countLines) {
    linesByProductId.set(line.productId, [
      ...(linesByProductId.get(line.productId) ?? []),
      line,
    ]);
    if (line.productName) {
      const name = normalizeMatch(line.productName);
      linesByProductName.set(name, [
        ...(linesByProductName.get(name) ?? []),
        line,
      ]);
    }
  }
  const knownSectionNames = new Set(
    countLines.map((line) => normalizeMatch(line.sectionName || "Outlet total")),
  );
  const manifest = workbook.worksheets.find(
    (sheet) => normalizeMatch(sheet.name) === "count session",
  );
  if (manifest) {
    const marker = String(cellValue(manifest.getRow(1), 1) ?? "").trim();
    const workbookCountId = Number(cellValue(manifest.getRow(2), 1));
    const workbookOutletId = Number(cellValue(manifest.getRow(3), 1));
    if (
      marker !== "ZUS_STOCKTAKE" ||
      (options.countId !== undefined && workbookCountId !== options.countId) ||
      (options.outletId !== undefined && workbookOutletId !== options.outletId)
    ) {
      return {
        counts,
        validRows,
        issues: ["This worksheet belongs to a different count session or outlet. Download a fresh worksheet for this count."],
        rowCount: 0,
        exceededLimit: false,
      };
    }
  }

  let rowCount = 0;
  let exceededLimit = false;
  const skippedSheetNames = new Set(["count guide", "instructions", "count session"]);

  workbook.eachSheet((sheet) => {
    if (skippedSheetNames.has(normalizeMatch(sheet.name)) || exceededLimit) return;

    let columns:
      | {
          productId?: number;
          productName?: number;
          bundles?: number;
          bundleUnit?: number;
          loose?: number;
          baseUnit?: number;
          total?: number;
          sectionId?: number;
          sectionName?: number;
          countSessionId?: number;
          bundleSize?: number;
        }
      | undefined;
    let currentGroup = sectionLabelFromSheet(sheet.name, knownSectionNames);

    sheet.eachRow((row, rowNumber) => {
      if (exceededLimit) return;
      const cellCount = Math.max(row.cellCount, row.actualCellCount);
      const headerCells = Array.from({ length: cellCount }, (_, index) =>
        normalizeHeader(cellText(row, index + 1)),
      );
      const findColumn = (...aliases: string[]) => {
        const index = headerCells.findIndex((value) => aliases.includes(value));
        return index < 0 ? undefined : index + 1;
      };
      const productIdColumn = findColumn("product id", "id");
      const productNameColumn = findColumn("product name", "product", "name");
      const bundleColumn = findColumn("bundle count", "bundles", "bundle");
      const looseColumn = findColumn(
        "loose count",
        "loose base units",
        "loose units",
        "loose",
      );
      const totalColumn = findColumn(
        "counted stock",
        "counted quantity",
        "physical count",
        "quantity",
      );
      const hasProductHeader = Boolean(productIdColumn || productNameColumn);
      if (hasProductHeader && (bundleColumn || looseColumn || totalColumn)) {
        columns = {
          ...(productIdColumn ? { productId: productIdColumn } : {}),
          ...(productNameColumn ? { productName: productNameColumn } : {}),
          ...(bundleColumn ? { bundles: bundleColumn } : {}),
          ...(findColumn("bundle unit")
            ? { bundleUnit: findColumn("bundle unit")! }
            : {}),
          ...(looseColumn ? { loose: looseColumn } : {}),
          ...(findColumn("base unit", "unit")
            ? { baseUnit: findColumn("base unit", "unit")! }
            : {}),
          ...(totalColumn ? { total: totalColumn } : {}),
          ...(findColumn("section id", "storage area id")
            ? { sectionId: findColumn("section id", "storage area id")! }
            : {}),
          ...(findColumn("stock section", "section", "storage area", "location")
            ? { sectionName: findColumn("stock section", "section", "storage area", "location")! }
            : {}),
          ...(findColumn("count session id", "session id")
            ? { countSessionId: findColumn("count session id", "session id")! }
            : {}),
          ...(findColumn("bundle size", "units per bundle")
            ? { bundleSize: findColumn("bundle size", "units per bundle")! }
            : {}),
        };
        if (!columns.productId && !columns.productName) {
          issues.push(`${sheet.name}, row ${rowNumber}: a Product Name column is required.`);
          return;
        }
        return;
      }

      const firstCell = cellText(row, 1);
      const nonEmptyText = new Set(
        Array.from({ length: cellCount }, (_, index) => cellText(row, index + 1))
          .filter(Boolean),
      );
      if (firstCell && nonEmptyText.size === 1) {
        const normalizedGroup = normalizeMatch(firstCell);
        if (knownSectionNames.has(normalizedGroup)) currentGroup = firstCell;
        else if (!columns) currentGroup = firstCell;
        return;
      }
      if (!columns) return;

      const rawId = columns.productId ? cellValue(row, columns.productId) : undefined;
      const rawName = columns.productName ? cellText(row, columns.productName) : "";
      const bundleCell = columns.bundles ? cellValue(row, columns.bundles) : "";
      const looseCell = columns.loose ? cellValue(row, columns.loose) : "";
      const totalCell = columns.total ? cellValue(row, columns.total) : "";
      if (isBlank(bundleCell) && isBlank(looseCell) && isBlank(totalCell)) return;

      rowCount += 1;
      if (rowCount > 5000) {
        exceededLimit = true;
        issues.push("Workbook exceeds the 5,000 counted-row limit.");
        return;
      }

      if (isBlank(rawId) && !rawName) {
        issues.push(`${sheet.name}, row ${rowNumber}: enter a product name or ID for this count.`);
        return;
      }
      const bundles = wholeCount(bundleCell);
      const loose = wholeCount(looseCell);
      const total = wholeCount(totalCell);
      if (
        Number.isNaN(bundles) ||
        Number.isNaN(loose) ||
        Number.isNaN(total)
      ) {
        issues.push(`${sheet.name}, row ${rowNumber}: counts must be whole numbers from 0 to 1,000,000.`);
        return;
      }

      const parsedId = isBlank(rawId) ? null : Number(rawId);
      const nameCandidates = rawName
        ? linesByProductName.get(normalizeMatch(rawName)) ?? []
        : [];
      const idCandidates = parsedId !== null && Number.isSafeInteger(parsedId)
        ? linesByProductId.get(parsedId) ?? []
        : [];
      const matchingIdCandidates = rawName
        ? idCandidates.filter(
          (line) =>
            !line.productName ||
            normalizeMatch(line.productName) === normalizeMatch(rawName),
        )
        : idCandidates;
      let candidates = matchingIdCandidates.length
        ? matchingIdCandidates
        : nameCandidates.length
          ? nameCandidates
          : idCandidates;

      const rawSectionId = columns.sectionId
        ? cellValue(row, columns.sectionId)
        : undefined;
      const hasSectionId = !isBlank(rawSectionId);
      const sectionId = hasSectionId ? Number(rawSectionId) : null;
      if (
        hasSectionId &&
        sectionId !== null &&
        (!Number.isSafeInteger(sectionId) || sectionId <= 0)
      ) {
        issues.push(`${sheet.name}, row ${rowNumber}: storage area ID is invalid.`);
        return;
      }
      if (columns.countSessionId && options.countId !== undefined) {
        const rowSessionId = Number(cellValue(row, columns.countSessionId));
        if (rowSessionId !== options.countId) {
          issues.push(`${sheet.name}, row ${rowNumber}: this row belongs to a different count session.`);
          return;
        }
      }

      const explicitSection = columns.sectionName
        ? cellText(row, columns.sectionName)
        : "";
      const groupMatchesCandidate = candidates.some(
        (line) => normalizeMatch(line.sectionName || "Outlet total") === normalizeMatch(currentGroup),
      );
      const wantedSection = explicitSection || (groupMatchesCandidate ? currentGroup : "");
      if (hasSectionId) {
        candidates = candidates.filter((line) => line.sectionId === sectionId);
      }
      if (wantedSection) {
        candidates = candidates.filter(
          (line) =>
            normalizeMatch(line.sectionName || "Outlet total") ===
            normalizeMatch(wantedSection),
        );
      }

      const line = candidates.length === 1 ? candidates[0] : undefined;
      if (!line) {
        const message = candidates.length > 1
          ? "add the matching Stock Section to this row"
          : "the product and storage-area pair is not part of this count";
        issues.push(`${sheet.name}, row ${rowNumber}: ${message}.`);
        return;
      }

      const key = keyFor(line.productId, line.sectionId);
      if (seen.has(key)) {
        issues.push(`${sheet.name}, row ${rowNumber}: duplicate product-section pair.`);
        return;
      }
      seen.add(key);

      const product = productById.get(line.productId);
      const enteredBundleUnit = columns.bundleUnit
        ? cellText(row, columns.bundleUnit)
        : "";
      const enteredBaseUnit = columns.baseUnit
        ? cellText(row, columns.baseUnit)
        : "";
      const enteredBundleSize = columns.bundleSize
        ? cellValue(row, columns.bundleSize)
        : undefined;
      if (
        (enteredBundleUnit && product?.bundleUnit && enteredBundleUnit !== product.bundleUnit) ||
        (enteredBaseUnit && product?.unit && enteredBaseUnit !== product.unit) ||
        (!isBlank(enteredBundleSize) &&
          product?.bundleSize !== null &&
          product?.bundleSize !== undefined &&
          Number(enteredBundleSize) !== product.bundleSize)
      ) {
        issues.push(`${sheet.name}, row ${rowNumber}: unit or bundle details have changed. Download a fresh worksheet.`);
        return;
      }
      const size = product?.bundleUnit && (product.bundleSize ?? 1) > 1
        ? product.bundleSize!
        : 1;
      if (product && size === 1 && (bundles ?? 0) > 0) {
        issues.push(`${sheet.name}, row ${rowNumber}: this product has no bundle unit; enter the count as loose units.`);
        return;
      }

      let draft: CountDraft;
      let quantity: number;
      if (total !== null) {
        draft = { bundles: "", loose: String(total) };
        quantity = total;
      } else {
        const bundleCount = bundles ?? 0;
        const looseCount = loose ?? 0;
        quantity = bundleCount * size + looseCount;
        if (!Number.isSafeInteger(quantity)) {
          issues.push(`${sheet.name}, row ${rowNumber}: the total count is too large.`);
          return;
        }
        draft = {
          bundles: bundles === null ? "" : String(bundles),
          loose: loose === null ? "" : String(loose),
        };
      }
      counts[key] = draft;
      validRows.push({
        key,
        productName: line.productName || rawName || `Product ${line.productId}`,
        sectionName: line.sectionName || "Outlet total",
        quantity,
      });
    });
  });

  if (rowCount === 0 && issues.length === 0) {
    issues.push("No counted quantities found. Blank rows are skipped; enter 0 when you counted no stock.");
  }
  return { counts, validRows, issues, rowCount, exceededLimit };
}
