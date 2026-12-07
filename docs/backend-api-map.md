# Backend API Map (verified against source)

Source of truth: `server/index.js`, `server/fetchers/**`.

The backend is an Express 5 application that also serves the built Vite frontend
from `dist/`. No backend code was changed for the 3D office work.

## Runtime constants

| Constant | Value | Source |
| --- | --- | --- |
| Default port | `3001` (`PORT` env overrides, Docker sets `10000`) | `server/index.js:26` |
| Job TTL | 15 minutes | `JOB_TTL_MS` |
| Download timeout | 10 minutes | `DOWNLOAD_TIMEOUT_MS` |
| JSON body limit | 32 kb | `express.json({ limit: '32kb' })` |
| Static root | `dist/` when it exists | `server/index.js:482` |
| SPA fallback | `GET /{*splat}` → `dist/index.html` | `server/index.js:484` |

Jobs and analyses are stored in **in-process `Map`s**. They are not shared
between instances and disappear on restart / TTL expiry. Any frontend polling
design must tolerate `404` for an expired job.

## GET /api/health

Response `200`:

```json
{ "ok": true, "ytDlp": true, "ffmpeg": true }
```

`ytDlp` / `ffmpeg` are live binary probes.

## GET /api/fetchers

Response `200`:

```json
{
  "fetchers": [
    {
      "id": "direct",
      "name": "Direct Media",
      "priority": 100,
      "requiresCredentials": false,
      "credentialsEnv": [],
      "available": true,
      "capabilities": ["mp4", "webm", "mov", "m4v", "mp3", "m4a"],
      "notes": "..."
    }
  ]
}
```

## POST /api/analyze

Inspects a link and returns real metadata + selectable formats.

Request:

```json
{
  "url": "https://www.youtube.com/watch?v=...",
  "authorized": true
}
```

- `authorized` **must be exactly `true`**, otherwise `400`.
- URL is validated server-side (`validateExternalUrl`): http/https only, no
  credentials in URL, no private/loopback destinations, supported platform host
  or a direct media extension (`.mp4 .webm .mov .m4v .mp3 .m4a`).
- Extraction chain: direct media → official APIs (Vimeo/YouTube metadata) →
  yt-dlp → public Instagram scraper.

Success `200`:

```json
{
  "result": {
    "normalizedUrl": "https://...",
    "host": "youtube.com",
    "platformId": "youtube",
    "platformName": "Youtube",
    "title": "Video title",
    "uploader": "Channel",
    "duration": "12:34",
    "thumbnailUrl": "https://...",
    "isDirectMedia": false,
    "analysisId": "uuid (only for IG / official API media)",
    "fetcherId": "ytdlp",
    "formats": [
      {
        "id": "mp4-1080",
        "type": "video",
        "quality": "1080p Full HD",
        "resolution": "1920 × 1080",
        "format": "MP4",
        "ext": "mp4",
        "size": "48.2 MB",
        "recommended": true,
        "formatSelector": "137+bestaudio[ext=m4a]/...",
        "audioOnly": false
      }
    ]
  },
  "fetcher": "ytdlp",
  "attempts": []
}
```

`formats[].type` is `video`, `audio` or `image`.
`formats[].formatSelector` is opaque and **must be passed back verbatim**.
`formats[].audioOnly` tells the job endpoint to transcode with FFmpeg.

Errors:

| Status | Meaning |
| --- | --- |
| `400` | missing `authorized`, empty/invalid URL, bad body |
| `403` | unsupported domain, private destination, DRM |
| `410` | Instagram / API analysis expired |
| `422` | extraction failed / no formats |
| `503` | yt-dlp or FFmpeg missing |

Error body: `{ "error": "human readable", "code"?: "FETCH_FAILED", "attempts"?: [] }`.

## POST /api/jobs

Starts a real download job. Returns immediately.

Request:

```json
{
  "url": "https://...",
  "formatSelector": "137+bestaudio[ext=m4a]/...",
  "ext": "mp4",
  "audioOnly": false,
  "title": "Video title",
  "analysisId": "uuid-if-required",
  "authorized": true
}
```

- `authorized` must be `true`.
- `ext` must be in `ALLOWED_FORMATS` (`mp4 webm mov m4v mp3 m4a jpg jpeg png webp`).
- `formatSelector` must match a safe character whitelist, or be `direct`,
  `ig-media:<n>` or `api-media:<n>`.
- Direct media uses a streaming fetch into `os.tmpdir()/vdh-*`.
- yt-dlp path spawns `yt-dlp` (IPv4 forced, `bgutil` PO-token provider, client
  `default,mweb`), merges MP4 / extracts MP3 with FFmpeg when available.
- Instagram and official-API media require the `analysisId` returned by
  `/api/analyze`; selecting an item re-validates the CDN URL.

Success `202`:

```json
{ "jobId": "uuid" }
```

Errors: `400` (authorization / invalid format), `403` (CDN rejected),
`404` (selected item missing), `410` (analysis expired), `503` (binary missing).

## GET /api/jobs/:jobId

Polling endpoint.

Response `200`:

```json
{
  "id": "uuid",
  "status": "starting | downloading | processing | ready | error",
  "progress": 42.7,
  "speed": "3.1 MB/s",
  "eta": "00:12",
  "phase": "Downloading media stream...",
  "filename": "Title.mp4",
  "size": 48210344,
  "sizeFormatted": "46 MB",
  "error": null
}
```

Notes for the UI:

- `progress` comes from yt-dlp `[download]` lines or direct-stream byte counts.
  For unknown-length direct streams the backend reports `50` (its own value).
- `processing` means FFmpeg merge/extract is running (backend sets ~`99`).
- `status: "error"` includes a human-readable `error`.
- `404` = job expired or never existed.

## GET /api/jobs/:jobId/file

Streams the finished file with `Content-Disposition: attachment` and the sanitized
filename. Only valid when `status === "ready"`. `404` otherwise.

The frontend must use this URL directly for the download button; there is no
signed URL or separate CDN.

## GET /api/download-direct

Legacy/alternate direct-media proxy: `?url=...&title=...&authorized=1`.
Only works for direct media extensions. Not used by the new 3D workflow (it uses
the job endpoints so progress is visible).

## Frontend integration contract used by the 3D office

`src/api/downloadClient.js` mirrors exactly the four calls above:

1. `POST /api/analyze` → `result.formats`
2. `POST /api/jobs` → `jobId`
3. `GET /api/jobs/:jobId` → real status/progress
4. `GET /api/jobs/:jobId/file` → real file bytes

No mock data, fake progress, fabricated completion, or alternate download engine
is used anywhere in the 3D experience.
