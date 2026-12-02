export class FetcherError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'FetcherError';
    this.status = options.status || 422;
    this.code = options.code || 'FETCH_FAILED';
    this.fetcherId = options.fetcherId || null;
    this.friendly = Boolean(options.friendly);
    this.attempts = options.attempts || null;
    if (options.cause) this.cause = options.cause;
  }
}

export function toFetcherError(err, options = {}) {
  if (err instanceof FetcherError) return err;
  return new FetcherError(err?.message || String(err), {
    ...options,
    cause: err,
  });
}
