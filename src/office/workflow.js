/**
 * Pure workflow definitions for the 3D office.
 *
 * No React / Three imports live here so the state machine, camera shot mapping
 * and worker path can be unit tested in Node.
 */

export const PHASES = [
  'IDLE', 'WELCOME', 'AWAITING_URL', 'URL_SUBMITTED',
  'MANAGER_REVIEW', 'WORKER_ASSIGNED', 'WORKER_WALKING',
  'DOWNLOADING', 'PROCESSING', 'DELIVERY',
  'CUSTOMER_THANKS', 'MANAGER_FAREWELL', 'COMPLETED', 'FAILED',
];

export const SPEAKERS = {
  receptionist: { name: 'ASSISTANT', role: 'RECEPTION', accent: '#34d399' },
  manager: { name: 'MANAGER SIR', role: 'OFFICE MANAGER', accent: '#d6b66f' },
  worker: { name: 'VIDEO PROCESSOR', role: 'PROCESSING TEAM', accent: '#22d3ee' },
  processor: { name: 'DELIVERY BOY', role: 'DELIVERY TEAM', accent: '#fbbf24' },
  customer: { name: 'CUSTOMER', role: 'GUEST', accent: '#c084fc' },
};

/** Timings in milliseconds (shared by dialogue, camera and character motion). */
export const TIMINGS = {
  IDLE: 700,
  WELCOME: 5200,
  URL_SUBMITTED: 0,
  MANAGER_REVIEW: 3400,
  WORKER_ASSIGNED: 3000,
  WALK: 4200,
  RETURN: 3600,
  DELIVERY: 0,
  CUSTOMER_THANKS: 2100,
  MANAGER_FAREWELL: 2500,
  MIN_DOWNLOAD_DWELL: 2600,
  MIN_PROCESSING_DWELL: 1400,
  POLL: 900,
};

export const DIALOGUE = {
  IDLE: { speaker: 'receptionist', text: 'Namaste Sir! Video Download Hub mein aapka swagat hai.' },
  WELCOME: { speaker: 'receptionist', text: 'Namaste Sir! Video Download Hub mein aapka swagat hai.' },
  AWAITING_URL: { speaker: 'receptionist', text: 'Please paste your video link and choose your format.' },
  URL_SUBMITTED: { speaker: 'receptionist', text: 'Your link has been received. I am checking the available formats.' },
  MANAGER_REVIEW: { speaker: 'manager', text: 'Please assign this request to our Video Processor.' },
  WORKER_ASSIGNED: { speaker: 'worker', text: 'I have received the request. I will process it now.' },
  WORKER_WALKING: { speaker: 'worker', text: 'I am heading to my workstation.' },
  DOWNLOADING: { speaker: 'worker', text: 'The video is downloading. Live server status is shown here.' },
  PROCESSING: { speaker: 'worker', text: 'Sir, aapka video process ho raha hai.' },
  DELIVERY: { speaker: 'processor', text: 'Sir, aapka video taiyaar hai. Yeh lijiye.' },
  CUSTOMER_THANKS: { speaker: 'customer', text: 'Thank you!' },
  MANAGER_FAREWELL: { speaker: 'manager', text: 'Dobara zaroor aaiyega!' },
  COMPLETED: { speaker: 'receptionist', text: '' },
  FAILED: { speaker: 'worker', text: 'The server could not complete this request. Please check the error and retry.' },
};

export const PHASE_LABELS = {
  IDLE: 'Opening the office',
  WELCOME: 'Welcome',
  AWAITING_URL: 'Awaiting your link',
  URL_SUBMITTED: 'Link received',
  MANAGER_REVIEW: 'Manager review',
  WORKER_ASSIGNED: 'Processor assigned',
  WORKER_WALKING: 'Walking to workstation',
  DOWNLOADING: 'Downloading',
  PROCESSING: 'Processing with FFmpeg',
  DELIVERY: 'Delivery to reception',
  CUSTOMER_THANKS: 'Customer response',
  MANAGER_FAREWELL: 'Farewell',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
};

