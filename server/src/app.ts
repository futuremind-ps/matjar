import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import {
  analytics, applyStock, availableStock, canReserve, canTransition, codReconciliation, deliveryFee,
  isAbandoned, isTrackingCode, isValidSlug, marginPercent, nextStatuses, normalizeArabic, normalizePhone,
  orderTotal, priceCart, recoveryOrder, searchMatches, slugify, stockEffect, toCsv, topProducts,
  trackingCode, validateCoupon, validatePhone, whatsappTemplate,
  type Coupon, type OrderStatus,
} from './domain.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
interface AuthedRequest extends Request { auth?: TokenPayload }

// ---- Notification channel abstraction -------------------------------------
// Default channel is log-only: messages are recorded, never sent. WhatsApp in
// Matjar is template-copy only (the merchant pastes text into WhatsApp
// themselves). A real WhatsApp Business / SMS provider can implement this
// interface later; nothing here claims delivery.
export interface NotificationChannel {
  name: string;
  send(db: Db, storeId: number, recipient: string, template: string, body: string): void;
}
export const logChannel: NotificationChannel = {
  name: 'log',
  send(db, storeId, recipient, template, body) {
    db.prepare('INSERT INTO notifications(store_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)')
      .run(storeId, 'log', recipient, template, body, 'logged');
  },
};

