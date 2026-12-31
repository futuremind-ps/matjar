import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analytics, applyStock, availableStock, canReserve, canTransition, codReconciliation, csvEscape,
  deliveryFee, formatMoney, isAbandoned, isTrackingCode, isValidSlug, marginPercent, nextStatuses,
  normalizeArabic, normalizePhone, orderTotal, priceCart, recoveryOrder, searchMatches, slugify,
  stockEffect, toCsv, topProducts, trackingCode, validateCoupon, validatePhone, whatsappTemplate,
  type Coupon,
} from '../src/domain.js';

test('normalizeArabic strips diacritics and unifies letters', () => {
  assert.equal(normalizeArabic('مَتْجَرُ اليَاسَمِين'), 'متجر الياسمين');
  assert.equal(normalizeArabic('إلكترونيات'), 'الكترونيات');
  assert.equal(normalizeArabic('حقيبة'), 'حقيبه');
});
test('searchMatches is Arabic-normalization aware', () => {
  assert.ok(searchMatches('زيت أرغان للشعر', 'ارغان'));
  assert.ok(searchMatches('حقيبة يد جلدية', 'حقيبه جلديه'));
  assert.ok(!searchMatches('سماعات لاسلكية', 'حذاء'));
  assert.ok(searchMatches('أي شيء', ''));
});
test('slugify and isValidSlug', () => {
  assert.equal(slugify('Yasmin Shop!'), 'yasmin-shop');
  assert.ok(isValidSlug('matjar-demo'));
  assert.ok(!isValidSlug('Matjar'));
  assert.ok(!isValidSlug('-bad'));
  assert.ok(!isValidSlug('a'));
});
test('normalizePhone handles Palestinian formats and Arabic-Indic digits', () => {
  assert.equal(normalizePhone('0599 123 456'), '970599123456');
  assert.equal(normalizePhone('+970-599-123-456'), '970599123456');
  assert.equal(normalizePhone('00972599123456'), '972599123456');
  assert.equal(normalizePhone('٠٥٩٩١٢٣٤٥٦'), '970599123456');
  assert.equal(normalizePhone('599123456'), '970599123456');
});
test('validatePhone rejects bad numbers with Arabic reason', () => {
  assert.ok(validatePhone('0599123456').ok);
  assert.ok(!validatePhone('123').ok);
  assert.ok(!validatePhone('021234567').ok); // landline-style, not a mobile
  assert.match(validatePhone('123').reason!, /الهاتف/);
});
test('formatMoney uses minor units and currency symbols', () => {
  assert.equal(formatMoney(12345, 'ILS'), '123.45 ₪');
  assert.equal(formatMoney(100000, 'JOD'), '1,000.00 د.أ');
  assert.equal(formatMoney(-500, 'ILS'), '-5.00 ₪');
  assert.equal(formatMoney(0), '0.00 ₪');
});
test('marginPercent', () => {
  assert.equal(marginPercent(10000, 6000), 40);
  assert.equal(marginPercent(0, 0), 0);
});
test('priceCart applies variant deltas and line totals', () => {
  const r = priceCart([
    { unitPriceMinor: 6500, variantDeltaMinor: 4000, qty: 2, unitCostMinor: 3200 },
    { unitPriceMinor: 4500, qty: 1, unitCostMinor: 2100 },
  ]);
  assert.equal(r.lines[0].effectiveUnitMinor, 10500);
  assert.equal(r.subtotalMinor, 25500);
  assert.equal(r.costTotalMinor, 8500);
  assert.equal(r.itemCount, 3);
});
test('priceCart never goes negative on deep variant discount', () => {
  const r = priceCart([{ unitPriceMinor: 1000, variantDeltaMinor: -5000, qty: 1 }]);
  assert.equal(r.subtotalMinor, 0);
});

