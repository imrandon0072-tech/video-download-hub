import { execFile } from 'node:child_process';
import { FetcherError, toPublicMessage } from '../errors.js';
import { formatBytes, formatDuration } from '../util.js';
import { friendlyInstagramError } from './instagram.js';

const ANALYZE_TIMEOUT_MS = 45 * 1000;

function runYtDlpJson(targetUrl, logger) {
  return new Promise((resolve, reject) => {
    const args = [
      '--force-ipv4',
      '--js-runtimes',
      'node',
      '--extractor-args',
      'youtubepot-bgutilscript:server_home=/root/bgutil-ytdlp-pot-provider/server',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--no-progress',
      '--socket-timeout',
      '20',
      '--',
      targetUrl,
    ];
    execFile(
      'yt-dlp',
      args,
      { timeout: ANALYZE_TIMEOUT_MS, maxBuffer: 15 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          if (err.killed) {
            reject(new Error('Metadata extraction timed out. Please try again.'));
            return;
          }
          const lines = String(stderr || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
          const errorLine =
            lines.find((line) => line.startsWith('ERROR:')) ||
            lines[lines.length - 1] ||
            err.message;
          const message = errorLine.replace(/^ERROR:\s*/, '') || 'Extraction failed';
          logger.debug('yt-dlp stderr tail', { tail: String(stderr || '').slice(-1500) });
          logger.warn('yt-dlp extraction failed', { message });
          reject(new Error(message));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error('Received invalid metadata from extractor.'));
        }
      }
    );
  });
}

function getRealFormatBytes(fmt) {
  if (typeof fmt?.filesize === 'number' && fmt.filesize > 0) return fmt.filesize;
  if (typeof fmt?.filesize_approx === 'number' && fmt.filesize_approx > 0) {
    return fmt.filesize_approx;
  }
  return 0;
}

function buildFormatsFromInfo(info, hasFfmpeg) {
  const rawFormats = Array.isArray(info.formats) ? info.formats : [];

  const audioStreams = rawFormats
    .filter((f) => f.vcodec === 'none' && f.acodec && f.acodec !== 'none' && !f.has_drm)
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
  const bestAudioM4a = audioStreams.find((f) => f.ext === 'm4a') || audioStreams[0];
  const bestAudioBytes = bestAudioM4a ? getRealFormatBytes(bestAudioM4a) : 0;

  const combinedStreams = rawFormats.filter(
    (f) => f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none' && f.height && !f.has_drm
  );

  const videoOnlyStreams = rawFormats.filter(
    (f) =>
      f.vcodec &&
      f.vcodec !== 'none' &&
      (!f.acodec || f.acodec === 'none') &&
      f.height &&
      !f.has_drm
  );

  const heightMap = new Map();

  if (hasFfmpeg) {
    const presentHeights = Array.from(
      new Set([...combinedStreams, ...videoOnlyStreams].map((f) => f.height).filter(Boolean))
    ).sort((a, b) => b - a);

    for (const targetH of presentHeights) {
      const matchingCombined = combinedStreams
        .filter((f) => f.height === targetH)
        .sort((a, b) => (b.tbr || 0) - (a.tbr || 0))[0];

      const matchingVideo = videoOnlyStreams
        .filter((f) => f.height === targetH && (f.ext === 'mp4' || f.ext === 'webm'))
        .sort((a, b) => {
          const aScore =
            (a.ext === 'mp4' ? 1000 : 0) + (a.vcodec?.startsWith('avc') ? 500 : 0) + (a.tbr || 0);
          const bScore =
            (b.ext === 'mp4' ? 1000 : 0) + (b.vcodec?.startsWith('avc') ? 500 : 0) + (b.tbr || 0);
          return bScore - aScore;
        })[0];

      const chosen = matchingVideo || matchingCombined;
      if (!chosen) continue;

      const isCombined = Boolean(matchingCombined && chosen === matchingCombined);
      const videoBytes = getRealFormatBytes(chosen);
      const exactTotalBytes = isCombined
        ? videoBytes
        : videoBytes > 0 && bestAudioBytes > 0
          ? videoBytes + bestAudioBytes
          : 0;

      const labelMap = {
        2160: '2160p (4K)',
        1440: '1440p (2K)',
        1080: '1080p Full HD',
        720: '720p HD',
        480: '480p SD',
        360: '360p',
      };

      heightMap.set(targetH, {
        id: `mp4-${targetH}`,
        type: 'video',
        quality: labelMap[targetH] || `${targetH}p`,
        resolution:
          chosen.width && chosen.height ? `${chosen.width} × ${chosen.height}` : `${targetH}p`,
        format: 'MP4',
        ext: 'mp4',
        size: formatBytes(exactTotalBytes),
        recommended: targetH === 1080,
        formatSelector: isCombined
          ? chosen.format_id
          : `${chosen.format_id}+bestaudio[ext=m4a]/${chosen.format_id}+bestaudio/best[height<=${targetH}]`,
        audioOnly: false,
      });
    }
  } else {
    for (const fmt of combinedStreams) {
      const existing = heightMap.get(fmt.height);
      if (!existing || (fmt.tbr || 0) > (existing._tbr || 0)) {
        heightMap.set(fmt.height, {
          id: `fmt-${fmt.format_id}`,
          type: 'video',
          quality: `${fmt.height}p`,
          resolution: fmt.width && fmt.height ? `${fmt.width} × ${fmt.height}` : `${fmt.height}p`,
          format: (fmt.ext || 'mp4').toUpperCase(),
          ext: fmt.ext || 'mp4',
          size: formatBytes(getRealFormatBytes(fmt)),
          recommended: fmt.height >= 720,
          formatSelector: fmt.format_id,
          audioOnly: false,
          _tbr: fmt.tbr || 0,
        });
      }
    }
  }

  const options = Array.from(heightMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([, val]) => {
      const { _tbr, ...clean } = val;
      return clean;
    });

  if (options.length > 0 && !options.some((o) => o.recommended)) {
    options[0].recommended = true;
  }

  if (hasFfmpeg && audioStreams.length > 0) {
    options.push({
      id: 'mp3-audio',
      type: 'audio',
      quality: 'MP3 Audio (FFmpeg)',
      resolution: 'Audio Only',
      format: 'MP3',
      ext: 'mp3',
      size: 'Transcoded on download',
      recommended: false,
      formatSelector: 'bestaudio/best',
      audioOnly: true,
    });
  }

  if (bestAudioM4a) {
    const abrLabel = bestAudioM4a.abr ? `${Math.round(bestAudioM4a.abr)} kbps` : 'Original Audio';
    options.push({
      id: `audio-${bestAudioM4a.format_id}`,
      type: 'audio',
      quality: abrLabel,
      resolution: 'Audio Only',
      format: (bestAudioM4a.ext || 'm4a').toUpperCase(),
      ext: bestAudioM4a.ext || 'm4a',
      size: formatBytes(bestAudioBytes),
      recommended: false,
      formatSelector: bestAudioM4a.format_id,
      audioOnly: false,
    });
  }

  return options;
}

