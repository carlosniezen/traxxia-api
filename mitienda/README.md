# MiTienda API

E-commerce store-builder backend inspired by [MiTienda.pe](https://mitienda.pe) —
create a branded virtual store, manage a product catalog and inventory, take
orders (online checkout), apply coupons, and run everything from a merchant
admin panel.

Built with **Express 5 + SQLite** (`better-sqlite3`). Self-contained: schema and
demo data are created automatically on first boot.

## Getting started

```bash
cd mitienda
npm install
npm start          # http://localhost:4100
```

The database (`mitienda.sqlite`) is created and seeded on first run. To re-seed
manually: `npm run seed`.

Configuration via env vars:
- `PORT` — API port (default `4100`)
- `MITIENDA_DB` — path to the SQLite file

## Demo credentials

Merchant admin: **admin@mitienda.pe** / **admin123**

Seeded coupons: `BIENVENIDA10` (10% off), `ENVIOGRATIS` (S/15 off over S/100).

## Data model

`store` (single-row branding) · `categories` · `products` · `coupons` ·
`orders` + `order_items` · `admin_users` + `sessions`.
Prices are stored as **integer cents** to avoid floating-point errors.

## API

### Public storefront (`/api`)
| Method | Path | Description |
|--------|------|-------------|
| GET  | `/store` | Store branding + categories |
| GET  | `/products` | List active products (`?category=&q=&featured=`) |
| GET  | `/products/:slug` | Single product |
| POST | `/coupons/validate` | Validate a coupon `{ code, subtotal }` |
| POST | `/orders` | Create an order (checkout) |

Checkout re-resolves prices server-side, validates coupons and stock, applies a
simple shipping rule (free over S/100, else S/10), and decrements inventory in a
transaction.

### Admin (`/api/admin`, Bearer token)
`POST /login` · `POST /logout` · `GET /me` · `GET /stats` ·
`GET/POST/PUT/DELETE /products` · `GET/POST/PUT/DELETE /categories` ·
`GET /orders`, `GET /orders/:id`, `PUT /orders/:id/status` ·
`PUT /store` · `GET/POST/PUT/DELETE /coupons`

Auth: `POST /login` returns a token; send it as `Authorization: Bearer <token>`.

## Notes
- CORS is open for development.
- Passwords are hashed with scrypt; tokens are random and stored in `sessions`.
- This is a standalone project inside the repo — it does not touch the existing
  Traxxia agenda API.
