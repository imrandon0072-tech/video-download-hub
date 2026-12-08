import crypto from 'node:crypto';
import https from 'node:https';
import { FetcherError } from '../errors.js';
import { validateCdnUrl } from '../urlSafety.js';
import { formatDuration } from '../util.js';

/**
 * Instagram public media adapter.
 *
 * Instagram no longer ships media JSON in the logged-out HTML document: the
 * page is a 600 KB JavaScript shell whose data is fetched client-side. The old
 * `data-sjs` / `xig_polaris_media` scrape therefore returns nothing, which is
 * what produced the generic "Couldn't read this Instagram post" error.
 *
 * The public embed endpoint (`/<kind>/<shortcode>/embed/captioned/?cr=1&v=14`)
 * still returns the post as `contextJSON -> gql_data.shortcode_media` for
 * videos and carousels. This adapter reads that payload, keeps the legacy
 * product-info parser as a secondary source, and classifies failures precisely.
 */

const IG_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const IG_PAGE_HEADERS = {
  'User-Agent': IG_MOBILE_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'identity',
  'Sec-Fetch-Mode': 'navigate',
  'Cache-Control': 'no-cache',
};

const IG_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com', 'i.instagram.com']);
const IG_CDN_SUFFIXES = ['cdninstagram.com', 'fbcdn.net'];
const IG_MEDIA_PATH_RE =
  /^\/(?:[A-Za-z0-9._]{1,30}\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})(?:\/|$)/i;
const IG_SHARE_PATH_RE = /^\/share\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i;
const IG_CONTEXT_RE = /contextJSON":"((?:\\.|[^"\\])*)"/;

const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_RETRIES = 2;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_RETRY_AFTER_MS = 5000;

export const INSTAGRAM_ERROR_MESSAGES = {
  IG_PRIVATE:
    'This Instagram post is private or restricted, so it cannot be downloaded. Only public Reels and posts are supported.',
  IG_NOT_FOUND:
    "This Instagram post doesn't exist or has been deleted. Check the link and try again.",
  IG_UNAVAILABLE:
    "This Instagram post can't be accessed right now. It may be private, deleted, or restricted in this region.",
  IG_LOGIN_REQUIRED:
    'Instagram requires a login for this content. Only public Reels and posts are supported.',
  IG_RATE_LIMITED:
    'Instagram is temporarily limiting requests. Please wait a minute and try again.',
  IG_NO_MEDIA: 'This Instagram post has no downloadable video.',
  IG_TIMEOUT: 'Instagram took too long to respond. Please try again in a moment.',
  IG_BLOCKED:
    'This Instagram post is not available for download because the rights holder has restricted it.',
  IG_UNSUPPORTED:
    'That Instagram link is not a public Reel, post, or IGTV video. Paste a direct post link and try again.',
  IG_UPSTREAM:
    "Instagram couldn't be reached right now. Please try again in a moment.",
};

function igError(code, cause, extra = {}) {
  return new FetcherError(INSTAGRAM_ERROR_MESSAGES[code] || INSTAGRAM_ERROR_MESSAGES.IG_UNAVAILABLE, {
    status: extra.status || 422,
    code,
    fetcherId: 'instagram',
    friendly: true,
    cause,
    ...extra,
  });
}

/* ------------------------------------------------------------------ */
/* URL handling                                                        */
/* ------------------------------------------------------------------ */

function isInstagramHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return IG_HOSTS.has(host) || host.endsWith('.instagram.com');
}

/**
 * Parse any Instagram media URL (Reel, post, IGTV, profile-qualified URL or
 * share link) into a canonical target.
 */
export function parseInstagramUrl(parsedUrl) {
  if (!parsedUrl) return null;
  if (!isInstagramHost(parsedUrl.hostname)) return null;

  const path = String(parsedUrl.pathname || '');
  if (/^\/reels?\/audio\//i.test(path)) return null;

  // Share links must be recognised before the media pattern, otherwise their
  // `/share/` segment is mistaken for a profile prefix.
  const share = path.match(IG_SHARE_PATH_RE);
  if (share) {
    return {
      kind: 'share',
      shortcode: null,
      isShare: true,
      canonicalUrl: null,
      shareId: share[1],
    };
  }

  const media = path.match(IG_MEDIA_PATH_RE);
  if (media) {
    const kind = media[1].toLowerCase() === 'reels' ? 'reel' : media[1].toLowerCase();
    const shortcode = media[2];
    return {
      kind,
      shortcode,
      isShare: false,
      canonicalUrl: `https://www.instagram.com/${kind}/${shortcode}/`,
    };
  }

  return null;
}

export function getInstagramShortcode(parsedUrl) {
  const target = parseInstagramUrl(parsedUrl);
  return target && !target.isShare ? target.shortcode : null;
}

export function validateInstagramCdnUrl(rawUrl) {
  return validateCdnUrl(rawUrl, {
    allowedHostSuffixes: IG_CDN_SUFFIXES,
    label: 'Instagram media',
  });
}

/* ------------------------------------------------------------------ */
/* HTTP with redirects, timeout and bounded retries                    */
/* ------------------------------------------------------------------ */

function taggedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function parseRetryAfter(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(String(value));
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function singleRequest(urlStr, options = {}) {
  const { headers = IG_PAGE_HEADERS, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(urlStr);
    } catch {
      reject(taggedError('IG_UNSUPPORTED', 'Invalid URL.'));
      return;
    }

    const req = https.request(target, { method: 'GET', headers }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          req.destroy(taggedError('IG_UPSTREAM', 'Instagram response was too large.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          url: target.toString(),
        });
      });
      res.on('error', (err) => reject(taggedError('IG_UPSTREAM', err.message)));
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(taggedError('IG_TIMEOUT', 'Instagram request timed out.'));
    });
    req.on('error', (err) => {
      if (err.code === 'IG_TIMEOUT' || err.code === 'IG_UPSTREAM') {
        reject(err);
        return;
      }
      reject(taggedError(err.code === 'ETIMEDOUT' ? 'IG_TIMEOUT' : 'IG_UPSTREAM', err.message));
    });
    req.end();
  });
}

