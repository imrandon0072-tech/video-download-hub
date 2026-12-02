import { createLogger } from './logger.js';
import { createFetcherEngine } from './engine.js';
import { createDirectMediaAdapter } from './adapters/directMedia.js';
import { createInstagramAdapter } from './adapters/instagram.js';
import { createYtDlpAdapter } from './adapters/ytdlp.js';
import { createOfficialApiAdapters } from './adapters/officialApi.js';

export { createLogger } from './logger.js';
export { createFetcherEngine } from './engine.js';
export { FetcherError } from './errors.js';
export {
  ALLOWED_FORMATS,
  ALLOWED_PLATFORM_HOSTS,
  DIRECT_MEDIA_EXTENSIONS,
  fetchWithSafeRedirects,
  getDirectMediaExt,
  isPrivateIp,
  matchesAllowedDomain,
  validateCdnUrl,
  validateExternalUrl,
} from './urlSafety.js';
export { formatBytes, formatDuration, sanitizeFilename } from './util.js';
export {
  getInstagramShortcode,
  friendlyInstagramError,
  validateInstagramCdnUrl,
} from './adapters/instagram.js';

export function createFetcherStack({ igAnalyses, apiAnalyses, capabilitiesProvider }) {
  const logger = createLogger('engine');
  const adapters = [
    createDirectMediaAdapter({ logger: createLogger('direct') }),
    ...createOfficialApiAdapters({
      logger: createLogger('official-api'),
      store: apiAnalyses,
    }),
    createYtDlpAdapter({
      logger: createLogger('ytdlp'),
      capabilitiesProvider,
    }),
    createInstagramAdapter({
      logger: createLogger('instagram'),
      store: igAnalyses,
    }),
  ];

  const engine = createFetcherEngine({ adapters, logger });
  return { engine, adapters, logger };
}
