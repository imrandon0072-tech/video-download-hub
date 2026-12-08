# Instagram extraction fix — diagnostic report

Date: 2026-12-08
Project: `video-download-hub` (Express 5 + Vite/React)

## 1. Root cause

The failure was **not** an Instagram block of this server. It was a stale scrape
contract in `server/fetchers/adapters/instagram.js`:

1. The adapter (priority 40, i.e. after yt-dlp) looked for media JSON inside the
   logged-out HTML in `<script data-sjs>` / `result.data.xig_polaris_media`.
2. Instagram no longer ships that payload. A current public Reel page is a
   ~618 KB JavaScript shell: measured `xig_polaris_media = 0`,
   `data-sjs` media nodes = 0, `video_versions = 0`. The data is fetched
   client-side after load.
3. Because the old parser found nothing, it threw the generic
   "Couldn't read this Instagram post..." error. The same page shape also
   defeats yt-dlp's Instagram extractor for logged-out requests, so the
   fallback failed with a login/rate-limit message too.
4. The old URL matcher also treated `https://www.instagram.com/share/reel/<id>/`
   as a normal Reel whose shortcode was the share id, so share links could never
   resolve.
5. `friendlyInstagramError()` did not recognise `checkpoint`, plain `404`,
   `Requested content is not available`, or "rate-limit reached", so those
   reached users as extractor text.

Evidence gathered with a plain HTTPS client (no bypasses):

- Public Reel/Post/TV embed page
  `https://www.instagram.com/<kind>/<shortcode>/embed/captioned/?cr=1&v=14`
  still returns `contextJSON -> gql_data.shortcode_media` with `video_url`,
  `display_url`, `video_duration`, owner and carousel children.
- That endpoint works for Reels, `/p/` video posts and `/tv/`, and returns
  `contextJSON: null` plus an "invalid" marker for deleted shortcodes.

## 2. Files modified

| File | Change |
| --- | --- |
| `server/fetchers/adapters/instagram.js` | Rewritten extraction: URL normalization, public embed reader, carousel/video/photo normalization, redirect-safe HTTP, timeouts, retries, error taxonomy. |
| `server/fetchers/adapters/ytdlp.js` | One transient retry with backoff, public-safe error text, timeout mapped to 504, quieter metadata call. |
| `server/fetchers/errors.js` | Added `toPublicMessage()` mapping for raw extractor failures (no stderr/URL leakage). |
| `server/fetchers/engine.js` | Highest-priority adapter now owns the error classification; removed the internal "Could not extract media info:" prefix. |
| `server/index.js` | Sanitized `attempts` in API responses; public-safe download-job errors; Instagram-specific mapping there too. |
| `package.json` | Added `npm test` (`node --test`). |
| `server/fetchers/__tests__/instagram.test.js` | New mocked test suite (19 tests). |

No adapter was removed. No endpoint, request/response shape used by the
frontend, or non-Instagram platform path was changed.

## 3. What changed

### URL handling
- Accepts `/p/`, `/reel/`, `/reels/`, `/tv/`, profile-qualified
  (`/<user>/reel/<code>/`), `/share/reel|reels|p|tv/<id>` and query strings.
- Rejects profiles, tag/explore pages, `/reels/audio/...`, malformed shortcodes
  with `IG_UNSUPPORTED` (400) instead of a generic extractor error.
- Share links follow the redirect to the canonical permalink (host-checked).

### Extraction
- Primary source: public embed `contextJSON.gql_data.shortcode_media`.
- Normalizes `GraphVideo`, `GraphSidecar` (all items), `GraphImage`, legacy
  `xig_polaris_media` payload (secondary), owner, caption, duration, poster and
  per-item dimensions.
- Returns one format per media item (`ig-media:<n>`) with CDN URL validation on
  download; carousels produce video+photo entries.
- Missing playable URL => `IG_NO_MEDIA`, never a fake URL.

