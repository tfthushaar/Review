// POST /api/admin  { action, ... }
// Actions: session, login, logout, list, get, save, delete, draft.
// Everything except session/login/logout needs a signed-in session cookie.

import { TYPES } from '../public/assets/types.js';
import { validateStand, STAND_ID } from '../public/assets/rules.js';
import { validateRequest } from '../lib/prompt.js';
import { draftResponse, draftsConfigured } from '../lib/draft.js';
import { checkCredentials, sessionCookie, clearedCookie, hasSession, authConfigured } from '../lib/auth.js';
import { readStand, writeStand, removeStand, listStands, storeConfigured } from '../lib/store.js';
import { clientIp, sameOrigin, parseBody, rateLimiter } from '../lib/http.js';

const TYPE_IDS = Object.keys(TYPES);
const loginLimited = rateLimiter({ windowMs: 5 * 60_000, limit: 8 });
const draftLimited = rateLimiter({ windowMs: 60_000, limit: 30 });

const send = (res, status, body) => res.status(status).json(body);
const goodId = (id) => typeof id === 'string' && STAND_ID.test(id);

// Live preview drafts use the stand as it is in the editor, saved or not.
// Only the chips matter for the prompt, so a half-filled form still works.
async function previewDraft(body, req, res) {
  if (draftLimited(clientIp(req))) return send(res, 429, { error: 'rate_limited' });
  if (!draftsConfigured()) return send(res, 503, { error: 'not_configured' });
  const { stand } = validateStand(body.stand, TYPE_IDS);
  const request = validateRequest(stand, body);
  if (!request.ok) return send(res, 400, { error: request.error });
  const { status, body: out } = await draftResponse(request);
  return send(res, status, out);
}

async function storeActions(action, body, res) {
  if (!storeConfigured()) return send(res, 503, { error: 'store_not_configured' });

  if (action === 'list') {
    return send(res, 200, { stands: await listStands() });
  }

  if (action === 'get') {
    if (!goodId(body.id)) return send(res, 400, { error: 'bad_id' });
    const stand = await readStand(body.id, { fresh: true });
    return stand ? send(res, 200, { stand }) : send(res, 404, { error: 'not_found' });
  }

  if (action === 'save') {
    const { stand, errors, warnings } = validateStand(body.stand, TYPE_IDS);
    if (errors.length) return send(res, 400, { error: 'invalid', errors });
    const current = await readStand(stand.id, { fresh: true });
    if (body.isNew && current) {
      return send(res, 409, { error: 'id_taken', errors: [`A stand with the ID “${stand.id}” already exists.`] });
    }
    // Someone (another tab or another admin) saved after this editor loaded.
    if (!body.isNew && current && body.baseUpdatedAt && current.updatedAt !== body.baseUpdatedAt) {
      return send(res, 409, {
        error: 'conflict',
        errors: ['This stand was changed somewhere else after you opened it. Copy anything you need, then reopen it to load the latest version.'],
      });
    }
    const saved = await writeStand(stand);
    return send(res, 200, { stand: saved, warnings });
  }

  if (action === 'delete') {
    if (!goodId(body.id)) return send(res, 400, { error: 'bad_id' });
    await removeStand(body.id);
    return send(res, 200, { ok: true });
  }

  return send(res, 400, { error: 'unknown_action' });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'method_not_allowed' });
  }
  if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden' });

  const body = parseBody(req) || {};
  const action = body.action;

  if (action === 'session') {
    return send(res, 200, { signedIn: hasSession(req), configured: authConfigured() });
  }

  if (action === 'login') {
    if (!authConfigured()) return send(res, 503, { error: 'auth_not_configured' });
    if (loginLimited(clientIp(req))) return send(res, 429, { error: 'too_many_attempts' });
    if (!checkCredentials(body.username, body.password)) {
      return send(res, 401, { error: 'wrong_credentials' });
    }
    res.setHeader('Set-Cookie', sessionCookie());
    return send(res, 200, { ok: true });
  }

  if (action === 'logout') {
    res.setHeader('Set-Cookie', clearedCookie());
    return send(res, 200, { ok: true });
  }

  if (!hasSession(req)) return send(res, 401, { error: 'signed_out' });

  if (action === 'draft') return previewDraft(body, req, res);

  try {
    return await storeActions(action, body, res);
  } catch (err) {
    console.error(`Admin ${action} failed:`, err?.message);
    return send(res, 502, { error: 'store_error' });
  }
}
