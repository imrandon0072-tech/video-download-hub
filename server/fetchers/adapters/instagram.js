import crypto from 'node:crypto';
import https from 'node:https';
import { FetcherError } from '../errors.js';
import { validateCdnUrl } from '../urlSafety.js';
import { formatDuration } from '../util.js';

const IG_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36';
const IG_PAGE_HEADERS = {
  'User-Agent': IG_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-us,en;q=0.5',
  'Sec-Fetch-Mode': 'navigate',
};
const IG_SJS_RE = /<script\b[^>]+\bdata-sjs>(\{.+?\})<\/script>/gs;
const IG_MEDIA_PATH_RE = /^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/;
const IG_CDN_SUFFIXES = ['cdninstagram.com', 'fbcdn.net'];

export function getInstagramShortcode(parsedUrl) {
  const match = String(parsedUrl?.pathname || '').match(IG_MEDIA_PATH_RE);
  return match ? match[2] : null;
}

export function validateInstagramCdnUrl(rawUrl) {
  return validateCdnUrl(rawUrl, {
    allowedHostSuffixes: IG_CDN_SUFFIXES,
    label: 'Instagram media',
  });
}

function igGet(urlStr) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }
    const req = https.request(
      target,
      { headers: IG_PAGE_HEADERS, timeout: 20000 },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Instagram request timed out.')));
    req.on('error', reject);
    req.end();
  });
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

function parseInstagramProductInfo(html) {
  if (!html) return null;
  for (const match of html.matchAll(IG_SJS_RE)) {
    let blob;
    try {
      blob = JSON.parse(match[1]);
    } catch {
      continue;
    }
    const media = findIgMediaNode(blob);
    if (media?.if_not_gated_logged_out) return media.if_not_gated_logged_out;
  }
  return null;
}

function pickIgImage(media) {
  const candidates = media?.image_versions2?.candidates || [];
  if (candidates.length > 0) {
    const withDims = candidates.filter((c) => c.width && c.height);
    if (withDims.length > 0) {
      return [...withDims].sort((a, b) => b.width * b.height - a.width * a.height)[0].url;
    }
    return candidates[0].url;
  }
  return media?.display_uri || null;
}

function igUrlExt(url, fallback) {
  try {
    const match = new URL(url).pathname.match(/\.(jpg|jpeg|png|webp|mp4|m4v)$/i);
    if (match) {
      const ext = match[1].toLowerCase();
      return ext === 'jpeg' ? 'jpg' : ext;
    }
  } catch {
    // fall through to default
  }
  return fallback;
}

export function friendlyInstagramError(message) {
  const m = String(message || '').toLowerCase();
  if (
    m.includes('log in to access') ||
    m.includes('you need to log in') ||
    m.includes('login required') ||
    m.includes('login_page')
  ) {
    return 'Instagram requires login for this content (Stories, private or restricted posts). Public posts, Reels and carousels work without credentials.';
  }
  if (m.includes('rate-limit') || m.includes('rate limit') || m.includes('too many requests')) {
    return 'Instagram is rate-limiting requests right now. Please wait a minute and try again.';
  }
  if (m.includes('empty media response') || m.includes('media not found')) {
    return "This Instagram post doesn't exist or has been removed.";
  }
  if (m.includes('no video formats') || m.includes('no video in this post')) {
    return 'No downloadable media was found in this Instagram post.';
  }
  if (m.includes('private')) {
    return 'This Instagram account or post is private. Only public content is supported.';
  }
  return null;
}

async function extractInstagramMedia(postUrl) {
  let page = await igGet(postUrl);
  let productInfo = parseInstagramProductInfo(page.body);
  if (!productInfo) {
    try {
      await igGet('https://www.instagram.com/');
      page = await igGet(postUrl);
      productInfo = parseInstagramProductInfo(page.body);
    } catch {
      // keep original failure below
    }
  }
  if (!productInfo) {
    const body = String(page?.body || '');
    if (/log in|login_page|Login . Instagram/i.test(body)) {
      throw new Error(friendlyInstagramError('login required'));
    }
    throw new Error(
      "Couldn't read this Instagram post. It may be private, deleted, or Instagram may be rate-limiting requests — try again in a minute."
    );
  }

  const username = productInfo.user?.username || 'Instagram';
  const caption = String(productInfo.caption?.text || '').trim();
  const rawItems =
    Array.isArray(productInfo.carousel_media) && productInfo.carousel_media.length > 0
      ? productInfo.carousel_media
      : [productInfo];

  const items = [];
  for (const media of rawItems) {
    if (media.media_type === 2) {
      const videoUrl = media.video_versions?.find((v) => v?.url)?.url || null;
      if (videoUrl) {
        items.push({
          kind: 'video',
          url: videoUrl,
          ext: igUrlExt(videoUrl, 'mp4'),
          width: media.original_width,
          height: media.original_height,
        });
      }
    } else {
      const imageUrl = pickIgImage(media);
      if (imageUrl) {
        items.push({
          kind: 'image',
          url: imageUrl,
          ext: igUrlExt(imageUrl, 'jpg'),
          width: media.original_width,
          height: media.original_height,
        });
      }
    }
  }
  if (items.length === 0) {
    throw new Error('No downloadable media was found in this Instagram post.');
  }

  return { productInfo, username, caption, items };
}

function buildIgAnalysisPayload(postUrl, extracted, store) {
  const { productInfo, username, caption, items } = extracted;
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
    durationLabel = productInfo.video_duration
      ? formatDuration(productInfo.video_duration)
      : 'Video';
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
    thumbnailUrl: pickIgImage(productInfo),
    isDirectMedia: false,
    analysisId,
    fetcherId: 'instagram',
    formats,
  };
}

export function createInstagramAdapter({ logger, store }) {
  return {
    id: 'instagram',
    name: 'Instagram (public)',
    priority: 40,
    requiresCredentials: false,
    credentialsEnv: [],
    canHandle(ctx) {
      return /(^|\.)instagram\.com$/.test(ctx.host) && Boolean(getInstagramShortcode(ctx.parsed));
    },
    async analyze(ctx) {
      const shortcode = getInstagramShortcode(ctx.parsed);
      logger.info('extracting public Instagram media', { shortcode });
      try {
        const extracted = await extractInstagramMedia(ctx.url);
        const result = buildIgAnalysisPayload(ctx.url, extracted, store);
        logger.info('Instagram media ready', {
          shortcode,
          items: extracted.items.length,
        });
        return result;
      } catch (err) {
        throw new FetcherError(err.message, {
          status: 422,
          code: 'INSTAGRAM_FAILED',
          fetcherId: 'instagram',
          friendly: true,
          cause: err,
        });
      }
    },
    describe() {
      return {
        id: 'instagram',
        name: 'Instagram (public)',
        available: true,
        requiresCredentials: false,
        credentialsEnv: [],
        capabilities: ['post', 'reel', 'photo', 'carousel'],
        notes: 'Public content only; login-gated content returns a friendly error',
      };
    },
  };
}
