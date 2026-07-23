// BienTomado API — Express + SQLite.
// A wellness app that learns how each kind of drink treats YOU and helps you
// drink less and better. See spec §2 for the non-negotiable ethical rules.
import express from 'express';
import cors from 'cors';
import db, { computeStdUnits } from './src/db.js';
import { CATEGORIES } from './src/catalog.js';
import { scoreForCategory, toleranceRanking } from './src/tolerance.js';
import { dashboard } from './src/analytics.js';
import { recommend } from './src/recommend.js';

const PROFILE_ID = 1; // single-profile MVP (no auth), like the original demo
const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

const app = express();
app.use(cors());
app.use(express.json());

const wrap = (fn) => (req, res) => {
  try { fn(req, res); }
  catch (e) { res.status(400).json({ error: e.message }); }
};

app.get('/health', (_req, res) => res.json({ ok: true, app: 'bientomado' }));

// ---- Onboarding / profile (spec §4.1) -------------------------------------
app.get('/profile', wrap((_req, res) => {
  const p = db.prepare('select * from profiles where id = ?').get(PROFILE_ID);
  res.json({ ...p, sensitivities: JSON.parse(p.sensitivities || '[]') });
}));

app.put('/profile', wrap((req, res) => {
  const { sensitivities = [], goal = null, weekly_goal = 7, onboarded = 1 } = req.body;
  const capped = Math.max(1, Math.min(14, Number(weekly_goal) || 7)); // selector ceiling 14
  db.prepare(
    `update profiles set sensitivities=?, goal=?, weekly_goal=?, onboarded=? where id=?`
  ).run(JSON.stringify(sensitivities), goal, capped, onboarded ? 1 : 0, PROFILE_ID);
  const p = db.prepare('select * from profiles where id = ?').get(PROFILE_ID);
  res.json({ ...p, sensitivities: JSON.parse(p.sensitivities || '[]') });
}));

// ---- Catalog with personal tolerance scores (spec §4.2, §4.4) -------------
app.get('/categories', wrap((_req, res) => {
  const enriched = CATEGORIES.map((c) => ({ ...c, personal: scoreForCategory(c.key, PROFILE_ID) }));
  res.json(enriched);
}));

// ---- Drink logging (spec §4.2) --------------------------------------------
app.post('/logs', wrap((req, res) => {
  const { category_key, quantity = 1, serving_type = 'copa',
    with_food = null, occasion = null, consumed_at = null } = req.body;
  const cat = CAT_BY_KEY[category_key];
  if (!cat) throw new Error(`Unknown category: ${category_key}`);
  const std_units = computeStdUnits(cat, quantity, serving_type);
  const info = db.prepare(
    `insert into logs (profile_id,category_key,quantity,serving_type,std_units,with_food,occasion,consumed_at)
     values (?,?,?,?,?,?,?,coalesce(?, datetime('now')))`
  ).run(PROFILE_ID, category_key, quantity, serving_type, std_units,
    with_food === null ? null : with_food ? 1 : 0, occasion, consumed_at);
  res.json({ id: info.lastInsertRowid, std_units });
}));

app.get('/logs', wrap((req, res) => {
  const days = Number(req.query.days) || 30;
  const rows = db.prepare(
    `select l.*, c.name, c.icon from logs l join categories c on c.key = l.category_key
      where l.profile_id = ? and l.consumed_at >= datetime('now', ?)
      order by l.consumed_at desc`
  ).all(PROFILE_ID, `-${days} days`);
  res.json(rows);
}));

app.delete('/logs/:id', wrap((req, res) => {
  db.prepare('delete from logs where id=? and profile_id=?').run(req.params.id, PROFILE_ID);
  res.json({ ok: true });
}));

// ---- Morning check-in (spec §4.3) -----------------------------------------
// Logs from the last ~2 days not yet covered by any check-in.
app.get('/checkins/pending', wrap((_req, res) => {
  const rows = db.prepare(
    `select l.*, c.name, c.icon from logs l join categories c on c.key = l.category_key
      where l.profile_id = ? and l.std_units > 0
        and l.consumed_at >= datetime('now','-2 days')
        and l.id not in (select log_id from checkin_logs)
      order by l.consumed_at desc`
  ).all(PROFILE_ID);
  res.json(rows);
}));

app.post('/checkins', wrap((req, res) => {
  const { head, stomach, sleep, energy, congestion = 0, log_ids = [] } = req.body;
  for (const v of [head, stomach, sleep, energy]) {
    if (!(v >= 1 && v <= 5)) throw new Error('Sliders must be 1–5');
  }
  const insert = db.transaction(() => {
    const info = db.prepare(
      `insert into checkins (profile_id,head,stomach,sleep,energy,congestion)
       values (?,?,?,?,?,?)`
    ).run(PROFILE_ID, head, stomach, sleep, energy, congestion ? 1 : 0);
    const link = db.prepare('insert or ignore into checkin_logs (checkin_id,log_id) values (?,?)');
    for (const lid of log_ids) link.run(info.lastInsertRowid, lid);
    return info.lastInsertRowid;
  });
  res.json({ id: insert() });
}));

// ---- Personal tolerance ranking (spec §4.4, §4.6) -------------------------
app.get('/tolerance', wrap((_req, res) => res.json(toleranceRanking(PROFILE_ID))));

// ---- Recommender (spec §4.5) ----------------------------------------------
app.post('/recommend', wrap((req, res) => res.json(recommend(req.body || {}, PROFILE_ID))));

// ---- Weekly dashboard (spec §4.6) -----------------------------------------
app.get('/dashboard', wrap((_req, res) => res.json(dashboard(PROFILE_ID))));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`BienTomado API on http://localhost:${PORT}`));

export default app;
