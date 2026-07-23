// BienTomado — personal tolerance engine (spec §4.4).
//
// For every logged drink that has a morning check-in attributed to it we build an
// "event": how you felt (4 sliders + optional congestion) alongside how much you
// drank and whether it was with food. Per category we blend those events into a
// personal 1–10 "te cae bien" score with a weighted moving average that leans on
// your last 5 events, and we control (lightly) for quantity so a rough category
// isn't excused just because you happened to drink little of it.
import db from './db.js';
import { CATEGORIES } from './catalog.js';

const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
const RECENT_N = 5; // last N events weigh double (spec: "peso mayor a los últimos 5")

// Raw "how you felt" for one check-in on a 1–10 digestibility scale.
function feltScore(ci) {
  const avg = (ci.head + ci.stomach + ci.sleep + ci.energy) / 4; // 1..5
  let felt = ((avg - 1) / 4) * 9 + 1; // → 1..10
  if (ci.congestion) felt -= 1.5; // congestion / flushing penalty
  return Math.max(1, Math.min(10, felt));
}

// Control for quantity: feeling bad after 4 units says less about the drink than
// feeling bad after 1. We nudge the score up with volume so the category is judged
// on how it treats you per unit, not on how much you drank.
function quantityAdjust(felt, stdUnits) {
  const adj = felt + (Number(stdUnits) - 1) * 0.4;
  return Math.max(1, Math.min(10, adj));
}

// Pull attributed events per category, newest first.
function eventsByCategory(profileId = 1) {
  const rows = db
    .prepare(
      `select l.category_key as key, l.std_units, l.with_food,
              c.head, c.stomach, c.sleep, c.energy, c.congestion, c.covered_at
         from checkin_logs cl
         join checkins c on c.id = cl.checkin_id
         join logs l     on l.id = cl.log_id
        where l.profile_id = ?
        order by c.covered_at desc`
    )
    .all(profileId);

  const byCat = {};
  for (const r of rows) {
    (byCat[r.key] ??= []).push({
      score: quantityAdjust(feltScore(r), r.std_units),
      with_food: r.with_food,
    });
  }
  return byCat;
}

function weightedAverage(events) {
  let num = 0;
  let den = 0;
  events.forEach((e, i) => {
    const w = i < RECENT_N ? 2 : 1; // events are newest-first
    num += e.score * w;
    den += w;
  });
  return den ? num / den : null;
}

// Score for a single category, with a label reflecting confidence (spec §4.4).
export function scoreForCategory(key, profileId = 1) {
  const cat = CAT_BY_KEY[key];
  const events = eventsByCategory(profileId)[key] ?? [];
  if (events.length < 3) {
    return {
      key,
      name: cat.name,
      icon: cat.icon,
      score: cat.baseline_score,
      basis: 'baseline',
      label: 'estimado general',
      events: events.length,
    };
  }
  const personal = Math.round(weightedAverage(events) * 10) / 10;
  return {
    key,
    name: cat.name,
    icon: cat.icon,
    score: personal,
    basis: 'personal',
    label: 'tu patrón personal',
    events: events.length,
  };
}

// Full personal ranking, best-tolerated first (spec §4.6 "te cae mejor / peor").
export function toleranceRanking(profileId = 1) {
  const scored = CATEGORIES.map((c) => scoreForCategory(c.key, profileId));
  return scored.sort((a, b) => b.score - a.score);
}
