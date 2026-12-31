# Matjar · متجر 🛍️

[![CI](https://github.com/futuremind-ps/matjar/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/matjar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-violet.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.5-green.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue.svg)](https://www.typescriptlang.org)

**The Arabic-first cash-on-delivery storefront. Your shop, your link, orders on WhatsApp-ready rails.**

Most e-commerce platforms assume cards, English, and customers who pay upfront. Across Palestine and MENA, commerce actually runs on **cash on delivery (COD)**, Arabic, phone numbers, and WhatsApp. Matjar is built for that reality: a merchant gets a public shop link (`/shop/your-slug`), customers order with name + mobile + address and pay at the door, and the merchant runs the whole COD pipeline — confirmation, shipping, door refusals, returns, cash reconciliation, and abandoned-cart recovery — from one Arabic RTL dashboard.

FutureMind flagship #17 · [العربية](README.ar.md)

## Features

- **Public storefront** `/shop/:slug` — Arabic search (normalization-aware: `ارغان` finds `أرغان`), category filter, variant picker (size/color with price deltas and per-variant stock), localStorage cart, COD checkout with Palestinian/MENA phone validation (Arabic-Indic digits accepted), coupon apply, delivery-zone fees with free-shipping thresholds, order confirmation with tracking code, and order tracking by code + phone.
- **COD order pipeline** — `new → confirmed → shipped → delivered`, with `refused` (at the door), `returned`, and `cancelled` branches. Invalid transitions are rejected by a pure state machine.
- **Honest stock** — reserved on order placement, decremented on confirmation, released on cancel/refusal before confirmation, restocked on refusal/return after. All transactional.
- **Cash reconciliation** — expected COD vs actually collected, per day and overall, with the discrepancy front and center. Mark cash collected per order.
- **Refusal analytics** — refusal/return rate, conversion from checkout starts, AOV, gross profit and margin (cost vs price), top products, low-stock alerts.
- **Abandoned checkout recovery** — checkout starts are recorded; carts idle >30 minutes appear in a recovery list ordered by reachability and value, with a ready-to-copy Arabic WhatsApp message.
- **WhatsApp templates, copy-only** — every order status generates an Arabic message you copy and paste into WhatsApp yourself. Matjar **never sends messages** and never claims to; the notification layer is a log-only channel abstraction a real WhatsApp Business/SMS provider can plug into later.
- **Coupons** — percent/fixed, minimum order, expiry, usage limits, active flag, Arabic validation messages.
- **Delivery zones** — per-zone fee, free-above threshold, ETA text.
- **Customers** — order history and refusal/return history per customer (know who refuses at the door before you ship).
- **Reports** — orders/products/customers CSV with UTF-8 BOM so Excel renders Arabic correctly.
- **Multi-tenant** — every query scoped by `store_id`; scrypt password hashing, HS256 signed tokens.
- **PWA** — installable, RTL, violet-and-white identity, mobile bottom navigation, print styles for order slips, QR code for your shop link.

## The domain engine

All business rules live in a pure, dependency-free module — [`server/src/domain.ts`](server/src/domain.ts) — unit-tested without a database or HTTP:

- Cart pricing with variant deltas (integer minor units everywhere; no floats for money)
- Coupon validation with reason codes + Arabic messages
- Delivery fees and free-shipping thresholds
- Stock model (`reserve / decrement / release / restock`) derived from status transitions
- Order state machine
- Analytics: refusal rate, conversion, AOV, expected vs collected COD, profit margin, top products
- COD reconciliation grouped by day
- Abandoned-checkout detection and recovery ordering
- Phone normalization/validation (970/972 mobiles, `٠٥٩٩…` digits), Arabic normalization search, slug rules, tracking codes, CSV BOM, WhatsApp templates

## Quickstart

Requires Node ≥ 22.5 (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev        # API on :4000, web on :5173 (proxied)
```

Production:

```bash
npm run build
npm start          # serves API + built client on PORT (default 4000)
```

Docker:

```bash
docker compose up --build
```

### Demo

On an empty database Matjar seeds a **fictional** Arabic demo store («متجر الياسمين», 12 products, coupons, zones, orders across every status, abandoned checkouts). Disable with `SEED_DEMO=0`.

- Dashboard login: `demo@matjar.app` / `demo1234`
- Storefront: `/shop/matjar-demo`
- Try coupon `WELCOME10`

All demo names, products, and customers are invented. **Change the demo password / disable the seed before real use.**

## API

| Method | Route | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | – | Health check |
| POST | `/api/auth/register` | – | Create store + owner (`storeName`, `name`, `email`, `password`, optional `slug`) |
| POST | `/api/auth/login` · `/api/auth/logout` | –/✓ | Session token (HS256, 7 days) |
| GET | `/api/auth/me` · `/api/store` · PUT `/api/store` | ✓ | Profile / store settings (branding, currency, WhatsApp, COD) |
| GET | `/api/store/qr` | ✓ | Shop-link QR code (data URL) |
| CRUD | `/api/categories` | ✓ | Categories |
| CRUD | `/api/products` | ✓ | Products with embedded variants, cost/price/margin, stock |
| CRUD | `/api/coupons` · `/api/zones` | ✓ | Coupons, delivery zones |
| GET | `/api/customers` · `/api/customers/:id` | ✓ | Customers with order + refusal history |
| GET | `/api/orders?status=&q=` · `/api/orders/:id` | ✓ | Orders pipeline (+ WhatsApp template) |
| POST | `/api/orders/:id/transition` | ✓ | `{to}` status transition with stock effects |
| POST | `/api/orders/:id/collect` | ✓ | Mark COD cash collected |
| GET | `/api/abandoned` · POST `/api/abandoned/:id/contacted` · `/recovered` | ✓ | Recovery list |
| GET | `/api/dashboard?days=30` | ✓ | Sales, conversion, refusal rate, COD, low stock, top products |
| GET | `/api/reports/{orders,products,customers}.csv` | ✓ | CSV (UTF-8 BOM) |
| GET | `/api/notifications` · `/api/audit` | ✓ | Notification log + audit log |
| GET | `/api/public/shop/:slug?q=` | – | Public storefront (no cost/private data) |
| POST | `/api/public/shop/:slug/checkout-start` | – | Record checkout start (abandoned detection) |
| POST | `/api/public/shop/:slug/coupon` | – | Validate coupon against a subtotal |
| POST | `/api/public/shop/:slug/orders` | – | Place a COD order → tracking code |
| GET | `/api/public/shop/:slug/track?code=&phone=` | – | Track an order (both must match) |

Public endpoints are rate-limited and return generic errors; tracking never reveals addresses or other customers' data.

## Configuration

See [`.env.example`](.env.example): `PORT`, `DB_PATH`, `JWT_SECRET` (set a long random value in production), `SEED_DEMO`.

## Tests

```bash
npm run typecheck   # strict TypeScript, server + client
npm test            # domain unit tests + API integration (auth, isolation, stock, coupons, privacy, CSV BOM…)
npm run build
```

## Roadmap

- WhatsApp Business API / SMS notification channel implementations (behind the existing channel interface)
- Product photos (upload) alongside emoji/gradient visuals
- Courier integrations and printable shipping labels
- Multi-user roles per store (staff vs owner)
- Online payment gateways as an option next to COD — never instead of it

## Honest limitations

- **No message sending.** WhatsApp is template-copy only; notifications are logged, not delivered.
- **No online payments** — COD only in v0.1.0, by design.
- **No product images** yet — emoji/gradient placeholders (zero external assets).
- Single-file SQLite: great for one merchant or a small fleet of shops on one server; not a horizontally-scaled SaaS backend.
- Rate limiting is in-memory per process.
- The demo seed is fictional and must be disabled/changed before production use.

## License

MIT © FutureMind Technologies — see [LICENSE](LICENSE). Contributions welcome: [CONTRIBUTING.md](CONTRIBUTING.md) (never commit real customer data).
