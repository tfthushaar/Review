// POST /api/generate
// Body: { restaurant: "<stand id>", version: "<stand updatedAt>", feel: "loved"|"good"|"okay"|"meh"|null,
//         picks: ["friendly", ...], variant: 0 }
// 200 { text, source: "ai" } on success. Any other status means "use the
// offline draft": the page always has a fallback, so the customer never waits
// on an error screen.

import { STAND_ID } from '../public/assets/rules.js';
import { validateRequest } from '../lib/prompt.js';
import { draftResponse, draftsConfigured } from '../lib/draft.js';
import { readStand, storeConfigured } from '../lib/store.js';
import { clientIp, sameOrigin, parseBody, rateLimiter } from '../lib/http.js';

// Generous enough for a busy venue where every customer shares the Wi-Fi's
// one IP; it only stops a single client hammering the endpoint. Groq's own
// per-key limits are the hard backstop.
const limited = rateLimiter({ windowMs: 60_000, limit: 30 });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'forbidden' });
  if (limited(clientIp(req))) return res.status(429).json({ error: 'rate_limited' });

  const body = parseBody(req);
  const id = body?.restaurant;
  if (typeof id !== 'string' || !STAND_ID.test(id)) return res.status(400).json({ error: 'unknown_restaurant' });
  if (!draftsConfigured() || !storeConfigured()) return res.status(503).json({ error: 'not_configured' });

  let stand;
  try {
    stand = await readStand(id);
    // The page and this function read the stand through different caches, so
    // for a minute after an admin save they can hold different versions. If
    // the page has a different one, check the latest before judging its picks.
    if (stand && typeof body.version === 'string' && body.version !== stand.updatedAt) {
      stand = await readStand(id, { fresh: true });
    }
  } catch (err) {
    console.error('Reading stand failed:', err?.message);
    return res.status(502).json({ error: 'unavailable' });
  }
  if (!stand) return res.status(400).json({ error: 'unknown_restaurant' });

  const request = validateRequest(stand, body);
  if (!request.ok) return res.status(400).json({ error: request.error });

  const { status, body: out } = await draftResponse(request);
  return res.status(status).json(out);
}
