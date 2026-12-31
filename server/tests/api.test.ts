import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedDemo } from '../src/seed.js';

const db = openDb(':memory:');
let server: Server;
let base = '';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

before(async () => {
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function req(path: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<{ status: number; data: Any; raw: Buffer }> {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const raw = Buffer.from(await res.arrayBuffer());
  let data: Any = {};
  try { data = JSON.parse(raw.toString('utf8')); } catch { /* CSV */ }
  return { status: res.status, data, raw };
}

let tokenA = ''; let tokenB = ''; let slugA = ''; let productId = 0; let variantId = 0; let zoneId = 0;

test('health endpoint', async () => {
  const r = await req('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.app, 'matjar');
});

test('seed is idempotent and demo login works with seeded storefront', async () => {
  assert.equal(seedDemo(db), true);
  assert.equal(seedDemo(db), false); // second run: no-op
  const login = await req('/api/auth/login', { method: 'POST', body: { email: 'demo@matjar.app', password: 'demo1234' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.store.slug, 'matjar-demo');
  const shop = await req('/api/public/shop/matjar-demo');
  assert.equal(shop.status, 200);
  assert.ok(shop.data.products.length >= 12);
  assert.ok(shop.data.zones.length >= 4);
  const dash = await req('/api/dashboard', { token: login.data.token });
  assert.ok(dash.data.ordersPlaced >= 10);
  assert.ok(dash.data.byStatus.delivered >= 4);
  assert.ok(dash.data.byStatus.refused >= 1);
  assert.ok(dash.data.abandonedCount >= 2);
});

test('public storefront never leaks cost or private fields', async () => {
  const shop = await req('/api/public/shop/matjar-demo');
  const text = JSON.stringify(shop.data);
  assert.ok(!text.includes('cost'));
  assert.ok(!text.includes('reserved'));
  assert.ok(!text.includes('password'));
  assert.ok(!text.includes('demo@matjar.app'));
});

test('register creates an isolated store; login rejects bad password', async () => {
  const a = await req('/api/auth/register', { method: 'POST', body: { storeName: 'متجر ألف', name: 'ألف', email: 'a@example.com', password: 'password-a', slug: 'store-a' } });
  assert.equal(a.status, 201);
  tokenA = a.data.token; slugA = a.data.store.slug;
  const b = await req('/api/auth/register', { method: 'POST', body: { storeName: 'متجر باء', name: 'باء', email: 'b@example.com', password: 'password-b', slug: 'store-b' } });
  tokenB = b.data.token;
  const bad = await req('/api/auth/login', { method: 'POST', body: { email: 'a@example.com', password: 'wrong-password' } });
  assert.equal(bad.status, 401);
  const noAuth = await req('/api/products');
  assert.equal(noAuth.status, 401);
});

test('admin CRUD: category, product with variants, zone, coupon', async () => {
  const cat = await req('/api/categories', { method: 'POST', token: tokenA, body: { name: 'عناية', emoji: '🧴' } });
  assert.equal(cat.status, 201);
  const prod = await req('/api/products', {
    method: 'POST', token: tokenA,
    body: {
      name: 'زيت أرغان', description: 'للشعر', emoji: '🧴', categoryId: cat.data.category.id,
      priceMinor: 6500, costMinor: 3200, stock: 0,
      variants: [{ name: '100مل', priceDeltaMinor: 0, stock: 5 }, { name: '200مل', priceDeltaMinor: 4000, stock: 3 }],
    },
  });
  assert.equal(prod.status, 201);
  productId = prod.data.product.id;
  variantId = prod.data.product.variants[0].id;
  assert.equal(prod.data.product.marginPercent, 50.8);
  const zones = await req('/api/zones', { token: tokenA });
  zoneId = zones.data.zones[0].id; // default zone created at registration
  const coupon = await req('/api/coupons', { method: 'POST', token: tokenA, body: { code: 'welcome10', kind: 'percent', value: 10, minOrderMinor: 5000, usageLimit: 2 } });
  assert.equal(coupon.status, 201);
  assert.equal(coupon.data.coupon.code, 'WELCOME10');
});

test('tenant isolation: store B cannot see or touch store A data', async () => {
  const listB = await req('/api/products', { token: tokenB });
  assert.equal(listB.data.products.length, 0);
  const put = await req(`/api/products/${productId}`, { method: 'PUT', token: tokenB, body: { name: 'اختراق', priceMinor: 1 } });
  assert.equal(put.status, 404);
  const del = await req(`/api/products/${productId}`, { method: 'DELETE', token: tokenB });
  assert.equal(del.status, 404);
  const ordersB = await req('/api/orders', { token: tokenB });
  assert.equal(ordersB.data.orders.length, 0);
});

test('public coupon validation enforces min order', async () => {
  const small = await req(`/api/public/shop/${slugA}/coupon`, { method: 'POST', body: { code: 'WELCOME10', subtotalMinor: 1000 } });
  assert.equal(small.data.ok, false);
  const ok = await req(`/api/public/shop/${slugA}/coupon`, { method: 'POST', body: { code: 'WELCOME10', subtotalMinor: 13000 } });
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.discountMinor, 1300);
  const bogus = await req(`/api/public/shop/${slugA}/coupon`, { method: 'POST', body: { code: 'NOPE', subtotalMinor: 13000 } });
  assert.equal(bogus.data.ok, false);
});

let orderId = 0; let tracking = '';
test('public COD checkout reserves stock and applies coupon + delivery', async () => {
  await req(`/api/public/shop/${slugA}/checkout-start`, {
    method: 'POST',
    body: { sessionKey: 'test-session-1', name: 'سارة', phone: '0599123456', totalMinor: 13000, cart: [{ name: 'زيت أرغان', qty: 2 }] },
  });
  const r = await req(`/api/public/shop/${slugA}/orders`, {
    method: 'POST',
    body: {
      name: 'سارة الزبونة', phone: '٠٥٩٩١٢٣٤٥٦', city: 'رام الله', address: 'شارع الإرسال',
      zoneId, couponCode: 'WELCOME10', sessionKey: 'test-session-1',
      items: [{ productId, variantId, qty: 2 }],
    },
  });
  assert.equal(r.status, 201);
  tracking = r.data.order.trackingCode;
  assert.match(tracking, /^MJ-/);
  assert.equal(r.data.order.subtotalMinor, 13000);
  assert.equal(r.data.order.discountMinor, 1300);
  assert.equal(r.data.order.deliveryFeeMinor, 2000); // below free-above 20000
  assert.equal(r.data.order.totalMinor, 13700);
  const products = await req('/api/products', { token: tokenA });
  const v = products.data.products[0].variants.find((x: Any) => x.id === variantId);
  assert.equal(v.stock, 5);
  assert.equal(v.reserved, 2);
  assert.equal(v.available, 3);
  const orders = await req('/api/orders', { token: tokenA });
  orderId = orders.data.orders[0].id;
  const abandoned = await req('/api/abandoned', { token: tokenA });
  assert.ok(!abandoned.data.abandoned.some((s: Any) => s.session_key === 'test-session-1')); // completed
});

test('checkout rejects invalid phone and over-stock quantities', async () => {
  const badPhone = await req(`/api/public/shop/${slugA}/orders`, {
    method: 'POST',
    body: { name: 'x', phone: '123', city: 'رام الله', address: 'y', zoneId, items: [{ productId, variantId, qty: 1 }] },
  });
  assert.equal(badPhone.status, 400);
  const over = await req(`/api/public/shop/${slugA}/orders`, {
    method: 'POST',
    body: { name: 'x', phone: '0599000111', city: 'رام الله', address: 'y', zoneId, items: [{ productId, variantId, qty: 99 }] },
  });
  assert.equal(over.status, 409);
});

test('order tracking requires matching code AND phone', async () => {
  const ok = await req(`/api/public/shop/${slugA}/track?code=${tracking}&phone=0599123456`);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.order.status, 'new');
  assert.ok(!JSON.stringify(ok.data).includes('address'));
  const wrongPhone = await req(`/api/public/shop/${slugA}/track?code=${tracking}&phone=0599000000`);
  assert.equal(wrongPhone.status, 404);
  const wrongCode = await req(`/api/public/shop/${slugA}/track?code=MJ-ZZZZZZ&phone=0599123456`);
  assert.equal(wrongCode.status, 404);
});

test('state machine: invalid transition rejected, confirm decrements stock', async () => {
  const invalid = await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'delivered' } });
  assert.equal(invalid.status, 409);
  const confirm = await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'confirmed' } });
  assert.equal(confirm.status, 200);
  assert.match(confirm.data.whatsappTemplate, /تأكيد/);
  const products = await req('/api/products', { token: tokenA });
  const v = products.data.products[0].variants.find((x: Any) => x.id === variantId);
  assert.equal(v.stock, 3); // 5 - 2 decremented
  assert.equal(v.reserved, 0);
});

