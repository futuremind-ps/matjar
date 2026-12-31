# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies maintainers (open a minimal issue asking for a private channel — do not post exploit details, credentials, or real customer data publicly). We will acknowledge, investigate, and credit reporters who wish to be named.

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens and customer phone numbers must never travel over plain HTTP on the public internet.
- Back up the SQLite database file (`DB_PATH`) regularly; it contains your customers' names, phones, and addresses. Treat backups as sensitive personal data.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Matjar stores customer contact details needed for COD delivery. Public endpoints are rate-limited, tracking requires both the tracking code and the customer's phone, and public responses never include cost prices or other customers' data. WhatsApp templates are copy-only; no messages are sent by the software.
