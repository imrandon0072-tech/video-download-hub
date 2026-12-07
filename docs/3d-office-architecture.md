# 3D Office Architecture

## Goal

Turn the existing downloader into a cinematic 3D corporate office while keeping
the Express + yt-dlp + FFmpeg engine untouched. The office is a frontend layer:
every number, file and status shown in the scene comes from the real API.

## Stack

- React 19 + Vite 7 (existing)
- `three` 0.187
- `@react-three/fiber` 9 (React 19 renderer)
- `@react-three/drei` 10 (`OrbitControls`, `AdaptiveDpr`)
- Tailwind 3 (existing visual language)
- `lucide-react` icons (existing)

No GLTF/GLB asset is shipped. All geometry is procedural (Three.js primitives).
This keeps the bundle small, avoids CDN/licence risk, and guarantees the app
still works if an asset fails. Characters are documented placeholders (see
"Characters & licensing").

## Layering

```
App
└─ OfficeExperience (lazy chunk)            ← WebGL detection, 2D/3D switch
   ├─ OfficeScene (Canvas)                  ← 3D chunk, loaded only if WebGL works
   │  ├─ OfficeRoom / Furniture             ← architecture + PBR-ish materials
   │  ├─ Workstations                       ← live canvas-texture screens
   │  ├─ Characters                         ← 4 procedural rigs
   │  └─ CameraDirector                     ← cinematic / manual camera
   ├─ OfficeHud (DOM)                       ← accessible controls + dialogue
   │  └─ useOfficeWorkflow()                ← single source of truth
   └─ Fallback2D (DOM)                      ← WebGL-free path, same backend
```

`useOfficeWorkflow` owns all async work (analyze, create job, poll, download URL)
and exposes a cinematic `phase`. Both the DOM HUD and the 3D scene subscribe to
the same phase, so dialogue, camera and real job status cannot drift apart.

## Workflow state machine

```
IDLE → WELCOME → AWAITING_URL
                    │ submit URL (POST /api/analyze)
                    ▼
                URL_SUBMITTED  (format + quality picker, user confirms)
                    │
                    ▼
               MANAGER_REVIEW  (manager dialogue, auto)
                    ▼
               WORKER_ASSIGNED (worker dialogue, auto)
                    ▼
               WORKER_WALKING  (worker walks to desk, then POST /api/jobs)
                    ▼
               DOWNLOADING ──► PROCESSING   (real polled job.status)
                    │                │
                    └──────┬─────────┘
                           ▼ ready
                       DELIVERY  (worker walks back, real file exists)
                           ▼
                      COMPLETED
```

`FAILED` is reachable from every async step. Analysis errors return to
`AWAITING_URL` so the visitor can correct the link.

### Honesty rules

- `DOWNLOADING` / `PROCESSING` are only entered after `POST /api/jobs` succeeds.
- The progress bar is determinate only when `Number.isFinite(job.progress)`.
  Otherwise it renders an indeterminate animation and the backend `phase` text.
- `COMPLETED` requires `job.status === "ready"` and shows the real
  `/api/jobs/:id/file` URL. No timer ever fakes completion.
- A job `404` (expired/restarted server) surfaces as a recoverable error.

### Cinematic timings

Durations live in `src/office/workflow.js` and are shared by the camera and the
characters (`WALK_MS`, `RETURN_MS`, `DIALOGUE_MS`). Reduced-motion mode collapses
all movement to its destination instantly but keeps the same API calls.

## Camera

`CameraDirector` computes a target shot per phase:

| Phase | Shot |
| --- | --- |
| IDLE / WELCOME | exterior dolly through the entrance |
| AWAITING_URL / URL_SUBMITTED | receptionist medium shot |
| MANAGER_REVIEW | inside manager glass cabin |
| WORKER_ASSIGNED | reception wide (manager + worker handoff) |
| WORKER_WALKING | trailing the worker across the floor |
| DOWNLOADING / PROCESSING | over-the-shoulder at the workstation screen |
| DELIVERY | trailing the worker back to reception |
| COMPLETED | wide reception pull-back |
| FAILED | receptionist medium shot |

