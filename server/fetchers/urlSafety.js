import net from 'node:net';
import dns from 'node:dns/promises';

export const ALLOWED_PLATFORM_HOSTS = [
  'youtube.com',
  'youtu.be',
  'music.youtube.com',
  'instagram.com',
  'tiktok.com',
  'vm.tiktok.com',
  'facebook.com',
  'fb.watch',
  'x.com',
  'twitter.com',
  'vimeo.com',
  'player.vimeo.com',
  'reddit.com',
  'redd.it',
  'v.redd.it',
  'twitch.tv',
  'clips.twitch.tv',
  'dailymotion.com',
  'dai.ly',
];

export const DIRECT_MEDIA_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a']);
export const ALLOWED_FORMATS = new Set([
  'mp4',
  'webm',
  'mov',
  'm4v',
  'mp3',
  'm4a',
  'jpg',
  'jpeg',
  'png',
  'webp',
]);

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 5;

export function isPrivateIp(ip) {
  const clean = String(ip || '').toLowerCase();
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }
  if (ipVersion === 6) {
    if (
      clean === '::' ||
      clean === '::1' ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe80') ||
      clean.startsWith('ff')
    ) {
      return true;
    }
    if (clean.startsWith('::ffff:')) {
      return isPrivateIp(clean.slice(7));
    }
  }
  return false;
}

export function matchesAllowedDomain(hostname) {
  const host = hostname.replace(/^www\./, '').toLowerCase();
  return ALLOWED_PLATFORM_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

export function getDirectMediaExt(parsedUrl) {
  const match = parsedUrl.pathname.match(/\.([a-z0-9]{2,5})$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return DIRECT_MEDIA_EXTENSIONS.has(ext) ? ext : null;
}

async function assertPublicHostname(hostname) {
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return { error: 'Local and private network destinations are blocked.', status: 403 };
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    return { error: 'Private and loopback IP addresses are blocked.', status: 403 };
  }
  if (!net.isIP(hostname)) {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (!records.length || records.some((rec) => isPrivateIp(rec.address))) {
        return {
          error: 'Destination resolves to a private or restricted IP address.',
          status: 403,
        };
      }
    } catch {
      return { error: 'Could not resolve destination hostname.', status: 400 };
    }
  }
  return null;
}

export async function validateExternalUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { status: 400, error: 'Please paste a video link to get started.' };
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return { status: 400, error: 'URL exceeds maximum allowed length.' };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      status: 400,
      error: 'Please enter a valid video URL (e.g. https://youtube.com/watch?v=...).',
    };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { status: 400, error: 'Only public http:// and https:// URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { status: 400, error: 'URLs containing embedded credentials are not allowed.' };
  }

  // Strip IPv6 brackets so net.isIP() and DNS checks see the real address.
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const hostError = await assertPublicHostname(hostname);
  if (hostError) return hostError;

  if (!hostname.includes('.')) {
    return { status: 400, error: 'Only public http:// and https:// URLs are supported.' };
  }

  const directExt = getDirectMediaExt(parsed);
  const isAllowedPlatform = matchesAllowedDomain(hostname);

  if (!directExt && !isAllowedPlatform) {
    return {
      status: 403,
      error:
        'This domain is not in the supported platforms list. Paste a link from YouTube, Instagram, TikTok, Facebook, X, Vimeo, Reddit, Twitch, Dailymotion, or a direct .mp4/.webm/.mp3 URL.',
    };
  }

  return {
    url: parsed.toString(),
    parsed,
    host: hostname.replace(/^www\./, ''),
    directExt,
    isAllowedPlatform,
  };
}

/**
 * Validate that a CDN/media URL (usually discovered from a platform API or page)
 * uses HTTPS, has no embedded credentials, is on an allowed host, and does not
 * resolve to a private/loopback address.
 */
export async function validateCdnUrl(rawUrl, options = {}) {
  const {
    allowedHostSuffixes = [],
    allowedExactHosts = [],
    label = 'Media',
  } = options;

  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return { error: `Invalid ${label.toLowerCase()} URL.` };
  }
  if (parsed.protocol !== 'https:') {
    return { error: `${label} URL must use HTTPS.` };
  }
  if (parsed.username || parsed.password) {
    return { error: `${label} URLs with embedded credentials are not allowed.` };
  }

  const host = parsed.hostname.toLowerCase();
  const suffixMatch = allowedHostSuffixes.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  const exactMatch = allowedExactHosts.includes(host);
  if (!suffixMatch && !exactMatch) {
    return { error: `${label} URL is not on a recognized CDN domain.` };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((rec) => isPrivateIp(rec.address))) {
      return { error: `${label} URL resolves to a restricted address.` };
    }
  } catch {
    return { error: `Could not resolve ${label.toLowerCase()} URL hostname.` };
  }

  return { url: parsed.toString() };
}

/**
 * fetch() wrapper that validates every redirect hop for SSRF before following.
 * This prevents a public URL from redirecting the server into a private network.
 */
export async function fetchWithSafeRedirects(rawUrl, options = {}) {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      throw new Error('Invalid redirect destination.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Redirected to an unsupported protocol.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Redirected URL contains embedded credentials.');
    }
    const hostError = await assertPublicHostname(parsed.hostname.toLowerCase());
    if (hostError) throw new Error(hostError.error);

    const response = await fetch(current, { ...options, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return response;
      current = new URL(location, current).toString();
      continue;
    }
    return response;
  }
  throw new Error('Too many redirects.');
}