export const ROLE_STATUS = {
  receptionist: {
    label: 'Assistant',
    get: (phase) => phase === 'WELCOME' || phase === 'IDLE' ? 'Greeting the customer' :
      ['AWAITING_URL', 'URL_SUBMITTED'].includes(phase) ? 'Assisting the customer' :
      ['DELIVERY', 'CUSTOMER_THANKS', 'MANAGER_FAREWELL', 'COMPLETED'].includes(phase) ? 'At the front desk' : 'Standing by',
  },
  manager: {
    label: 'Sir',
    get: (phase) => phase === 'MANAGER_REVIEW' ? 'Reviewing the request' :
      phase === 'MANAGER_FAREWELL' ? 'Saying farewell' : 'In the cabin',
  },
  worker: {
    label: 'Video Processor',
    get: (phase) => phase === 'WORKER_ASSIGNED' ? 'Request received' :
      phase === 'WORKER_WALKING' ? 'Walking to workstation' :
      phase === 'DOWNLOADING' ? 'Downloading media' :
      phase === 'PROCESSING' ? 'Processing video' : 'At workstation',
  },
  processor: {
    label: 'Delivery Boy',
    get: (phase) => phase === 'DELIVERY' ? 'Delivering the ready file' :
      ['CUSTOMER_THANKS', 'MANAGER_FAREWELL', 'COMPLETED'].includes(phase) ? 'Delivery completed' : 'Standing by',
  },
  customer: {
    label: 'Customer',
    get: (phase) => phase === 'CUSTOMER_THANKS' ? 'Thanking the team' :
      ['MANAGER_FAREWELL', 'COMPLETED'].includes(phase) ? 'At reception' : 'Waiting',
  },
};

/* ------------------------------------------------------------------ */
/* Worker path & camera shots                                          */
/* ------------------------------------------------------------------ */

export const WORKER_RECEPTION = [3.7, 0, 6.9];
export const WORKER_DESK = [4.8, 0, -0.55];
const PATH_CONTROL = [4.25, 0, 3.2];

const clamp01 = (value) => Math.max(0, Math.min(1, value));

export const easeInOutCubic = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export function quadraticPathPoint(t) {
  const x = clamp01(t);
  const inv = 1 - x;
  const a = WORKER_RECEPTION;
  const c = PATH_CONTROL;
  const b = WORKER_DESK;
  return [
    inv * inv * a[0] + 2 * inv * x * c[0] + x * x * b[0],
    0,
    inv * inv * a[2] + 2 * inv * x * c[2] + x * x * b[2],
  ];
}

/**
 * Position of the download worker for a given cinematic phase.
 * @param {string} phase
 * @param {number} phaseStartedAt epoch ms
 * @param {number} now epoch ms
 * @param {boolean} reducedMotion
 * @returns {[number, number, number]}
 */
export function workerPosition(phase, phaseStartedAt, now, reducedMotion = false) {
  const walkT = () => easeInOutCubic((now - phaseStartedAt) / TIMINGS.WALK);
  if (phase === 'WORKER_WALKING') {
    return quadraticPathPoint(reducedMotion ? 1 : walkT());
  }
  if (['DOWNLOADING', 'PROCESSING', 'FAILED', 'DELIVERY',
       'CUSTOMER_THANKS', 'MANAGER_FAREWELL', 'COMPLETED'].includes(phase)) {
    return [...WORKER_DESK];
  }
  return [...WORKER_RECEPTION];
}

/** Facing angle (radians) for the worker; models face +Z by default. */
export function workerHeading(phase, phaseStartedAt, now) {
  const p = workerPosition(phase, phaseStartedAt, now, false);
  const ahead = workerPosition(phase, phaseStartedAt, now + 60, false);
  const dx = ahead[0] - p[0];
  const dz = ahead[2] - p[2];
  if (Math.abs(dx) + Math.abs(dz) < 0.0005) {
    if (phase === 'DOWNLOADING' || phase === 'PROCESSING') return Math.PI;
    return 0;
  }
  return Math.atan2(dx, dz);
}

const add = (p, offset) => [p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]];

/**
 * Cinematic shot for a phase. Returns plain arrays so this stays testable
 * outside of Three.js.
 */
