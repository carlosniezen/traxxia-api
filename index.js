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

// Default S.T.R.A.T.E.G.I.C. pillars — editable via PUT /pillars/:id so the
// client can align names/descriptions with the exact wording of the model.
const DEFAULT_PILLARS = [
  ['S', 'Scan the Environment', 'Sense market shifts, competitors, customers and trends before they hit.'],
  ['T', 'Target Where to Compete', 'Choose the markets, segments and positions where the company will play to win.'],
  ['R', 'Resources & Capabilities', 'Align capital, talent and capabilities behind the chosen priorities.'],
  ['A', 'Agility', 'Build the ability to adapt plans quickly as uncertainty resolves.'],
  ['T', 'Transformation', 'Drive the structural changes the strategy requires.'],
  ['E', 'Execution', 'Turn priorities into strategic bets with owners, milestones and cadence.'],
  ['G', 'Governance & Metrics', 'Measure progress, hold owners accountable and correct course.'],
  ['I', 'Innovation', 'Create new sources of growth and differentiation.'],
  ['C', 'Culture', 'Shape the mindset and behaviors that sustain the strategy.'],
];

const pillarCount = db.prepare('select count(*) as n from pillars').get().n;
if (pillarCount === 0) {
  const insert = db.prepare('insert into pillars (letter,name,description,sort_order) values (?,?,?,?)');
  DEFAULT_PILLARS.forEach(([letter, name, description], i) => insert.run(letter, name, description, i));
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