test('ship, deliver, collect COD, then return restocks', async () => {
  assert.equal((await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'shipped' } })).status, 200);
  assert.equal((await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'delivered' } })).status, 200);
  const collect = await req(`/api/orders/${orderId}/collect`, { method: 'POST', token: tokenA, body: {} });
  assert.equal(collect.data.order.cod_collected_minor, 13700);
  const ret = await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'returned' } });
  assert.equal(ret.status, 200);
  const products = await req('/api/products', { token: tokenA });
  const v = products.data.products[0].variants.find((x: Any) => x.id === variantId);
  assert.equal(v.stock, 5); // restocked
  const again = await req(`/api/orders/${orderId}/transition`, { method: 'POST', token: tokenA, body: { to: 'confirmed' } });
  assert.equal(again.status, 409); // terminal
});

test('cancel from new releases the reservation', async () => {
  const r = await req(`/api/public/shop/${slugA}/orders`, {
    method: 'POST',
    body: { name: 'زبون ثانٍ', phone: '0599777666', city: 'نابلس', address: 'شارع', zoneId, items: [{ productId, variantId, qty: 1 }] },
  });
  assert.equal(r.status, 201);
  let products = await req('/api/products', { token: tokenA });
  assert.equal(products.data.products[0].variants[0].reserved, 1);
  const orders = await req('/api/orders?status=new', { token: tokenA });
  const id = orders.data.orders[0].id;
  await req(`/api/orders/${id}/transition`, { method: 'POST', token: tokenA, body: { to: 'cancelled' } });
  products = await req('/api/products', { token: tokenA });
  assert.equal(products.data.products[0].variants[0].reserved, 0);
  assert.equal(products.data.products[0].variants[0].stock, 5);
});

