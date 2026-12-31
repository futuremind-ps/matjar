# Contributing to Matjar

Thanks for helping build Arabic-first, cash-on-delivery commerce tooling.

## Ground rules

- **Never commit real customer data.** No real names, phone numbers, addresses, orders, screenshots of real shops, production databases, or `.env` files. Demo/seed data must be clearly fictional.
- Keep the domain engine (`server/src/domain.ts`) pure and dependency-free; new business rules belong there with unit tests.
- Money is always integer minor units. Every tenant query must be scoped by `store_id`.
- WhatsApp stays template-copy only unless a real provider integration is reviewed end-to-end — never claim a message was sent when it was only logged.
- Arabic-first UI: new strings in Arabic, RTL-safe layout, and update `README.ar.md` when features change.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

All three gates (typecheck, tests, build) must pass. Add tests for new domain rules and API behavior, including tenant-isolation cases for new endpoints.

## Pull requests

Small, focused PRs with a clear description of the merchant problem being solved. By contributing you agree your work is licensed under MIT.
