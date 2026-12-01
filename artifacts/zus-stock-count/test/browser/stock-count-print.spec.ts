import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const countId = 91;

const completedCount = {
  id: countId,
  scope: 'outlet',
  countDate: '2026-10-28',
  notes: 'Completed report fixture',
  status: 'completed',
  createdBy: 'Workspace Owner',
  createdAt: '2026-10-28T09:00:00.000Z',
  completedAt: '2026-10-28T10:00:00.000Z',
  workbook: null,
  lines: [
    {
      id: 1,
      productId: 101,
      productName: 'Arabica beans',
      expectedQuantity: 10,
      countedQuantity: 12,
      unit: 'kg',
      sectionId: 1,
      sectionName: 'Dry store',
    },
    {
      id: 2,
      productId: 202,
      productName: 'Bottled tea',
      expectedQuantity: 20,
      countedQuantity: 19,
      unit: 'bottle',
      sectionId: 2,
      sectionName: 'Chiller',
    },
  ],
};

type TestMovement = {
  id: number;
  productId: number;
  productName: string;
  sectionId: number;
  sectionName: string;
  type: string;
  quantityDelta: number;
  reason: string;
  actor: string;
  occurredAt: string;
};

const movements: TestMovement[] = [
  {
    id: 501,
    productId: 101,
    productName: 'Arabica beans',
    sectionId: 1,
    sectionName: 'Dry store',
    type: 'delivery',
    quantityDelta: 5,
    reason: 'Delivery received',
    actor: 'Maya',
    occurredAt: '2026-10-28T09:15:00.000Z',
  },
  {
    id: 502,
    productId: 101,
    productName: 'Arabica beans',
    sectionId: 1,
    sectionName: 'Dry store',
    type: 'adjustment',
    quantityDelta: -2,
    reason: 'Damaged stock',
    actor: 'Noah',
    occurredAt: '2026-10-28T09:20:00.000Z',
  },
  {
    id: 503,
    productId: 202,
    productName: 'Bottled tea',
    sectionId: 2,
    sectionName: 'Chiller',
    type: 'delivery',
    quantityDelta: 9,
    reason: 'Delivery received',
    actor: 'Maya',
    occurredAt: '2026-10-28T09:25:00.000Z',
  },
  {
    id: 504,
    productId: 202,
    productName: 'Bottled tea',
    sectionId: 2,
    sectionName: 'Chiller',
    type: 'adjustment',
    quantityDelta: -4,
    reason: 'Damaged stock',
    actor: 'Noah',
    occurredAt: '2026-10-28T09:30:00.000Z',
  },
];

function testUser() {
  return {
    id: 'owner-user',
    name: 'Workspace Owner',
    email: 'owner@example.com',
    role: 'owner',
    storeName: 'Sample Workspace',
    activeStoreroomId: 11,
    storerooms: [{ id: 11, name: 'Assigned Outlet', role: 'owner' }],
    activeOutletId: 11,
    workspace: {
      id: 7,
      name: 'Sample Workspace',
      contactEmail: 'business@example.com',
      contactPhone: '+60 7000',
      businessAddress: '7 Workspace Road',
      setupComplete: true,
      isOwner: true,
    },
    outlets: [{
      id: 11,
      name: 'Assigned Outlet',
      role: 'owner',
      contactEmail: null,
      contactPhone: null,
      businessAddress: null,
    }],
    access: {
      dashboard: 'edit',
      receiving: 'edit',
      deliveryRecords: 'edit',
      products: 'edit',
      suppliers: 'edit',
      stockTransfers: 'edit',
      purchaseOrders: 'edit',
      approvals: 'edit',
      activity: 'edit',
      stockCount: 'edit',
    },
  };
}

async function openCompletedReport(
  page: Page,
  countMovements: TestMovement[],
  countLines: typeof completedCount.lines = completedCount.lines,
) {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });

  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = {};

    if (path === '/api/me') body = testUser();
    else if (path === '/api/healthz') body = { status: 'ok' };
    else if (path === `/api/stock-counts/${countId}`) {
      body = { ...completedCount, lines: countLines, movements: countMovements };
    } else if (
      path === '/api/products'
      || path === '/api/product-categories'
      || path === '/api/stock-sections'
      || path === '/api/stock-batches'
    ) {
      body = [];
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await page.goto(`/counts/${countId}`);
  const report = page.locator(`#stock-take-print-${countId}`);
  await expect(report).toBeAttached();
  await page.emulateMedia({ media: 'print' });
  await page.getByRole('button', { name: 'Print / Save PDF' }).click();
  await expect(report).toHaveAttribute('data-print-target', 'true');
  return report;
}