export function shotForPhase(phase, context = {}) {
  const {
    now = 0,
    phaseStartedAt = 0,
    reducedMotion = false,
    mobile = false,
    worker = WORKER_RECEPTION,
  } = context;

  const widen = mobile ? 1.22 : 1;
  let position = [0, 2.1, 9.4];
  let target = [0, 1.4, 7.0];
  let fov = mobile ? 55 : 46;

  switch (phase) {
    case 'IDLE':
    case 'WELCOME': {
      const t = reducedMotion
        ? 1
        : easeInOutCubic((now - phaseStartedAt) / Math.max(1, TIMINGS.WELCOME * 0.85));
      const from = [0, 4.1, 16.9];
      const to = [0, 2.05, 8.5];
      position = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
        from[2] + (to[2] - from[2]) * t,
      ];
      target = [0, 1.4, 5.2];
      break;
    }
    case 'AWAITING_URL':
      position = [0, 1.72, 8.45];
      target = [0, 1.44, 5.2];
      break;
    case 'URL_SUBMITTED':
      position = [0, 1.64, 8.15];
      target = [0, 1.44, 5.2];
      break;
    case 'MANAGER_REVIEW':
      position = [
        -4.55 * widen + (mobile ? 0.2 : 0),
        1.85,
        -4.15 + (mobile ? 0.9 : 0),
      ];
      target = [-6.7, 1.42, -6.45];
      fov = mobile ? 52 : 44;
      break;
    case 'WORKER_ASSIGNED':
      position = [1.2, 2.15, 9.8];
      target = [1.0, 1.25, 5.8];
      break;
    case 'WORKER_WALKING':
      position = add(worker, [1.9 * widen, 1.82, 1.7]);
      target = add(worker, [0, 1.25, -0.2]);
      fov = mobile ? 58 : 50;
      break;
    case 'DOWNLOADING':
      position = add(WORKER_DESK, [1.75 * widen, 1.8, 1.55]);
      target = add(WORKER_DESK, [0, 1.32, -1.25]);
      fov = mobile ? 54 : 46;
      break;
    case 'PROCESSING':
      position = add(WORKER_DESK, [1.25 * widen, 1.62, 1.15]);
      target = add(WORKER_DESK, [0, 1.28, -1.25]);
      fov = mobile ? 50 : 42;
      break;
    case 'DELIVERY':
    case 'CUSTOMER_THANKS':
    case 'MANAGER_FAREWELL':
      position = [0, 2.2, 10.8];
      target = [1.2, 1.2, 6.6];
      fov = mobile ? 58 : 50;
      break;
    case 'COMPLETED':
      position = [0, 2.35, 11.2];
      target = [0, 1.2, 5.8];
      break;
    case 'FAILED':
      position = add(WORKER_DESK, [1.85 * widen, 1.8, 1.55]);
      target = add(WORKER_DESK, [0, 1.32, -1.25]);
      fov = mobile ? 54 : 46;
      break;
    default:
      break;
  }

  return { position, target, fov };
}

/** Phases after which the camera should ignore automatic direction. */
export const CAMERA_LOCKED_PHASES = new Set(['COMPLETED']);

/* ------------------------------------------------------------------ */
/* Format helpers                                                      */
/* ------------------------------------------------------------------ */

export function formatFamily(option) {
  if (!option) return 'video';
  if (option.type === 'image') return 'image';
  if (option.type === 'audio') return 'audio';
  return 'video';
}

export function formatFamilyLabel(option) {
  const family = formatFamily(option);
  if (family === 'audio') return option.format === 'MP3' ? 'MP3' : 'Audio';
  if (family === 'image') return 'Image';
  return option.format === 'MP4' ? 'MP4' : 'Video';
}

export function pickDefaultFormat(formats) {
  if (!Array.isArray(formats) || formats.length === 0) return null;
  return (
    formats.find((item) => item.recommended) ||
    formats.find((item) => item.type === 'video') ||
    formats[0]
  );
}

/** Real progress when the backend supplied it; null means indeterminate. */
export function honestProgress(job) {
  const value = Number(job?.progress);
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
}

export function jobIsWorking(job) {
  return Boolean(job) && ['starting', 'downloading', 'processing'].includes(job.status);
}
