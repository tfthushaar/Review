import http from 'node:http';

// Calls a Vercel-style (req, res) handler with a fake request and a response
// object that records status, headers and JSON body.
let ipCounter = 0;

export function call(handler, body, { method = 'POST', origin, ip, cookie } = {}) {
  const req = {
    method,
    body,
    headers: {
      host: 'stand.test',
      'x-forwarded-for': ip || `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
      ...(origin ? { origin } : {}),
      ...(cookie ? { cookie } : {}),
    },
  };
  const res = {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return Promise.resolve(handler(req, res)).then(() => res);
}

export function completion(content, finish = 'stop') {
  return {
    id: 'chatcmpl-test', object: 'chat.completion', model: 'openai/gpt-oss-120b',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
    usage: { prompt_tokens: 150, completion_tokens: 60, total_tokens: 210 },
  };
}

// A local stand-in for the Groq API. Points GROQ_BASE_URL at itself and sets
// a fake key. `mock.reply` decides each response; `mock.seen` records requests.
export async function startGroqMock(t) {
  const mock = {
    seen: [],
    reply: () => ({ status: 200, body: completion('Good experience overall. The staff were friendly.') }),
  };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      mock.seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(raw) });
      const { status, body } = mock.reply();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  process.env.GROQ_API_KEY = 'gsk_test';
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  return mock;
}
