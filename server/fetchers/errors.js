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

/**
 * Convert raw extractor/HTTP failures into short, public-safe messages.
 * Never returns stderr, stack traces, command lines, cookies or URLs.
 */
const PUBLIC_RULES = [
  [/private (video|account|post|content)|is private/i, 'This content is private, so it cannot be downloaded.'],
  [/age[- ]restrict|confirm your age|inappropriate for some users/i, 'This content is age-restricted and cannot be downloaded without signing in.'],
  [/login required|log ?in|sign in|authentication|cookies? (are )?(needed|required)/i, 'This content requires a login, so it cannot be downloaded. Only public media is supported.'],
  [/rate[- ]?limit|too many requests|http error 429|\b429\b/i, 'The platform is temporarily limiting requests. Please wait a minute and try again.'],
  [/not available in your country|geo[- ]?restrict|blocked in your (country|region)/i, 'This content is not available in this region.'],
  [/video unavailable|content is not available|has been removed|no longer available|may be broken/i, 'This content is unavailable or has been removed.'],
  [/unsupported url|no suitable extractor|is not a valid url/i, "This link isn't supported by the extractor."],
  [/timed? ?out|timeout/i, 'The request timed out. Please try again in a moment.'],
  [/drm|protected/i, 'This content is DRM-protected and cannot be downloaded.'],
  [/requested format is not available|no video formats|no formats? found/i, 'No downloadable formats were found for this link.'],
  [/http error 4\d\d/i, 'The platform rejected the request. Please check the link and try again.'],
  [/http error 5\d\d|connection|network|getaddrinfo|econn|socket/i, "The platform couldn't be reached. Please try again in a moment."],
];

export function toPublicMessage(message, options = {}) {
  const text = String(message || '');
  for (const [pattern, friendly] of PUBLIC_RULES) {
    if (pattern.test(text)) return friendly;
  }
  if (options.fallback) return options.fallback;
  return 'We could not process this link. Please check the URL and try again.';
}
