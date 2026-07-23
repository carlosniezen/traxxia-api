// Database layer: schema, connection and seed data.
// Prices are stored as integers in "céntimos" (cents) to avoid float errors.
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.MITIENDA_DB || path.join(__dirname, '..', 'mitienda.sqlite');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ---------------------------------------------------------------------------
// Password hashing (scrypt) — no external deps.
// ---------------------------------------------------------------------------
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(key, 'hex');
  const b = Buffer.from(derived, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function slugify(text) {
  return String(text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS store (
      id integer primary key check (id = 1),
      name text not null,
      slug text,
      tagline text,
      description text,
      logo_url text,
      primary_color text default '#2563eb',
      accent_color text default '#f59e0b',
      currency text default 'PEN',
      currency_symbol text default 'S/',
      whatsapp text,
      email text,
      address text,
      updated_at text default (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id integer primary key autoincrement,
      name text not null,
      slug text unique not null,
      position integer default 0
    );

    CREATE TABLE IF NOT EXISTS products (
      id integer primary key autoincrement,
      category_id integer references categories(id) on delete set null,
      name text not null,
      slug text unique not null,
      description text,
      price integer not null default 0,            -- cents
      compare_at_price integer,                     -- cents (optional "before" price)
      sku text,
      stock integer default 0,
      image_url text,
      active integer default 1,
      featured integer default 0,
      created_at text default (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id integer primary key autoincrement,
      code text unique not null,
      type text check (type in ('percent','fixed')) not null default 'percent',
      value integer not null default 0,             -- percent (0-100) or cents
      min_subtotal integer default 0,               -- cents
      active integer default 1,
      expires_at text
    );

    CREATE TABLE IF NOT EXISTS orders (
      id integer primary key autoincrement,
      code text unique not null,
      customer_name text not null,
      customer_email text,
      customer_phone text,
      address text,
      city text,
      notes text,
      subtotal integer not null default 0,
      discount integer not null default 0,
      shipping integer not null default 0,
      total integer not null default 0,
      coupon_code text,
      payment_method text default 'contra_entrega',
      status text check (status in ('pending','paid','shipped','delivered','cancelled')) default 'pending',
      created_at text default (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id integer primary key autoincrement,
      order_id integer not null references orders(id) on delete cascade,
      product_id integer references products(id) on delete set null,
      name text not null,
      price integer not null,                        -- cents at time of sale
      qty integer not null default 1
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id integer primary key autoincrement,
      email text unique not null,
      name text,
      password_hash text not null,
      created_at text default (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token text primary key,
      user_id integer not null references admin_users(id) on delete cascade,
      created_at text default (datetime('now'))
    );
  `);
}

// ---------------------------------------------------------------------------
// Seed data (idempotent — only runs when tables are empty)
// ---------------------------------------------------------------------------
export function seed() {
  initSchema();

  const storeExists = db.prepare('SELECT id FROM store WHERE id = 1').get();
  if (!storeExists) {
    db.prepare(`INSERT INTO store (id, name, slug, tagline, description, primary_color, accent_color, currency, currency_symbol, whatsapp, email, address)
      VALUES (1, @name, @slug, @tagline, @description, @primary_color, @accent_color, @currency, @currency_symbol, @whatsapp, @email, @address)`).run({
      name: 'Mi Tienda Demo',
      slug: 'mi-tienda-demo',
      tagline: 'Todo lo que necesitas, a un clic',
      description: 'Tienda virtual de demostración creada con la plataforma MiTienda.',
      primary_color: '#2563eb',
      accent_color: '#f59e0b',
      currency: 'PEN',
      currency_symbol: 'S/',
      whatsapp: '+51 999 888 777',
      email: 'ventas@mitienda-demo.pe',
      address: 'Av. Ejemplo 123, Lima, Perú',
    });
  }

  const catCount = db.prepare('SELECT COUNT(*) c FROM categories').get().c;
  if (catCount === 0) {
    const cats = ['Tecnología', 'Ropa', 'Hogar', 'Accesorios'];
    const insCat = db.prepare('INSERT INTO categories (name, slug, position) VALUES (?,?,?)');
    cats.forEach((name, i) => insCat.run(name, slugify(name), i));
  }

  const prodCount = db.prepare('SELECT COUNT(*) c FROM products').get().c;
  if (prodCount === 0) {
    const catId = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)?.id;
    const products = [
      { cat: 'tecnologia', name: 'Audífonos Bluetooth Pro', price: 12900, compare: 17900, stock: 40, featured: 1,
        desc: 'Audífonos inalámbricos con cancelación de ruido y 30h de batería.', img: img('🎧', '#2563eb') },
      { cat: 'tecnologia', name: 'Smartwatch Fit 2', price: 19900, compare: 24900, stock: 25, featured: 1,
        desc: 'Reloj inteligente con GPS, medición de ritmo cardíaco y resistencia al agua.', img: img('⌚', '#0ea5e9') },
      { cat: 'tecnologia', name: 'Cargador Rápido 65W', price: 8900, stock: 60,
        desc: 'Cargador USB-C de carga rápida compatible con laptops y celulares.', img: img('🔌', '#6366f1') },
      { cat: 'ropa', name: 'Polo Algodón Premium', price: 4900, compare: 6900, stock: 100, featured: 1,
        desc: 'Polo 100% algodón pima, suave y fresco. Varias tallas disponibles.', img: img('👕', '#f59e0b') },
      { cat: 'ropa', name: 'Casaca Impermeable', price: 15900, stock: 30,
        desc: 'Casaca ligera resistente al agua, ideal para la ciudad.', img: img('🧥', '#10b981') },
      { cat: 'hogar', name: 'Set de Tazas x4', price: 5900, stock: 45,
        desc: 'Juego de 4 tazas de cerámica esmaltada, aptas para microondas.', img: img('☕', '#ef4444') },
      { cat: 'hogar', name: 'Lámpara LED de Escritorio', price: 7900, compare: 9900, stock: 35,
        desc: 'Lámpara con brazo ajustable, 3 niveles de brillo y puerto USB.', img: img('💡', '#f59e0b') },
      { cat: 'accesorios', name: 'Mochila Urbana', price: 11900, stock: 50, featured: 1,
        desc: 'Mochila resistente con compartimento acolchado para laptop de 15".', img: img('🎒', '#8b5cf6') },
      { cat: 'accesorios', name: 'Billetera de Cuero', price: 6900, stock: 70,
        desc: 'Billetera de cuero genuino con protección RFID.', img: img('👛', '#78350f') },
    ];
    const insProd = db.prepare(`INSERT INTO products (category_id, name, slug, description, price, compare_at_price, sku, stock, image_url, active, featured)
      VALUES (@category_id, @name, @slug, @description, @price, @compare_at_price, @sku, @stock, @image_url, 1, @featured)`);
    products.forEach((p, i) => insProd.run({
      category_id: catId(p.cat),
      name: p.name,
      slug: slugify(p.name),
      description: p.desc,
      price: p.price,
      compare_at_price: p.compare || null,
      sku: `SKU-${1000 + i}`,
      stock: p.stock,
      image_url: p.img,
      featured: p.featured || 0,
    }));
  }

  const couponCount = db.prepare('SELECT COUNT(*) c FROM coupons').get().c;
  if (couponCount === 0) {
    db.prepare('INSERT INTO coupons (code, type, value, min_subtotal, active) VALUES (?,?,?,?,1)')
      .run('BIENVENIDA10', 'percent', 10, 0);
    db.prepare('INSERT INTO coupons (code, type, value, min_subtotal, active) VALUES (?,?,?,?,1)')
      .run('ENVIOGRATIS', 'fixed', 1500, 10000);
  }

  const adminCount = db.prepare('SELECT COUNT(*) c FROM admin_users').get().c;
  if (adminCount === 0) {
    db.prepare('INSERT INTO admin_users (email, name, password_hash) VALUES (?,?,?)')
      .run('admin@mitienda.pe', 'Administrador', hashPassword('admin123'));
  }
}

// Tiny inline SVG data-URI placeholder image so the demo needs no external assets.
function img(emoji, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${color}"/><text x="50%" y="50%" font-size="180" text-anchor="middle" dominant-baseline="central">${emoji}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

// Allow `node src/db.js --seed`
if (process.argv.includes('--seed')) {
  seed();
  console.log('✔ Database seeded at', DB_PATH);
}
