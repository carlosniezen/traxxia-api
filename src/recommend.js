// BienTomado — "¿Qué tomo hoy?" recommender (spec §4.5).
//
// Ethical rules baked in (spec §2): every recommendation carries a MODERATE
// suggested quantity and at least one concrete NoLo alternative. We never optimise
// for drinking more without consequences — the suggested amount only shrinks as you
// approach your weekly goal, and once you're over it tonight is framed as a free night.
import db from './db.js';
import { CATEGORIES, NOLO_SUGGESTIONS } from './catalog.js';
import { scoreForCategory, toleranceRanking } from './tolerance.js';
import { unitsInWindow } from './analytics.js';

const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

function moderateQuantity(profileId = 1) {
  const profile = db.prepare('select * from profiles where id = ?').get(profileId);
  const remaining = profile.weekly_goal - unitsInWindow(7, profileId);
  if (remaining <= 0) {
    return { units: 0, free_night: true,
      note: 'Ya alcanzaste tu meta de la semana. ¿Y si esta noche la haces libre de alcohol?' };
  }
  const units = Math.max(1, Math.min(2, Math.floor(remaining)));
  return { units, free_night: false,
    note: `Te quedan ~${Math.round(remaining * 10) / 10} unidades para tu meta semanal.` };
}

function mitigationTips(occasion, sensitivities) {
  const tips = ['Come algo antes o mientras tomas.', 'Alterna cada trago con un vaso de agua.'];
  if (sensitivities.includes('poor_sleep')) tips.push('Evita tomar después de las 9 pm para dormir mejor.');
  if (sensitivities.includes('stomach_acidity')) tips.push('Evita el estómago vacío y los tragos muy dulces o cítricos.');
  if (sensitivities.includes('hangover_headache')) tips.push('Prioriza destilados claros y baja los que tienen más congéneres.');
  if (sensitivities.includes('congestion_flushing')) tips.push('El vino tinto y la cerveza suelen disparar la congestión: modéralos.');
  if (occasion === 'fiesta') tips.push('En fiesta larga, marca un tope antes de empezar y respétalo.');
  return tips.slice(0, 4);
}

function noloPick() {
  const i = new Date().getDate() % NOLO_SUGGESTIONS.length;
  return NOLO_SUGGESTIONS[i];
}

export function recommend({ occasion = 'casa', available = [] } = {}, profileId = 1) {
  const profile = db.prepare('select * from profiles where id = ?').get(profileId);
  const sensitivities = JSON.parse(profile.sensitivities || '[]');

  // Candidate pool: what's available (minus NoLo, handled separately) or everything.
  const poolKeys = (available.length
    ? available
    : CATEGORIES.map((c) => c.key)
  ).filter((k) => CAT_BY_KEY[k] && !CAT_BY_KEY[k].is_nolo);

  const ranked = poolKeys
    .map((k) => scoreForCategory(k, profileId))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const worst = ranked.length > 1 ? ranked[ranked.length - 1] : null;
  const qty = moderateQuantity(profileId);

  const bestCat = best ? CAT_BY_KEY[best.key] : null;
  const worstCat = worst ? CAT_BY_KEY[worst.key] : null;

  return {
    occasion,
    pick: best && {
      ...best,
      why: best.basis === 'personal'
        ? `Es la que mejor te ha caído (${best.score}/10 según tus check-ins).`
        : `Es de las más amables en general (${best.score}/10 estimado).`,
      suggested: qty.free_night
        ? { units: 0, text: qty.note }
        : { units: qty.units,
            text: `Hasta ${qty.units} ${qty.units === 1 ? 'unidad' : 'unidades'} (${qty.note})` },
    },
    avoid: worst && {
      ...worst,
      why: `${worstCat.tags}.` +
        (worst.basis === 'personal'
          ? ` Además a ti te ha caído peor (${worst.score}/10).`
          : ` Suele caer más pesado (${worst.score}/10 estimado).`),
    },
    nolo_alternative: noloPick(),
    tips: mitigationTips(occasion, sensitivities),
    free_night: qty.free_night,
  };
}

export { toleranceRanking };
