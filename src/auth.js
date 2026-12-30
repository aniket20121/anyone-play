import crypto from 'node:crypto';

// Never fall back to a known secret: if SESSION_SECRET is not configured,
// use a random per-boot secret (existing tokens simply stop working on
// restart). Set SESSION_SECRET in production for stable sessions.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) {
  console.warn('WARNING: SESSION_SECRET not set — using a random per-boot secret. Set SESSION_SECRET in production.');
}
export const OWNER_USERNAME = process.env.OWNER_USERNAME || 'admin';
const OWNER_PASSWORD_HASH =
  '30fc571b2e3f3923b9e0c09617bdeddf:0d1b2a59bd888bfbd42bd3c0aa826670cfcdda7139f60279322e9ca321c1a4a37e7879a3b2b07698d627bbe425dd9feb338e2b4c2be378a85fe851762e9041d3';

export function verifyAdminPassword(password) {
  if (!password) return false;
  if (process.env.OWNER_ADMIN_KEY) {
    const given = Buffer.from(String(password));
    const expected = Buffer.from(process.env.OWNER_ADMIN_KEY);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }
  return verifyPassword(String(password), OWNER_PASSWORD_HASH);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function createSessionToken(payload, ttlMs = 30 * 24 * 60 * 60 * 1000) {
  const data = Buffer.from(
    JSON.stringify({ ...payload, iat: Date.now(), exp: Date.now() + ttlMs })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}
