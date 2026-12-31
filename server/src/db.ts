import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries store_id and every query in app.ts is scoped by it.
const MIGRATIONS: string[] = [`
CREATE TABLE stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS',
  brand_color TEXT NOT NULL DEFAULT '#7c3aed', whatsapp TEXT NOT NULL DEFAULT '',
  cod_enabled INTEGER NOT NULL DEFAULT 1, cod_note TEXT NOT NULL DEFAULT 'الدفع نقدًا عند الاستلام',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '🛍️', sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  category_id INTEGER REFERENCES categories(id), name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '🛍️',
  gradient TEXT NOT NULL DEFAULT 'violet', price_minor INTEGER NOT NULL DEFAULT 0,
  cost_minor INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  product_id INTEGER NOT NULL REFERENCES products(id), name TEXT NOT NULL,
  price_delta_minor INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0, sku TEXT NOT NULL DEFAULT ''
);
CREATE TABLE coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'percent', value INTEGER NOT NULL DEFAULT 10,
  min_order_minor INTEGER NOT NULL DEFAULT 0, expires_at TEXT,
  usage_limit INTEGER, used_count INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (store_id, code)
);
CREATE TABLE zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL, fee_minor INTEGER NOT NULL DEFAULT 0, free_above_minor INTEGER,
  eta TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (store_id, phone)
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  customer_id INTEGER REFERENCES customers(id), tracking_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', customer_name TEXT NOT NULL, phone TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  zone_id INTEGER REFERENCES zones(id), zone_name TEXT NOT NULL DEFAULT '',
  coupon_code TEXT NOT NULL DEFAULT '', subtotal_minor INTEGER NOT NULL DEFAULT 0,
  discount_minor INTEGER NOT NULL DEFAULT 0, delivery_fee_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0, cost_total_minor INTEGER NOT NULL DEFAULT 0,
  cod_collected_minor INTEGER NOT NULL DEFAULT 0, cod_collected_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (store_id, tracking_code)
);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER REFERENCES products(id),
  variant_id INTEGER REFERENCES variants(id), name TEXT NOT NULL, variant_name TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL, unit_price_minor INTEGER NOT NULL, unit_cost_minor INTEGER NOT NULL DEFAULT 0,
  line_total_minor INTEGER NOT NULL
);
CREATE TABLE checkout_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  session_key TEXT NOT NULL, customer_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  cart_json TEXT NOT NULL DEFAULT '[]', total_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'started', completed_order_id INTEGER REFERENCES orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (store_id, session_key)
);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL REFERENCES stores(id),
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_products_store ON products(store_id, active);
CREATE INDEX idx_variants_store ON variants(store_id, product_id);
CREATE INDEX idx_orders_store ON orders(store_id, status, created_at);
CREATE INDEX idx_items_store ON order_items(store_id, order_id);
CREATE INDEX idx_customers_store ON customers(store_id);
CREATE INDEX idx_checkout_store ON checkout_sessions(store_id, status);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
