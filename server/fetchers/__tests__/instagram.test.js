import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInstagramAdapter,
  extractInstagramMedia,
  friendlyInstagramError,
  INSTAGRAM_ERROR_MESSAGES,
  parseInstagramEmbed,
  parseInstagramUrl,
} from '../adapters/instagram.js';
import { toPublicMessage } from '../errors.js';

/**
 * Every test injects `httpGet`/`sleep`, so nothing here touches Instagram.
 */

const LOGGER = { debug() {}, info() {}, warn() {}, error() {} };

/** Escape JSON into the JS string literal that Instagram puts in contextJSON. */
function embedBody(payload) {
  const escaped = JSON.stringify(JSON.stringify(payload)).slice(1, -1);
  return `<!DOCTYPE html><html><body><script>require([["X","init",[],[{"contextJSON":"${escaped}"}]]]);</script></body></html>`;
}

function videoPayload(shortcode, overrides = {}) {
  return {
    context: { type: 'GraphVideo', shortcode, copyright_blocked: false },
    isSidecar: false,
    gql_data: {
      shortcode_media: {
        __typename: 'GraphVideo',
        id: '4047628503191978802',
        shortcode,
        is_video: true,
        display_url: 'https://instagram.fknu1-1.fna.fbcdn.net/v/t51.82787-15/thumb_n.jpg',
        display_resources: [],
        video_url: 'https://instagram.fknu1-1.fna.fbcdn.net/o1/v/t2/f2/m86/reel.mp4',
        video_duration: 12.5,
        owner: { username: 'plutobirdie' },
        edge_media_to_caption: { edges: [{ node: { text: 'A test reel caption' } }] },
        ...overrides,
      },
    },
  };
}

function sidecarPayload(shortcode) {
  return {
    context: { type: 'GraphSidecar', shortcode },
    isSidecar: true,
    gql_data: {
      shortcode_media: {
        __typename: 'GraphSidecar',
        shortcode,
        is_video: false,
        display_url: 'https://instagram.fknu1-1.fna.fbcdn.net/v/t51/cover_n.jpg',
        owner: { username: 'natgeo' },
        edge_media_to_caption: { edges: [{ node: { text: 'carousel' } }] },
        edge_sidecar_to_children: {
          edges: [
            {
              node: {
                __typename: 'GraphImage',
                display_url: 'https://instagram.fknu1-1.fna.fbcdn.net/v/t51/one_n.jpg',
                dimensions: { width: 1080, height: 1350 },
              },
            },
            {
              node: {
                __typename: 'GraphVideo',
                is_video: true,
                video_url: 'https://instagram.fknu1-1.fna.fbcdn.net/o1/v/t2/clip.mp4',
                display_url: 'https://instagram.fknu1-1.fna.fbcdn.net/v/t51/two_n.jpg',
                dimensions: { width: 720, height: 1280 },
              },
            },
          ],
        },
      },
    },
  };
}

function baseOptions(url, httpGet, extra = {}) {
  return { parsed: new URL(url), httpGet, sleep: async () => {}, logger: LOGGER, ...extra };
}

function embedOnly(body, status = 200, extra = {}) {
  return async (requestUrl) => {
    assert.match(requestUrl, /\/embed\/captioned\//, 'only the embed endpoint should be hit');
    return { status, headers: {}, body, url: requestUrl, ...extra };
  };
}

test('public Reel URL extracts a playable MP4', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const out = await extractInstagramMedia(
    url,
    baseOptions(url, embedOnly(embedBody(videoPayload('DgKlJ0cBexa'))))
  );

  assert.equal(out.kind, 'reel');
  assert.equal(out.shortcode, 'DgKlJ0cBexa');
  assert.equal(out.canonicalUrl, 'https://www.instagram.com/reel/DgKlJ0cBexa/');
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].kind, 'video');
  assert.equal(out.items[0].ext, 'mp4');
  assert.ok(out.items[0].url.startsWith('https://instagram.'));
  assert.equal(out.media.owner, 'plutobirdie');
  assert.equal(out.media.durationSec, 12.5);
});

