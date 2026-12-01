// Runs the real /api/generate handler against an in-memory stand store and a
// local stand-in for the Groq API, so the request we send and the way we read
// the reply are both checked without a real key or any cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useMemoryStore } from '../lib/store.js';
import { presetChips } from '../public/assets/types.js';
import { call, completion, startGroqMock } from './helpers.js';

delete process.env.GROQ_API_KEY;
delete process.env.GROQ_MODEL;
const { default: handler } = await import('../api/generate.js');

const demo = {
  id: 'demo', updatedAt: 'v1', name: 'Spice Route Kitchen', type: 'restaurant', placeId: '', reviewUrl: '', accent: '',
  chips: [{ id: 'biryani', label: 'Biryani', say: 'the biryani was excellent' }, ...presetChips('restaurant').chips],
  improve: presetChips('restaurant').improve,
};
const store = useMemoryStore([demo]);
const good = { restaurant: 'demo', feel: 'loved', picks: ['biryani', 'friendly'], variant: 0 };
const post = (body, opts) => call(handler, body, opts);

test('rejects wrong method, other origins and bad stand ids', async () => {
  assert.equal((await post(good, { method: 'GET' })).statusCode, 405);
  assert.equal((await post(good, { origin: 'https://elsewhere.example' })).statusCode, 403);
  assert.equal((await post({ ...good, restaurant: '../etc/passwd' })).statusCode, 400);
  assert.equal((await post('not json')).statusCode, 400);
});

test('without a key it says not_configured so the page uses its offline draft', async () => {
  const res = await post(good, { origin: 'https://stand.test' });
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { error: 'not_configured' });
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal((await post(JSON.stringify(good))).statusCode, 503); // string bodies are parsed
});

test('rate limits one client after 30 requests a minute', async () => {
  const codes = [];
  for (let i = 0; i < 32; i += 1) codes.push((await post(good, { ip: '10.9.9.9' })).statusCode);
  assert.deepEqual(codes.slice(0, 30), Array(30).fill(503));
  assert.deepEqual(codes.slice(30), [429, 429]);
});

test('with a key it loads the stand, calls Groq and returns the cleaned review', async (t) => {
  const groq = await startGroqMock(t);
  groq.reply = () => ({ status: 200, body: completion('"Loved our visit. The biryani was excellent and the staff were friendly."') });

  const res = await post(good);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { text: 'Loved our visit. The biryani was excellent and the staff were friendly.', source: 'ai' });

  const sent = groq.seen[0];
  assert.equal(sent.method, 'POST');
  assert.equal(sent.url, '/chat/completions');
  assert.equal(sent.headers.authorization, 'Bearer gsk_test');
  assert.equal(sent.body.model, 'openai/gpt-oss-120b');
  assert.equal(sent.body.reasoning_effort, 'low');
  assert.equal(sent.body.include_reasoning, false);
  assert.match(sent.body.messages[0].content, /customer of a restaurant or café/);
  const last = sent.body.messages.at(-1);
  assert.equal(last.role, 'user');
  assert.match(last.content, /- the biryani was excellent\n- the staff were friendly/);

  // Unknown stand, or chips the stand doesn't have (e.g. removed in the admin).
  assert.deepEqual((await post({ ...good, restaurant: 'nope' })).body, { error: 'unknown_restaurant' });
  assert.equal((await post({ ...good, picks: ['made-up'] })).statusCode, 400);
  assert.equal(groq.seen.length, 1, 'bad requests never reach Groq');

  // Cut off mid-sentence: don't show half a review.
  groq.reply = () => ({ status: 200, body: completion('The biryani was excellent and the', 'length') });
  assert.equal((await post(good)).statusCode, 502);

  groq.reply = () => ({ status: 429, body: { error: { message: 'rate limit' } } });
  assert.deepEqual((await post(good)).body, { error: 'busy' });

  groq.reply = () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } });
  assert.deepEqual((await post(good)).body, { error: 'not_configured' });

  groq.reply = () => ({ status: 500, body: { error: { message: 'oops' } } });
  assert.deepEqual((await post(good)).body, { error: 'unavailable' });
});

test('a page newer than the cached stand gets its picks checked against the latest save', async (t) => {
  const groq = await startGroqMock(t);
  // The admin just added "Naan" (v2); the CDN still serves v1 to this function.
  store.cdn.set('demo', structuredClone(store.get('demo')));
  store.get('demo').chips.push({ id: 'naan', label: 'Naan', say: 'the naan was soft' });
  store.get('demo').updatedAt = 'v2';

  assert.equal((await post({ ...good, picks: ['naan'] })).statusCode, 400, 'without a version the cached copy decides');
  const res = await post({ ...good, picks: ['naan'], version: 'v2' });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.match(groq.seen.at(-1).body.messages.at(-1).content, /- the naan was soft/);
  assert.equal((await post({ ...good, version: 'v1' })).statusCode, 200, 'matching version uses the cached copy');
  store.cdn.clear();
});
