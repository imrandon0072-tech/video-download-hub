# Implementation Plan

Status legend: `[x]` done & verified, `[~]` done but verification limited,
`[ ]` not started.

## Phase 0 — Safety

- [x] Inspected working tree (`main`, clean, in sync with origin).
- [x] Created dedicated branch `feat/3d-office`.
- [x] Backend files untouched; only frontend, docs and tests added.
- [x] Dependencies added with lockfile: three, @react-three/fiber,
      @react-three/drei (runtime), vitest (dev).

## Phase 1 — Audit

- [x] `docs/backend-api-map.md` written from source, not guesses.
- [x] `docs/3d-office-architecture.md` written.
- [x] `docs/implementation-plan.md` (this file).
- [x] Confirmed no existing test suite in the repository.

## Phase 2 — 3D office

- [x] React Three Fiber Canvas + lazy loading.
- [x] Room shell, glass manager cabin, entrance façade, neon accents,
      reception, manager cabin, workstation floor, delivery area.
- [x] Furniture and live monitor screens.
- [x] Lighting, fog, shadows (desktop) / lighter path (mobile).
- [x] Procedural characters (no missing asset can block the app).
- [x] Camera director: exterior → reception → cabin → follow worker →
      workstation → back to reception → completion.
- [x] Skip intro, replay, reduced motion, manual orbit, mobile framing.

## Phase 3 — Workflow + integration

- [x] Real `/api/analyze` call with client + server validation.
- [x] Format/quality selection from real `result.formats`.
- [x] Real `/api/jobs` creation and 900 ms polling.
- [x] Real `/api/jobs/:id/file` download link.
- [x] Honest indeterminate progress when the backend has no percentage.
- [x] Recoverable error states (analysis, job, expired job).
- [x] No fabricated percentages or completion.

## Phase 4 — UI / fallback

- [x] HUD: URL, paste, authorization, format family, quality, dialogue,
      employee status, progress, result, errors.
- [x] WebGL probe + error boundary + `Fallback2D` (existing DownloaderHero,
      same backend).
- [x] Responsive stack: 3D viewport + side panel desktop, stacked mobile.

## Phase 5 — Verification

- [x] `npm run build`.
- [x] Unit tests: URL client validation, workflow purity, WebGL probe,
      camera shot mapping.
- [~] API integration tests: health, validation failures, direct MP4 job +
      real file bytes, expired job. Run against a locally spawned Express.
- [~] MP3 test: depends on public platform extraction from this data centre;
      executed and result recorded honestly.
- [~] WebGL fallback: probe unit test + SSR render test of the 2D UI
      (no browser available in this environment).
- [ ] Real-device mobile profiling (not executable here; responsive classes and
      DPR caps reviewed).
- [ ] Commit + push only after build/tests pass.

## Phase 6 — Deploy

- Build is still `vite build` → `dist/`, served by the same Express server.
- Dockerfile unchanged (`npm ci`, `npm run build`, `npm start`).
- No new environment variables.
- Render: redeploy the same service after the branch is merged.

## Known limitations

- Jobs and analyses are in-memory (`Map`) on the server; a restart or the
  15-minute TTL cancels polling. The UI reports this as an error.
- YouTube extraction from data-centre IPs may be blocked; that is an upstream
  limitation of yt-dlp, not the 3D UI.
- Procedural avatars are placeholders, not scanned humans.
- No test framework existed, so a new Vitest suite is introduced.