### Network
- 12 s per-request timeout, max 3 redirects, 4 MB body cap.
- 2 retries with exponential backoff (350 ms, 700 ms) for timeout/network/5xx.
- `429` honours `Retry-After`; if it exceeds 5 s the adapter stops and reports
  `IG_RATE_LIMITED` instead of hammering (no proxies, no cookie farming).
- Only `https://*.instagram.com` redirect hops are followed.

### Error taxonomy (never leaks stderr/URLs/cookies)
`IG_PRIVATE` (422), `IG_NOT_FOUND` (404), `IG_UNAVAILABLE` (422),
`IG_UNSUPPORTED` (400), `IG_RATE_LIMITED` (429), `IG_LOGIN_REQUIRED` (422),
`IG_NO_MEDIA` (422), `IG_BLOCKED` (422), `IG_TIMEOUT` (504),
`IG_UPSTREAM` (502).

`/api/analyze` now returns `{fetcherId, code, status}` per attempt only, and
download failures run through `toPublicMessage()`.

## 4. Test results

Mocked only (no live Instagram calls in the suite):

```
npm test
# tests 19
# pass 19
# fail 0
```

Coverage: Reel, `/p/` post, `/tv/`, carousel, share redirect, dead share link,
invalid IG link, non-media IG link, private, deleted, unreadable/gated, 429
persistent, 429 retry-then-success, missing video URL, timeout retry->504,
embed parser states, adapter payload/store, yt-dlp Instagram mappings, and
other-platform error mapping.

Manual end-to-end verification (real network, separate from the suite):

- `POST /api/analyze` Reel `DgKlJ0cBexa` → 200, fetcher `instagram`,
  1 MP4 format, 640×1136, duration 0:07, correct owner/title.
- `/api/jobs` with `ig-media:0` → job `ready`, 100 %, 2,472,695 bytes;
  downloaded through the app: H.264 720×1280 + AAC, 7.52 s.
- Live adapter check: `/p/DgsEK2rgQMy/` video and `/p/DgqQpN8GCOh/` carousel
  (11 items: 4 videos, 7 photos) both extracted.
- Invalid `instagram.com/explore/tags/cats/` → 400 `IG_UNSUPPORTED` with the
  "paste a direct post link" message; unknown shortcode → 404 `IG_NOT_FOUND`.
- `npm run build` succeeds; every server file passes `node --check`.

## 5. Remaining limitations

- Login-gated content (private accounts, Stories, restricted posts) cannot be
  read publicly and now returns `IG_PRIVATE` / `IG_LOGIN_REQUIRED` /
  `IG_UNAVAILABLE` instead of crashing.
- Single-image posts: Instagram's logged-out embed currently returns
  `contextJSON: null` for lone GraphImage posts, so they report
  `IG_UNAVAILABLE`. Images inside carousels are extracted.
- Instagram can rate-limit by IP; the adapter respects it (429 + Retry-After)
  and does not attempt to evade it.
- The embed payload is an undocumented public endpoint; if Instagram changes it
  again, the adapter fails closed with a clear message and yt-dlp remains a
  fallback.
- CDN media URLs are signed and short-lived; downloads must happen within the
  15-minute analysis window (existing behaviour).
- Render's egress IP reputation may differ from the verification host; the error
  text will now state the real class (rate limit vs private vs deleted).

## 6. Render deploy readiness

- No new npm/pip dependencies, environment variables, ports, or build steps.
  `package-lock.json` is unchanged and in sync.
- `Dockerfile` already provides Node 22, ffmpeg, yt-dlp and the bgutil PoT
  provider; the new Instagram path needs only Node's `https` module.
- `SERVER` start command (`npm start`) and all existing endpoints are unchanged.
- Deploy check: `npm ci && npm test && npm run build`, then on Render
  `GET /api/health` and `POST /api/analyze` with a public Reel.
- Residual recommendation (not required for this fix): the image installs
  `yt-dlp[default] --pre` unpinned, so rebuilds can pick a different yt-dlp.
  Pinning it would make YouTube fallback behaviour reproducible.
