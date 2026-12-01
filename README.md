# Tap to Review

NFC review stands for restaurants. A customer taps their phone on the stand, picks how the meal went and a few things that stood out, and gets a short review draft. They can edit it, then tap **Copy & post on Google**: the draft is copied and the restaurant's Google review box opens, so they paste and post.

No app, no sign-up, no external platform for the customer. One static page, one small serverless function, hosted on Vercel.

## How it fits together

```
NFC tag ──> https://<your-domain>/r/<restaurant-id>
              │
              ├─ public/r.html + assets/app.js    the page the customer sees
              ├─ public/restaurants.json          names, chips, Google links (one entry per stand)
              └─ POST /api/generate               writes the draft with Groq
                   └─ falls back to an offline draft if the AI is slow, down or not configured
```

- The page always produces a draft. If the API fails for any reason, `composeDraft` in `public/assets/rules.js` writes one from the picks.
- The API only accepts chip ids from `restaurants.json`, never free text, so nobody can use it as a free chatbot on your key.
- Every customer gets the same Google button, whatever they pick. Sending only happy customers to Google ("review gating") breaks Google's rules.

## Add a restaurant

1. Find the restaurant's Google **Place ID** with Google's [Place ID Finder](https://developers.google.com/maps/documentation/places/web-service/place-id). It looks like `ChIJ...`. If the owner has a review link from their Google Business Profile ("Ask for reviews", e.g. `https://g.page/r/.../review`), you can use that as `reviewUrl` instead.
2. Add an entry to `public/restaurants.json`. The key is what goes in the URL:

```json
"anand-bhavan": {
  "name": "Anand Bhavan",
  "placeId": "ChIJxxxxxxxxxxxxxxxx",
  "accent": "#b45309",
  "chips": [
    { "id": "dosa", "label": "Dosa", "say": "the dosa was crisp and fresh" },
    { "id": "filter-coffee", "label": "Filter coffee", "say": "the filter coffee was great" },
    { "id": "friendly", "label": "Friendly staff", "say": "the staff were friendly" }
  ],
  "improve": [
    { "id": "slow", "label": "Slow service", "say": "service was a bit slow" }
  ]
}
```

   - `label` is what the chip shows. `say` is how it reads inside a sentence; both the AI and the offline draft use it.
   - `improve` holds the "Could be better" chips. Keep a few: honest mixed reviews read as real, and they keep you clear of review-gating rules.
   - `accent` is optional (a `#rrggbb` colour for buttons and selected chips).
   - Customers can pick up to 6 chips.
3. Run `npm test`. It checks every entry (unique ids, valid colour, a Google link for non-demo stands).
4. Push to `main`. Vercel redeploys in about a minute.

## Write the NFC tags

Use NTAG213 or NTAG215 tags. In the free **NFC Tools** app (Android or iOS): Write → Add a record → URL → `https://<your-domain>/r/<restaurant-id>` → Write, then tap the tag. Test it with a phone, then **lock** the tag (Other → Lock tag) so nobody can rewrite it. Locking is permanent.

Because the tag points at your domain, not straight at Google, you can change where it leads later by editing `restaurants.json`, without touching the tag.

It's worth printing a small QR code with the same URL on the stand for phones with NFC turned off.

## Configuration (Vercel environment variables)

| Variable | Required | What it does |
|---|---|---|
| `GROQ_API_KEY` | For AI drafts | Groq API key. Without it every draft comes from the offline composer. |
| `GROQ_MODEL` | No | Defaults to `openai/gpt-oss-120b`. `openai/gpt-oss-20b` also works. |

Set or change them with `vercel env add GROQ_API_KEY production` (or in the Vercel dashboard → Settings → Environment Variables), then redeploy.

## Develop and test

```bash
npm test          # unit tests + the API handler against a fake Groq server
vercel dev        # run the site locally at http://localhost:3000/r/demo
```

## Costs

- Vercel Hobby (free) and Groq's free tier cover a pilot. A draft uses roughly 300 input and 60–100 output tokens. Check Groq's current pricing and rate limits before quoting a restaurant.
- `/api/generate` limits each client IP to 10 drafts a minute per server instance. Groq's per-key limits are the hard cap.

## Files

| Path | What it is |
|---|---|
| `public/r.html`, `public/assets/app.js`, `public/assets/styles.css` | The customer page |
| `public/assets/rules.js` | Shared rules: valid picks, feelings, Google link, offline draft |
| `public/restaurants.json` | One entry per stand |
| `api/generate.js` | Serverless function that calls Groq |
| `lib/prompt.js` | Request checks, the prompt, output clean-up |
| `test/` | `node --test` suites |
| `vercel.json` | `/r/:id` rewrite, security headers, function settings |
