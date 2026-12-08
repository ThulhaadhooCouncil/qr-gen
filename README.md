# qr-gen

A small QR code generator that runs on **Cloudflare Workers**.

- Enter a URL, get a **PNG with a transparent background** (black modules) and the logo in the centre.
- Dark mode switch (remembers your choice, follows the OS by default).
- No login, no database, no secrets: the Worker is fully stateless.
- No runtime dependencies: the QR encoder and PNG writer are included in `src/`.

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ameer1234567890/qr-gen)

Clicking the button connects your GitHub/GitLab account, copies the repo into it, builds it and deploys it.
There is nothing to configure. Your app is then live at `https://qr-gen.<your-subdomain>.workers.dev`,
and later pushes to the repo redeploy it.

> **This app is public.** Anyone with the URL can generate QR codes. Nothing is stored or logged by the app.
> To limit abuse, add a Cloudflare rate-limiting rule on `/api/generate`
> (*Security → WAF → Rate limiting rules*), or put the Worker behind Cloudflare Access.

## Run locally

```sh
npm install
npm run dev     # http://localhost:8787
```

## Deploy from the command line

```sh
npm install
npx wrangler login
npm run deploy
```

## How it works

- `src/index.ts`: the Worker. `GET /` serves the page; `POST /api/generate` takes `{"url": "..."}` and
  returns a PNG. Only `http://` and `https://` URLs up to 2048 bytes are accepted.
- `src/qr.ts`: QR encoding (byte mode, versions 1-40). It uses the strongest error correction that
  fits the URL (H, then Q, then M).
- `src/render.ts`: draws the code, clears the middle and places the logo.
- `src/logo.ts`, `src/logo-data.ts`: the logo, embedded as a small palette image and resized per code.
- `src/png.ts`: palette PNG writer with transparency.
- `src/index.html`: the UI.
- `scripts/write-version.mjs`: generates `src/version.ts` at build time.

## Version in the footer

The footer shows the short git commit hash of the running build. `scripts/write-version.mjs` writes it to
`src/version.ts` (git-ignored) before every `wrangler dev` and `wrangler deploy`, via the `build` setting in
`wrangler.jsonc`. It takes the hash from Cloudflare's build environment (`WORKERS_CI_COMMIT_SHA`), or from your
local git checkout (with `-dirty` added if you have uncommitted changes), and shows `dev` if neither is
available. Nothing needs configuring.

## The logo

The logo covers up to ~30% of the code's width. Because a logo hides part of the code, the renderer
checks how many data codewords it would damage and shrinks the logo until each error-correction block
uses at most 60% of what it can repair, so the rest is headroom for printing and camera noise.
Very short URLs therefore get a slightly smaller logo, and very long URLs (over ~1,270 bytes, where
the code can only use a weaker error-correction level) get a smaller one too.

To change the logo, replace `assets/logo.png` (a circular logo on a transparent background works best)
and regenerate the embedded data:

```sh
pip install pillow numpy
python3 scripts/build-logo.py
```

Each code takes a few milliseconds of CPU (mostly PNG compression). That is fine on the Workers Paid
plan; on the Free plan's 10 ms CPU limit, the first request to a cold instance may occasionally exceed
it. If you see "Exceeded CPU limit" errors, the Paid plan resolves it.

## License

MIT, see [LICENSE](LICENSE).
