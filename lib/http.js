// Request helpers shared by every API route.

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}

// Browsers always send Origin on POST. No Origin means a script or server,
// which this check can't stop anyway; it keeps other websites from calling
// our API from their visitors' browsers.
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return null;
}

// Fixed-window limiter, per server instance. Not airtight across instances,
// but it stops one client hammering an endpoint.
export function rateLimiter({ windowMs, limit }) {
  const hits = new Map();
  return function limited(key, now = Date.now()) {
    const rec = hits.get(key);
    if (!rec || now - rec.start > windowMs) {
      if (hits.size > 5000) {
        for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
      }
      hits.set(key, { start: now, count: 1 });
      return false;
    }
    rec.count += 1;
    return rec.count > limit;
  };
}
