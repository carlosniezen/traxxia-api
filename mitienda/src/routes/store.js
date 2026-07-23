// Public storefront API — no auth required.
import { Router } from 'express';
import { db } from '../db.js';
import { evaluateCoupon, generateOrderCode } from '../helpers.js';

const router = Router();

// Store branding + categories (everything the storefront needs to render its chrome).
router.get('/store', (req, res) => {
  const store = db.prepare('SELECT * FROM store WHERE id = 1').get();
  const categories = db.prepare('SELECT id, name, slug FROM categories ORDER BY position, name').all();
  res.json({ store, categories });
});

// Product listing with optional filters: ?category=slug&q=text&featured=1
router.get('/products', (req, res) => {
  const { category, q, featured } = req.query;
  const where = ['p.active = 1'];
  const params = {};
  if (category) { where.push('c.slug = @category'); params.category = category; }
  if (featured) { where.push('p.featured = 1'); }
  if (q) { where.push('(p.name LIKE @q OR p.description LIKE @q)'); params.q = `%${q}%`; }

  const rows = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.featured DESC, p.created_at DESC
  `).all(params);
  res.json(rows);
});

// Single product by slug.
router.get('/products/:slug', (req, res) => {
  const product = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.slug = ? AND p.active = 1
  `).get(req.params.slug);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
  res.json(product);
});

// Validate a coupon before checkout: { code, subtotal(cents) }
router.post('/coupons/validate', (req, res) => {
  const { code, subtotal = 0 } = req.body || {};
  const result = evaluateCoupon(code, Number(subtotal));
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ discount: result.discount, code: result.coupon?.code || null });
});

// Create an order (checkout).
// Body: { customer:{name,email,phone,address,city,notes}, items:[{product_id, qty}], coupon, payment_method }
router.post('/orders', (req, res) => {
  const { customer = {}, items = [], coupon = null, payment_method = 'contra_entrega' } = req.body || {};

  if (!customer.name) return res.status(400).json({ error: 'El nombre del cliente es obligatorio' });
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'El carrito está vacío' });

  // Resolve products server-side (never trust client prices) inside a transaction.
  const createOrder = db.transaction(() => {
    const resolved = [];
    let subtotal = 0;
    for (const it of items) {
      const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(it.product_id);
      if (!product) throw new Error(`Producto no disponible (id ${it.product_id})`);
      const qty = Math.max(1, parseInt(it.qty, 10) || 1);
      if (product.stock < qty) throw new Error(`Sin stock suficiente para "${product.name}"`);
      resolved.push({ product, qty });
      subtotal += product.price * qty;
    }

    const cp = evaluateCoupon(coupon, subtotal);
    if (!cp.ok) throw new Error(cp.error);
    const discount = cp.discount;

    // Free shipping over S/100, otherwise flat S/10. (Simple demo rule.)
    const shipping = subtotal - discount >= 10000 ? 0 : 1000;
    const total = subtotal - discount + shipping;

    const code = generateOrderCode();
    const info = db.prepare(`INSERT INTO orders
      (code, customer_name, customer_email, customer_phone, address, city, notes, subtotal, discount, shipping, total, coupon_code, payment_method, status)
      VALUES (@code,@name,@email,@phone,@address,@city,@notes,@subtotal,@discount,@shipping,@total,@coupon,@payment_method,'pending')`).run({
      code,
      name: customer.name,
      email: customer.email || null,
      phone: customer.phone || null,
      address: customer.address || null,
      city: customer.city || null,
      notes: customer.notes || null,
      subtotal, discount, shipping, total,
      coupon: cp.coupon?.code || null,
      payment_method,
    });
    const orderId = info.lastInsertRowid;

    const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?,?,?,?,?)');
    const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const { product, qty } of resolved) {
      insItem.run(orderId, product.id, product.name, product.price, qty);
      decStock.run(qty, product.id);
    }
    return { id: orderId, code, subtotal, discount, shipping, total };
  });

  try {
    const order = createOrder();
    res.status(201).json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
