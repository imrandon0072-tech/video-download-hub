import crypto from 'node:crypto';
import { FetcherError } from '../errors.js';
import { formatBytes, formatDuration } from '../util.js';

const API_TIMEOUT_MS = 20 * 1000;

function getVimeoId(parsed) {
  const match = String(parsed?.pathname || '').match(/\/(?:videos?\/)?(\d{5,})/);
  return match ? match[1] : null;
}

function getYouTubeId(parsed) {
  const path = String(parsed?.pathname || '');
  if (parsed?.hostname?.replace(/^www\./, '') === 'youtu.be') {
    const id = path.split('/').filter(Boolean)[0];
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
  }
  const v = parsed?.searchParams?.get('v');
  if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  const shorts = path.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/);
  return shorts ? shorts[1] : null;
}

function extFromType(type, fallback = 'mp4') {
  const map = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };
  return map[String(type || '').toLowerCase()] || fallback;
}

function createVimeoApiAdapter({ logger, env, store }) {
  const token = env.VIMEO_ACCESS_TOKEN;
  return {
    id: 'vimeo-api',
    name: 'Vimeo API (official)',
    priority: 80,
    requiresCredentials: true,
    credentialsEnv: ['VIMEO_ACCESS_TOKEN'],
    canHandle(ctx) {
      return Boolean(token) && /(^|\.)vimeo\.com$/.test(ctx.host) && Boolean(getVimeoId(ctx.parsed));
    },
    async analyze(ctx) {
      const videoId = getVimeoId(ctx.parsed);
      logger.info('querying official Vimeo API', { videoId });
      let response;
      try {
        response = await fetch(
          `https://api.vimeo.com/videos/${videoId}?fields=uri,name,description,duration,width,height,thumbnail_link,user.name,download,privacy,is_playable`,
          {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.vimeo.*+json;version=3.4' },
            signal: AbortSignal.timeout(API_TIMEOUT_MS),
          }
        );
      } catch (err) {
        throw new FetcherError(`Vimeo API request failed: ${err.message}`, {
          status: 422,
          code: 'VIMEO_API_UNREACHABLE',
          fetcherId: 'vimeo-api',
          cause: err,
        });
      }

      if (response.status === 401 || response.status === 403) {
        throw new FetcherError('Vimeo API token is invalid or lacks access to this video.', {
          status: 422,
          code: 'VIMEO_AUTH',
          fetcherId: 'vimeo-api',
        });
      }
      if (!response.ok) {
        throw new FetcherError(`Vimeo API returned HTTP ${response.status}.`, {
          status: 422,
          code: 'VIMEO_API_ERROR',
          fetcherId: 'vimeo-api',
        });
      }

      const info = await response.json();
      const downloads = Array.isArray(info.download) ? info.download : [];
      const items = downloads
        .filter((d) => typeof d?.link === 'string' && d.link.startsWith('https://'))
        .map((d) => {
          const ext = extFromType(d.type, 'mp4');
          return {
            url: d.link,
            host: new URL(d.link).hostname.toLowerCase(),
            ext,
            width: d.width,
            height: d.height,
            bytes: Number(d.size) || 0,
            kind: ext === 'mp3' || ext === 'm4a' ? 'audio' : 'video',
          };
        });

      if (items.length === 0) {
        throw new FetcherError(
          'Vimeo API is authorized but this video exposes no downloadable renditions for this token.',
          { status: 422, code: 'VIMEO_NO_DOWNLOADS', fetcherId: 'vimeo-api' }
        );
      }

      const analysisId = crypto.randomUUID();
      store.set(analysisId, { pageUrl: ctx.url, items, createdAt: Date.now() });

      const formats = items.map((item, idx) => {
        const isAudio = item.kind === 'audio';
        return {
          id: `vimeo-api-${idx}`,
          type: isAudio ? 'audio' : 'video',
          quality: isAudio ? 'API Audio' : item.height ? `${item.height}p` : 'API Video',
          resolution:
            item.width && item.height
              ? `${item.width} × ${item.height}`
              : isAudio
                ? 'Audio Only'
                : 'Video',
          format: item.ext.toUpperCase(),
          ext: item.ext,
          size: item.bytes ? formatBytes(item.bytes) : 'Size unavailable',
          recommended: idx === 0,
          formatSelector: `api-media:${idx}`,
          audioOnly: isAudio,
        };
      });

      logger.info('Vimeo API media ready', { videoId, formats: formats.length });

      return {
        normalizedUrl: ctx.url,
        host: ctx.host,
        platformId: 'vimeo',
        platformName: 'Vimeo',
        title: info.name || `Vimeo video ${videoId}`,
        uploader: info.user?.name || ctx.host,
        duration: info.duration ? formatDuration(info.duration) : 'Duration unavailable',
        thumbnailUrl: info.thumbnail_link || null,
        isDirectMedia: false,
        analysisId,
        fetcherId: 'vimeo-api',
        formats,
      };
    },
    describe() {
      return {
        id: 'vimeo-api',
        name: 'Vimeo API (official)',
        available: Boolean(token),
        requiresCredentials: true,
        credentialsEnv: ['VIMEO_ACCESS_TOKEN'],
        capabilities: ['metadata', 'download-links-when-granted'],
        notes: token
          ? 'Token configured; download links depend on token permissions'
          : 'Set VIMEO_ACCESS_TOKEN to enable (falls back to yt-dlp)',
      };
    },
  };
}

function createYouTubeMetadataAdapter({ logger, env }) {
  const key = env.YOUTUBE_API_KEY;
  return {
    id: 'youtube-api',
    name: 'YouTube Data API (official, metadata)',
    priority: 90,
    metadataOnly: true,
    requiresCredentials: true,
    credentialsEnv: ['YOUTUBE_API_KEY'],
    canHandle(ctx) {
      return Boolean(key) && /(^|\.)(youtube\.com|youtu\.be)$/.test(ctx.host) && Boolean(getYouTubeId(ctx.parsed));
    },
    async analyze(ctx) {
      const videoId = getYouTubeId(ctx.parsed);
      logger.info('querying official YouTube Data API (metadata only)', { videoId });
      try {
        const response = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}&part=snippet,contentDetails&key=${encodeURIComponent(key)}`,
          { signal: AbortSignal.timeout(API_TIMEOUT_MS) }
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        const item = data?.items?.[0];
        if (!item) return { metadata: {} };
        return {
          metadata: {
            title: item.snippet?.title,
            uploader: item.snippet?.channelTitle,
            thumbnailUrl:
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.high?.url ||
              null,
          },
        };
      } catch (err) {
        logger.warn('YouTube Data API metadata unavailable', { message: err.message });
        throw new FetcherError(`YouTube Data API metadata failed: ${err.message}`, {
          status: 422,
          code: 'YOUTUBE_API_ERROR',
          fetcherId: 'youtube-api',
          cause: err,
        });
      }
    },
    describe() {
      return {
        id: 'youtube-api',
        name: 'YouTube Data API (official, metadata)',
        available: Boolean(key),
        requiresCredentials: true,
        credentialsEnv: ['YOUTUBE_API_KEY'],
        capabilities: ['metadata-enrichment'],
        notes: key
          ? 'Key configured; metadata only (downloads still use yt-dlp)'
          : 'Set YOUTUBE_API_KEY to enable metadata enrichment',
      };
    },
  };
}

export function createOfficialApiAdapters({ logger, env = process.env, store }) {
  return [
    createVimeoApiAdapter({ logger, env, store }),
    createYouTubeMetadataAdapter({ logger, env }),
  ];
}