test('customers list carries refusal history; dashboard aggregates', async () => {
  const customers = await req('/api/customers', { token: tokenA });
  assert.ok(customers.data.customers.length >= 2);
  const sara = customers.data.customers.find((c: Any) => c.phone === '970599123456');
  assert.equal(sara.orders_count, 1);
  assert.equal(sara.refused_count, 1); // returned counts in refusal history
  const dash = await req('/api/dashboard?days=30', { token: tokenA });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.ordersPlaced >= 2);
  assert.ok(Array.isArray(dash.data.codByDay));
  assert.ok(Array.isArray(dash.data.topProducts));
});

test('CSV reports start with UTF-8 BOM bytes', async () => {
  for (const name of ['orders', 'products', 'customers']) {
    const r = await req(`/api/reports/${name}.csv`, { token: tokenA });
    assert.equal(r.status, 200);
    assert.deepEqual([...r.raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${name}.csv BOM`);
  }
  const orders = await req('/api/reports/orders.csv', { token: tokenA });
  assert.ok(orders.raw.toString('utf8').includes(tracking));
});

test('abandoned checkout is listed with recovery template; contacted marks it', async () => {
  await req(`/api/public/shop/${slugA}/checkout-start`, {
    method: 'POST',
    body: { sessionKey: 'test-abandoned', name: 'دانا', phone: '0599888777', totalMinor: 6500, cart: [{ name: 'زيت أرغان', qty: 1 }] },
  });
  // Backdate the session so it crosses the abandonment threshold.
  db.prepare("UPDATE checkout_sessions SET updated_at = datetime('now', '-2 hours') WHERE session_key = 'test-abandoned'").run();
  const list = await req('/api/abandoned', { token: tokenA });
  const row = list.data.abandoned.find((s: Any) => s.session_key === 'test-abandoned');
  assert.ok(row);
  assert.equal(row.abandoned, true);
  assert.match(row.whatsappTemplate, /لم تُكمل/);
  const contacted = await req(`/api/abandoned/${row.id}/contacted`, { method: 'POST', token: tokenA, body: {} });
  assert.equal(contacted.status, 200);
});

test('store settings update + QR + notifications/audit logs', async () => {
  const put = await req('/api/store', {
    method: 'PUT', token: tokenA,
    body: { name: 'متجر ألف الجديد', city: 'رام الله', currency: 'ILS', brandColor: '#7c3aed', whatsapp: '0599123456', codEnabled: true, codNote: 'الدفع عند الاستلام' },
  });
  assert.equal(put.status, 200);
  assert.equal(put.data.store.whatsapp, '970599123456');
  const qr = await req('/api/store/qr', { token: tokenA });
  assert.match(qr.data.url, /\/shop\/store-a$/);
  assert.ok(qr.data.qr.startsWith('data:image/png'));
  const notifs = await req('/api/notifications', { token: tokenA });
  assert.ok(notifs.data.notifications.length >= 2);
  assert.ok(notifs.data.notifications.every((n: Any) => n.channel === 'log' && n.status === 'logged'));
  const audit = await req('/api/audit', { token: tokenA });
  assert.ok(audit.data.audit.length >= 3);
});

test('unknown shop and unknown API route return generic 404', async () => {
  assert.equal((await req('/api/public/shop/no-such-shop')).status, 404);
  assert.equal((await req('/api/nope', { token: tokenA })).status, 404);
});
