# Tap to Review

NFC review stands for local businesses. A customer taps their phone on the stand, picks how the visit went and a few things that stood out, and gets a short review draft. They can edit it, then tap **Copy & post on Google**: the draft is copied and the business's Google review box opens, so they paste and post.

No app, no sign-up, no external platform for the customer. Stands are set up in a small admin page; text is written by Groq; everything is hosted on Vercel.

## How it fits together

```
NFC tag ──> https://<your-domain>/r/<stand-id>
              │
              ├─ public/r.html + assets/app.js     the page the customer sees
              ├─ GET  /s/<stand-id>                the stand's config (rewritten to Vercel Blob, CDN-cached 60 s)
              └─ POST /api/generate                writes the draft with Groq
                   └─ falls back to an offline draft if the AI is slow, down or not configured

/admin ──> public/admin.html + assets/admin.js     sign in, pick a business type, edit, live preview, save
              └─ POST /api/admin                   sign-in, list/get/save/delete stands, preview drafts
```

- **Business types** (`public/assets/types.js`): restaurant/café, salon/spa, gym, clinic/dental, hotel/homestay, shop, car/bike service, other. Each type has default chips, the words the AI uses for that kind of business, the details it must never invent (no medical claims for clinics, no brand names for salons, and so on) and one worked example review.
- **Stands** are stored one per file in Vercel Blob (`stands/<id>.json`). Picking a type in the admin copies that type's chips into the stand, where you can rename, add or remove anything.
- The page always produces a draft. If the API fails for any reason, `composeDraft` in `public/assets/rules.js` writes one from the picks.
- `/api/generate` only accepts chip ids from the saved stand, never free text, so nobody can use it as a free chatbot on your key.
- Every customer gets the same Google button, whatever they pick. Sending only happy customers to Google ("review gating") breaks Google's rules.

## Setting up a stand

1. Open `/admin` and sign in.
2. **+ New**, then enter the business name and pick its **type**. The chips fill in from the type, and the live preview on the right shows exactly what customers will see.
3. Add the Google **Place ID** (find it with Google's [Place ID Finder](https://developers.google.com/maps/documentation/places/web-service/place-id); it starts with `ChIJ`) or, if the owner has one, their review link from Google Business Profile (`https://g.page/r/.../review`).
4. Edit the chips. "Chip" is what the customer taps; "In a sentence" is how it reads in the review, e.g. chip `Filter coffee`, sentence `the filter coffee was great`. Add the business's signature items first; they show first. Keep a few "Could be better" chips: honest mixed reviews read as real.
5. **Save**. The NFC link appears above the chips; the stand is live on it within a minute.

You can also write tags first and set them up later: a tag whose stand doesn't exist yet shows "This stand isn't set up yet" with a small **Staff: set up this stand** link that opens the admin with that ID filled in.

A stand's ID can't change after saving, because it's written on the tag. Deleting a stand makes its tag show "not set up" until you create a stand with the same ID again.

## Writing the NFC tags

Use NTAG213 or NTAG215 tags. In the free **NFC Tools** app (Android or iOS): Write → Add a record → URL → paste the NFC link from the admin → Write, then tap the tag. Test it with a phone, then **lock** the tag (Other → Lock tag) so nobody can rewrite it. Locking is permanent.

Because the tag points at your domain, not straight at Google, you can change everything about the stand later in the admin without touching the tag. It's worth printing a QR code with the same link on the stand for phones with NFC turned off.

## Deploying your own copy

1. Import the repo into Vercel (no build step; static files are in `public/`).
2. Create a public Blob store and connect it to the project. This adds `BLOB_READ_WRITE_TOKEN`:
   ```bash
   vercel blob create-store review-stands --access public --yes
   ```
3. Set the environment variables (Production, and Development for local runs):

   | Variable | What it does |
   |---|---|
   | `GROQ_API_KEY` | Groq API key. Without it every draft comes from the offline composer. |
   | `GROQ_MODEL` | Optional. Defaults to `openai/gpt-oss-120b`. |
   | `ADMIN_USERNAME` | Admin sign-in username (not case-sensitive). |
   | `ADMIN_PASSWORD` | Admin sign-in password. Changing it signs everyone out. |
   | `BLOB_READ_WRITE_TOKEN` | Added by step 2. |

4. Point the `/s/:id` rewrite in `vercel.json` at **your** store's public host (`https://<store>.public.blob.vercel-storage.com/stands/:id.json`).
5. Create the three demo stands and check the rewrite matches the store:
   ```bash
   vercel env pull .env.local
   node --env-file=.env.local scripts/seed.mjs
   ```
   The script never overwrites a stand that already exists (use `--force` to reset the demos), and it fails loudly if `vercel.json` points at a different store than the token.

## Develop and test

```bash
npm install
npm test                 # rules, prompt, /api/generate and /api/admin (fake Groq, in-memory store)
vercel dev               # run locally: http://localhost:3000/r/demo and /admin
```

To change a business type's defaults, edit `public/assets/types.js`. Existing stands keep their own chips; use **Reset to preset** in the admin to pull in the new defaults.

## Costs and limits

- Vercel Hobby, Vercel Blob's included usage and Groq's free tier cover a pilot. A draft uses roughly 450 input and 60–100 output tokens. Check Groq's current pricing and rate limits before quoting a business.
- `/api/generate` allows 30 drafts a minute per client IP per server instance (a busy venue shares one Wi-Fi IP). Groq's per-key limits are the hard cap.
- Admin sign-in is locked for 5 minutes after 8 wrong attempts from one IP. Sessions last 12 hours.

## Files

| Path | What it is |
|---|---|
| `public/r.html`, `public/assets/app.js`, `public/assets/styles.css` | The customer page (also used as the admin's live preview) |
| `public/admin.html`, `public/assets/admin.js`, `public/assets/admin.css` | The admin page |
| `public/assets/types.js` | Business-type presets |
| `public/assets/rules.js` | Shared rules: stand validation, valid picks, Google link, offline draft |
| `api/generate.js`, `api/admin.js` | Serverless functions |
| `lib/store.js` | Stand storage in Vercel Blob (fresh reads for the admin) |
| `lib/draft.js`, `lib/prompt.js` | The Groq call, the per-type prompt, output clean-up |
| `lib/auth.js`, `lib/http.js` | Admin sessions; shared request helpers |
| `scripts/seed.mjs` | Creates the demo stands |
| `test/` | `node --test` suites |
| `vercel.json` | Rewrites (`/r/:id`, `/admin`, `/s/:id`), security headers, function settings |