const TRANSIENT_RE = /timed? ?out|timeout|connection|network|econn|socket|http error 5\d\d|rate[- ]?limit|too many requests/i;

function isTransient(message) {
  const text = String(message || '');
  // The 45 s exec timeout has already been spent; retrying it would double
  // the user-visible latency for no gain.
  if (text === 'Metadata extraction timed out. Please try again.') return false;
  return TRANSIENT_RE.test(text);
}

/** One extra attempt with backoff for transient extractor failures. */
async function runYtDlpJsonWithRetry(targetUrl, logger) {
  try {
    return await runYtDlpJson(targetUrl, logger);
  } catch (err) {
    if (!isTransient(err.message)) throw err;
    logger.warn('retrying yt-dlp after transient failure', { message: err.message });
    await new Promise((resolve) => setTimeout(resolve, 700));
    return runYtDlpJson(targetUrl, logger);
  }
}

export function createYtDlpAdapter({ logger, capabilitiesProvider }) {
  return {
    id: 'ytdlp',
    name: 'yt-dlp',
    priority: 50,
    requiresCredentials: false,
    credentialsEnv: [],
    canHandle() {
      return true;
    },
    async analyze(ctx) {
      const caps = await capabilitiesProvider();
      if (!caps.ytDlp) {
        throw new FetcherError('Media extraction binary (yt-dlp) is not installed on the server.', {
          status: 503,
          code: 'YTDLP_MISSING',
          fetcherId: 'ytdlp',
        });
      }

      logger.info('extracting metadata via yt-dlp', { host: ctx.host });
      let info;
      try {
        info = await runYtDlpJsonWithRetry(ctx.url, logger);
      } catch (err) {
        const friendly =
          (ctx.host.includes('instagram') ? friendlyInstagramError(err.message) : null) ||
          toPublicMessage(err.message);
        const timedOut = /timed? ?out|timeout/i.test(err.message);
        throw new FetcherError(friendly, {
          status: timedOut ? 504 : 422,
          code: timedOut ? 'YTDLP_TIMEOUT' : 'YTDLP_FAILED',
          fetcherId: 'ytdlp',
          friendly: true,
          cause: err,
        });
      }

      if (info.has_drm || info._has_drm) {
        throw new FetcherError('This media is DRM-protected and cannot be downloaded.', {
          status: 403,
          code: 'DRM',
          fetcherId: 'ytdlp',
        });
      }

      const formats = buildFormatsFromInfo(info, caps.ffmpeg);
      if (formats.length === 0) {
        throw new FetcherError('No non-DRM downloadable formats were found for this link.', {
          status: 422,
          code: 'NO_FORMATS',
          fetcherId: 'ytdlp',
        });
      }

      const host = ctx.host;
      logger.info('yt-dlp metadata ready', { host, formats: formats.length });

      return {
        normalizedUrl: info.webpage_url || ctx.url,
        host,
        platformId: String(info.extractor_key || 'web').toLowerCase(),
        platformName: info.extractor_key || info.extractor || host,
        title: info.title || `Video from ${host}`,
        uploader: info.uploader || info.channel || host,
        duration: info.duration_string || formatDuration(info.duration),
        thumbnailUrl: info.thumbnail || null,
        isDirectMedia: false,
        fetcherId: 'ytdlp',
        formats,
      };
    },
    async describe() {
      const caps = await capabilitiesProvider();
      return {
        id: 'ytdlp',
        name: 'yt-dlp',
        available: Boolean(caps.ytDlp),
        requiresCredentials: false,
        credentialsEnv: [],
        capabilities: ['video', 'audio', 'playlists-disabled'],
        notes: caps.ytDlp
          ? `Installed (ffmpeg: ${caps.ffmpeg ? 'yes' : 'no'})`
          : 'yt-dlp binary not found',
      };
    },
  };
}