/** GET with manual, host-checked redirect following. */
export async function igGet(urlStr, options = {}) {
  let current = urlStr;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      throw taggedError('IG_UNSUPPORTED', 'Invalid redirect target.');
    }
    if (parsed.protocol !== 'https:' || !isInstagramHost(parsed.hostname)) {
      throw taggedError('IG_UPSTREAM', 'Instagram redirected to an unexpected host.');
    }
    const res = await singleRequest(current, options);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      current = new URL(res.headers.location, current).toString();
      continue;
    }
    return { ...res, url: current };
  }
  throw taggedError('IG_UPSTREAM', 'Too many redirects.');
}

/**
 * Fetch with retries. Only transient failures (timeout, 5xx, 429, network) are
 * retried, with exponential backoff and a hard cap on Retry-After. We never try
 * to evade a rate limit (no proxy rotation, no cookie farming).
 */
export async function igGetWithRetry(urlStr, options = {}) {
  const {
    httpGet = igGet,
    retries = DEFAULT_RETRIES,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onRetry = () => {},
    ...requestOptions
  } = options;

  let lastError = null;
  let delayMs = 0;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      onRetry({ attempt, waitMs: delayMs, error: lastError });
      await sleep(delayMs);
    }
    delayMs = Math.min(4000, 350 * 2 ** attempt);

    let res;
    try {
      res = await httpGet(urlStr, requestOptions);
    } catch (err) {
      const code = err?.code === 'IG_TIMEOUT' ? 'IG_TIMEOUT' : 'IG_UPSTREAM';
      lastError = igError(code, err, { status: code === 'IG_TIMEOUT' ? 504 : 502 });
      continue;
    }

    if (res.status === 429) {
      const retryAfter = parseRetryAfter(res.headers?.['retry-after']);
      if (retryAfter !== null && retryAfter > MAX_RETRY_AFTER_MS) {
        // Respect the limit instead of hammering the endpoint.
        throw igError('IG_RATE_LIMITED', null, { status: 429 });
      }
      lastError = igError('IG_RATE_LIMITED', null, { status: 429 });
      delayMs = retryAfter ?? delayMs;
      continue;
    }

    if (res.status >= 500) {
      lastError = igError('IG_UPSTREAM', null, { status: 502 });
      continue;
    }

    return res;
  }

  throw lastError || igError('IG_UPSTREAM');
}

