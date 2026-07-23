// Merchant admin API — all routes except /login require a Bearer token.
import { Router } from 'express';
import { db, slugify } from '../db.js';
import { login, logout, requireAuth } from '../auth.js';

const router = Router();

// --- Auth ---------------------------------------------------------------
router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const result = login(email, password);
  if (!result) return res.status(401).json({ error: 'Credenciales incorrectas' });
  res.json(result);
});

router.post('/logout', requireAuth, (req, res) => {
  logout(req.token);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json(req.user));

// Everything below requires auth.
router.use(requireAuth);

// --- Dashboard ----------------------------------------------------------
router.get('/stats', (req, res) => {
  const money = db.prepare("SELECT COALESCE(SUM(total),0) v FROM orders WHERE status != 'cancelled'").get().v;
  const orders = db.prepare('SELECT COUNT(*) c FROM orders').get().c;
  const pending = db.prepare("SELECT COUNT(*) c FROM orders WHERE status = 'pending'").get().c;
  const products = db.prepare('SELECT COUNT(*) c FROM products').get().c;
  const lowStock = db.prepare('SELECT COUNT(*) c FROM products WHERE stock <= 5 AND active = 1').get().c;
  const recent = db.prepare('SELECT id, code, customer_name, total, status, created_at FROM orders ORDER BY created_at DESC LIMIT 5').all();
  res.json({ revenue: money, orders, pending, products, lowStock, recent });
});

// --- Products -----------------------------------------------------------
router.get('/products', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, c.name AS category_name FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    ORDER BY p.created_at DESC`).all();
  res.json(rows);
});

router.post('/products', (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  const slug = uniqueSlug(slugify(b.name), 'products');
  const info = db.prepare(`INSERT INTO products
    (category_id, name, slug, description, price, compare_at_price, sku, stock, image_url, active, featured)
    VALUES (@category_id,@name,@slug,@description,@price,@compare_at_price,@sku,@stock,@image_url,@active,@featured)`).run({
    category_id: b.category_id || null,
    name: b.name,
    slug,
    description: b.description || null,
    price: intOrZero(b.price),
    compare_at_price: b.compare_at_price ? intOrZero(b.compare_at_price) : null,
    sku: b.sku || null,
    stock: intOrZero(b.stock),
    image_url: b.image_url || null,
    active: b.active === false ? 0 : 1,
    featured: b.featured ? 1 : 0,
  });
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/products/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Producto no encontrado' });
  const b = req.body || {};
  db.prepare(`UPDATE products SET
    category_id=@category_id, name=@name, description=@description, price=@price,
    compare_at_price=@compare_at_price, sku=@sku, stock=@stock, image_url=@image_url,
    active=@active, featured=@featured WHERE id=@id`).run({
    id: existing.id,
    category_id: b.category_id ?? existing.category_id,
    name: b.name ?? existing.name,
    description: b.description ?? existing.description,
    price: b.price != null ? intOrZero(b.price) : existing.price,
    compare_at_price: b.compare_at_price != null ? (b.compare_at_price ? intOrZero(b.compare_at_price) : null) : existing.compare_at_price,
    sku: b.sku ?? existing.sku,
    stock: b.stock != null ? intOrZero(b.stock) : existing.stock,
    image_url: b.image_url ?? existing.image_url,
    active: b.active != null ? (b.active ? 1 : 0) : existing.active,
    featured: b.featured != null ? (b.featured ? 1 : 0) : existing.featured,
  });
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id));
});

router.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// --- Categories ---------------------------------------------------------
router.get('/categories', (req, res) => {
  res.json(db.prepare('SELECT * FROM categories ORDER BY position, name').all());
});

router.post('/categories', (req, res) => {
  const { name, position = 0 } = req.body || {};
  if (!name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  const slug = uniqueSlug(slugify(name), 'categories');
  const info = db.prepare('INSERT INTO categories (name, slug, position) VALUES (?,?,?)').run(name, slug, position);
  res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/categories/:id', (req, res) => {
  const { name, position } = req.body || {};
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Categoría no encontrada' });
  db.prepare('UPDATE categories SET name = ?, position = ? WHERE id = ?')
    .run(name ?? existing.name, position ?? existing.position, existing.id);
  res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(existing.id));
});

router.delete('/categories/:id', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// --- Orders -------------------------------------------------------------
router.get('/orders', (req, res) => {
  const { status } = req.query;
  const rows = status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC').all(status)
    : db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  res.json(rows);
});

router.get('/orders/:id', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado' });
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.json(order);
});

router.put('/orders/:id/status', (req, res) => {
  const { status } = req.body || {};
  const valid = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Estado inválido' });
  const info = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Pedido no encontrado' });
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id));
});

// --- Store settings -----------------------------------------------------
router.put('/store', (req, res) => {
  const b = req.body || {};
  const cur = db.prepare('SELECT * FROM store WHERE id = 1').get();
  db.prepare(`UPDATE store SET
    name=@name, tagline=@tagline, description=@description, logo_url=@logo_url,
    primary_color=@primary_color, accent_color=@accent_color, currency=@currency,
    currency_symbol=@currency_symbol, whatsapp=@whatsapp, email=@email, address=@address,
    updated_at=datetime('now') WHERE id = 1`).run({
    name: b.name ?? cur.name,
    tagline: b.tagline ?? cur.tagline,
    description: b.description ?? cur.description,
    logo_url: b.logo_url ?? cur.logo_url,
    primary_color: b.primary_color ?? cur.primary_color,
    accent_color: b.accent_color ?? cur.accent_color,
    currency: b.currency ?? cur.currency,
    currency_symbol: b.currency_symbol ?? cur.currency_symbol,
    whatsapp: b.whatsapp ?? cur.whatsapp,
    email: b.email ?? cur.email,
    address: b.address ?? cur.address,
  });
  res.json(db.prepare('SELECT * FROM store WHERE id = 1').get());
});

// --- Coupons ------------------------------------------------------------
router.get('/coupons', (req, res) => {
  res.json(db.prepare('SELECT * FROM coupons ORDER BY id DESC').all());
});

router.post('/coupons', (req, res) => {
  const b = req.body || {};
  if (!b.code) return res.status(400).json({ error: 'El código es obligatorio' });
  try {
    const info = db.prepare('INSERT INTO coupons (code, type, value, min_subtotal, active, expires_at) VALUES (?,?,?,?,?,?)')
      .run(String(b.code).toUpperCase().trim(), b.type === 'fixed' ? 'fixed' : 'percent',
        intOrZero(b.value), intOrZero(b.min_subtotal), b.active === false ? 0 : 1, b.expires_at || null);
    res.status(201).json(db.prepare('SELECT * FROM coupons WHERE id = ?').get(info.lastInsertRowid));
  } catch (e) {
    res.status(400).json({ error: 'Ese código de cupón ya existe' });
  }
});

router.put('/coupons/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM coupons WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Cupón no encontrado' });
  const b = req.body || {};
  db.prepare('UPDATE coupons SET type=?, value=?, min_subtotal=?, active=?, expires_at=? WHERE id=?').run(
    b.type ?? existing.type,
    b.value != null ? intOrZero(b.value) : existing.value,
    b.min_subtotal != null ? intOrZero(b.min_subtotal) : existing.min_subtotal,
    b.active != null ? (b.active ? 1 : 0) : existing.active,
    b.expires_at ?? existing.expires_at,
    existing.id);
  res.json(db.prepare('SELECT * FROM coupons WHERE id = ?').get(existing.id));
});

router.delete('/coupons/:id', (req, res) => {
  db.prepare('DELETE FROM coupons WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// --- helpers ------------------------------------------------------------
function intOrZero(v) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; }

function uniqueSlug(base, table) {
  let slug = base || 'item';
  let i = 1;
  const stmt = db.prepare(`SELECT 1 FROM ${table} WHERE slug = ?`);
  while (stmt.get(slug)) slug = `${base}-${++i}`;
  return slug;
}

export default router;
