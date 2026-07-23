// BienTomado — weekly dashboard, moderation streaks & risk detection (spec §4.6, §2).
import db from './db.js';
import { CATEGORIES, SUPPORT_RESOURCES } from './catalog.js';

const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
const DIMENSIONS = [
  { key: 'sleep', verb: 'duermes' },
  { key: 'head', verb: 'amaneces con la cabeza' },
  { key: 'stomach', verb: 'sientes el estómago' },
  { key: 'energy', verb: 'tienes energía' },
];

const DAY = 86400000;

// Standard units consumed within a rolling window ending now.
function unitsInWindow(days, profileId = 1) {
  const row = db
    .prepare(
      `select coalesce(sum(std_units),0) as u from logs
        where profile_id = ? and consumed_at >= datetime('now', ?)`
    )
    .get(profileId, `-${days} days`);
  return Math.round(row.u * 10) / 10;
}

// Consecutive alcohol-free days ending today. NoLo (0 units) does not break it.
function freeStreak(profileId = 1) {
  const rows = db
    .prepare(
      `select distinct date(consumed_at) as d from logs
        where profile_id = ? and std_units > 0 order by d desc`
    )
    .all(profileId);
  const drinkingDays = new Set(rows.map((r) => r.d));
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.now() - i * DAY).toISOString().slice(0, 10);
    if (drinkingDays.has(d)) break;
    streak++;
  }
  return streak;
}

// 4-week trend: standard units per 7-day bucket, oldest → newest.
function fourWeekTrend(profileId = 1) {
  const out = [];
  for (let w = 3; w >= 0; w--) {
    const row = db
      .prepare(
        `select coalesce(sum(std_units),0) as u from logs
          where profile_id = ?
            and consumed_at >= datetime('now', ?)
            and consumed_at <  datetime('now', ?)`
      )
      .get(profileId, `-${(w + 1) * 7} days`, `-${w * 7} days`);
    out.push(Math.round(row.u * 10) / 10);
  }
  return out; // [3 weeks ago, 2, 1, this week]
}

// Highlighted insight: the category most associated with a worse morning on some
// dimension (spec example: "las noches con cóctel dulce duermes 1.2 puntos peor").
function highlightInsight(profileId = 1) {
  const rows = db
    .prepare(
      `select l.category_key as key, c.head, c.stomach, c.sleep, c.energy
         from checkin_logs cl
         join checkins c on c.id = cl.checkin_id
         join logs l     on l.id = cl.log_id
        where l.profile_id = ?`
    )
    .all(profileId);
  if (rows.length < 4) return null;

  const overall = {};
  DIMENSIONS.forEach((d) => {
    overall[d.key] = rows.reduce((s, r) => s + r[d.key], 0) / rows.length;
  });

  let best = null; // biggest negative gap vs the overall average
  const byCat = {};
  rows.forEach((r) => (byCat[r.key] ??= []).push(r));
  for (const [key, evs] of Object.entries(byCat)) {
    if (evs.length < 2) continue;
    for (const d of DIMENSIONS) {
      const avg = evs.reduce((s, r) => s + r[d.key], 0) / evs.length;
      const gap = overall[d.key] - avg; // positive → worse than usual
      if (gap > 0.5 && (!best || gap > best.gap)) {
        best = { key, dim: d, gap: Math.round(gap * 10) / 10 };
      }
    }
  }
  if (!best) return null;
  const cat = CAT_BY_KEY[best.key];
  return {
    text: `Las noches con ${cat.name.toLowerCase()} ${best.dim.verb} ${best.gap} ` +
      `${best.gap === 1 ? 'punto' : 'puntos'} peor que tu promedio.`,
    category_key: best.key,
  };
}

// Risk pattern (spec §2): >14 units/week sustained, or 7+ consecutive drinking days.
function riskCheck(profileId = 1) {
  const lastWeek = unitsInWindow(7, profileId);
  const prevWeek = db
    .prepare(
      `select coalesce(sum(std_units),0) as u from logs
        where profile_id = ? and consumed_at >= datetime('now','-14 days')
          and consumed_at < datetime('now','-7 days')`
    )
    .get(profileId).u;
  const sustainedHeavy = lastWeek > 14 && prevWeek > 14;

  const drinkingDays = new Set(
    db
      .prepare(
        `select distinct date(consumed_at) as d from logs
          where profile_id = ? and std_units > 0
            and consumed_at >= datetime('now','-7 days')`
      )
      .all(profileId)
      .map((r) => r.d)
  );
  const dailyForAWeek = drinkingDays.size >= 7;

  if (!sustainedHeavy && !dailyForAWeek) return { at_risk: false };
  return {
    at_risk: true,
    reason: sustainedHeavy ? 'sustained_heavy' : 'daily_consumption',
    ...SUPPORT_RESOURCES,
  };
}

export function dashboard(profileId = 1) {
  const profile = db.prepare('select * from profiles where id = ?').get(profileId);
  const weekUnits = unitsInWindow(7, profileId);
  return {
    week_units: weekUnits,
    weekly_goal: profile.weekly_goal,
    over_goal: weekUnits > profile.weekly_goal,
    trend: fourWeekTrend(profileId),
    free_streak: freeStreak(profileId),
    insight: highlightInsight(profileId),
    risk: riskCheck(profileId),
  };
}

export { unitsInWindow, freeStreak, riskCheck };