test('public post URL (/p/) extracts media', async () => {
  const url = 'https://www.instagram.com/p/DgsEK2rgQMy/';
  const out = await extractInstagramMedia(
    url,
    baseOptions(url, embedOnly(embedBody(videoPayload('DgsEK2rgQMy'))))
  );

  assert.equal(out.kind, 'p');
  assert.equal(out.canonicalUrl, 'https://www.instagram.com/p/DgsEK2rgQMy/');
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].kind, 'video');
});

test('carousel post returns every video and photo', async () => {
  const url = 'https://www.instagram.com/p/DgqQpN8GCOh/';
  const out = await extractInstagramMedia(
    url,
    baseOptions(url, embedOnly(embedBody(sidecarPayload('DgqQpN8GCOh'))))
  );

  assert.equal(out.items.length, 2);
  assert.deepEqual(
    out.items.map((item) => item.kind),
    ['image', 'video']
  );
  assert.equal(out.items[1].ext, 'mp4');
});

test('IGTV URL (/tv/) extracts media', async () => {
  const url = 'https://www.instagram.com/tv/CXyZ12abcDe/';
  const out = await extractInstagramMedia(
    url,
    baseOptions(url, embedOnly(embedBody(videoPayload('CXyZ12abcDe'))))
  );

  assert.equal(out.kind, 'tv');
  assert.equal(out.canonicalUrl, 'https://www.instagram.com/tv/CXyZ12abcDe/');
  assert.equal(out.items[0].kind, 'video');
});

test('share links resolve through the canonical redirect', async () => {
  const url = 'https://www.instagram.com/share/reel/BAH1234abcd/';
  const httpGet = async (requestUrl) => {
    if (requestUrl.includes('/share/')) {
      return { status: 200, headers: {}, body: '', url: 'https://www.instagram.com/reel/DgKlJ0cBexa/' };
    }
    return { status: 200, headers: {}, body: embedBody(videoPayload('DgKlJ0cBexa')), url: requestUrl };
  };

  const out = await extractInstagramMedia(url, baseOptions(url, httpGet));
  assert.equal(out.shortcode, 'DgKlJ0cBexa');
  assert.equal(out.canonicalUrl, 'https://www.instagram.com/reel/DgKlJ0cBexa/');
});

test('dead share links map to not-found, not invalid-link', async () => {
  const url = 'https://www.instagram.com/share/reel/BAHdeadbeef/';
  const httpGet = async (requestUrl) => ({ status: 404, headers: {}, body: '', url: requestUrl });

  await assert.rejects(extractInstagramMedia(url, baseOptions(url, httpGet)), (err) => {
    assert.equal(err.code, 'IG_NOT_FOUND');
    assert.equal(err.status, 404);
    return true;
  });
});

test('invalid Instagram URLs are not treated as media', () => {
  assert.equal(parseInstagramUrl(new URL('https://www.instagram.com/explore/tags/cats/')), null);
  assert.equal(parseInstagramUrl(new URL('https://www.instagram.com/nasa/')), null);
  assert.equal(parseInstagramUrl(new URL('https://www.instagram.com/reels/audio/123456/')), null);
  assert.equal(parseInstagramUrl(new URL('https://www.instagram.com/reel/abc/')), null);
  assert.equal(parseInstagramUrl(new URL('https://example.com/reel/DgKlJ0cBexa/')), null);

  const adapter = createInstagramAdapter({ logger: LOGGER, store: new Map() });
  const ctx = (raw) => ({ host: 'instagram.com', url: raw, parsed: new URL(raw) });
  // Every Instagram host is claimed so non-media links get a precise error...
  assert.equal(adapter.canHandle(ctx('https://www.instagram.com/explore/tags/cats/')), true);
  assert.equal(adapter.canHandle(ctx('https://www.instagram.com/reel/DgKlJ0cBexa/')), true);
  assert.equal(adapter.canHandle({ host: 'youtube.com', parsed: new URL('https://youtube.com/') }), false);

  // Profile-qualified permalinks are still accepted.
  assert.equal(
    parseInstagramUrl(new URL('https://www.instagram.com/nasa/reel/DgKlJ0cBexa/')).shortcode,
    'DgKlJ0cBexa'
  );
});