/* ------------------------------------------------------------------ */
/* Payload parsing                                                     */
/* ------------------------------------------------------------------ */

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function pickIgImage(media) {
  const candidates = media?.image_versions2?.candidates || [];
  if (candidates.length > 0) {
    const withDims = candidates.filter((c) => c?.width && c?.height);
    if (withDims.length > 0) {
      return [...withDims].sort((a, b) => b.width * b.height - a.width * a.height)[0].url;
    }
    return candidates[0]?.url || null;
  }
  return firstString(media?.display_url, media?.display_uri, media?.thumbnail_src);
}

function normalizeChild(node) {
  if (!node) return null;
  const isVideo = Boolean(node.is_video) || node.__typename === 'GraphVideo' || node.media_type === 2;
  const videoUrl = isVideo
    ? firstString(node.video_url, node.video_versions?.find?.((v) => v?.url)?.url)
    : null;
  const imageUrl = pickIgImage(node);
  if (isVideo && !videoUrl) return null;
  if (!isVideo && !imageUrl) return null;
  return {
    isVideo,
    videoUrl,
    imageUrl,
    width: toNumber(node.dimensions?.width) || toNumber(node.original_width) || null,
    height: toNumber(node.dimensions?.height) || toNumber(node.original_height) || null,
  };
}

/** Normalize a GraphQL `shortcode_media` node (embed payload). */
export function normalizeShortcodeMedia(node) {
  if (!node) return null;
  const children = node.edge_sidecar_to_children?.edges?.map((edge) => normalizeChild(edge?.node)) || [];
  const normalizedChildren = children.filter(Boolean);
  const self = normalizeChild(node);
  const owner = firstString(node.owner?.username, node.owner?.full_name);
  const caption =
    node.edge_media_to_caption?.edges?.[0]?.node?.text ?? node.caption?.text ?? '';

  return {
    shortcode: firstString(node.shortcode),
    typename: firstString(node.__typename),
    isVideo: Boolean(node.is_video) || node.__typename === 'GraphVideo',
    videoUrl: self?.videoUrl || null,
    imageUrl: self?.imageUrl || null,
    width: self?.width || null,
    height: self?.height || null,
    durationSec: toNumber(node.video_duration),
    owner,
    caption: String(caption || '').trim(),
    children: normalizedChildren.length > 0 ? normalizedChildren : null,
  };
}

/** Legacy logged-out product payload (`xig_polaris_media`). */
export function normalizeLegacyMedia(media) {
  if (!media) return null;
  const items =
    Array.isArray(media.carousel_media) && media.carousel_media.length > 0
      ? media.carousel_media
      : [media];
  const children = items.map((item) => normalizeChild(item)).filter(Boolean);
  const self = normalizeChild(media);
  return {
    shortcode: firstString(media.code),
    typename: null,
    isVideo: media.media_type === 2,
    videoUrl: self?.videoUrl || null,
    imageUrl: self?.imageUrl || null,
    width: self?.width || null,
    height: self?.height || null,
    durationSec: toNumber(media.video_duration),
    owner: firstString(media.user?.username),
    caption: String(media.caption?.text || '').trim(),
    children: children.length > 1 ? children : null,
  };
}

function decodeContextBlob(raw) {
  try {
    // The value is a JS string literal body containing JSON.
    const unescaped = JSON.parse(`"${raw}"`);
    return JSON.parse(unescaped);
  } catch {
    return null;
  }
}

/**
 * Read `contextJSON` from an embed page.
 * Returns { state, media } where state is ok | blocked | removed | private | gated | unknown.
 */