Positions are damped (`1 - exp(-k·dt)`) toward the target, so no jump cuts.
Walking shots call `workerPosition()` — the same pure function used to move the
character — so the camera follows the employee, not a duplicated animation.

Controls:

- **Look around** → drei `OrbitControls` (director paused, damping preserved).
- **Reduce motion** → instant framing, no walking camera movement.
- **Skip intro** → immediately lands on `AWAITING_URL`.
- **Replay tour** → only when no job is in flight; resets camera to the exterior.
- Mobile → wider FOV, slightly larger offsets, portrait-safe framing.

## Office layout (metres)

```
z-8  ┌──────────────────────────────────────┐
     │  MANAGER CABIN      │  WORKSTATIONS   │
     │  (glass)            │  worker + proc  │
z-3  └──────┬──────────────┴─────────────────┘
             │ aisle
z 5          │        ┌───────────────┐
z 6          │        │ RECEPTION DESK│
z 9  ════════╧════════╡  ENTRANCE     ╞══════  glass façade
```

Furniture, walls, plants, neon strips and ceiling panels are built in
`src/office/scene/OfficeRoom.jsx` / `Furniture.jsx`.

## Characters & licensing

Four roles: Receptionist, Manager, Download Worker, Processing Worker.

Because no properly licensed rigged GLB was available offline, the shipped
characters are **original procedural avatars** built from Three.js primitives
with code-driven animation:

- idle: breathing + weight shift
- walk: leg/arm swing, applied while interpolating along the aisle path
- talk: head nod + hand gesture, used for the active speaker
- work: typing/reading loop at desks

They are placeholders by design and documented as such in `Characters.jsx`.
Replacing them later with a licensed GLB only requires swapping the visual
group; the role positions and animation-state API are unchanged.

## Performance

- 3D code is a separate lazy chunk; the initial page still renders if it fails.
- `dpr` capped (1.5 desktop / 1.25 mobile), antialias off on mobile.
- Shadows: one shadow-casting directional light, 1024 map, off on mobile.
- No external HDR/GLB/texture downloads; textures are generated once with
  `CanvasTexture` and only redrawn when the job status text changes.
- ~100 low-poly meshes, no per-frame allocations in hot paths (reused vectors).
- `AdaptiveDpr` from drei lowers resolution under load.
- All timers/listeners are cleared on unmount; pollers stop on reset.
- `prefers-reduced-motion` honored on first load.

## WebGL fallback

`detectWebGL()` probes for a context before the 3D chunk is imported. If the
probe fails, if the lazy import throws, or if the Canvas raises an error, the UI
switches to `Fallback2D` — a compact light-theme-free panel around the existing
`DownloaderHero` component, which uses the same Express endpoints. The workflow
remains fully usable.

## File map

```
src/api/downloadClient.js          typed fetch layer + ApiError
src/office/webgl.js                WebGL probe (no three import)
src/office/workflow.js             phases, timings, dialogues, worker path, shots
src/office/useOfficeWorkflow.js    async workflow state + polling
src/office/OfficeExperience.jsx    mode switch, error boundary, layout
src/office/OfficeScene.jsx         Canvas, lights, scene composition
src/office/scene/OfficeRoom.jsx    room shell, glass, signs
src/office/scene/Furniture.jsx     desks, chairs, plants, monitors
src/office/scene/Characters.jsx    procedural avatars + animation
src/office/scene/CameraDirector.jsx camera shots + controls
src/office/scene/textures.js       runtime canvas textures (signs/screens)
src/office/ui/OfficeHud.jsx        request/progress/result UI + dialogue
src/office/ui/Fallback2D.jsx       2D fallback (existing downloader)
tests/*.test.js                    unit + integration tests
```
