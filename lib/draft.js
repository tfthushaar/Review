// Writes a review draft with Groq (OpenAI-compatible chat completions API).
// Shared by /api/generate (customers, saved stands) and /api/admin
// (signed-in live preview, unsaved stands).
// Env: GROQ_API_KEY (required), GROQ_MODEL (optional), GROQ_BASE_URL (tests).

import { buildMessages, cleanReview } from './prompt.js';

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const TIMEOUT_MS = 10_000;

export function draftsConfigured() {
  return Boolean(process.env.GROQ_API_KEY);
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

// Returns the cleaned review text, or null when the reply is unusable.
// Throws on HTTP, network and timeout failures.
export async function writeReview(request) {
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

// Runs a draft and turns every outcome into the response the page expects.
// Anything other than 200 tells the page to use its offline draft.
export async function draftResponse(request) {
  try {
    const text = await writeReview(request);
    if (!text) return { status: 502, body: { error: 'unavailable' } };
    return { status: 200, body: { text, source: 'ai' } };
  } catch (err) {
    if (err instanceof GroqError) {
      console.error(err.message);
      if (err.status === 401 || err.status === 403) return { status: 503, body: { error: 'not_configured' } };
      if (err.status === 429) return { status: 503, body: { error: 'busy' } };
      return { status: 502, body: { error: 'unavailable' } };
    }
    console.error('Review generation failed:', err?.name, err?.message); // timeouts, network
    return { status: 502, body: { error: 'unavailable' } };
  }
}
