# BienTomado API (Express + SQLite)

Backend for **BienTomado**, a wellness app that learns how each kind of drink
treats *you* and helps you drink **less and better** — including no/low-alcohol
(NoLo) options. It is **not** an addiction-treatment app.

## Ethical rules (baked into the product, spec §2)

- Never optimises for "how to drink more without feeling bad".
- Every recommendation carries a **moderate suggested quantity** and at least one
  concrete **NoLo alternative**.
- On a risk pattern (>14 units/week sustained, or 7+ consecutive drinking days)
  the API returns an empathetic, non-punitive care message with support resources.
- No gamification of drinking — only of moderation (alcohol-free streaks, weeks under goal).

## Getting started

```bash
npm install
npm start          # http://localhost:4000
```

DB file `bientomado.sqlite` is auto-created and git-ignored. Override the port
with `PORT`, or the DB path with `BIENTOMADO_DB`.

## Data model (`src/db.js`)

- **profiles** — onboarding: sensitivities (JSON), goal, weekly unit goal (cap 14).
- **categories** — seeded drink catalog with a transparent component profile
  (congeners / histamine / sugar / abv) and a derived `baseline_score` (1–10).
- **logs** — each logged drink, converted to standard alcohol units.
- **checkins** — morning ratings: head / stomach / sleep / energy (1–5) + congestion.
- **checkin_logs** — links a check-in to the prior night's logs so felt effects
  are attributed back to each category (the personal tolerance engine).

## How the model works

- **Baseline** (`src/catalog.js`) scores each category from its component profile —
  shown as an "estimado general" until you have data.
- **Personal tolerance** (`src/tolerance.js`) — each check-in updates the per-category
  score with a recency-weighted moving average (last 5 events weigh double),
  lightly controlling for quantity. With ≥3 events a category flips to "tu patrón personal".
- **Recommender** (`src/recommend.js`) — ranks what's available by your score, suggests
  a moderate amount (shrinking as you near your weekly goal, or a "noche libre" once
  you're over it), names what to avoid and why, adds a NoLo option and mitigation tips.
- **Analytics** (`src/analytics.js`) — weekly units vs goal, 4-week trend, alcohol-free
  streak, a highlighted insight, and the risk check.

## Endpoints

| Method | Path                | Purpose                                        |
|--------|---------------------|------------------------------------------------|
| GET    | `/health`           | Liveness                                       |
| GET    | `/profile`          | Current profile                                |
| PUT    | `/profile`          | Save onboarding (sensitivities, goal, weekly)  |
| GET    | `/categories`       | Catalog + your personal score per category     |
| POST   | `/logs`             | Log a drink                                    |
| GET    | `/logs?days=30`     | Recent logs                                    |
| DELETE | `/logs/:id`         | Remove a log                                   |
| GET    | `/checkins/pending` | Last night's logs awaiting a check-in          |
| POST   | `/checkins`         | Submit a morning check-in                      |
| GET    | `/tolerance`        | Personal ranking, best-tolerated first         |
| POST   | `/recommend`        | "¿Qué tomo hoy?" — `{ occasion, available[] }` |
| GET    | `/dashboard`        | Weekly stats, trend, insight, streak, risk     |

Single-profile MVP (no auth), CORS open for dev.
