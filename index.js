import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';

const db = new Database('db.sqlite');
db.exec(`
  create table if not exists projects (
    id integer primary key autoincrement,
    title text not null,
    owner text,
    status text check (status in ('Backlog','In Progress','Blocked','Completed')) default 'Backlog',
    due_date text,
    notes text,
    created_at text default (datetime('now'))
  );

  create table if not exists pillars (
    id integer primary key autoincrement,
    letter text not null,
    name text not null,
    description text,
    sort_order integer not null default 0
  );

  create table if not exists agenda_items (
    id integer primary key autoincrement,
    date text not null,
    start_time text,
    end_time text,
    title text not null,
    pillar_id integer references pillars(id) on delete set null,
    done integer not null default 0,
    notes text,
    created_at text default (datetime('now'))
  );

  create table if not exists initiatives (
    id integer primary key autoincrement,
    pillar_id integer not null references pillars(id) on delete cascade,
    title text not null,
    owner text,
    status text check (status in ('Idea','Planned','In Progress','At Risk','Done')) default 'Idea',
    hypothesis text,
    expected_result text,
    due_date text,
    notes text,
    created_at text default (datetime('now'))
  );
`);

// The nine pillars of the S.T.R.A.T.E.G.I.C. model (Mentalidad Estratégica 2.0).
// Still editable via PUT /pillars/:id.
const DEFAULT_PILLARS = [
  ['S', 'Strategies', 'Defining where to compete and how to win.'],
  ['T', 'Tactics', 'The specific, shorter-term actions needed to advance the broader strategy.'],
  ['R', 'Resources', 'Allocating capital, talent, and time strictly to the right priorities.'],
  ['A', 'Analytics and Data', 'Leveraging empirical insights and data to measure real progress, uncover blind spots, and drive objective decision-making.'],
  ['T', 'Technology', 'Using tech as a core multiplier for strategic impact.'],
  ['E', 'Execution', 'Turning priorities into tangible, trackable bets with clear owners and expected results.'],
  ['G', 'Governance', 'The structured cadences and decision-making processes that keep the execution rhythm alive and enforce accountability.'],
  ['I', 'Innovation', 'Continuously adapting, testing new hypotheses, and evolving the business to stay ahead of market shifts.'],
  ['C', 'Culture', 'The mindset and behaviors across the team that ultimately determine whether the strategy takes root.'],
];

// Placeholder wording shipped before the model's official definitions landed;
// existing databases still carrying it are upgraded in place.
const SUPERSEDED_NAMES = [
  'Scan the Environment', 'Target Where to Compete', 'Resources & Capabilities',
  'Agility', 'Transformation', 'Governance & Metrics',
];

const pillarCount = db.prepare('select count(*) as n from pillars').get().n;
if (pillarCount === 0) {
  const insert = db.prepare('insert into pillars (letter,name,description,sort_order) values (?,?,?,?)');
  DEFAULT_PILLARS.forEach(([letter, name, description], i) => insert.run(letter, name, description, i));
} else {
  const stale = db.prepare(
    `select count(*) as n from pillars where name in (${SUPERSEDED_NAMES.map(() => '?').join(',')})`
  ).get(...SUPERSEDED_NAMES).n;
  if (stale === SUPERSEDED_NAMES.length) {
    const update = db.prepare('update pillars set letter=?, name=?, description=? where sort_order=?');
    DEFAULT_PILLARS.forEach(([letter, name, description], i) => update.run(letter, name, description, i));
  }
}

const app = express();
app.use(cors());                 // CORS abierto en dev
app.use(express.json());

// ---- Pillars ----
app.get('/pillars', (req,res)=>{
  res.json(db.prepare('select * from pillars order by sort_order').all());
});

