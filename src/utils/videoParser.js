/**
 * Client-side pre-validation of video URLs aligned with backend domain and security rules.
 */

const ALLOWED_PLATFORM_HOSTS = [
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

const DIRECT_MEDIA_REGEX = /\.(mp4|webm|mov|m4v|mp3|m4a)$/i;

export function analyzeVideoUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { error: 'Please paste a video link to get started.' };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsedUrl;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return { error: 'That does not look like a valid URL. Example: https://youtube.com/watch?v=...' };
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol) || !parsedUrl.hostname.includes('.')) {
    return { error: 'Please enter a valid http:// or https:// video link.' };
  }

  const host = parsedUrl.hostname.replace(/^www\./, '').toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)
  ) {
    return { error: 'Local and private network addresses are not allowed.' };
  }

  const isDirectMedia = DIRECT_MEDIA_REGEX.test(parsedUrl.pathname);
  const isAllowedDomain = ALLOWED_PLATFORM_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );

  if (!isDirectMedia && !isAllowedDomain) {
    return {
      error:
        'Unsupported domain. Use YouTube, Instagram, TikTok, Facebook, X, Vimeo, Reddit, Twitch, Dailymotion, or a direct .mp4/.webm/.mp3 URL.',
    };
  }

  return {
    error: null,
    result: {
      normalizedUrl: parsedUrl.toString(),
      host,
      isDirectMedia,
    },
  };
}
