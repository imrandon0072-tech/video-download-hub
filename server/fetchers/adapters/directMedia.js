import { FetcherError } from '../errors.js';
import { fetchWithSafeRedirects } from '../urlSafety.js';
import { formatBytes } from '../util.js';

export function createDirectMediaAdapter({ logger }) {
  return {
    id: 'direct',
    name: 'Direct Media',
    priority: 100,
    exclusive: true,
    requiresCredentials: false,
    credentialsEnv: [],
    canHandle(ctx) {
      return Boolean(ctx.directExt);
    },
    async analyze(ctx) {
      const { url, parsed, host, directExt } = ctx;
      const isAudio = directExt === 'mp3' || directExt === 'm4a';
      logger.info('probing direct media', { host, ext: directExt });

      let contentLength = 0;
      let contentType = '';
      try {
        const headRes = await fetchWithSafeRedirects(url, {
          method: 'HEAD',
          signal: AbortSignal.timeout(10000),
        });
        if (!headRes.ok) {
          throw new FetcherError(`Media URL returned HTTP ${headRes.status}.`, {
            status: 422,
            code: 'DIRECT_HTTP_ERROR',
            fetcherId: 'direct',
          });
        }
        contentLength = Number(headRes.headers.get('content-length') || 0);
        contentType = headRes.headers.get('content-type') || '';
      } catch (err) {
        if (err instanceof FetcherError) throw err;
        throw new FetcherError(`Could not reach media URL: ${err.message}`, {
          status: 422,
          code: 'DIRECT_UNREACHABLE',
          fetcherId: 'direct',
          cause: err,
        });
      }

      if (
        contentType &&
        !contentType.startsWith('video/') &&
        !contentType.startsWith('audio/') &&
        !contentType.includes('octet-stream')
      ) {
        throw new FetcherError(
          `URL did not return a playable media stream (${contentType}).`,
          { status: 422, code: 'DIRECT_NOT_MEDIA', fetcherId: 'direct' }
        );
      }

      const fileName = parsed.pathname.split('/').filter(Boolean).pop() || `media.${directExt}`;
      logger.info('direct media ready', { host, ext: directExt, bytes: contentLength });

      return {
        normalizedUrl: url,
        host,
        platformId: 'direct',
        platformName: 'Direct Media',
        title: decodeURIComponent(fileName).replace(/\.[^.]+$/, ''),
        uploader: host,
        duration: 'Direct Stream',
        thumbnailUrl: null,
        isDirectMedia: true,
        fetcherId: 'direct',
        formats: [
          {
            id: 'direct-source',
            type: isAudio ? 'audio' : 'video',
            quality: 'Original Source',
            resolution: isAudio ? 'Direct Audio' : 'Source Media',
            format: directExt.toUpperCase(),
            ext: directExt,
            size: formatBytes(contentLength),
            recommended: true,
            formatSelector: 'direct',
            audioOnly: isAudio,
          },
        ],
      };
    },
    describe() {
      return {
        id: 'direct',
        name: 'Direct Media',
        available: true,
        requiresCredentials: false,
        credentialsEnv: [],
        capabilities: ['mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a'],
        notes: 'HEAD probe + SSRF-safe redirects, 10s timeout',
      };
    },
  };
}
