/**
 * Frontend service layer for the existing VIDEO DOWNLOAD HUB Express API.
 *
 * Contracts are documented in docs/backend-api-map.md and mirror
 * server/index.js exactly. Nothing here fabricates data: every function
 * returns the server payload or throws an ApiError carrying the server message.
 */

export class ApiError extends Error {
  constructor(message, { status = 0, code = null, cause = null } = {}) {
    super(message || 'Request failed.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (cause) this.cause = cause;
  }
}

const JOB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('The server returned an unexpected response.', {
      status: response.status,
    });
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Could not reach the server. Check your connection and retry.', {
      cause: err,
    });
  }

  const payload = await readJson(response);
  if (!response.ok) {
    throw new ApiError(payload.error || `Request failed (HTTP ${response.status}).`, {
      status: response.status,
      code: payload.code || null,
    });
  }
  return payload;
}

/**
 * POST /api/analyze
 * @param {string} url
 * @param {{ authorized?: boolean, signal?: AbortSignal }} options
 * @returns {Promise<{ result: object, fetcher?: string, attempts?: object[] }>}
 */
export async function analyzeUrl(url, { authorized = true, signal } = {}) {
  const payload = await request('/api/analyze', {
    method: 'POST',
    body: { url, authorized },
    signal,
  });
  if (!payload?.result || !Array.isArray(payload.result.formats)) {
    throw new ApiError('The server did not return downloadable formats for this link.');
  }
  return payload;
}

/**
 * POST /api/jobs
 * @param {{
 *   url: string, formatSelector: string, ext: string, audioOnly?: boolean,
 *   title?: string, analysisId?: string, authorized?: boolean, signal?: AbortSignal
 * }} payload
 * @returns {Promise<{ jobId: string }>}
 */
export async function createJob(payload, { signal } = {}) {
  const body = {
    url: payload.url,
    formatSelector: payload.formatSelector,
    ext: payload.ext,
    audioOnly: Boolean(payload.audioOnly),
    title: payload.title || 'video-download-hub',
    authorized: payload.authorized !== false,
  };
  if (payload.analysisId) body.analysisId = payload.analysisId;

  const data = await request('/api/jobs', { method: 'POST', body, signal });
  if (!data?.jobId || !JOB_ID_RE.test(data.jobId)) {
    throw new ApiError('The server did not return a valid job id.');
  }
  return data;
}

/**
 * GET /api/jobs/:jobId
 * @param {string} jobId
 * @param {{ signal?: AbortSignal }} options
 */
export async function getJob(jobId, { signal } = {}) {
  if (!JOB_ID_RE.test(String(jobId || ''))) {
    throw new ApiError('Invalid download job id.');
  }
  return request(`/api/jobs/${encodeURIComponent(jobId)}`, { signal });
}

/**
 * GET /api/jobs/:jobId/file — real downloadable file URL.
 * @param {string} jobId
 */
export function jobFileUrl(jobId) {
  if (!JOB_ID_RE.test(String(jobId || ''))) return null;
  return `/api/jobs/${encodeURIComponent(jobId)}/file`;
}

/**
 * Remove path separators / control characters before using a server-provided
 * filename as the HTML `download` attribute. The server already sanitizes it;
 * this is a defence-in-depth measure.
 */
export function sanitizeDownloadName(name, fallback = 'video-download-hub.mp4') {
  const clean = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return clean || fallback;
}

export const WORKFLOW_JOB_STATUSES = ['starting', 'downloading', 'processing', 'ready', 'error'];
