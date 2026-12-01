// Admin sign-in: one username and password from the environment
// (ADMIN_USERNAME, ADMIN_PASSWORD). A successful sign-in gets a signed,
// HttpOnly session cookie that only /api/admin ever receives. Changing the
// password signs everyone out, because the signing key is derived from it.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'ar_admin';
const SESSION_SECONDS = 12 * 60 * 60;

export function authConfigured() {
  return Boolean(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD);
}

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

// Constant-time comparison of any two strings.
function same(a, b) {
  return timingSafeEqual(digest(a), digest(b));
}

// Username ignores case (phones capitalise the first letter); password doesn't.
export function checkCredentials(username, password) {
  if (!authConfigured()) return false;
  const userOk = same(String(username ?? '').trim().toLowerCase(), process.env.ADMIN_USERNAME.trim().toLowerCase());
  const passOk = same(String(password ?? ''), process.env.ADMIN_PASSWORD);
  return userOk && passOk;
}

function signingKey() {
  return digest(`tap-review-session|${process.env.ADMIN_USERNAME}|${process.env.ADMIN_PASSWORD}`);
}

function sign(expires) {
  return createHmac('sha256', signingKey()).update(`admin|${expires}`).digest('base64url');
}

const ATTRS = 'Path=/api/admin; HttpOnly; Secure; SameSite=Strict';

export function sessionCookie(now = Date.now()) {
  const expires = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${COOKIE}=${expires}.${sign(expires)}; ${ATTRS}; Max-Age=${SESSION_SECONDS}`;
}

export function clearedCookie() {
  return `${COOKIE}=; ${ATTRS}; Max-Age=0`;
}

function readCookie(req) {
  const header = req.headers?.cookie;
  if (typeof header !== 'string') return '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}

export function hasSession(req, now = Date.now()) {
  if (!authConfigured()) return false;
  const [expStr, sig] = readCookie(req).split('.');
  const expires = Number(expStr);
  if (!Number.isInteger(expires) || expires * 1000 < now || !sig) return false;
  return same(sig, sign(expires));
}
