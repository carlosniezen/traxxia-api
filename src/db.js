// BienTomado — SQLite schema + seed (spec §5 data model).
import Database from 'better-sqlite3';
import { CATEGORIES } from './catalog.js';

const db = new Database(process.env.BIENTOMADO_DB ?? 'bientomado.sqlite');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  -- Single-profile MVP (no auth), mirroring the existing demo. profile_id defaults to 1.
  create table if not exists profiles (
    id            integer primary key autoincrement,
    sensitivities text    default '[]',      -- JSON array of concern keys
    goal          text    check (goal in ('feel_better','drink_less','explore_nolo')),
    weekly_goal   integer default 7,          -- standard units; selector ceiling 14
    onboarded     integer default 0,
    created_at    text    default (datetime('now'))
  );

  create table if not exists categories (
    key                text primary key,
    name               text not null,
    icon               text,
    is_nolo            integer default 0,
    units_per_serving  real default 1,
    botella_multiplier real default 1,
    congeners          integer,
    histamine          integer,
    sugar              integer,
    abv                integer,
    baseline_score     real,
    tags               text
  );

  create table if not exists logs (
    id           integer primary key autoincrement,
    profile_id   integer not null default 1,
    category_key text not null references categories(key),
    quantity     real not null default 1,
    serving_type text default 'copa',          -- copa | trago | botella | lata
    std_units    real not null,                 -- computed standard units
    with_food    integer,                        -- 1 / 0 / null
    occasion     text,                           -- cena | fiesta | after_office | casa
    consumed_at  text default (datetime('now')),
    created_at   text default (datetime('now'))
  );

  create table if not exists checkins (
    id          integer primary key autoincrement,
    profile_id  integer not null default 1,
    head        integer not null,               -- 1..5 (5 = great)
    stomach     integer not null,
    sleep       integer not null,
    energy      integer not null,
    congestion  integer default 0,              -- 1 = flushing/congestion present
    covered_at  text    default (datetime('now')),
    created_at  text    default (datetime('now'))
  );

  -- A check-in covers one or more of the prior night's logs; the join lets the
  -- tolerance engine attribute how you felt back to each category consumed.
  create table if not exists checkin_logs (
    checkin_id integer not null references checkins(id) on delete cascade,
    log_id     integer not null references logs(id) on delete cascade,
    primary key (checkin_id, log_id)
  );
`);

// Seed / refresh the category catalog (idempotent — keeps the derived model in sync).
const upsertCat = db.prepare(`
  insert into categories
    (key,name,icon,is_nolo,units_per_serving,botella_multiplier,congeners,histamine,sugar,abv,baseline_score,tags)
  values
    (@key,@name,@icon,@is_nolo,@units_per_serving,@botella_multiplier,@congeners,@histamine,@sugar,@abv,@baseline_score,@tags)
  on conflict(key) do update set
    name=excluded.name, icon=excluded.icon, is_nolo=excluded.is_nolo,
    units_per_serving=excluded.units_per_serving, botella_multiplier=excluded.botella_multiplier,
    congeners=excluded.congeners, histamine=excluded.histamine, sugar=excluded.sugar,
    abv=excluded.abv, baseline_score=excluded.baseline_score, tags=excluded.tags
`);
db.transaction(() => CATEGORIES.forEach((c) => upsertCat.run(c)))();

// Ensure the single default profile row exists.
if (!db.prepare('select 1 from profiles where id = 1').get()) {
  db.prepare('insert into profiles (id) values (1)').run();
}

export default db;

// Convert a logged serving into standard alcohol units.
export function computeStdUnits(cat, quantity, serving_type) {
  const q = Number(quantity) || 0;
  const mult = serving_type === 'botella' ? cat.botella_multiplier : 1;
  return Math.round(q * cat.units_per_serving * mult * 100) / 100;
}
