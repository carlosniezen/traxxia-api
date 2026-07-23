// BienTomado — drink catalog & baseline "digestibility" model (spec §4.2, §6)
//
// Each category carries a transparent component profile scored 0–3 (3 = worst):
//   congeners  — fusel oils / byproducts of fermentation & ageing (dark/aged spirits high)
//   histamine  — histamines & tannins (red wine, beer high)
//   sugar      — residual/added sugar (sweet cocktails, liqueurs high)
//   abv        — potency relative to a typical serving
//
// baseline_score (1–10, 10 = gentlest / best generally tolerated) is DERIVED from
// those components so the "why" is always explainable to the user. This is the
// "estimado general" shown before we have ≥3 personal check-ins for a category.
//
// units_per_serving = standard alcohol units in one typical serving of the
// default serving type (copa / trago / lata). A standard unit ≈ one "trago estándar".
// botella_multiplier scales a shared bottle relative to that serving.

const WEIGHTS = { congeners: 1.2, histamine: 1.0, sugar: 0.9, abv: 0.8 };
// Max possible weighted penalty, used to normalise onto a 1–10 scale.
const MAX_PENALTY = 3 * (WEIGHTS.congeners + WEIGHTS.histamine + WEIGHTS.sugar + WEIGHTS.abv);

export function baselineScore({ congeners, histamine, sugar, abv }) {
  const penalty =
    congeners * WEIGHTS.congeners +
    histamine * WEIGHTS.histamine +
    sugar * WEIGHTS.sugar +
    abv * WEIGHTS.abv;
  const score = 10 - (penalty / MAX_PENALTY) * 9; // maps 0→10, MAX→1
  return Math.round(Math.max(1, Math.min(10, score)) * 10) / 10;
}

// key, name (es), icon, is_nolo, units_per_serving, botella_multiplier, components, why
const RAW = [
  { key: 'vino_tinto', name: 'Vino tinto', icon: '🍷', units: 1.0, botella: 5,
    c: { congeners: 2, histamine: 3, sugar: 1, abv: 1 },
    tags: ['histaminas altas', 'taninos', 'sulfitos'] },
  { key: 'vino_blanco', name: 'Vino blanco', icon: '🥂', units: 1.0, botella: 5,
    c: { congeners: 1, histamine: 1, sugar: 1, abv: 1 },
    tags: ['menos histaminas que el tinto'] },
  { key: 'espumante', name: 'Espumante', icon: '🍾', units: 1.0, botella: 5,
    c: { congeners: 1, histamine: 1, sugar: 2, abv: 1 },
    tags: ['las burbujas aceleran la absorción', 'azúcar'] },
  { key: 'cerveza', name: 'Cerveza', icon: '🍺', units: 1.0, botella: 1.5,
    c: { congeners: 1, histamine: 2, sugar: 1, abv: 0 },
    tags: ['volumen / hinchazón', 'gluten'] },
  { key: 'pisco', name: 'Pisco', icon: '🥃', units: 1.0, botella: 12,
    c: { congeners: 1, histamine: 1, sugar: 0, abv: 2 },
    tags: ['destilado de uva'] },
  { key: 'tequila_agave', name: 'Tequila 100% agave', icon: '🌵', units: 1.0, botella: 12,
    c: { congeners: 1, histamine: 1, sugar: 0, abv: 2 },
    tags: ['agave puro, más limpio'] },
  { key: 'tequila_mixto', name: 'Tequila mixto', icon: '🥃', units: 1.0, botella: 12,
    c: { congeners: 2, histamine: 1, sugar: 2, abv: 2 },
    tags: ['azúcares añadidos', 'más congéneres'] },
  { key: 'mezcal', name: 'Mezcal', icon: '🫗', units: 1.0, botella: 12,
    c: { congeners: 2, histamine: 1, sugar: 0, abv: 2 },
    tags: ['congéneres del ahumado'] },
  { key: 'whisky', name: 'Whisky', icon: '🥃', units: 1.0, botella: 15,
    c: { congeners: 3, histamine: 1, sugar: 0, abv: 2 },
    tags: ['añejado: muchos congéneres'] },
  { key: 'ron', name: 'Ron', icon: '🍹', units: 1.0, botella: 15,
    c: { congeners: 2, histamine: 1, sugar: 2, abv: 2 },
    tags: ['oscuro / azúcar'] },
  { key: 'vodka', name: 'Vodka', icon: '🍸', units: 1.0, botella: 15,
    c: { congeners: 0, histamine: 0, sugar: 0, abv: 2 },
    tags: ['el más limpio en congéneres'] },
  { key: 'gin', name: 'Gin', icon: '🍸', units: 1.0, botella: 15,
    c: { congeners: 1, histamine: 0, sugar: 0, abv: 2 },
    tags: ['claro, botánicos'] },
  { key: 'coctel_dulce', name: 'Cóctel dulce', icon: '🍹', units: 1.5, botella: 1,
    c: { congeners: 2, histamine: 1, sugar: 3, abv: 1 },
    tags: ['bomba de azúcar', 'peor sueño'] },
  { key: 'coctel_seco', name: 'Cóctel seco', icon: '🍸', units: 1.5, botella: 1,
    c: { congeners: 1, histamine: 1, sugar: 1, abv: 2 },
    tags: ['spirit-forward, menos azúcar'] },
  { key: 'nolo', name: 'Sin / bajo alcohol (NoLo)', icon: '🧉', units: 0, botella: 1,
    c: { congeners: 0, histamine: 0, sugar: 1, abv: 0 },
    tags: ['la opción más amable'] },
];

export const CATEGORIES = RAW.map((r) => ({
  key: r.key,
  name: r.name,
  icon: r.icon,
  is_nolo: r.key === 'nolo' ? 1 : 0,
  units_per_serving: r.units,
  botella_multiplier: r.botella,
  congeners: r.c.congeners,
  histamine: r.c.histamine,
  sugar: r.c.sugar,
  abv: r.c.abv,
  baseline_score: baselineScore(r.c),
  tags: r.tags.join(' · '),
}));

// A concrete NoLo suggestion to pair with any recommendation (spec ethical rule).
export const NOLO_SUGGESTIONS = [
  'una cerveza sin alcohol bien fría',
  'un agua tónica con limón y romero',
  'un "spritz" sin alcohol (soda + bíter sin alcohol + naranja)',
  'kombucha seca o un té helado sin azúcar',
  'agua mineral con gas, hielo y un twist de cítrico',
];

// Empathetic, non-punitive support resources shown on a risk pattern (spec §2).
export const SUPPORT_RESOURCES = {
  message:
    'Notamos que últimamente vienes tomando bastante seguido. No pasa nada — solo ' +
    'queremos que estés bien. Si quieres bajar el ritmo, aquí tienes algo de apoyo, ' +
    'sin juicios.',
  links: [
    { label: 'OMS — Alcohol y salud', url: 'https://www.who.int/es/news-room/fact-sheets/detail/alcohol' },
    { label: 'Cómo beber menos (guía práctica)', url: 'https://www.niaaa.nih.gov/' },
    { label: 'Habla con un profesional de salud de confianza', url: null },
  ],
};