export function createApp(db: Db, channel: NotificationChannel = logChannel) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const all = (sql: string, ...p: unknown[]) => db.prepare(sql).all(...(p as never[])) as Row[];
  const one = (sql: string, ...p: unknown[]) => db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const audit = (storeId: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log(store_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)', storeId, userId, action, entity, entityId, detail);
  const notify = (storeId: number, recipient: string, template: string, body: string) => channel.send(db, storeId, recipient, template, body);
  const err = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
  const int = (v: unknown, fallback = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : fallback; };
  const str = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);

  // Simple in-memory rate limit for public endpoints.
  const hits = new Map<string, { count: number; reset: number }>();
  const rateLimit = (limit: number) => (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path.split('/').slice(0, 4).join('/')}`;
    const now = Date.now();
    const cur = hits.get(key);
    if (!cur || cur.reset < now) hits.set(key, { count: 1, reset: now + 60_000 });
    else if (++cur.count > limit) return err(res, 429, 'طلبات كثيرة — حاول بعد قليل');
    next();
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const payload = header.startsWith('Bearer ') ? verifyToken(header.slice(7)) : null;
    if (!payload) return err(res, 401, 'يجب تسجيل الدخول');
    req.auth = payload;
    next();
  };
  const sid = (req: AuthedRequest) => req.auth!.storeId;
  const uid = (req: AuthedRequest) => req.auth!.sub;

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'matjar', version: '0.1.0' }));

  // ---- Auth ----
  app.post('/api/auth/register', rateLimit(30), (req, res) => {
    const storeName = str(req.body?.storeName, 120);
    const name = str(req.body?.name, 120);
    const email = str(req.body?.email, 200).toLowerCase();
    const password = String(req.body?.password ?? '');
    let slug = str(req.body?.slug, 60).toLowerCase();
    if (!storeName || !name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 400, 'أدخل اسم المتجر والاسم والبريد الإلكتروني');
    if (password.length < 8) return err(res, 400, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل');
    if (slug && !isValidSlug(slug)) return err(res, 400, 'رابط المتجر يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات');
    if (!slug) {
      const base = slugify(storeName);
      slug = isValidSlug(base) ? base : `matjar-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    if (one('SELECT id FROM users WHERE email = ?', email)) return err(res, 409, 'هذا البريد مسجّل مسبقًا');
    let candidate = slug; let n = 2;
    while (one('SELECT id FROM stores WHERE slug = ?', candidate)) candidate = `${slug}-${n++}`;
    slug = candidate;
    db.exec('BEGIN');
    try {
      const storeId = Number(run('INSERT INTO stores(name, slug) VALUES (?,?)', storeName, slug).lastInsertRowid);
      const userId = Number(run('INSERT INTO users(store_id, name, email, password_hash) VALUES (?,?,?,?)',
        storeId, name, email, hashPassword(password)).lastInsertRowid);
      run("INSERT INTO zones(store_id, name, fee_minor, free_above_minor, eta) VALUES (?,?,2000,20000,'١-٣ أيام')", storeId, 'التوصيل الافتراضي');
      audit(storeId, userId, 'store.register', 'store', storeId, slug);
      db.exec('COMMIT');
      const token = signToken({ sub: userId, storeId, email, role: 'owner' });
      res.status(201).json({ token, user: { id: userId, name, email }, store: { id: storeId, name: storeName, slug } });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });

  app.post('/api/auth/login', rateLimit(60), (req, res) => {
    const email = str(req.body?.email, 200).toLowerCase();
    const password = String(req.body?.password ?? '');
    const user = one('SELECT * FROM users WHERE email = ?', email);
    if (!user || !verifyPassword(password, user.password_hash)) return err(res, 401, 'البريد أو كلمة المرور غير صحيحة');
    const store = one('SELECT id, name, slug FROM stores WHERE id = ?', user.store_id)!;
    const token = signToken({ sub: user.id, storeId: user.store_id, email, role: user.role });
    res.json({ token, user: { id: user.id, name: user.name, email }, store });
  });

  app.post('/api/auth/logout', requireAuth, (_req, res) => res.json({ ok: true })); // stateless token; client discards it
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id = ? AND store_id = ?', uid(req), sid(req));
    const store = one('SELECT * FROM stores WHERE id = ?', sid(req));
    if (!user || !store) return err(res, 404, 'غير موجود');
    res.json({ user, store });
  });

  // ---- Store settings ----
  app.get('/api/store', requireAuth, (req: AuthedRequest, res) => {
    res.json({ store: one('SELECT * FROM stores WHERE id = ?', sid(req)) });
  });
  app.put('/api/store', requireAuth, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const name = str(b.name, 120);
    if (!name) return err(res, 400, 'اسم المتجر مطلوب');
    const color = str(b.brandColor, 20);
    if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) return err(res, 400, 'لون غير صالح');
    const whatsappRaw = str(b.whatsapp, 30);
    const whatsapp = whatsappRaw ? normalizePhone(whatsappRaw) : '';
    if (whatsappRaw && !validatePhone(whatsappRaw).ok) return err(res, 400, 'رقم واتساب غير صالح');
    run(`UPDATE stores SET name=?, city=?, currency=?, brand_color=?, whatsapp=?, cod_enabled=?, cod_note=? WHERE id=?`,
      name, str(b.city, 80), str(b.currency, 10) || 'ILS', color || '#7c3aed', whatsapp,
      b.codEnabled === false ? 0 : 1, str(b.codNote, 200), sid(req));
    audit(sid(req), uid(req), 'store.update', 'store', sid(req));
    res.json({ store: one('SELECT * FROM stores WHERE id = ?', sid(req)) });
  });
  app.get('/api/store/qr', requireAuth, async (req: AuthedRequest, res) => {
    const store = one('SELECT slug FROM stores WHERE id = ?', sid(req))!;
    const url = `${req.protocol}://${req.get('host')}/shop/${store.slug}`;
    res.json({ url, qr: await QRCode.toDataURL(url, { width: 320, margin: 1 }) });
  });

  // ---- Categories ----
  app.get('/api/categories', requireAuth, (req: AuthedRequest, res) =>
    res.json({ categories: all('SELECT * FROM categories WHERE store_id = ? ORDER BY sort, id', sid(req)) }));
  app.post('/api/categories', requireAuth, (req: AuthedRequest, res) => {
    const name = str(req.body?.name, 80);
    if (!name) return err(res, 400, 'اسم التصنيف مطلوب');
    const id = Number(run('INSERT INTO categories(store_id, name, emoji, sort) VALUES (?,?,?,?)',
      sid(req), name, str(req.body?.emoji, 8) || '🛍️', int(req.body?.sort)).lastInsertRowid);
    audit(sid(req), uid(req), 'category.create', 'category', id, name);
    res.status(201).json({ category: one('SELECT * FROM categories WHERE id=? AND store_id=?', id, sid(req)) });
  });
  app.put('/api/categories/:id', requireAuth, (req: AuthedRequest, res) => {
    const name = str(req.body?.name, 80);
    if (!name) return err(res, 400, 'اسم التصنيف مطلوب');
    const r = run('UPDATE categories SET name=?, emoji=?, sort=? WHERE id=? AND store_id=?',
      name, str(req.body?.emoji, 8) || '🛍️', int(req.body?.sort), int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'التصنيف غير موجود');
    res.json({ category: one('SELECT * FROM categories WHERE id=? AND store_id=?', int(req.params.id), sid(req)) });
  });
  app.delete('/api/categories/:id', requireAuth, (req: AuthedRequest, res) => {
    run('UPDATE products SET category_id=NULL WHERE category_id=? AND store_id=?', int(req.params.id), sid(req));
    const r = run('DELETE FROM categories WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'التصنيف غير موجود');
    audit(sid(req), uid(req), 'category.delete', 'category', int(req.params.id));
    res.json({ ok: true });
  });

  // ---- Products + variants ----
  const productWithVariants = (storeId: number, p: Row) => ({
    ...p,
    available: availableStock(p.stock, p.reserved),
    marginPercent: marginPercent(p.price_minor, p.cost_minor),
    variants: all('SELECT * FROM variants WHERE store_id=? AND product_id=? ORDER BY id', storeId, p.id)
      .map((v) => ({ ...v, available: availableStock(v.stock, v.reserved) })),
  });
  app.get('/api/products', requireAuth, (req: AuthedRequest, res) => {
    const q = str(req.query.q, 100);
    let rows = all('SELECT * FROM products WHERE store_id=? ORDER BY id DESC', sid(req));
    if (q) rows = rows.filter((p) => searchMatches(`${p.name} ${p.description}`, q));
    res.json({ products: rows.map((p) => productWithVariants(sid(req), p)) });
  });
  const saveVariants = (storeId: number, productId: number, variants: unknown) => {
    if (!Array.isArray(variants)) return;
    const keep: number[] = [];
    for (const v of variants.slice(0, 30)) {
      const name = str((v as Row)?.name, 80);
      if (!name) continue;
      const id = int((v as Row)?.id);
      const existing = id ? one('SELECT * FROM variants WHERE id=? AND store_id=? AND product_id=?', id, storeId, productId) : undefined;
      if (existing) {
        run('UPDATE variants SET name=?, price_delta_minor=?, stock=?, sku=? WHERE id=? AND store_id=?',
          name, int((v as Row).priceDeltaMinor), Math.max(0, int((v as Row).stock)), str((v as Row).sku, 40), id, storeId);
        keep.push(id);
      } else {
        keep.push(Number(run('INSERT INTO variants(store_id, product_id, name, price_delta_minor, stock, sku) VALUES (?,?,?,?,?,?)',
          storeId, productId, name, int((v as Row).priceDeltaMinor), Math.max(0, int((v as Row).stock)), str((v as Row).sku, 40)).lastInsertRowid));
      }
    }
    const current = all('SELECT id FROM variants WHERE store_id=? AND product_id=?', storeId, productId);
    for (const c of current) if (!keep.includes(c.id)) {
      run('UPDATE order_items SET variant_id=NULL WHERE variant_id=? AND store_id=?', c.id, storeId);
      run('DELETE FROM variants WHERE id=? AND store_id=?', c.id, storeId);
    }
  };
  const productFields = (b: Row) => ({
    categoryId: b.categoryId ? int(b.categoryId) : null, name: str(b.name, 160),
    description: str(b.description, 2000), emoji: str(b.emoji, 8) || '🛍️',
    gradient: str(b.gradient, 30) || 'violet',
    priceMinor: Math.max(0, int(b.priceMinor)), costMinor: Math.max(0, int(b.costMinor)),
    stock: Math.max(0, int(b.stock)), active: b.active === false ? 0 : 1,
  });
  app.post('/api/products', requireAuth, (req: AuthedRequest, res) => {
    const f = productFields(req.body ?? {});
    if (!f.name) return err(res, 400, 'اسم المنتج مطلوب');
    if (f.categoryId && !one('SELECT id FROM categories WHERE id=? AND store_id=?', f.categoryId, sid(req)))
      return err(res, 400, 'التصنيف غير موجود');
    const id = Number(run(`INSERT INTO products(store_id, category_id, name, description, emoji, gradient, price_minor, cost_minor, stock, active, search_key)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, sid(req), f.categoryId, f.name, f.description, f.emoji, f.gradient,
      f.priceMinor, f.costMinor, f.stock, f.active, normalizeArabic(`${f.name} ${f.description}`)).lastInsertRowid);
    saveVariants(sid(req), id, req.body?.variants);
    audit(sid(req), uid(req), 'product.create', 'product', id, f.name);
    res.status(201).json({ product: productWithVariants(sid(req), one('SELECT * FROM products WHERE id=? AND store_id=?', id, sid(req))!) });
  });
  app.put('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
    const f = productFields(req.body ?? {});
    if (!f.name) return err(res, 400, 'اسم المنتج مطلوب');
    const r = run(`UPDATE products SET category_id=?, name=?, description=?, emoji=?, gradient=?, price_minor=?, cost_minor=?, stock=?, active=?, search_key=?
      WHERE id=? AND store_id=?`, f.categoryId, f.name, f.description, f.emoji, f.gradient, f.priceMinor, f.costMinor,
      f.stock, f.active, normalizeArabic(`${f.name} ${f.description}`), int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'المنتج غير موجود');
    saveVariants(sid(req), int(req.params.id), req.body?.variants);
    audit(sid(req), uid(req), 'product.update', 'product', int(req.params.id), f.name);
    res.json({ product: productWithVariants(sid(req), one('SELECT * FROM products WHERE id=? AND store_id=?', int(req.params.id), sid(req))!) });
  });
  app.delete('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
    run('UPDATE order_items SET product_id=NULL WHERE product_id=? AND store_id=?', int(req.params.id), sid(req));
    run('DELETE FROM variants WHERE product_id=? AND store_id=?', int(req.params.id), sid(req));
    const r = run('DELETE FROM products WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'المنتج غير موجود');
    audit(sid(req), uid(req), 'product.delete', 'product', int(req.params.id));
    res.json({ ok: true });
  });

  // ---- Coupons ----
  const couponRow = (c: Row): Coupon => ({
    code: c.code, kind: c.kind, value: c.value, minOrderMinor: c.min_order_minor,
    expiresAt: c.expires_at, usageLimit: c.usage_limit, usedCount: c.used_count, active: !!c.active,
  });
  app.get('/api/coupons', requireAuth, (req: AuthedRequest, res) =>
    res.json({ coupons: all('SELECT * FROM coupons WHERE store_id=? ORDER BY id DESC', sid(req)) }));
  const couponFields = (b: Row) => ({
    code: str(b.code, 40).toUpperCase(), kind: b.kind === 'fixed' ? 'fixed' : 'percent',
    value: Math.max(0, int(b.value)), minOrderMinor: Math.max(0, int(b.minOrderMinor)),
    expiresAt: b.expiresAt ? str(b.expiresAt, 40) : null,
    usageLimit: b.usageLimit === null || b.usageLimit === undefined || b.usageLimit === '' ? null : Math.max(0, int(b.usageLimit)),
    active: b.active === false ? 0 : 1,
  });
  app.post('/api/coupons', requireAuth, (req: AuthedRequest, res) => {
    const f = couponFields(req.body ?? {});
    if (!f.code || f.value <= 0) return err(res, 400, 'رمز الكوبون وقيمته مطلوبان');
    if (f.kind === 'percent' && f.value > 100) return err(res, 400, 'نسبة الخصم لا تتجاوز 100%');
    if (one('SELECT id FROM coupons WHERE store_id=? AND code=?', sid(req), f.code)) return err(res, 409, 'هذا الرمز مستخدم مسبقًا');
    const id = Number(run(`INSERT INTO coupons(store_id, code, kind, value, min_order_minor, expires_at, usage_limit, active)
      VALUES (?,?,?,?,?,?,?,?)`, sid(req), f.code, f.kind, f.value, f.minOrderMinor, f.expiresAt, f.usageLimit, f.active).lastInsertRowid);
    audit(sid(req), uid(req), 'coupon.create', 'coupon', id, f.code);
    res.status(201).json({ coupon: one('SELECT * FROM coupons WHERE id=? AND store_id=?', id, sid(req)) });
  });
  app.put('/api/coupons/:id', requireAuth, (req: AuthedRequest, res) => {
    const f = couponFields(req.body ?? {});
    if (!f.code || f.value <= 0) return err(res, 400, 'رمز الكوبون وقيمته مطلوبان');
    const dup = one('SELECT id FROM coupons WHERE store_id=? AND code=? AND id<>?', sid(req), f.code, int(req.params.id));
    if (dup) return err(res, 409, 'هذا الرمز مستخدم مسبقًا');
    const r = run(`UPDATE coupons SET code=?, kind=?, value=?, min_order_minor=?, expires_at=?, usage_limit=?, active=? WHERE id=? AND store_id=?`,
      f.code, f.kind, f.value, f.minOrderMinor, f.expiresAt, f.usageLimit, f.active, int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'الكوبون غير موجود');
    res.json({ coupon: one('SELECT * FROM coupons WHERE id=? AND store_id=?', int(req.params.id), sid(req)) });
  });
  app.delete('/api/coupons/:id', requireAuth, (req: AuthedRequest, res) => {
    const r = run('DELETE FROM coupons WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'الكوبون غير موجود');
    res.json({ ok: true });
  });

  // ---- Delivery zones ----
  app.get('/api/zones', requireAuth, (req: AuthedRequest, res) =>
    res.json({ zones: all('SELECT * FROM zones WHERE store_id=? ORDER BY id', sid(req)) }));
  const zoneFields = (b: Row) => ({
    name: str(b.name, 100), feeMinor: Math.max(0, int(b.feeMinor)),
    freeAboveMinor: b.freeAboveMinor === null || b.freeAboveMinor === undefined || b.freeAboveMinor === '' ? null : Math.max(0, int(b.freeAboveMinor)),
    eta: str(b.eta, 60), active: b.active === false ? 0 : 1,
  });
  app.post('/api/zones', requireAuth, (req: AuthedRequest, res) => {
    const f = zoneFields(req.body ?? {});
    if (!f.name) return err(res, 400, 'اسم منطقة التوصيل مطلوب');
    const id = Number(run('INSERT INTO zones(store_id, name, fee_minor, free_above_minor, eta, active) VALUES (?,?,?,?,?,?)',
      sid(req), f.name, f.feeMinor, f.freeAboveMinor, f.eta, f.active).lastInsertRowid);
    audit(sid(req), uid(req), 'zone.create', 'zone', id, f.name);
    res.status(201).json({ zone: one('SELECT * FROM zones WHERE id=? AND store_id=?', id, sid(req)) });
  });
  app.put('/api/zones/:id', requireAuth, (req: AuthedRequest, res) => {
    const f = zoneFields(req.body ?? {});
    if (!f.name) return err(res, 400, 'اسم منطقة التوصيل مطلوب');
    const r = run('UPDATE zones SET name=?, fee_minor=?, free_above_minor=?, eta=?, active=? WHERE id=? AND store_id=?',
      f.name, f.feeMinor, f.freeAboveMinor, f.eta, f.active, int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'المنطقة غير موجودة');
    res.json({ zone: one('SELECT * FROM zones WHERE id=? AND store_id=?', int(req.params.id), sid(req)) });
  });
  app.delete('/api/zones/:id', requireAuth, (req: AuthedRequest, res) => {
    run('UPDATE orders SET zone_id=NULL WHERE zone_id=? AND store_id=?', int(req.params.id), sid(req));
    const r = run('DELETE FROM zones WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'المنطقة غير موجودة');
    res.json({ ok: true });
  });

  // ---- Customers ----
  app.get('/api/customers', requireAuth, (req: AuthedRequest, res) => {
    const q = str(req.query.q, 100);
    let rows = all(`SELECT c.*,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id) AS orders_count,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id AND o.status IN ('refused','returned')) AS refused_count,
      (SELECT COALESCE(SUM(o.total_minor),0) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id AND o.status='delivered') AS delivered_total_minor,
      (SELECT MAX(o.created_at) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id) AS last_order_at
      FROM customers c WHERE c.store_id=? ORDER BY c.id DESC`, sid(req));
    if (q) rows = rows.filter((c) => searchMatches(`${c.name} ${c.phone} ${c.city}`, q));
    res.json({ customers: rows });
  });
  app.get('/api/customers/:id', requireAuth, (req: AuthedRequest, res) => {
    const customer = one('SELECT * FROM customers WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!customer) return err(res, 404, 'الزبون غير موجود');
    const orders = all('SELECT * FROM orders WHERE store_id=? AND customer_id=? ORDER BY id DESC', sid(req), customer.id);
    res.json({ customer, orders });
  });

  // ---- Orders (admin) ----
  const orderWithItems = (storeId: number, o: Row) => ({
    ...o, nextStatuses: nextStatuses(o.status as OrderStatus),
    items: all('SELECT * FROM order_items WHERE store_id=? AND order_id=? ORDER BY id', storeId, o.id),
  });
  app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    const status = str(req.query.status, 20);
    const q = str(req.query.q, 100);
    let rows = all('SELECT * FROM orders WHERE store_id=? ORDER BY id DESC LIMIT 500', sid(req));
    if (status) rows = rows.filter((o) => o.status === status);
    if (q) rows = rows.filter((o) => searchMatches(`${o.customer_name} ${o.phone} ${o.tracking_code} ${o.city}`, q));
    res.json({ orders: rows.map((o) => orderWithItems(sid(req), o)) });
  });
  app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res) => {
    const o = one('SELECT * FROM orders WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!o) return err(res, 404, 'الطلب غير موجود');
    const store = one('SELECT name, currency FROM stores WHERE id=?', sid(req))!;
    res.json({
      order: orderWithItems(sid(req), o),
      whatsappTemplate: whatsappTemplate(o.status, {
        storeName: store.name, customerName: o.customer_name, trackingCode: o.tracking_code,
        totalMinor: o.total_minor, currency: store.currency,
      }),
    });
  });
  app.post('/api/orders/:id/transition', requireAuth, (req: AuthedRequest, res) => {
    const to = str(req.body?.to, 20) as OrderStatus;
    const o = one('SELECT * FROM orders WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!o) return err(res, 404, 'الطلب غير موجود');
    if (!canTransition(o.status, to))
      return err(res, 409, `لا يمكن الانتقال من حالة «${o.status}» إلى «${to}»`);
    const effect = stockEffect(o.status, to);
    db.exec('BEGIN');
    try {
      const items = all('SELECT * FROM order_items WHERE store_id=? AND order_id=?', sid(req), o.id);
      for (const item of items) {
        if (effect === 'none') break;
        if (item.variant_id) {
          const v = one('SELECT * FROM variants WHERE id=? AND store_id=?', item.variant_id, sid(req));
          if (v) { const s = applyStock(v.stock, v.reserved, item.qty, effect);
            run('UPDATE variants SET stock=?, reserved=? WHERE id=? AND store_id=?', s.stock, s.reserved, v.id, sid(req)); }
        } else if (item.product_id) {
          const p = one('SELECT * FROM products WHERE id=? AND store_id=?', item.product_id, sid(req));
          if (p) { const s = applyStock(p.stock, p.reserved, item.qty, effect);
            run('UPDATE products SET stock=?, reserved=? WHERE id=? AND store_id=?', s.stock, s.reserved, p.id, sid(req)); }
        }
      }
      run("UPDATE orders SET status=?, updated_at=datetime('now') WHERE id=? AND store_id=?", to, o.id, sid(req));
      const store = one('SELECT name, currency FROM stores WHERE id=?', sid(req))!;
      const body = whatsappTemplate(to, { storeName: store.name, customerName: o.customer_name, trackingCode: o.tracking_code, totalMinor: o.total_minor, currency: store.currency });
      notify(sid(req), o.phone, `order.${to}`, body);
      audit(sid(req), uid(req), `order.${to}`, 'order', o.id, `${o.status} -> ${to} (${effect})`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    const updated = one('SELECT * FROM orders WHERE id=? AND store_id=?', o.id, sid(req))!;
    const store = one('SELECT name, currency FROM stores WHERE id=?', sid(req))!;
    res.json({ order: orderWithItems(sid(req), updated), whatsappTemplate: whatsappTemplate(to, { storeName: store.name, customerName: o.customer_name, trackingCode: o.tracking_code, totalMinor: o.total_minor, currency: store.currency }) });
  });
  app.post('/api/orders/:id/collect', requireAuth, (req: AuthedRequest, res) => {
    const o = one('SELECT * FROM orders WHERE id=? AND store_id=?', int(req.params.id), sid(req));
    if (!o) return err(res, 404, 'الطلب غير موجود');
    if (!['confirmed', 'shipped', 'delivered'].includes(o.status))
      return err(res, 409, 'لا يمكن تسجيل تحصيل نقدي لهذا الطلب في حالته الحالية');
    const amount = req.body?.amountMinor === undefined ? o.total_minor - o.cod_collected_minor : int(req.body.amountMinor);
    if (amount <= 0) return err(res, 400, 'مبلغ التحصيل يجب أن يكون أكبر من صفر');
    const collected = Math.min(o.total_minor, o.cod_collected_minor + amount);
    run("UPDATE orders SET cod_collected_minor=?, cod_collected_at=datetime('now'), updated_at=datetime('now') WHERE id=? AND store_id=?",
      collected, o.id, sid(req));
    audit(sid(req), uid(req), 'order.collect', 'order', o.id, String(amount));
    res.json({ order: orderWithItems(sid(req), one('SELECT * FROM orders WHERE id=? AND store_id=?', o.id, sid(req))!) });
  });

  // ---- Abandoned checkouts ----
  app.get('/api/abandoned', requireAuth, (req: AuthedRequest, res) => {
    const store = one('SELECT name, slug, currency FROM stores WHERE id=?', sid(req))!;
    const rows = all("SELECT * FROM checkout_sessions WHERE store_id=? AND status<>'completed' ORDER BY updated_at DESC", sid(req));
    const mapped: Row[] = rows.map((r) => ({
      ...r, cart: JSON.parse(r.cart_json || '[]'),
      abandoned: isAbandoned({ status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, totalMinor: r.total_minor, phone: r.phone }),
      whatsappTemplate: whatsappTemplate('recovery', { storeName: store.name, customerName: r.customer_name, totalMinor: r.total_minor, currency: store.currency, shopUrl: `/shop/${store.slug}` }),
    }));
    const ordered = recoveryOrder(mapped.map((m) => ({
      ...m, status: m.status as string, phone: m.phone as string,
      createdAt: m.created_at as string, updatedAt: m.updated_at as string, totalMinor: m.total_minor as number,
    })));
    res.json({ abandoned: ordered });
  });
  app.post('/api/abandoned/:id/contacted', requireAuth, (req: AuthedRequest, res) => {
    const r = run("UPDATE checkout_sessions SET status='contacted', updated_at=datetime('now') WHERE id=? AND store_id=? AND status<>'completed'",
      int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'غير موجود');
    const session = one('SELECT * FROM checkout_sessions WHERE id=? AND store_id=?', int(req.params.id), sid(req))!;
    const store = one('SELECT name, slug, currency FROM stores WHERE id=?', sid(req))!;
    notify(sid(req), session.phone, 'checkout.recovery', whatsappTemplate('recovery', { storeName: store.name, customerName: session.customer_name, totalMinor: session.total_minor, currency: store.currency, shopUrl: `/shop/${store.slug}` }));
    audit(sid(req), uid(req), 'checkout.contacted', 'checkout', session.id);
    res.json({ ok: true });
  });
  app.post('/api/abandoned/:id/recovered', requireAuth, (req: AuthedRequest, res) => {
    const r = run("UPDATE checkout_sessions SET status='recovered', updated_at=datetime('now') WHERE id=? AND store_id=?",
      int(req.params.id), sid(req));
    if (!r.changes) return err(res, 404, 'غير موجود');
    res.json({ ok: true });
  });

  // ---- Dashboard ----
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const days = Math.min(365, Math.max(1, int(req.query.days, 30)));
    const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const orders = all('SELECT * FROM orders WHERE store_id=? AND created_at>=? ORDER BY id DESC', sid(req), since);
    const checkoutStarts = Number((one('SELECT COUNT(*) AS c FROM checkout_sessions WHERE store_id=? AND created_at>=?', sid(req), since) as Row).c);
    const stats = analytics(orders.map((o) => ({
      status: o.status, totalMinor: o.total_minor, subtotalMinor: o.subtotal_minor,
      costTotalMinor: o.cost_total_minor, codCollectedMinor: o.cod_collected_minor, createdAt: o.created_at,
    })), checkoutStarts);
    const today = new Date().toISOString().slice(0, 10);
    const todayOrders = orders.filter((o) => String(o.created_at).startsWith(today));
    const items = all(`SELECT i.name, i.qty, i.line_total_minor FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE i.store_id=? AND o.created_at>=? AND o.status NOT IN ('cancelled','refused')`, sid(req), since);
    const lowStock = all('SELECT * FROM products WHERE store_id=? AND active=1', sid(req))
      .map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, stock: p.stock, reserved: p.reserved, available: availableStock(p.stock, p.reserved) }))
      .filter((p) => p.available <= 5).sort((a, b) => a.available - b.available);
    const abandonedCount = all("SELECT * FROM checkout_sessions WHERE store_id=? AND status<>'completed'", sid(req))
      .filter((r) => isAbandoned({ status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, totalMinor: r.total_minor, phone: r.phone })).length;
    res.json({
      days, ...stats, checkoutStarts,
      today: { orders: todayOrders.length, salesMinor: todayOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total_minor, 0) },
      periodSalesMinor: orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total_minor, 0),
      topProducts: topProducts(items.map((i) => ({ name: i.name, qty: i.qty, lineTotalMinor: i.line_total_minor }))),
      lowStock, abandonedCount,
      codByDay: codReconciliation(orders.map((o) => ({
        status: o.status, totalMinor: o.total_minor, subtotalMinor: o.subtotal_minor,
        costTotalMinor: o.cost_total_minor, codCollectedMinor: o.cod_collected_minor, createdAt: o.created_at,
      }))),
      recentOrders: orders.slice(0, 8).map((o) => orderWithItems(sid(req), o)),
    });
  });

  // ---- Reports CSV (UTF-8 BOM) ----
  const sendCsv = (res: Response, filename: string, csv: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(csv, 'utf8'));
  };
  app.get('/api/reports/orders.csv', requireAuth, (req: AuthedRequest, res) => {
    const rows = all('SELECT * FROM orders WHERE store_id=? ORDER BY id DESC', sid(req));
    sendCsv(res, 'matjar-orders.csv', toCsv(
      ['رقم التتبع', 'الحالة', 'الزبون', 'الهاتف', 'المدينة', 'العنوان', 'المنطقة', 'المجموع الفرعي', 'الخصم', 'التوصيل', 'الإجمالي', 'تم تحصيله', 'الكوبون', 'التاريخ'],
      rows.map((o) => [o.tracking_code, o.status, o.customer_name, o.phone, o.city, o.address, o.zone_name,
        o.subtotal_minor / 100, o.discount_minor / 100, o.delivery_fee_minor / 100, o.total_minor / 100,
        o.cod_collected_minor / 100, o.coupon_code, o.created_at])));
  });
  app.get('/api/reports/products.csv', requireAuth, (req: AuthedRequest, res) => {
    const rows = all('SELECT * FROM products WHERE store_id=? ORDER BY id', sid(req));
    sendCsv(res, 'matjar-products.csv', toCsv(
      ['المنتج', 'السعر', 'التكلفة', 'الهامش %', 'المخزون', 'المحجوز', 'المتاح', 'مفعّل'],
      rows.map((p) => [p.name, p.price_minor / 100, p.cost_minor / 100, marginPercent(p.price_minor, p.cost_minor),
        p.stock, p.reserved, availableStock(p.stock, p.reserved), p.active ? 'نعم' : 'لا'])));
  });
  app.get('/api/reports/customers.csv', requireAuth, (req: AuthedRequest, res) => {
    const rows = all(`SELECT c.*,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id) AS orders_count,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id AND o.status IN ('refused','returned')) AS refused_count
      FROM customers c WHERE c.store_id=? ORDER BY c.id`, sid(req));
    sendCsv(res, 'matjar-customers.csv', toCsv(
      ['الزبون', 'الهاتف', 'المدينة', 'العنوان', 'الطلبات', 'المرفوض/المرتجع', 'منذ'],
      rows.map((c) => [c.name, c.phone, c.city, c.address, c.orders_count, c.refused_count, c.created_at])));
  });

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE store_id=? ORDER BY id DESC LIMIT 100', sid(req)) }));
  app.get('/api/audit', requireAuth, (req: AuthedRequest, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE store_id=? ORDER BY id DESC LIMIT 100', sid(req)) }));

  // ---- Public storefront ----
  const publicStore = (slug: string) => one('SELECT * FROM stores WHERE slug=?', slug.toLowerCase());
  app.get('/api/public/shop/:slug', rateLimit(240), (req, res) => {
    const store = publicStore(str(req.params.slug, 60));
    if (!store) return err(res, 404, 'المتجر غير موجود');
    const q = str(req.query.q, 100);
    let products = all('SELECT * FROM products WHERE store_id=? AND active=1 ORDER BY id DESC', store.id);
    if (q) products = products.filter((p) => searchMatches(`${p.name} ${p.description}`, q));
    res.json({
      store: {
        name: store.name, slug: store.slug, city: store.city, currency: store.currency,
        brandColor: store.brand_color, whatsapp: store.whatsapp, codEnabled: !!store.cod_enabled, codNote: store.cod_note,
      },
      categories: all('SELECT id, name, emoji FROM categories WHERE store_id=? ORDER BY sort, id', store.id),
      zones: all('SELECT id, name, fee_minor, free_above_minor, eta FROM zones WHERE store_id=? AND active=1 ORDER BY id', store.id),
      products: products.map((p) => ({
        id: p.id, categoryId: p.category_id, name: p.name, description: p.description, emoji: p.emoji,
        gradient: p.gradient, priceMinor: p.price_minor, available: availableStock(p.stock, p.reserved),
        variants: all('SELECT * FROM variants WHERE store_id=? AND product_id=? ORDER BY id', store.id, p.id)
          .map((v) => ({ id: v.id, name: v.name, priceDeltaMinor: v.price_delta_minor, available: availableStock(v.stock, v.reserved) })),
      })),
    });
  });

  app.post('/api/public/shop/:slug/checkout-start', rateLimit(120), (req, res) => {
    const store = publicStore(str(req.params.slug, 60));
    if (!store) return err(res, 404, 'المتجر غير موجود');
    const sessionKey = str(req.body?.sessionKey, 80);
    if (!sessionKey) return err(res, 400, 'بيانات غير صالحة');
    const cart = Array.isArray(req.body?.cart) ? req.body.cart.slice(0, 50) : [];
    const phone = req.body?.phone ? normalizePhone(str(req.body.phone, 30)) : '';
    run(`INSERT INTO checkout_sessions(store_id, session_key, customer_name, phone, cart_json, total_minor)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(store_id, session_key) DO UPDATE SET customer_name=excluded.customer_name,
        phone=CASE WHEN excluded.phone<>'' THEN excluded.phone ELSE checkout_sessions.phone END,
        cart_json=excluded.cart_json, total_minor=excluded.total_minor,
        status=CASE WHEN checkout_sessions.status='completed' THEN 'completed' ELSE 'started' END,
        updated_at=datetime('now')`,
      store.id, sessionKey, str(req.body?.name, 120), phone, JSON.stringify(cart), Math.max(0, int(req.body?.totalMinor)));
    res.json({ ok: true });
  });

  app.post('/api/public/shop/:slug/coupon', rateLimit(120), (req, res) => {
    const store = publicStore(str(req.params.slug, 60));
    if (!store) return err(res, 404, 'المتجر غير موجود');
    const code = str(req.body?.code, 40).toUpperCase();
    const row = one('SELECT * FROM coupons WHERE store_id=? AND code=?', store.id, code);
    const result = validateCoupon(row ? couponRow(row) : null, Math.max(0, int(req.body?.subtotalMinor)));
    res.json({ ok: result.ok, discountMinor: result.discountMinor, message: result.messageAr });
  });

  app.post('/api/public/shop/:slug/orders', rateLimit(60), (req, res) => {
    const store = publicStore(str(req.params.slug, 60));
    if (!store) return err(res, 404, 'المتجر غير موجود');
    if (!store.cod_enabled) return err(res, 409, 'الدفع عند الاستلام غير متاح حاليًا في هذا المتجر');
    const b = req.body ?? {};
    const name = str(b.name, 120);
    const phoneCheck = validatePhone(str(b.phone, 30));
    const city = str(b.city, 80); const address = str(b.address, 300); const notes = str(b.notes, 500);
    if (!name) return err(res, 400, 'الاسم مطلوب');
    if (!phoneCheck.ok) return err(res, 400, phoneCheck.reason || 'رقم الهاتف غير صالح');
    if (!city || !address) return err(res, 400, 'المدينة والعنوان مطلوبان للتوصيل');
    const itemsIn = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
    if (!itemsIn.length) return err(res, 400, 'السلة فارغة');
    const zone = b.zoneId ? one('SELECT * FROM zones WHERE id=? AND store_id=? AND active=1', int(b.zoneId), store.id) : undefined;
    const activeZones = all('SELECT id FROM zones WHERE store_id=? AND active=1', store.id);
    if (activeZones.length && !zone) return err(res, 400, 'اختر منطقة التوصيل');

    db.exec('BEGIN IMMEDIATE');
    try {
      const lines: { product: Row; variant: Row | null; qty: number }[] = [];
      for (const item of itemsIn) {
        const qty = int((item as Row)?.qty);
        if (qty < 1 || qty > 99) { db.exec('ROLLBACK'); return err(res, 400, 'كمية غير صالحة'); }
        const product = one('SELECT * FROM products WHERE id=? AND store_id=? AND active=1', int((item as Row)?.productId), store.id);
        if (!product) { db.exec('ROLLBACK'); return err(res, 400, 'أحد المنتجات غير متاح'); }
        let variant: Row | null = null;
        if ((item as Row)?.variantId) {
          variant = one('SELECT * FROM variants WHERE id=? AND store_id=? AND product_id=?', int((item as Row).variantId), store.id, product.id) ?? null;
          if (!variant) { db.exec('ROLLBACK'); return err(res, 400, 'أحد الخيارات غير متاح'); }
        }
        const stockRow = variant ?? product;
        if (!canReserve(stockRow.stock, stockRow.reserved, qty)) {
          db.exec('ROLLBACK');
          return err(res, 409, `الكمية المطلوبة من «${product.name}» غير متوفرة حاليًا`);
        }
        lines.push({ product, variant, qty });
      }
      const priced = priceCart(lines.map((l) => ({
        unitPriceMinor: l.product.price_minor, variantDeltaMinor: l.variant?.price_delta_minor ?? 0,
        qty: l.qty, unitCostMinor: l.product.cost_minor,
      })));
      let discountMinor = 0; let couponCode = '';
      if (str(b.couponCode, 40)) {
        couponCode = str(b.couponCode, 40).toUpperCase();
        const row = one('SELECT * FROM coupons WHERE store_id=? AND code=?', store.id, couponCode);
        const result = validateCoupon(row ? couponRow(row) : null, priced.subtotalMinor);
        if (!result.ok) { db.exec('ROLLBACK'); return err(res, 400, result.messageAr); }
        discountMinor = result.discountMinor;
        run('UPDATE coupons SET used_count=used_count+1 WHERE id=? AND store_id=?', row!.id, store.id);
      }
      const fee = deliveryFee(zone ? { feeMinor: zone.fee_minor, freeAboveMinor: zone.free_above_minor, active: !!zone.active } : null,
        priced.subtotalMinor - discountMinor);
      const total = orderTotal(priced.subtotalMinor, discountMinor, fee);
      run(`INSERT INTO customers(store_id, name, phone, city, address, search_key) VALUES (?,?,?,?,?,?)
        ON CONFLICT(store_id, phone) DO UPDATE SET name=excluded.name, city=excluded.city, address=excluded.address`,
        store.id, name, phoneCheck.normalized, city, address, normalizeArabic(`${name} ${phoneCheck.normalized} ${city}`));
      const customer = one('SELECT id FROM customers WHERE store_id=? AND phone=?', store.id, phoneCheck.normalized)!;
      let code = trackingCode();
      while (one('SELECT id FROM orders WHERE store_id=? AND tracking_code=?', store.id, code)) code = trackingCode();
      const orderId = Number(run(`INSERT INTO orders(store_id, customer_id, tracking_code, status, customer_name, phone, city, address, notes,
        zone_id, zone_name, coupon_code, subtotal_minor, discount_minor, delivery_fee_minor, total_minor, cost_total_minor)
        VALUES (?,?,?,'new',?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        store.id, customer.id, code, name, phoneCheck.normalized, city, address, notes,
        zone?.id ?? null, zone?.name ?? '', couponCode, priced.subtotalMinor, discountMinor, fee, total, priced.costTotalMinor).lastInsertRowid);
      lines.forEach((l, i) => {
        run(`INSERT INTO order_items(store_id, order_id, product_id, variant_id, name, variant_name, qty, unit_price_minor, unit_cost_minor, line_total_minor)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, store.id, orderId, l.product.id, l.variant?.id ?? null, l.product.name,
          l.variant?.name ?? '', l.qty, priced.lines[i].effectiveUnitMinor, l.product.cost_minor, priced.lines[i].lineTotalMinor);
        const s = applyStock((l.variant ?? l.product).stock, (l.variant ?? l.product).reserved, l.qty, 'reserve');
        if (l.variant) run('UPDATE variants SET reserved=? WHERE id=? AND store_id=?', s.reserved, l.variant.id, store.id);
        else run('UPDATE products SET reserved=? WHERE id=? AND store_id=?', s.reserved, l.product.id, store.id);
      });
      const sessionKey = str(b.sessionKey, 80);
      if (sessionKey) run("UPDATE checkout_sessions SET status='completed', completed_order_id=?, phone=?, updated_at=datetime('now') WHERE store_id=? AND session_key=?",
        orderId, phoneCheck.normalized, store.id, sessionKey);
      notify(store.id, phoneCheck.normalized, 'order.new',
        whatsappTemplate('new', { storeName: store.name, customerName: name, trackingCode: code, totalMinor: total, currency: store.currency }));
      audit(store.id, null, 'order.create.public', 'order', orderId, code);
      db.exec('COMMIT');
      res.status(201).json({
        order: { trackingCode: code, status: 'new', subtotalMinor: priced.subtotalMinor, discountMinor, deliveryFeeMinor: fee, totalMinor: total, currency: store.currency },
      });
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw e;
    }
  });

  app.get('/api/public/shop/:slug/track', rateLimit(60), (req, res) => {
    const store = publicStore(str(req.params.slug, 60));
    const code = str(req.query.code, 20).toUpperCase();
    const phone = normalizePhone(str(req.query.phone, 30));
    if (!store || !isTrackingCode(code) || !phone) return err(res, 404, 'لم نعثر على طلب بهذه البيانات');
    const o = one('SELECT * FROM orders WHERE store_id=? AND tracking_code=? AND phone=?', store.id, code, phone);
    if (!o) return err(res, 404, 'لم نعثر على طلب بهذه البيانات');
    res.json({
      order: {
        trackingCode: o.tracking_code, status: o.status, totalMinor: o.total_minor,
        codCollectedMinor: o.cod_collected_minor, currency: store.currency, city: o.city,
        zoneName: o.zone_name, createdAt: o.created_at,
        items: all('SELECT name, variant_name, qty, line_total_minor FROM order_items WHERE store_id=? AND order_id=?', store.id, o.id),
      },
    });
  });

  app.use('/api', (_req, res) => err(res, 404, 'المسار غير موجود'));

  // Static client (production) with SPA fallback for /shop/:slug etc.
  const clientDir = join(process.cwd(), 'dist-client');
  if (existsSync(clientDir)) {
    app.use(express.static(clientDir));
    app.get('*', (_req, res) => res.sendFile(join(clientDir, 'index.html')));
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((e: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(e);
    res.status(500).json({ error: 'حدث خطأ داخلي' });
  });
  return app;
}
