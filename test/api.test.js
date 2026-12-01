// Runs the real handler against a local stand-in for the Groq API, so the
// request we send and the way we read the reply are both checked without a
// real key or any cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

delete process.env.GROQ_API_KEY;
delete process.env.GROQ_MODEL;
const { default: handler } = await import('../api/generate.js');

let ipCounter = 0;
function call(body, { method = 'POST', origin, ip } = {}) {
  const req = {
    method,
    body,
    headers: { host: 'stand.test', 'x-forwarded-for': ip || `10.0.0.${++ipCounter}`, ...(origin ? { origin } : {}) },
  };
  const res = {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return Promise.resolve(handler(req, res)).then(() => res);
}

const good = { restaurant: 'demo', feel: 'loved', picks: ['biryani', 'friendly'], variant: 0 };

test('rejects wrong method, other origins and bad bodies', async () => {
  assert.equal((await call(good, { method: 'GET' })).statusCode, 405);
  assert.equal((await call(good, { origin: 'https://elsewhere.example' })).statusCode, 403);
  assert.equal((await call(good, { origin: 'https://stand.test' })).statusCode, 503); // allowed through, no key yet
  assert.equal((await call({ ...good, picks: ['nope'] })).statusCode, 400);
  assert.equal((await call('not json')).statusCode, 400);
  assert.equal((await call(JSON.stringify(good))).statusCode, 503); // string bodies are parsed
});

test('without a key it says not_configured so the page uses its offline draft', async () => {
  const res = await call(good);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { error: 'not_configured' });
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('rate limits one client after 10 requests a minute', async () => {
  const codes = [];
  for (let i = 0; i < 12; i += 1) codes.push((await call(good, { ip: '10.9.9.9' })).statusCode);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(503));
  assert.deepEqual(codes.slice(10), [429, 429]);
});

function completion(content, finish = 'stop') {
  return {
    id: 'chatcmpl-test', object: 'chat.completion', model: 'openai/gpt-oss-120b',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
    usage: { prompt_tokens: 150, completion_tokens: 60, total_tokens: 210 },
  };
}

test('with a key it calls Groq and returns the cleaned review', async (t) => {
  const seen = [];
  let reply = () => ({ status: 200, body: completion('"Loved our visit. The biryani was excellent and the staff were friendly."') });
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(raw) });
      const { status, body } = reply();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  process.env.GROQ_API_KEY = 'gsk_test';
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${server.address().port}`;

  const res = await call(good);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { text: 'Loved our visit. The biryani was excellent and the staff were friendly.', source: 'ai' });

  const sent = seen[0];
  assert.equal(sent.method, 'POST');
  assert.equal(sent.url, '/chat/completions');
  assert.equal(sent.headers.authorization, 'Bearer gsk_test');
  assert.equal(sent.body.model, 'openai/gpt-oss-120b');
  assert.equal(sent.body.reasoning_effort, 'low');
  assert.equal(sent.body.include_reasoning, false);
  assert.equal(sent.body.messages[0].role, 'system');
  assert.match(sent.body.messages[0].content, /Use only the points given/);
  const last = sent.body.messages.at(-1);
  assert.equal(last.role, 'user');
  assert.match(last.content, /- the biryani was excellent\n- the staff were friendly/);

  // Cut off mid-sentence: don't show half a review.
  reply = () => ({ status: 200, body: completion('The biryani was excellent and the', 'length') });
  assert.equal((await call(good)).statusCode, 502);

  // Wrong script slipped in: fall back to the offline draft.
  reply = () => ({ status: 200, body: completion('The biryani was great but the餐厅 got noisy.') });
  assert.equal((await call(good)).statusCode, 502);

  reply = () => ({ status: 429, body: { error: { message: 'rate limit' } } });
  assert.deepEqual((await call(good)).body, { error: 'busy' });

  reply = () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } });
  assert.deepEqual((await call(good)).body, { error: 'not_configured' });

  reply = () => ({ status: 500, body: { error: { message: 'oops' } } });
  const failed = await call(good);
  assert.equal(failed.statusCode, 502);
  assert.deepEqual(failed.body, { error: 'unavailable' });
});
