// Shared domain helpers: coupon evaluation and order-code generation.
import crypto from 'node:crypto';
import { db } from './db.js';

// Evaluate a coupon against a subtotal (in cents).
// Returns { ok, discount, coupon } or { ok:false, error }.
export function evaluateCoupon(code, subtotal) {
  if (!code) return { ok: true, discount: 0, coupon: null };
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? COLLATE NOCASE AND active = 1').get(String(code).trim());
  if (!coupon) return { ok: false, error: 'Cupón no válido' };
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
    return { ok: false, error: 'El cupón ha expirado' };
  }
  if (subtotal < (coupon.min_subtotal || 0)) {
    return { ok: false, error: 'El pedido no alcanza el mínimo para este cupón' };
  }
  let discount = coupon.type === 'percent'
    ? Math.round(subtotal * (coupon.value / 100))
    : coupon.value;
  discount = Math.min(discount, subtotal); // never discount below zero
  return { ok: true, discount, coupon };
}

export function generateOrderCode() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `MT-${rand}`;
}