test('non-media Instagram link is rejected precisely, without yt-dlp', async () => {
  const url = 'https://www.instagram.com/explore/tags/cats/';
  const adapter = createInstagramAdapter({
    logger: LOGGER,
    store: new Map(),
    httpGet: async () => {
      throw new Error('network must not be used for a non-media link');
    },
  });

  await assert.rejects(
    adapter.analyze({ url, host: 'instagram.com', parsed: new URL(url), logger: LOGGER }),
    (err) => {
      assert.equal(err.code, 'IG_UNSUPPORTED');
      assert.equal(err.status, 400);
      assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_UNSUPPORTED);
      return true;
    }
  );
});

test('private post returns a private-specific error', async () => {
  const url = 'https://www.instagram.com/reel/C8Q5xYyPqRt/';
  const body = `<html><body><script>{"require":[[{"contextJSON":null}]]}</script>
    <div class="ebmMessage">This account is private</div></body></html>`;

  await assert.rejects(
    extractInstagramMedia(url, baseOptions(url, embedOnly(body))),
    (err) => {
      assert.equal(err.code, 'IG_PRIVATE');
      assert.equal(err.status, 422);
      assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_PRIVATE);
      assert.equal(err.friendly, true);
      return true;
    }
  );
});

test('deleted post returns a not-found error', async () => {
  const url = 'https://www.instagram.com/p/B9xQ7wZzzzz/';
  const body = `<html><body><script>{"require":[[{"contextJSON":null}]]}</script>
    <div class="ebmMessage">The link to this photo or video may be broken, or the post may have been removed.</div>
    </body></html>`;

  await assert.rejects(
    extractInstagramMedia(url, baseOptions(url, embedOnly(body))),
    (err) => {
      assert.equal(err.code, 'IG_NOT_FOUND');
      assert.equal(err.status, 404);
      return true;
    }
  );
});

test('unreadable content falls back and reports unavailable honestly', async () => {
  const url = 'https://www.instagram.com/p/DgdB5BjNPp0/';
  const httpGet = async (requestUrl) => {
    if (requestUrl.includes('/embed/')) {
      return {
        status: 200,
        headers: {},
        body: '<html><body><script>{"require":[[{"contextJSON":null}]]}</script>loginForm</body></html>',
        url: requestUrl,
      };
    }
    return { status: 200, headers: {}, body: '<html><body><script></script></body></html>', url: requestUrl };
  };

  await assert.rejects(extractInstagramMedia(url, baseOptions(url, httpGet)), (err) => {
    assert.equal(err.code, 'IG_UNAVAILABLE');
    assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_UNAVAILABLE);
    return true;
  });
});

test('HTTP 429 is surfaced as rate limiting without hammering', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const calls = [];
  const waits = [];
  const httpGet = async (requestUrl) => {
    calls.push(requestUrl);
    return { status: 429, headers: { 'retry-after': '120' }, body: '', url: requestUrl };
  };

  await assert.rejects(
    extractInstagramMedia(url, {
      ...baseOptions(url, httpGet),
      sleep: async (ms) => waits.push(ms),
    }),
    (err) => {
      assert.equal(err.code, 'IG_RATE_LIMITED');
      assert.equal(err.status, 429);
      assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_RATE_LIMITED);
      return true;
    }
  );
  assert.equal(calls.length, 1, 'long Retry-After must not be retried');
  assert.deepEqual(waits, []);
});

test('short 429 Retry-After is retried once, then succeeds', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const waits = [];
  let call = 0;
  const httpGet = async (requestUrl) => {
    call += 1;
    if (call === 1) {
      return { status: 429, headers: { 'retry-after': '1' }, body: '', url: requestUrl };
    }
    return { status: 200, headers: {}, body: embedBody(videoPayload('DgKlJ0cBexa')), url: requestUrl };
  };

  const out = await extractInstagramMedia(url, {
    ...baseOptions(url, httpGet),
    sleep: async (ms) => waits.push(ms),
  });
  assert.equal(out.items.length, 1);
  assert.equal(call, 2);
  assert.deepEqual(waits, [1000]);
});

