import { FetcherError, toFetcherError } from './errors.js';
import { validateExternalUrl } from './urlSafety.js';

function mergeMetadata(result, metadata) {
  if (!metadata) return;
  if (!result.title && metadata.title) result.title = metadata.title;
  if (!result.uploader && metadata.uploader) result.uploader = metadata.uploader;
  if (!result.thumbnailUrl && metadata.thumbnailUrl) result.thumbnailUrl = metadata.thumbnailUrl;
}

function selectBestError(attempts, host) {
  // Highest-priority adapter wins: for Instagram links the dedicated
  // adapter is authoritative, so its classification must not be overwritten
  // by a lower-priority fallback's message.
  const friendly = attempts.find((attempt) => attempt.friendly);
  const best = friendly || attempts[attempts.length - 1];
  if (!best) {
    return new FetcherError('Could not extract media info.', {
      status: 422,
      code: 'FETCH_FAILED',
    });
  }
  const message = best.message;
  return new FetcherError(message, {
    status: best.status || 422,
    code: best.code || 'FETCH_FAILED',
    fetcherId: best.fetcherId,
    attempts,
  });
}

export function createFetcherEngine({ adapters, logger }) {
  const ordered = [...adapters].sort((a, b) => (b.priority || 0) - (a.priority || 0));

  async function analyze(rawUrl, context = {}) {
    const checked = await validateExternalUrl(rawUrl);
    if (checked.error) {
      throw new FetcherError(checked.error, {
        status: checked.status || 400,
        code: 'URL_REJECTED',
      });
    }

    const ctx = { ...checked, ...context, logger };
    let candidates = ordered.filter((adapter) => {
      try {
        return adapter.canHandle(ctx);
      } catch (err) {
        logger.warn('adapter canHandle threw', { adapter: adapter.id, message: err.message });
        return false;
      }
    });

    // Direct media URLs are handled exclusively by the direct fetcher.
    if (checked.directExt) {
      candidates = candidates.filter((adapter) => adapter.id === 'direct');
    }

    const metadataAdapters = candidates.filter((adapter) => adapter.metadataOnly);
    const mainAdapters = candidates.filter((adapter) => !adapter.metadataOnly);
    const metadata = {};

    for (const adapter of metadataAdapters) {
      try {
        const out = await adapter.analyze(ctx);
        if (out?.metadata) Object.assign(metadata, out.metadata);
      } catch (err) {
        logger.warn('metadata adapter failed', {
          adapter: adapter.id,
          message: err.message,
        });
      }
    }

    const attempts = [];
    for (const adapter of mainAdapters) {
      try {
        logger.info('trying fetcher', { fetcher: adapter.id, host: checked.host });
        const result = await adapter.analyze(ctx);
        if (result?.formats?.length) {
          mergeMetadata(result, metadata);
          if (!result.fetcherId) result.fetcherId = adapter.id;
          logger.info('fetcher succeeded', {
            fetcher: adapter.id,
            formats: result.formats.length,
          });
          return { result, fetcherId: adapter.id, attempts };
        }
        attempts.push({
          fetcherId: adapter.id,
          code: 'NO_FORMATS',
          status: 422,
          message: 'No formats returned.',
        });
        logger.warn('fetcher returned no formats', { fetcher: adapter.id });
      } catch (err) {
        const fetcherError = toFetcherError(err, { fetcherId: adapter.id });
        attempts.push({
          fetcherId: adapter.id,
          code: fetcherError.code,
          status: fetcherError.status,
          message: fetcherError.message,
          friendly: fetcherError.friendly,
        });
        logger.warn('fetcher failed', {
          fetcher: adapter.id,
          code: fetcherError.code,
          status: fetcherError.status,
          message: fetcherError.message,
        });
      }
    }

    throw selectBestError(attempts, checked.host);
  }

  async function getStatus() {
    const list = [];
    for (const adapter of ordered) {
      let info = {};
      try {
        info = typeof adapter.describe === 'function' ? await adapter.describe() : {};
      } catch (err) {
        info = { available: false, notes: `Status check failed: ${err.message}` };
      }
      list.push({
        id: adapter.id,
        name: adapter.name,
        priority: adapter.priority || 0,
        requiresCredentials: Boolean(adapter.requiresCredentials),
        credentialsEnv: adapter.credentialsEnv || [],
        ...info,
      });
    }
    return list;
  }

  return { analyze, getStatus, adapters: ordered };
}
