// Matjar domain engine — pure, dependency-free. All money is integer minor units.

export type OrderStatus = 'new' | 'confirmed' | 'shipped' | 'delivered' | 'refused' | 'returned' | 'cancelled';
export const ORDER_STATUSES: OrderStatus[] = ['new', 'confirmed', 'shipped', 'delivered', 'refused', 'returned', 'cancelled'];
export const STATUS_AR: Record<OrderStatus, string> = {
  new: 'جديد', confirmed: 'مؤكد', shipped: 'تم الشحن', delivered: 'تم التسليم',
  refused: 'مرفوض عند الباب', returned: 'مرتجع', cancelled: 'ملغي',
};

// ---------- Arabic text ----------
const DIACRITICS = /[ً-ٰٟ]/g;
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/ـ/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
export function searchMatches(haystack: string, query: string): boolean {
  const q = normalizeArabic(query);
  if (!q) return true;
  const h = normalizeArabic(haystack);
  return q.split(' ').every((w) => h.includes(w));
}
export function slugify(input: string): string {
  const s = normalizeArabic(input)
    .replace(/[^a-z0-9؀-ۿ\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return s || 'matjar';
}
export function isValidSlug(s: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
}

// ---------- Phone (Palestinian / MENA mobiles, Arabic-Indic digits) ----------
export function toLatinDigits(input: string): string {
  return (input || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}
/** Normalize to international digits without '+', e.g. 0599123456 -> 970599123456. Returns '' if unusable. */
export function normalizePhone(input: string, defaultCountry = '970'): string {
  let d = toLatinDigits(input || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = defaultCountry + d.slice(1);
  else if (/^5\d{8}$/.test(d)) d = defaultCountry + d; // bare Palestinian mobile 5xxxxxxxx
  return d;
}
export function validatePhone(input: string): { ok: boolean; normalized: string; reason?: string } {
  const normalized = normalizePhone(input);
  if (!/^\d{10,15}$/.test(normalized)) return { ok: false, normalized, reason: 'رقم الهاتف غير صالح — أدخل رقم جوال صحيحًا' };
  // Palestinian mobiles: 970/972 + 5x + 7 digits
  if (/^97[02]/.test(normalized) && !/^97[02]5\d{8}$/.test(normalized))
    return { ok: false, normalized, reason: 'رقم الجوال الفلسطيني يجب أن يبدأ بـ 05 ويتكوّن من 10 أرقام' };
  return { ok: true, normalized };
}

// ---------- Money ----------
export function formatMoney(minor: number, currency = 'ILS'): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const frac = String(abs % 100).padStart(2, '0');
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${sign}${whole}.${frac} ${symbol}`;
}
export function marginPercent(priceMinor: number, costMinor: number): number {
  if (priceMinor <= 0) return 0;
  return Math.round(((priceMinor - costMinor) / priceMinor) * 1000) / 10;
}

// ---------- Cart pricing ----------
export interface CartLineInput { unitPriceMinor: number; variantDeltaMinor?: number; qty: number; unitCostMinor?: number }
export interface PricedLine extends CartLineInput { effectiveUnitMinor: number; lineTotalMinor: number; lineCostMinor: number }
export function priceCart(lines: CartLineInput[]): { lines: PricedLine[]; subtotalMinor: number; costTotalMinor: number; itemCount: number } {
  const priced = lines.map((l) => {
    const qty = Math.max(0, Math.floor(l.qty));
    const effectiveUnitMinor = Math.max(0, l.unitPriceMinor + (l.variantDeltaMinor ?? 0));
    return { ...l, qty, effectiveUnitMinor, lineTotalMinor: effectiveUnitMinor * qty, lineCostMinor: (l.unitCostMinor ?? 0) * qty };
  });
  return {
    lines: priced,
    subtotalMinor: priced.reduce((s, l) => s + l.lineTotalMinor, 0),
    costTotalMinor: priced.reduce((s, l) => s + l.lineCostMinor, 0),
    itemCount: priced.reduce((s, l) => s + l.qty, 0),
  };
}

// ---------- Coupons ----------
export interface Coupon {
  code: string; kind: 'percent' | 'fixed'; value: number; // percent 1..100 or fixed minor units
  minOrderMinor: number; expiresAt: string | null; usageLimit: number | null; usedCount: number; active: boolean;
}
export type CouponReason = 'ok' | 'inactive' | 'expired' | 'usage_limit' | 'min_order' | 'invalid';
export const COUPON_REASON_AR: Record<CouponReason, string> = {
  ok: 'تم تطبيق الكوبون', inactive: 'هذا الكوبون غير مفعّل', expired: 'انتهت صلاحية هذا الكوبون',
  usage_limit: 'استُنفدت مرات استخدام هذا الكوبون', min_order: 'قيمة الطلب أقل من الحد الأدنى لهذا الكوبون',
  invalid: 'الكوبون غير صالح',
};
export function validateCoupon(coupon: Coupon | null, subtotalMinor: number, now = new Date()):
  { ok: boolean; discountMinor: number; reason: CouponReason; messageAr: string } {
  const fail = (reason: CouponReason) => ({ ok: false, discountMinor: 0, reason, messageAr: COUPON_REASON_AR[reason] });
  if (!coupon) return fail('invalid');
  if (!coupon.active) return fail('inactive');
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now.getTime()) return fail('expired');
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) return fail('usage_limit');
  if (subtotalMinor < coupon.minOrderMinor) return fail('min_order');
  const discountMinor = coupon.kind === 'percent'
    ? Math.min(subtotalMinor, Math.floor((subtotalMinor * Math.min(100, Math.max(0, coupon.value))) / 100))
    : Math.min(subtotalMinor, Math.max(0, coupon.value));
  return { ok: true, discountMinor, reason: 'ok', messageAr: COUPON_REASON_AR.ok };
}

// ---------- Delivery zones ----------
export interface Zone { feeMinor: number; freeAboveMinor: number | null; active: boolean }
export function deliveryFee(zone: Zone | null, subtotalAfterDiscountMinor: number): number {
  if (!zone || !zone.active) return 0;
  if (zone.freeAboveMinor !== null && subtotalAfterDiscountMinor >= zone.freeAboveMinor) return 0;
  return Math.max(0, zone.feeMinor);
}
export function orderTotal(subtotalMinor: number, discountMinor: number, feeMinor: number): number {
  return Math.max(0, subtotalMinor - discountMinor) + Math.max(0, feeMinor);
}

// ---------- Stock ----------
export function availableStock(stock: number, reserved: number): number { return Math.max(0, stock - reserved); }
export function canReserve(stock: number, reserved: number, qty: number): boolean {
  return qty > 0 && availableStock(stock, reserved) >= qty;
}
export type StockEffect = 'reserve' | 'decrement' | 'release' | 'restock' | 'none';
/** Effect of a status transition on inventory. Placement itself is 'reserve'. */
export function stockEffect(from: OrderStatus, to: OrderStatus): StockEffect {
  if (from === 'new' && to === 'confirmed') return 'decrement'; // stock & reserved both drop
  if (from === 'new' && (to === 'cancelled' || to === 'refused')) return 'release'; // reserved drops
  if ((from === 'confirmed' || from === 'shipped') && (to === 'cancelled' || to === 'refused' || to === 'returned')) return 'restock';
  if (from === 'delivered' && to === 'returned') return 'restock';
  return 'none';
}
export function applyStock(stock: number, reserved: number, qty: number, effect: StockEffect): { stock: number; reserved: number } {
  switch (effect) {
    case 'reserve': return { stock, reserved: reserved + qty };
    case 'decrement': return { stock: Math.max(0, stock - qty), reserved: Math.max(0, reserved - qty) };
    case 'release': return { stock, reserved: Math.max(0, reserved - qty) };
    case 'restock': return { stock: stock + qty, reserved };
    default: return { stock, reserved };
  }
}

// ---------- Order state machine ----------
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'refused', 'cancelled'],
  confirmed: ['shipped', 'refused', 'cancelled'],
  shipped: ['delivered', 'refused', 'returned'],
  delivered: ['returned'],
  refused: [], returned: [], cancelled: [],
};
export function nextStatuses(from: OrderStatus): OrderStatus[] { return [...TRANSITIONS[from]]; }
export function canTransition(from: OrderStatus, to: OrderStatus): boolean { return TRANSITIONS[from].includes(to); }
export const isTerminal = (s: OrderStatus) => TRANSITIONS[s].length === 0;

// ---------- Tracking code ----------
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no ambiguous 0/O/1/I/L
export function trackingCode(random: () => number = Math.random): string {
  let out = 'MJ-';
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return out;
}
export function isTrackingCode(s: string): boolean { return /^MJ-[A-Z2-9]{6}$/.test((s || '').trim().toUpperCase()); }

// ---------- Analytics ----------
export interface OrderLike {
  status: OrderStatus; totalMinor: number; subtotalMinor: number; costTotalMinor: number;
  codCollectedMinor: number; createdAt: string;
}
export function analytics(orders: OrderLike[], checkoutStarts: number) {
  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const o of orders) byStatus[o.status]++;
  const placed = orders.length;
  const delivered = orders.filter((o) => o.status === 'delivered');
  const refusedOrReturned = byStatus.refused + byStatus.returned;
  const decided = delivered.length + refusedOrReturned;
  const revenueCollectedMinor = orders.reduce((s, o) => s + o.codCollectedMinor, 0);
  const expectedCodMinor = orders
    .filter((o) => ['confirmed', 'shipped', 'delivered'].includes(o.status))
    .reduce((s, o) => s + o.totalMinor, 0);
  const grossProfitMinor = delivered.reduce((s, o) => s + (o.subtotalMinor - o.costTotalMinor), 0);
  const deliveredSubtotal = delivered.reduce((s, o) => s + o.subtotalMinor, 0);
  return {
    ordersPlaced: placed, byStatus,
    refusalRate: decided ? Math.round((refusedOrReturned / decided) * 1000) / 10 : 0,
    conversionRate: checkoutStarts > 0 ? Math.round((placed / checkoutStarts) * 1000) / 10 : 0,
    aovMinor: placed ? Math.round(orders.reduce((s, o) => s + o.totalMinor, 0) / placed) : 0,
    revenueCollectedMinor, expectedCodMinor,
    codDiscrepancyMinor: expectedCodMinor - revenueCollectedMinor,
    grossProfitMinor,
    profitMarginPercent: deliveredSubtotal ? Math.round((grossProfitMinor / deliveredSubtotal) * 1000) / 10 : 0,
  };
}
export function topProducts(items: { name: string; qty: number; lineTotalMinor: number }[], limit = 5) {
  const map = new Map<string, { name: string; qty: number; revenueMinor: number }>();
  for (const i of items) {
    const cur = map.get(i.name) ?? { name: i.name, qty: 0, revenueMinor: 0 };
    cur.qty += i.qty; cur.revenueMinor += i.lineTotalMinor; map.set(i.name, cur);
  }
  return [...map.values()].sort((a, b) => b.qty - a.qty || b.revenueMinor - a.revenueMinor).slice(0, limit);
}
/** COD cash expected vs collected, grouped by day (YYYY-MM-DD). */
export function codReconciliation(orders: OrderLike[]) {
  const days = new Map<string, { day: string; expectedMinor: number; collectedMinor: number; discrepancyMinor: number; orders: number }>();
  for (const o of orders) {
    if (!['confirmed', 'shipped', 'delivered'].includes(o.status)) continue;
    const day = o.createdAt.slice(0, 10);
    const cur = days.get(day) ?? { day, expectedMinor: 0, collectedMinor: 0, discrepancyMinor: 0, orders: 0 };
    cur.expectedMinor += o.totalMinor; cur.collectedMinor += o.codCollectedMinor; cur.orders++;
    cur.discrepancyMinor = cur.expectedMinor - cur.collectedMinor;
    days.set(day, cur);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

// ---------- Abandoned checkout ----------
export interface CheckoutLike { status: string; createdAt: string; updatedAt: string; totalMinor: number; phone: string }
export const ABANDON_AFTER_MINUTES = 30;
export function isAbandoned(c: CheckoutLike, now = new Date(), afterMinutes = ABANDON_AFTER_MINUTES): boolean {
  if (c.status === 'completed' || c.status === 'recovered') return false;
  return now.getTime() - new Date(c.updatedAt || c.createdAt).getTime() >= afterMinutes * 60_000;
}
export function recoveryOrder<T extends CheckoutLike>(list: T[], now = new Date()): T[] {
  // Reachable (has phone) first, then highest cart value, then most recent.
  return [...list].sort((a, b) =>
    Number(!!b.phone) - Number(!!a.phone) || b.totalMinor - a.totalMinor ||
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  void now;
}

// ---------- WhatsApp templates (copy-only; Matjar never sends messages) ----------
export function whatsappTemplate(status: OrderStatus | 'abandoned' | 'recovery', d: {
  storeName: string; customerName?: string; trackingCode?: string; totalMinor?: number; currency?: string; shopUrl?: string;
}): string {
  const name = d.customerName ? ` ${d.customerName}` : '';
  const total = d.totalMinor !== undefined ? formatMoney(d.totalMinor, d.currency ?? 'ILS') : '';
  const code = d.trackingCode ?? '';
  switch (status) {
    case 'new': return `مرحبًا${name} 👋 وصلنا طلبك في ${d.storeName} برقم تتبع ${code}، والمبلغ عند الاستلام ${total}. سنؤكد الطلب قريبًا.`;
    case 'confirmed': return `مرحبًا${name} ✅ تم تأكيد طلبك ${code} من ${d.storeName}. المبلغ عند الاستلام: ${total}.`;
    case 'shipped': return `مرحبًا${name} 🚚 طلبك ${code} من ${d.storeName} في الطريق إليك. جهّز مبلغ ${total} عند الاستلام.`;
    case 'delivered': return `شكرًا${name} 🌿 تم تسليم طلبك ${code} من ${d.storeName}. نتمنى أن يعجبك! شاركنا رأيك.`;
    case 'refused': return `مرحبًا${name}، لاحظنا رفض استلام الطلب ${code}. هل حدثت مشكلة؟ يسعدنا المساعدة في إعادة الطلب.`;
    case 'returned': return `مرحبًا${name}، تم استلام مرتجع طلبك ${code} في ${d.storeName}. سنتواصل معك بخصوص الاستبدال أو الاسترداد.`;
    case 'cancelled': return `مرحبًا${name}، تم إلغاء طلبك ${code} في ${d.storeName}. يمكنك الطلب مجددًا في أي وقت.`;
    default: return `مرحبًا${name} 🛒 لاحظنا أنك لم تُكمل طلبك في ${d.storeName}. سلّتك بانتظارك${d.shopUrl ? `: ${d.shopUrl}` : ''} — الدفع عند الاستلام.`;
  }
}

// ---------- CSV (UTF-8 BOM so Excel renders Arabic) ----------
export function csvEscape(value: unknown): string {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers: string[], rows: unknown[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}
export const CSV_BOM_BYTES = [0xef, 0xbb, 0xbf];