app.put('/pillars/:id', (req,res)=>{
  const current = db.prepare('select * from pillars where id=?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'pillar not found' });
  const { letter = current.letter, name = current.name, description = current.description } = req.body;
  db.prepare('update pillars set letter=?, name=?, description=? where id=?')
    .run(letter, name, description, current.id);
  res.json({ ok: true });
});

// ---- Personal agenda items ----
app.get('/agenda-items', (req,res)=>{
  const { date, from, to } = req.query;
  let sql = 'select * from agenda_items';
  const where = [], params = [];
  if (date)      { where.push('date=?');  params.push(date); }
  else {
    if (from) { where.push('date>=?'); params.push(from); }
    if (to)   { where.push('date<=?'); params.push(to); }
  }
  if (where.length) sql += ' where ' + where.join(' and ');
  sql += " order by date, coalesce(start_time,'99:99')";
  res.json(db.prepare(sql).all(...params));
});

app.post('/agenda-items', (req,res)=>{
  const { date, title, start_time=null, end_time=null, pillar_id=null, done=0, notes=null } = req.body;
  if (!date || !title) return res.status(400).json({ error: 'date and title are required' });
  if (pillar_id != null && !db.prepare('select id from pillars where id=?').get(pillar_id))
    return res.status(400).json({ error: 'unknown pillar_id' });
  const info = db.prepare(
    'insert into agenda_items (date,start_time,end_time,title,pillar_id,done,notes) values (?,?,?,?,?,?,?)'
  ).run(date, start_time, end_time, title, pillar_id, done ? 1 : 0, notes);
  res.json({ id: info.lastInsertRowid });
});

app.put('/agenda-items/:id', (req,res)=>{
  const current = db.prepare('select * from agenda_items where id=?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'agenda item not found' });
  const merged = { ...current, ...req.body };
  db.prepare(
    'update agenda_items set date=?, start_time=?, end_time=?, title=?, pillar_id=?, done=?, notes=? where id=?'
  ).run(merged.date, merged.start_time, merged.end_time, merged.title, merged.pillar_id,
        merged.done ? 1 : 0, merged.notes, current.id);
  res.json({ ok: true });
});

app.delete('/agenda-items/:id', (req,res)=>{
  db.prepare('delete from agenda_items where id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---- Initiatives (strategic bets) ----
app.get('/initiatives', (req,res)=>{
  const { pillar_id, status } = req.query;
  let sql = 'select * from initiatives';
  const where = [], params = [];
  if (pillar_id) { where.push('pillar_id=?'); params.push(pillar_id); }
  if (status)    { where.push('status=?');    params.push(status); }
  if (where.length) sql += ' where ' + where.join(' and ');
  sql += ' order by created_at desc';
  res.json(db.prepare(sql).all(...params));
});

app.post('/initiatives', (req,res)=>{
  const { pillar_id, title, owner=null, status='Idea', hypothesis=null,
          expected_result=null, due_date=null, notes=null } = req.body;
  if (!pillar_id || !title) return res.status(400).json({ error: 'pillar_id and title are required' });
  if (!db.prepare('select id from pillars where id=?').get(pillar_id))
    return res.status(400).json({ error: 'unknown pillar_id' });
  const info = db.prepare(
    `insert into initiatives (pillar_id,title,owner,status,hypothesis,expected_result,due_date,notes)
     values (?,?,?,?,?,?,?,?)`
  ).run(pillar_id, title, owner, status, hypothesis, expected_result, due_date, notes);
  res.json({ id: info.lastInsertRowid });
});

app.put('/initiatives/:id', (req,res)=>{
  const current = db.prepare('select * from initiatives where id=?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'initiative not found' });
  const merged = { ...current, ...req.body };
  db.prepare(
    `update initiatives set pillar_id=?, title=?, owner=?, status=?, hypothesis=?,
     expected_result=?, due_date=?, notes=? where id=?`
  ).run(merged.pillar_id, merged.title, merged.owner, merged.status, merged.hypothesis,
        merged.expected_result, merged.due_date, merged.notes, current.id);
  res.json({ ok: true });
});

app.delete('/initiatives/:id', (req,res)=>{
  db.prepare('delete from initiatives where id=?').run(req.params.id);
  res.json({ ok: true });
});

// Full agenda in one call: every pillar with its initiatives
app.get('/agenda', (req,res)=>{
  const pillars = db.prepare('select * from pillars order by sort_order').all();
  const byPillar = db.prepare('select * from initiatives order by created_at desc').all()
    .reduce((acc, i) => ((acc[i.pillar_id] ??= []).push(i), acc), {});
  res.json(pillars.map(p => ({ ...p, initiatives: byPillar[p.id] ?? [] })));
});

// ---- Projects (existing) ----
// Listar
app.get('/projects', (req,res)=>{
  const rows = db.prepare('select * from projects order by created_at desc').all();
  res.json(rows);
});

// Crear
app.post('/projects', (req,res)=>{
  const { title, owner, status='Backlog', due_date=null } = req.body;
  const stmt = db.prepare('insert into projects (title,owner,status,due_date) values (?,?,?,?)');
  const info = stmt.run(title, owner, status, due_date);
  res.json({ id: info.lastInsertRowid });
});

// Actualizar
app.put('/projects/:id', (req,res)=>{
  const { id } = req.params;
  const { title, owner, status, due_date } = req.body;
  const stmt = db.prepare('update projects set title=?, owner=?, status=?, due_date=? where id=?');
  stmt.run(title, owner, status, due_date, id);
  res.json({ ok: true });
});

// Eliminar
app.delete('/projects/:id', (req,res)=>{
  db.prepare('delete from projects where id=?').run(req.params.id);
  res.json({ ok: true });
});

app.listen(4000, ()=> console.log('API on http://localhost:4000'));