test('missing playable video metadata returns a no-media error', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const payload = videoPayload('DgKlJ0cBexa', { video_url: undefined });

  await assert.rejects(
    extractInstagramMedia(url, baseOptions(url, embedOnly(embedBody(payload)))),
    (err) => {
      assert.equal(err.code, 'IG_NO_MEDIA');
      assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_NO_MEDIA);
      return true;
    }
  );
});

test('extractor timeout is retried with backoff and maps to 504', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const calls = [];
  const waits = [];
  const httpGet = async (requestUrl) => {
    calls.push(requestUrl);
    const err = new Error('Instagram request timed out.');
    err.code = 'IG_TIMEOUT';
    throw err;
  };

  await assert.rejects(
    extractInstagramMedia(url, {
      ...baseOptions(url, httpGet),
      sleep: async (ms) => waits.push(ms),
    }),
    (err) => {
      assert.equal(err.code, 'IG_TIMEOUT');
      assert.equal(err.status, 504);
      assert.equal(err.message, INSTAGRAM_ERROR_MESSAGES.IG_TIMEOUT);
      return true;
    }
  );
  assert.equal(calls.length, 3, 'one try plus two retries');
  assert.deepEqual(waits, [350, 700]);
});

test('embed parser reports gated content rather than inventing media', () => {
  assert.equal(parseInstagramEmbed('<html></html>').state, 'unknown');
  assert.equal(
    parseInstagramEmbed('<script>{"require":[[{"contextJSON":null}]]}</script>loginForm').state,
    'gated'
  );
});

test('adapter builds an analysis payload and stores downloadable items', async () => {
  const url = 'https://www.instagram.com/reel/DgKlJ0cBexa/';
  const store = new Map();
  const adapter = createInstagramAdapter({
    logger: LOGGER,
    store,
    httpGet: embedOnly(embedBody(videoPayload('DgKlJ0cBexa'))),
    sleep: async () => {},
  });

  const result = await adapter.analyze({
    url,
    host: 'instagram.com',
    parsed: new URL(url),
    logger: LOGGER,
  });

  assert.equal(result.platformId, 'instagram');
  assert.equal(result.fetcherId, 'instagram');
  assert.equal(result.formats.length, 1);
  assert.equal(result.formats[0].type, 'video');
  assert.equal(result.formats[0].format, 'MP4');
  assert.equal(result.uploader, 'plutobirdie');
  assert.equal(result.title, 'A test reel caption');
  assert.ok(result.analysisId);
  assert.ok(store.has(result.analysisId));
  assert.equal(store.get(result.analysisId).items.length, 1);
});

test('yt-dlp style Instagram failures map to the same public messages', () => {
  assert.equal(
    friendlyInstagramError('ERROR: [Instagram] ...: Requested content is not available, rate-limit reached'),
    INSTAGRAM_ERROR_MESSAGES.IG_RATE_LIMITED
  );
  assert.equal(
    friendlyInstagramError('ERROR: [Instagram] ...: login required, use --cookies'),
    INSTAGRAM_ERROR_MESSAGES.IG_LOGIN_REQUIRED
  );
  assert.equal(
    friendlyInstagramError('ERROR: [Instagram] ...: This account is private'),
    INSTAGRAM_ERROR_MESSAGES.IG_PRIVATE
  );
  assert.equal(
    friendlyInstagramError('ERROR: [Instagram] ...: HTTP Error 404: Not Found'),
    INSTAGRAM_ERROR_MESSAGES.IG_NOT_FOUND
  );
});

test('other platforms keep their existing public error mapping', () => {
  assert.equal(
    toPublicMessage('ERROR: [youtube] Video unavailable'),
    'This content is unavailable or has been removed.'
  );
  assert.equal(
    toPublicMessage('ERROR: [vimeo] HTTP Error 429: Too Many Requests'),
    'The platform is temporarily limiting requests. Please wait a minute and try again.'
  );
  assert.equal(
    toPublicMessage('ERROR: [tiktok] Private video'),
    'This content is private, so it cannot be downloaded.'
  );
  assert.equal(
    toPublicMessage('ffmpeg not found; /root/bgutil-ytdlp-pot-provider/server secret=abc'),
    'We could not process this link. Please check the URL and try again.'
  );
});
