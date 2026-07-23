cat > README.md <<'EOF'
# Traxxia API (Express + SQLite)

Minimal REST API for Execution (projects) and Monitoring (watchers).

## Getting started
npm install
npm start
# http://localhost:4000

## Endpoints

### Strategic Agenda (S.T.R.A.T.E.G.I.C. framework)
- GET    /agenda-items  (personal agenda; filters: ?date=2026-07-23 or ?from=...&to=...)
- POST   /agenda-items  (date, title, start_time, end_time, pillar_id, done, notes)
- PUT    /agenda-items/:id
- DELETE /agenda-items/:id
- GET    /agenda        (all 9 pillars, each with its initiatives)
- GET    /pillars
- PUT    /pillars/:id   (edit pillar wording to match the model)
- GET    /initiatives   (filters: ?pillar_id=1&status=In%20Progress)
- POST   /initiatives   (strategic bets: title, owner, status, hypothesis, expected_result, due_date, notes)
- PUT    /initiatives/:id
- DELETE /initiatives/:id

The 9 pillars are seeded with editable default wording on first run.

### Projects
- GET    /projects
- POST   /projects
- PUT    /projects/:id
- DELETE /projects/:id

### Watchers
- GET    /watchers  (filters: ?status=Warning&type=internal)
- POST   /watchers
- PUT    /watchers/:id
- DELETE /watchers/:id

## Notes
- DB file: db.sqlite (auto-created; do not commit)
- CORS open for dev; add validation before prod
