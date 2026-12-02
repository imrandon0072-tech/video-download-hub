const LEVEL_RANK = { debug: 10, info: 20, warn: 30, error: 40 };

const DEFAULT_MIN_LEVEL = String(process.env.FETCHER_LOG_LEVEL || 'info').toLowerCase();

export function createLogger(scope, options = {}) {
  const minLevel = LEVEL_RANK[options.minLevel || DEFAULT_MIN_LEVEL]
    ? options.minLevel || DEFAULT_MIN_LEVEL
    : 'info';

  const emit = (level, message, meta) => {
    if (LEVEL_RANK[level] < LEVEL_RANK[minLevel]) return;
    const prefix = `[fetcher:${scope}] ${level.toUpperCase()}`;
    const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
    if (meta !== undefined) {
      console[method](`${prefix} ${message}`, meta);
    } else {
      console[method](`${prefix} ${message}`);
    }
  };

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
  };
}