test('printed completed count retains unit totals, variance, and every movement row', async ({ page }) => {
  const report = await openCompletedReport(page, movements);
  const reportText = await report.innerText();

  expect(reportText).not.toContain('Net variance: +1 units');
  const totals = report.getByRole('region', { name: 'Count totals by base unit' });
  await expect(totals.locator('tbody tr')).toHaveCount(2);
  await expect(totals.locator('tbody tr').nth(0).locator('td')).toHaveText(['kg', '10', '12', '+2']);
  await expect(totals.locator('tbody tr').nth(1).locator('td')).toHaveText(['bottle', '20', '19', '-1']);
  expect(reportText).toContain('5 kg');
  expect(reportText).toContain('9 bottle');
  expect(reportText).toContain('2 kg');
  expect(reportText).toContain('4 bottle');
  expect(reportText).toContain('+3 kg');
  expect(reportText).toContain('+5 bottle');
  expect(reportText).toContain('Delivery received');
  expect(reportText).toContain('Damaged stock');
  expect(reportText).toContain('Recorded by Maya');
  expect(reportText).toContain('Recorded by Noah');
  await expect(report.locator('table').nth(2).locator('tbody tr')).toHaveCount(4);
  await expect(report.locator('table').nth(2)).toContainText('+5 kg');
  await expect(report.locator('table').nth(2)).toContainText('-2 kg');
  await expect(report.locator('table').nth(2)).toContainText('+9 bottle');
  await expect(report.locator('table').nth(2)).toContainText('-4 bottle');

  const printVisibility = await report.evaluate((element) => ({
    display: getComputedStyle(element).display,
    visibility: getComputedStyle(element).visibility,
    padding: getComputedStyle(element).padding,
    fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
    tableLayout: getComputedStyle(element.querySelector('[data-print-table="count-lines"]')!).tableLayout,
    tableFontSize: Number.parseFloat(getComputedStyle(element.querySelector('[data-print-table="count-lines"]')!).fontSize),
  }));
  expect(printVisibility.display).toBe('block');
  expect(printVisibility.visibility).toBe('visible');
  expect(printVisibility.padding).toBe('0px');
  expect(printVisibility.fontSize).toBe(12);
  expect(printVisibility.tableLayout).toBe('fixed');
  expect(printVisibility.tableFontSize).toBeLessThan(printVisibility.fontSize);
});

test('printed completed count shows zero totals and an empty movement message', async ({ page }) => {
  const report = await openCompletedReport(page, []);
  const reportText = await report.innerText();

  expect(reportText).not.toContain('Net variance: +1 units');
  await expect(report.getByRole('region', { name: 'Count totals by base unit' }).locator('tbody tr')).toHaveCount(2);
  expect(reportText).toContain('TOTAL INCREASES');
  expect(reportText).toContain('0 kg');
  expect(reportText).toContain('0 bottle');
  expect(reportText).toContain('TOTAL DECREASES');
  expect(reportText).toContain('NET MOVEMENT');
  expect(reportText).toContain('No stock movements were recorded during this count.');
  await expect(report.locator('table')).toHaveCount(2);
});

test('long printed completed count paginates every count and movement row with repeated headers', async ({ page }) => {
  const longCountLines = Array.from({ length: 72 }, (_, index) => ({
    id: index + 1,
    productId: 1_000 + index,
    productName: `Count item ${String(index + 1).padStart(3, '0')}`,
    expectedQuantity: index + 10,
    countedQuantity: index + 11,
    unit: 'kg',
    sectionId: 1,
    sectionName: 'Dry store',
  }));
  const longMovements: TestMovement[] = Array.from({ length: 72 }, (_, index) => ({
    id: 2_000 + index,
    productId: 1_000 + index,
    productName: `Movement item ${String(index + 1).padStart(3, '0')}`,
    sectionId: 1,
    sectionName: 'Dry store',
    type: index % 2 === 0 ? 'delivery' : 'adjustment',
    quantityDelta: index % 2 === 0 ? 3 : -2,
    reason: index % 2 === 0 ? 'Delivery received' : 'Damaged stock',
    actor: `Staff ${String(index + 1).padStart(3, '0')}`,
    occurredAt: '2026-10-28T09:15:00.000Z',
  }));

  const report = await openCompletedReport(page, longMovements, longCountLines);
  const printTables = report.locator('[data-print-table]');
  await expect(printTables).toHaveCount(3);
  await expect(report.getByRole('region', { name: 'Count totals by base unit' }).locator('tbody tr'))
    .toHaveText(['kg3,2763,348+72']);

  const pdf = await page.pdf({ format: 'A4', printBackground: true });
  const directory = mkdtempSync(path.join(tmpdir(), 'stock-count-print-'));

  try {
    const pdfPath = path.join(directory, 'long-stock-count.pdf');
    writeFileSync(pdfPath, pdf);
    const info = execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
    const pageCount = Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
    expect(pageCount).toBeGreaterThan(2);

    const extractedText = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
    const pages = extractedText.split('\f').map((text) => text.trim()).filter(Boolean);
    const countHeaderPages = pages.filter((text) =>
      text.includes('Count item') && text.includes('Product') && text.includes('Expected') && text.includes('Variance'),
    );
    const movementHeaderPages = pages.filter((text) =>
      text.includes('Movement item') && text.includes('Movement details') && text.includes('Quantity change'),
    );
    expect(countHeaderPages.length).toBeGreaterThan(1);
    expect(movementHeaderPages.length).toBeGreaterThan(1);

    for (const line of longCountLines) {
      const label = line.productName;
      const quantityText = String(line.expectedQuantity);
      expect(pages.some((text) => text.includes(label) && text.includes(quantityText))).toBe(true);
    }
    for (const movement of longMovements) {
      const signedQuantity = movement.quantityDelta > 0 ? `+${movement.quantityDelta}` : String(movement.quantityDelta);
      expect(pages.some((text) => text.includes(movement.productName) && text.includes(signedQuantity))).toBe(true);
    }

    expect(extractedText).toContain('Count totals by base unit');
    expect(extractedText).toContain('3,276');
    expect(extractedText).toContain('3,348');
    expect(extractedText).toContain('+72');
    expect(extractedText).toContain('TOTAL INCREASES');
    expect(extractedText).toContain('108 kg');
    expect(extractedText).toContain('TOTAL DECREASES');
    expect(extractedText).toContain('72 kg');
    expect(extractedText).toContain('NET MOVEMENT');
    expect(extractedText).toContain('+36 kg');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