export function parseInstagramEmbed(html) {
  const body = String(html || '');

  const match = IG_CONTEXT_RE.exec(body);
  if (match) {
    const data = decodeContextBlob(match[1]);
    if (data) {
      if (data.context?.copyright_blocked) return { state: 'blocked', media: null };
      const node = data.gql_data?.shortcode_media || data.context?.shortcode_media;
      if (node) {
        const media = normalizeShortcodeMedia(node);
        if (media) return { state: 'ok', media };
      }
    }
  }

  if (/contextJSON":null/.test(body)) {
    if (/This account is private|is_private":true/i.test(body)) return { state: 'private', media: null };
    if (/may be broken|may have been removed|isn't available|Page Not Found/i.test(body)) {
      return { state: 'removed', media: null };
    }
    // Embed is rendered by JS for logged-out visitors; media is not in the HTML.
    return { state: 'gated', media: null };
  }

  if (/may be broken|may have been removed/i.test(body)) return { state: 'removed', media: null };
  if (/This account is private/i.test(body)) return { state: 'private', media: null };
  if (/loginForm|accounts\/login/i.test(body)) return { state: 'login', media: null };
  return { state: 'unknown', media: null };
}

/** Legacy `<script data-sjs>` product-info parser (kept as a fallback source). */
export function parseInstagramProductInfo(html) {
  if (!html) return null;
  const scriptRe = /<script\b[^>]+\bdata-sjs>(\{[\s\S]+?\})<\/script>/g;
  for (const match of String(html).matchAll(scriptRe)) {
    let blob;
    try {
      blob = JSON.parse(match[1]);
    } catch {
      continue;
    }
    const media = findIgMediaNode(blob);
    if (media?.if_not_gated_logged_out) return normalizeLegacyMedia(media.if_not_gated_logged_out);
    if (media && (media.__typename || media.media_type)) return normalizeLegacyMedia(media);
  }
  return null;
}

function findIgMediaNode(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj.__bbox?.result?.data?.xig_polaris_media) {
    return obj.__bbox.result.data.xig_polaris_media;
  }
  if (obj.result?.data?.xig_polaris_media) return obj.result.data.xig_polaris_media;
  if (obj.data?.xig_polaris_media && typeof obj.data.xig_polaris_media === 'object') {
    return obj.data.xig_polaris_media;
  }
  for (const value of Array.isArray(obj) ? obj : Object.values(obj)) {
    const found = findIgMediaNode(value);
    if (found) return found;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Extraction                                                          */
/* ------------------------------------------------------------------ */

function igUrlExt(url, fallback) {
  try {
    const match = new URL(url).pathname.match(/\.(jpe?g|png|webp|mp4|m4v)$/i);
    if (match) {
      const ext = match[1].toLowerCase();
      return ext === 'jpeg' ? 'jpg' : ext;
    }
  } catch {
    // fall through
  }
  return fallback;
}

/** Turn a normalized post into the flat list of downloadable items. */
export function toInstagramItems(media) {
  if (!media) return [];
  const nodes = media.children && media.children.length > 0
    ? media.children
    : [{ isVideo: media.isVideo, videoUrl: media.videoUrl, imageUrl: media.imageUrl, width: media.width, height: media.height }];

  const items = [];
  for (const node of nodes) {
    if (node.isVideo && node.videoUrl) {
      items.push({
        kind: 'video',
        url: node.videoUrl,
        ext: igUrlExt(node.videoUrl, 'mp4'),
        width: node.width,
        height: node.height,
      });
    } else if (!node.isVideo && node.imageUrl) {
      items.push({
        kind: 'image',
        url: node.imageUrl,
        ext: igUrlExt(node.imageUrl, 'jpg'),
        width: node.width,
        height: node.height,
      });
    }
  }
  return items;
}

async function resolveTarget(inputUrl, parsedUrl, deps) {
  const direct = parseInstagramUrl(parsedUrl);
  if (direct && !direct.isShare) return direct;

  if (direct?.isShare) {
    // Share links 302 to the canonical /reel|p/<shortcode>/ URL.
    const res = await igGetWithRetry(inputUrl, deps);
    let resolved = null;
    try {
      resolved = parseInstagramUrl(new URL(res.url));
    } catch {
      resolved = null;
    }
    if (resolved && !resolved.isShare) return resolved;
    if (res.status === 404 || res.status === 410) {
      throw igError('IG_NOT_FOUND', null, { status: 404 });
    }
    throw igError('IG_UNSUPPORTED', null, { status: 400 });
  }

  throw igError('IG_UNSUPPORTED', null, { status: 400 });
}

/**
 * Extract a public Instagram post.
 * Throws FetcherError with a specific `code` for each failure class.
 */
export async function extractInstagramMedia(inputUrl, options = {}) {
  const {
    parsed,
    logger = { info() {}, warn() {}, debug() {} },
    ...deps
  } = options;

  const parsedUrl = parsed || new URL(inputUrl);
  const target = await resolveTarget(inputUrl, parsedUrl, deps);
  const { shortcode, kind, canonicalUrl } = target;

  // 1) Public embed payload — the reliable logged-out source.
  const embedUrl = `https://www.instagram.com/${kind}/${shortcode}/embed/captioned/?cr=1&v=14`;
  const embed = await igGetWithRetry(embedUrl, deps);
  logger.debug('instagram embed response', { shortcode, status: embed.status });

  if (embed.status === 404) throw igError('IG_NOT_FOUND', null, { status: 404 });
  if (embed.status === 429) throw igError('IG_RATE_LIMITED', null, { status: 429 });
  if (embed.status >= 400) throw igError('IG_UPSTREAM', null, { status: 502 });

  const parsedEmbed = parseInstagramEmbed(embed.body);
  let sawMediaWithoutItems = false;
  if (parsedEmbed.state === 'ok' && parsedEmbed.media) {
    const items = toInstagramItems(parsedEmbed.media);
    if (items.length > 0) {
      return { media: parsedEmbed.media, items, canonicalUrl, shortcode, kind };
    }
    sawMediaWithoutItems = true;
  }
  if (parsedEmbed.state === 'blocked') throw igError('IG_BLOCKED');
  if (parsedEmbed.state === 'private') throw igError('IG_PRIVATE');
  if (parsedEmbed.state === 'removed') throw igError('IG_NOT_FOUND', null, { status: 404 });

  // Metadata was found but nothing is downloadable (e.g. a video node with no
  // playable URL). Say so instead of blaming privacy/deletion.
  if (sawMediaWithoutItems) throw igError('IG_NO_MEDIA');

  // 2) Fallback: legacy logged-out product payload, if a region still serves it.
  try {
    const page = await igGetWithRetry(`https://www.instagram.com/${kind}/${shortcode}/`, {
      ...deps,
      retries: 0,
    });
    const legacy = page.status === 200 ? parseInstagramProductInfo(page.body) : null;
    if (legacy) {
      const items = toInstagramItems(legacy);
      if (items.length > 0) {
        logger.info('instagram media from legacy payload', { shortcode });
        return { media: legacy, items, canonicalUrl, shortcode, kind };
      }
    }
    if (/may be broken|may have been removed/i.test(page.body || '')) {
      throw igError('IG_NOT_FOUND', null, { status: 404 });
    }
    if (/This account is private/i.test(page.body || '')) throw igError('IG_PRIVATE');
  } catch (err) {
    if (err instanceof FetcherError) throw err;
    logger.warn('instagram legacy fallback failed', { shortcode, message: err.message });
  }

  // 3) Nothing conclusive: the post is gated/private/removed, which is
  // indistinguishable from the logged-out embed. Stay honest about it.
  throw igError('IG_UNAVAILABLE');
}

/* ------------------------------------------------------------------ */
/* User-facing error mapping (shared with the yt-dlp adapter)          */
/* ------------------------------------------------------------------ */

export function friendlyInstagramError(message) {
  const m = String(message || '').toLowerCase();
  if (!m) return null;
  if (m.includes('rate-limit') || m.includes('rate limit') || m.includes('too many requests') || m.includes('429')) {
    return INSTAGRAM_ERROR_MESSAGES.IG_RATE_LIMITED;
  }
  if (
    m.includes('log in') ||
    m.includes('login') ||
    m.includes('sign in') ||
    m.includes('cookies') ||
    m.includes('checkpoint')
  ) {
    return INSTAGRAM_ERROR_MESSAGES.IG_LOGIN_REQUIRED;
  }
  if (m.includes('private')) return INSTAGRAM_ERROR_MESSAGES.IG_PRIVATE;
  if (m.includes('may be broken') || m.includes('not found') || m.includes('404') || m.includes('does not exist')) {
    return INSTAGRAM_ERROR_MESSAGES.IG_NOT_FOUND;
  }
  if (m.includes('no video formats') || m.includes('no video') || m.includes('empty media response')) {
    return INSTAGRAM_ERROR_MESSAGES.IG_NO_MEDIA;
  }
  if (m.includes('timed out') || m.includes('timeout')) return INSTAGRAM_ERROR_MESSAGES.IG_TIMEOUT;
  if (m.includes('requested content is not available') || m.includes('unavailable')) {
    return INSTAGRAM_ERROR_MESSAGES.IG_UNAVAILABLE;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Adapter                                                             */
/* ------------------------------------------------------------------ */

export function buildIgAnalysisPayload(postUrl, extracted, store) {
  const { media, items } = extracted;
  const username = media.owner || 'Instagram';
  const caption = String(media.caption || '').trim();
  const analysisId = crypto.randomUUID();
  const isCarousel = items.length > 1;
  const videoCount = items.filter((item) => item.kind === 'video').length;
  const imageCount = items.length - videoCount;

  const formats = items.map((item, idx) => {
    const isVideo = item.kind === 'video';
    const resolution =
      item.width && item.height ? `${item.width} × ${item.height}` : isVideo ? 'Video' : 'Image';
    let quality;
    if (!isCarousel) {
      quality = isVideo ? 'Original Video' : 'Original Photo';
    } else {
      quality = `${isVideo ? 'Video' : 'Photo'} ${idx + 1}`;
    }
    return {
      id: `ig-${item.kind}-${idx}`,
      type: isVideo ? 'video' : 'image',
      quality,
      resolution,
      format: isVideo ? 'MP4' : item.ext.toUpperCase(),
      ext: item.ext,
      size: isVideo ? 'Original MP4' : 'Full-size image',
      recommended: idx === 0,
      formatSelector: `ig-media:${idx}`,
      audioOnly: false,
    };
  });

  let durationLabel;
  if (isCarousel) {
    const parts = [];
    if (imageCount > 0) parts.push(`${imageCount} photo${imageCount > 1 ? 's' : ''}`);
    if (videoCount > 0) parts.push(`${videoCount} video${videoCount > 1 ? 's' : ''}`);
    durationLabel = `Carousel · ${parts.join(', ')}`;
  } else if (videoCount > 0) {
    durationLabel = media.durationSec ? formatDuration(media.durationSec) : 'Video';
  } else {
    durationLabel = 'Photo';
  }

  const fallbackTitle = `${
    isCarousel ? 'Carousel' : videoCount > 0 ? 'Video' : 'Photo'
  } by ${username}`;
  const title = caption ? caption.slice(0, 160) : fallbackTitle;

  store.set(analysisId, {
    postUrl,
    items,
    createdAt: Date.now(),
  });

  return {
    normalizedUrl: postUrl,
    host: 'instagram.com',
    platformId: 'instagram',
    platformName: 'Instagram',
    title,
    uploader: username,
    duration: durationLabel,
    thumbnailUrl: media.imageUrl || null,
    isDirectMedia: false,
    analysisId,
    fetcherId: 'instagram',
    formats,
  };
}

export function createInstagramAdapter({ logger, store, httpGet, sleep } = {}) {
  return {
    id: 'instagram',
    name: 'Instagram (public)',
    // Run before yt-dlp: the public embed endpoint is faster and does not need
    // a login, while yt-dlp is kept as a fallback adapter.
    priority: 60,
    requiresCredentials: false,
    credentialsEnv: [],
    canHandle(ctx) {
      // Claim every Instagram URL so a non-media link (profile, tag, story)
      // gets a precise "paste a post link" error instead of a generic
      // extractor failure.
      return /(^|\.)instagram\.com$/.test(ctx.host);
    },
    async analyze(ctx) {
      const target = parseInstagramUrl(ctx.parsed);
      if (!target) throw igError('IG_UNSUPPORTED', null, { status: 400 });
      logger.info('extracting public Instagram media', {
        shortcode: target?.shortcode || null,
        share: Boolean(target?.isShare),
      });

      let extracted;
      try {
        extracted = await extractInstagramMedia(ctx.url, {
          parsed: ctx.parsed,
          httpGet,
          sleep,
          logger,
        });
      } catch (err) {
        if (err instanceof FetcherError) {
          logger.warn('instagram extraction failed', {
            code: err.code,
            shortcode: target?.shortcode || null,
          });
          throw err;
        }
        logger.warn('instagram extraction crashed', {
          shortcode: target?.shortcode || null,
          message: err.message,
        });
        throw igError('IG_UPSTREAM', err, { status: 502 });
      }

      const result = buildIgAnalysisPayload(extracted.canonicalUrl, extracted, store);
      logger.info('Instagram media ready', {
        shortcode: extracted.shortcode,
        items: extracted.items.length,
      });
      return result;
    },
    describe() {
      return {
        id: 'instagram',
        name: 'Instagram (public)',
        available: true,
        requiresCredentials: false,
        credentialsEnv: [],
        capabilities: ['post', 'reel', 'photo', 'carousel'],
        notes:
          'Public Reels/posts via the embed endpoint; login-gated content returns a clear error',
      };
    },
  };
}
