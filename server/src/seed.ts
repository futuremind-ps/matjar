import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import { normalizeArabic, trackingCode } from './domain.js';

/**
 * Fictional demo data — every name, product, customer and order below is
 * invented for demonstration. Seeded only into an empty database.
 * Disable with SEED_DEMO=0.
 */
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM stores').get() as { c: number };
  if (existing.c > 0) return false;
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const daysAgo = (d: number, h = 10) => {
    const t = new Date(Date.now() - d * 86_400_000);
    t.setHours(h, 15, 0, 0);
    return t.toISOString().slice(0, 19).replace('T', ' ');
  };

  db.exec('BEGIN');
  try {
    const storeId = Number(run(`INSERT INTO stores(name, slug, city, currency, brand_color, whatsapp, cod_enabled, cod_note)
      VALUES ('متجر الياسمين (تجريبي)', 'matjar-demo', 'رام الله', 'ILS', '#7c3aed', '970599000000', 1, 'الدفع نقدًا عند الاستلام — بيانات تجريبية خيالية')`).lastInsertRowid);
    run('INSERT INTO users(store_id, name, email, password_hash) VALUES (?,?,?,?)',
      storeId, 'صاحبة المتجر التجريبية', 'demo@matjar.app', hashPassword('demo1234'));

    const cats: Record<string, number> = {};
    for (const [name, emoji, sort] of [['العناية والجمال', '🧴', 1], ['المنزل والمطبخ', '🏠', 2], ['الأزياء', '👕', 3], ['الإلكترونيات', '🎧', 4]] as const)
      cats[name] = Number(run('INSERT INTO categories(store_id, name, emoji, sort) VALUES (?,?,?,?)', storeId, name, emoji, sort).lastInsertRowid);

    // name, category, emoji, gradient, price, cost, stock, variants [name, delta, stock]
    const products: [string, string, string, string, number, number, number, [string, number, number][]][] = [
      ['زيت أرغان للشعر 100مل', 'العناية والجمال', '🧴', 'violet', 6500, 3200, 40, [['100مل', 0, 25], ['200مل', 4000, 15]]],
      ['كريم ترطيب بزبدة الشيا', 'العناية والجمال', '🧈', 'rose', 4500, 2100, 55, []],
      ['عطر العود الملكي 50مل', 'العناية والجمال', '🌸', 'amber', 12000, 6800, 18, [['50مل', 0, 12], ['100مل', 7000, 6]]],
      ['مجموعة العناية بالبشرة', 'العناية والجمال', '✨', 'violet', 9900, 5400, 22, []],
      ['مقلاة هوائية 5 لتر', 'المنزل والمطبخ', '🍳', 'slate', 28900, 19500, 12, []],
      ['طقم قدور جرانيت 8 قطع', 'المنزل والمطبخ', '🍲', 'teal', 34900, 24000, 8, []],
      ['مصباح مكتب ذكي', 'المنزل والمطبخ', '💡', 'amber', 7900, 4200, 30, [['أبيض', 0, 18], ['أسود', 0, 12]]],
      ['حقيبة يد جلدية', 'الأزياء', '👜', 'rose', 15900, 8900, 15, [['بني', 0, 8], ['أسود', 0, 7]]],
      ['حذاء رياضي خفيف', 'الأزياء', '👟', 'blue', 17900, 10200, 26, [['40', 0, 6], ['41', 0, 8], ['42', 0, 8], ['43', 0, 4]]],
      ['عباية مطرزة يدويًا', 'الأزياء', '🧕', 'violet', 22900, 13500, 9, [['M', 0, 5], ['L', 1000, 4]]],
      ['سماعات لاسلكية بعزل ضوضاء', 'الإلكترونيات', '🎧', 'slate', 13900, 7600, 34, [['أبيض', 0, 20], ['أسود', 0, 14]]],
      ['ساعة ذكية رياضية', 'الإلكترونيات', '⌚', 'blue', 19900, 11800, 4, []],
    ];
    const productIds: number[] = [];
    const variantIds: Record<string, number> = {};
    for (const [name, cat, emoji, gradient, price, cost, stock, variants] of products) {
      const id = Number(run(`INSERT INTO products(store_id, category_id, name, description, emoji, gradient, price_minor, cost_minor, stock, search_key)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, storeId, cats[cat], name,
        `${name} — منتج تجريبي خيالي من متجر الياسمين، الدفع عند الاستلام والتوصيل لجميع المناطق.`,
        emoji, gradient, price, cost, stock, normalizeArabic(name)).lastInsertRowid);
      productIds.push(id);
      for (const [vname, delta, vstock] of variants)
        variantIds[`${name}|${vname}`] = Number(run('INSERT INTO variants(store_id, product_id, name, price_delta_minor, stock) VALUES (?,?,?,?,?)',
          storeId, id, vname, delta, vstock).lastInsertRowid);
    }

    run(`INSERT INTO coupons(store_id, code, kind, value, min_order_minor, usage_limit, used_count) VALUES (?, 'WELCOME10', 'percent', 10, 5000, 200, 14)`, storeId);
    run(`INSERT INTO coupons(store_id, code, kind, value, min_order_minor, usage_limit, used_count) VALUES (?, 'YASMIN20', 'fixed', 2000, 15000, 50, 3)`, storeId);
    run(`INSERT INTO coupons(store_id, code, kind, value, min_order_minor, expires_at, active) VALUES (?, 'OLD2025', 'percent', 25, 0, '2025-01-01', 0)`, storeId);

    const zones: Record<string, number> = {};
    for (const [name, fee, free, eta] of [['رام الله والبيرة', 1500, 15000, 'نفس اليوم – يوم'], ['القدس', 3000, 25000, '١-٢ يوم'], ['نابلس والشمال', 2500, 20000, '١-٣ أيام'], ['الخليل والجنوب', 2500, 20000, '١-٣ أيام'], ['غزة', 4000, null, '٣-٥ أيام']] as const)
      zones[name] = Number(run('INSERT INTO zones(store_id, name, fee_minor, free_above_minor, eta) VALUES (?,?,?,?,?)', storeId, name, fee, free, eta).lastInsertRowid);

    const customers: [string, string, string][] = [
      ['سارة الخيالية', '970599111111', 'رام الله'], ['ليلى التجريبية', '970599222222', 'نابلس'],
      ['عمر النموذجي', '970599333333', 'الخليل'], ['نور الافتراضية', '970599444444', 'القدس'],
      ['كريم العيّنة', '970599555555', 'رام الله'], ['هبة المثال', '970599666666', 'غزة'],
    ];
    const customerIds = customers.map(([name, phone, city]) =>
      Number(run('INSERT INTO customers(store_id, name, phone, city, address, search_key) VALUES (?,?,?,?,?,?)',
        storeId, name, phone, city, 'شارع تجريبي ١، بناية خيالية', normalizeArabic(`${name} ${phone} ${city}`)).lastInsertRowid));

    // status, customerIdx, zone, daysAgo, collected?, items [productIdx, variantName|null, qty], coupon, discount
    const orders: [string, number, string, number, boolean, [number, string | null, number][], string, number][] = [
      ['delivered', 0, 'رام الله والبيرة', 6, true, [[0, '100مل', 2], [1, null, 1]], 'WELCOME10', 1750],
      ['delivered', 1, 'نابلس والشمال', 5, true, [[10, 'أسود', 1]], '', 0],
      ['delivered', 3, 'القدس', 4, true, [[7, 'بني', 1], [2, '50مل', 1]], '', 0],
      ['delivered', 4, 'رام الله والبيرة', 2, true, [[4, null, 1]], 'YASMIN20', 2000],
      ['delivered', 2, 'الخليل والجنوب', 1, false, [[8, '42', 1]], '', 0],
      ['shipped', 1, 'نابلس والشمال', 1, false, [[3, null, 1], [6, 'أبيض', 1]], '', 0],
      ['confirmed', 5, 'غزة', 0, false, [[9, 'M', 1]], '', 0],
      ['confirmed', 0, 'رام الله والبيرة', 0, false, [[11, null, 1]], 'WELCOME10', 1990],
      ['new', 2, 'الخليل والجنوب', 0, false, [[5, null, 1]], '', 0],
      ['new', 3, 'القدس', 0, false, [[0, '200مل', 1]], '', 0],
      ['refused', 4, 'رام الله والبيرة', 3, false, [[10, 'أبيض', 1]], '', 0],
      ['returned', 1, 'نابلس والشمال', 7, false, [[8, '41', 1]], '', 0],
      ['cancelled', 5, 'غزة', 2, false, [[1, null, 3]], '', 0],
    ];
    const zoneFee: Record<string, [number, number | null]> = {
      'رام الله والبيرة': [1500, 15000], 'القدس': [3000, 25000], 'نابلس والشمال': [2500, 20000],
      'الخليل والجنوب': [2500, 20000], 'غزة': [4000, null],
    };
    for (const [status, ci, zoneName, ago, collected, items, coupon, discount] of orders) {
      let subtotal = 0; let costTotal = 0;
      const lines = items.map(([pi, vname, qty]) => {
        const p = products[pi];
        const delta = vname ? (p[7].find((v) => v[0] === vname)?.[1] ?? 0) : 0;
        const unit = p[4] + delta;
        subtotal += unit * qty; costTotal += p[5] * qty;
        return { pi, vname, qty, unit };
      });
      const [feeBase, freeAbove] = zoneFee[zoneName];
      const fee = freeAbove !== null && subtotal - discount >= freeAbove ? 0 : feeBase;
      const total = subtotal - discount + fee;
      const [cname, cphone, ccity] = customers[ci];
      const orderId = Number(run(`INSERT INTO orders(store_id, customer_id, tracking_code, status, customer_name, phone, city, address, notes,
        zone_id, zone_name, coupon_code, subtotal_minor, discount_minor, delivery_fee_minor, total_minor, cost_total_minor,
        cod_collected_minor, cod_collected_at, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        storeId, customerIds[ci], trackingCode(), status, cname, cphone, ccity, 'شارع تجريبي ١، بناية خيالية',
        'طلب تجريبي خيالي', zones[zoneName], zoneName, coupon, subtotal, discount, fee, total, costTotal,
        collected ? total : 0, collected ? daysAgo(Math.max(0, ago - 1)) : null, daysAgo(ago), daysAgo(ago)).lastInsertRowid);
      for (const l of lines) {
        const p = products[l.pi];
        run(`INSERT INTO order_items(store_id, order_id, product_id, variant_id, name, variant_name, qty, unit_price_minor, unit_cost_minor, line_total_minor)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, storeId, orderId, productIds[l.pi],
          l.vname ? variantIds[`${p[0]}|${l.vname}`] : null, p[0], l.vname ?? '', l.qty, l.unit, p[5], l.unit * l.qty);
        // Keep stock believable: 'new' orders reserve; confirmed+ already decremented (seed stock is post-decrement).
        if (status === 'new') {
          if (l.vname) run('UPDATE variants SET reserved=reserved+? WHERE id=? AND store_id=?', l.qty, variantIds[`${p[0]}|${l.vname}`], storeId);
          else run('UPDATE products SET reserved=reserved+? WHERE id=? AND store_id=?', l.qty, productIds[l.pi], storeId);
        }
      }
      run('INSERT INTO checkout_sessions(store_id, session_key, customer_name, phone, cart_json, total_minor, status, completed_order_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        storeId, `seed-done-${orderId}`, cname, cphone, '[]', total, 'completed', orderId, daysAgo(ago), daysAgo(ago));
    }

    // Abandoned checkouts (started, never completed)
    const abandoned: [string, string, number, number][] = [
      ['دانا الخيالية', '970599777777', 13900, 2], ['يوسف التجريبي', '970599888888', 6500, 5], ['', '', 28900, 26],
    ];
    abandoned.forEach(([name, phone, total, hoursAgo], i) => {
      const t = new Date(Date.now() - hoursAgo * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
      run('INSERT INTO checkout_sessions(store_id, session_key, customer_name, phone, cart_json, total_minor, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        storeId, `seed-abandoned-${i}`, name, phone,
        JSON.stringify([{ name: 'منتج تجريبي', qty: 1, priceMinor: total }]), total, 'started', t, t);
    });

    run(`INSERT INTO notifications(store_id, channel, recipient, template, body, status)
      VALUES (?, 'log', '', 'seed', 'بيانات تجريبية خيالية — الإشعارات تُسجَّل فقط ولا تُرسَل', 'logged')`, storeId);
    run('INSERT INTO audit_log(store_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)',
      storeId, 'seed.demo', 'store', storeId, 'fictional demo data');
    db.exec('COMMIT');
    return true;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