const coupon = (over: Partial<Coupon> = {}): Coupon => ({
  code: 'X', kind: 'percent', value: 10, minOrderMinor: 0, expiresAt: null,
  usageLimit: null, usedCount: 0, active: true, ...over,
});
test('coupon percent discount floors and caps at subtotal', () => {
  assert.equal(validateCoupon(coupon(), 9999).discountMinor, 999);
  assert.equal(validateCoupon(coupon({ value: 100 }), 5000).discountMinor, 5000);
});
test('coupon fixed discount caps at subtotal', () => {
  assert.equal(validateCoupon(coupon({ kind: 'fixed', value: 2000 }), 1500).discountMinor, 1500);
});
test('coupon validation reasons', () => {
  assert.equal(validateCoupon(null, 1000).reason, 'invalid');
  assert.equal(validateCoupon(coupon({ active: false }), 1000).reason, 'inactive');
  assert.equal(validateCoupon(coupon({ expiresAt: '2020-01-01' }), 1000).reason, 'expired');
  assert.equal(validateCoupon(coupon({ usageLimit: 5, usedCount: 5 }), 1000).reason, 'usage_limit');
  assert.equal(validateCoupon(coupon({ minOrderMinor: 5000 }), 4999).reason, 'min_order');
  assert.match(validateCoupon(null, 0).messageAr, /الكوبون/);
});
test('deliveryFee with free-shipping threshold', () => {
  const zone = { feeMinor: 2000, freeAboveMinor: 20000, active: true };
  assert.equal(deliveryFee(zone, 19999), 2000);
  assert.equal(deliveryFee(zone, 20000), 0);
  assert.equal(deliveryFee({ ...zone, active: false }, 0), 0);
  assert.equal(deliveryFee(null, 0), 0);
  assert.equal(orderTotal(10000, 1000, 2000), 11000);
});
test('stock availability and reservation guard', () => {
  assert.equal(availableStock(10, 3), 7);
  assert.ok(canReserve(10, 3, 7));
  assert.ok(!canReserve(10, 3, 8));
  assert.ok(!canReserve(10, 3, 0));
});
test('applyStock models reserve/decrement/release/restock', () => {
  assert.deepEqual(applyStock(10, 0, 2, 'reserve'), { stock: 10, reserved: 2 });
  assert.deepEqual(applyStock(10, 2, 2, 'decrement'), { stock: 8, reserved: 0 });
  assert.deepEqual(applyStock(10, 2, 2, 'release'), { stock: 10, reserved: 0 });
  assert.deepEqual(applyStock(8, 0, 2, 'restock'), { stock: 10, reserved: 0 });
  assert.deepEqual(applyStock(8, 1, 2, 'none'), { stock: 8, reserved: 1 });
});
test('stockEffect follows the order lifecycle', () => {
  assert.equal(stockEffect('new', 'confirmed'), 'decrement');
  assert.equal(stockEffect('new', 'cancelled'), 'release');
  assert.equal(stockEffect('new', 'refused'), 'release');
  assert.equal(stockEffect('confirmed', 'refused'), 'restock');
  assert.equal(stockEffect('shipped', 'returned'), 'restock');
  assert.equal(stockEffect('delivered', 'returned'), 'restock');
  assert.equal(stockEffect('confirmed', 'shipped'), 'none');
  assert.equal(stockEffect('shipped', 'delivered'), 'none');
});
test('order state machine allows the COD pipeline', () => {
  assert.ok(canTransition('new', 'confirmed'));
  assert.ok(canTransition('confirmed', 'shipped'));
  assert.ok(canTransition('shipped', 'delivered'));
  assert.ok(canTransition('shipped', 'refused'));
  assert.ok(canTransition('delivered', 'returned'));
  assert.deepEqual(nextStatuses('new'), ['confirmed', 'refused', 'cancelled']);
});
test('order state machine rejects invalid transitions', () => {
  assert.ok(!canTransition('new', 'delivered'));
  assert.ok(!canTransition('new', 'shipped'));
  assert.ok(!canTransition('delivered', 'confirmed'));
  assert.ok(!canTransition('refused', 'confirmed'));
  assert.ok(!canTransition('cancelled', 'new'));
  assert.ok(!canTransition('returned', 'shipped'));
});
test('tracking codes are unambiguous and validated', () => {
  const code = trackingCode(() => 0);
  assert.match(code, /^MJ-/);
  assert.ok(isTrackingCode(code));
  assert.ok(isTrackingCode('MJ-ABC234'));
  assert.ok(!isTrackingCode('MJ-ABC01O'));
  assert.ok(!isTrackingCode('XX-ABC234'));
});
const order = (status: string, total: number, collected: number, day = '2026-12-01') => ({
  status: status as never, totalMinor: total, subtotalMinor: total, costTotalMinor: total / 2,
  codCollectedMinor: collected, createdAt: `${day} 10:00:00`,
});
test('analytics: refusal rate, conversion, AOV, COD discrepancy, margin', () => {
  const a = analytics([
    order('delivered', 10000, 10000), order('delivered', 20000, 20000),
    order('refused', 5000, 0), order('returned', 5000, 0),
    order('shipped', 8000, 0), order('new', 4000, 0),
  ], 12);
  assert.equal(a.ordersPlaced, 6);
  assert.equal(a.refusalRate, 50); // 2 of 4 decided
  assert.equal(a.conversionRate, 50); // 6 orders / 12 checkout starts
  assert.equal(a.aovMinor, Math.round(52000 / 6));
  assert.equal(a.revenueCollectedMinor, 30000);
  assert.equal(a.expectedCodMinor, 38000); // delivered + shipped
  assert.equal(a.codDiscrepancyMinor, 8000);
  assert.equal(a.profitMarginPercent, 50);
});
test('analytics handles empty input', () => {
  const a = analytics([], 0);
  assert.equal(a.refusalRate, 0);
  assert.equal(a.aovMinor, 0);
  assert.equal(a.conversionRate, 0);
});
test('codReconciliation groups expected vs collected by day', () => {
  const rows = codReconciliation([
    order('delivered', 10000, 10000, '2026-12-01'),
    order('shipped', 5000, 0, '2026-12-01'),
    order('delivered', 7000, 7000, '2026-12-02'),
    order('new', 9999, 0, '2026-12-02'), // not yet expected cash
    order('refused', 9999, 0, '2026-12-02'),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].day, '2026-12-01');
  assert.equal(rows[1].expectedMinor, 15000);
  assert.equal(rows[1].discrepancyMinor, 5000);
  assert.equal(rows[0].discrepancyMinor, 0);
});
test('topProducts aggregates by name', () => {
  const top = topProducts([
    { name: 'أ', qty: 2, lineTotalMinor: 100 }, { name: 'ب', qty: 5, lineTotalMinor: 50 },
    { name: 'أ', qty: 3, lineTotalMinor: 150 },
  ]);
  assert.equal(top[0].name, 'أ');
  assert.equal(top[0].qty, 5);
  assert.equal(top[0].revenueMinor, 250);
});
test('abandoned checkout detection by age and status', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const base = { status: 'started', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', totalMinor: 100, phone: '1' };
  assert.ok(isAbandoned(base, now));
  assert.ok(!isAbandoned({ ...base, updatedAt: '2026-12-01T11:45:00Z' }, now));
  assert.ok(!isAbandoned({ ...base, status: 'completed' }, now));
  assert.ok(!isAbandoned({ ...base, status: 'recovered' }, now));
});
test('recoveryOrder puts reachable, high-value carts first', () => {
  const mk = (phone: string, total: number, updated: string) => ({
    status: 'started', createdAt: updated, updatedAt: updated, totalMinor: total, phone,
  });
  const ordered = recoveryOrder([
    mk('', 99999, '2026-12-01T10:00:00Z'),
    mk('970599', 5000, '2026-12-01T09:00:00Z'),
    mk('970588', 9000, '2026-12-01T08:00:00Z'),
  ]);
  assert.equal(ordered[0].totalMinor, 9000);
  assert.equal(ordered[2].phone, '');
});
test('whatsapp templates are Arabic copy with code and total', () => {
  const t = whatsappTemplate('shipped', { storeName: 'متجر الياسمين', customerName: 'سارة', trackingCode: 'MJ-ABC234', totalMinor: 12000 });
  assert.match(t, /MJ-ABC234/);
  assert.match(t, /120\.00/);
  assert.match(whatsappTemplate('recovery', { storeName: 'متجر', shopUrl: '/shop/x' }), /لم تُكمل/);
});
test('CSV has UTF-8 BOM and escapes quotes/commas', () => {
  const csv = toCsv(['الاسم', 'ملاحظة'], [['سارة', 'قالت "مرحبًا", ثم ذهبت']]);
  const bytes = Buffer.from(csv, 'utf8');
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(csv, /"قالت ""مرحبًا"", ثم ذهبت"/);
  assert.equal(csvEscape('plain'), 'plain');
});
