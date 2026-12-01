// POST /api/generate
// Body: { restaurant: "demo", feel: "loved"|"good"|"okay"|"meh"|null, picks: ["biryani", ...], variant: 0 }
// 200 { text, source: "ai" } on success. Any other status means "use the
// offline draft": the page always has a fallback, so the customer never waits
// on an error screen.
//
// Text generation runs on Groq (OpenAI-compatible chat completions API).
// Env: GROQ_API_KEY (required for AI drafts), GROQ_MODEL (optional).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { validateRequest, buildMessages, cleanReview } from '../lib/prompt.js';

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const TIMEOUT_MS = 10_000;

// Per-instance limit. Not airtight across instances, but it stops a single
// client hammering the endpoint. Groq's own per-key limits are the backstop.
const WINDOW_MS = 60_000;
const LIMIT_PER_WINDOW = 10;
const hits = new Map();

let config = null;

function loadConfig() {
  if (!config) {
    const file = path.join(process.cwd(), 'public', 'restaurants.json');
    config = JSON.parse(readFileSync(file, 'utf8'));
  }
  return config;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip, now = Date.now()) {
  const rec = hits.get(ip);
  if (!rec || now - rec.start > WINDOW_MS) {
    if (hits.size > 5000) {
      for (const [key, value] of hits) if (now - value.start > WINDOW_MS) hits.delete(key);
    }
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > LIMIT_PER_WINDOW;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  // Browsers always send Origin on POST. No Origin means a script or server,
  // which this check can't stop anyway; it only keeps other websites from
  // calling the API from their visitors' browsers.
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return null;
}

// Reasoning models on Groq take different switches to keep their thinking
// short and out of the reply.
function reasoningParams(model) {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'low', include_reasoning: false };
  if (model.startsWith('qwen/')) return { reasoning_effort: 'none', reasoning_format: 'hidden' };
  return {};
}

class GroqError extends Error {
  constructor(status, detail) {
    super(`Groq API error ${status}: ${detail}`);
    this.status = status;
  }
}

async function writeReview(request) {
  const base = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1';
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.7,
      max_completion_tokens: 1024,
      ...reasoningParams(MODEL),
      messages: buildMessages(request),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new GroqError(res.status, (await res.text()).slice(0, 300));
  const data = await res.json();
  const choice = data?.choices?.[0];
  if (!choice || choice.finish_reason !== 'stop') return null;
  return cleanReview(choice.message?.content);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'forbidden' });
  if (isRateLimited(clientIp(req))) return res.status(429).json({ error: 'rate_limited' });

  const request = validateRequest(loadConfig(), parseBody(req));
  if (!request.ok) return res.status(400).json({ error: request.error });

  if (!process.env.GROQ_API_KEY) return res.status(503).json({ error: 'not_configured' });

  try {
    const text = await writeReview(request);
    if (!text) return res.status(502).json({ error: 'unavailable' });
    return res.status(200).json({ text, source: 'ai' });
  } catch (err) {
    if (err instanceof GroqError) {
      console.error(err.message);
      if (err.status === 401 || err.status === 403) return res.status(503).json({ error: 'not_configured' });
      if (err.status === 429) return res.status(503).json({ error: 'busy' });
      return res.status(502).json({ error: 'unavailable' });
    }
    // Timeouts and network failures.
    console.error('Review generation failed:', err?.name, err?.message);
    return res.status(502).json({ error: 'unavailable' });
  }
}
