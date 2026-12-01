import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import dns from 'node:dns/promises';
import { spawn, execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);
const JOB_TTL_MS = 15 * 60 * 1000;
const ANALYZE_TIMEOUT_MS = 45 * 1000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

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

const DIRECT_MEDIA_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a']);
const ALLOWED_FORMATS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a']);

const jobs = new Map();

function checkBinary(cmd, args = ['--version']) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 5000 }, (err) => {
      resolve(!err);
    });
  });
}

let capabilities = { ytDlp: false, ffmpeg: false };
async function refreshCapabilities() {
  const [ytDlp, ffmpeg] = await Promise.all([
    checkBinary('yt-dlp', ['--version']),
    checkBinary('ffmpeg', ['-version']),
  ]);
  capabilities = { ytDlp, ffmpeg };
  return capabilities;
}

function isPrivateIp(ip) {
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

function matchesAllowedDomain(hostname) {
  const host = hostname.replace(/^www\./, '').toLowerCase();
  return ALLOWED_PLATFORM_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

function getDirectMediaExt(parsedUrl) {
  const match = parsedUrl.pathname.match(/\.([a-z0-9]{2,5})$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return DIRECT_MEDIA_EXTENSIONS.has(ext) ? ext : null;
}

async function validateExternalUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { status: 400, error: 'Please paste a video link to get started.' };
  }
  if (trimmed.length > 2048) {
    return { status: 400, error: 'URL exceeds maximum allowed length.' };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { status: 400, error: 'Please enter a valid video URL (e.g. https://youtube.com/watch?v=...).' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
    return { status: 400, error: 'Only public http:// and https:// URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { status: 400, error: 'URLs containing embedded credentials are not allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return { status: 403, error: 'Local and private network destinations are blocked.' };
  }

  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    return { status: 403, error: 'Private and loopback IP addresses are blocked.' };
  }

  // DNS resolution check to prevent DNS-rebinding / nip.io SSRF
  if (!net.isIP(hostname)) {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (!records.length || records.some((rec) => isPrivateIp(rec.address))) {
        return { status: 403, error: 'Destination resolves to a private or restricted IP address.' };
      }
    } catch {
      return { status: 400, error: 'Could not resolve destination hostname.' };
    }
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

function formatBytes(bytes) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Size unavailable';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return 'Duration unavailable';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function sanitizeFilename(name, ext = 'mp4') {
  const base = String(name || 'video-download-hub')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  const cleanExt = String(ext || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  return `${base || 'video-download-hub'}.${cleanExt}`;
}

function runYtDlpJson(targetUrl) {
  return new Promise((resolve, reject) => {
    const args = [
      '--force-ipv4',
      '--js-runtimes',
      'node',
      '--extractor-args',
      'youtubepot-bgutilscript:server_home=/root/bgutil-ytdlp-pot-provider/server',
      '--extractor-args',
      'youtube:player_client=mweb',
      '--dump-single-json',
      '--no-playlist',
      '--verbose',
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
          console.error("[yt-dlp FULL STDERR]", stderr);
          const msg = (stderr || err.message || 'Failed to inspect video URL').trim();
          reject(new Error(msg.split('\n').pop() || 'Extraction failed'));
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

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', async (_req, res) => {
  await refreshCapabilities();
  res.json({ ok: true, ...capabilities });
});

app.post('/api/analyze', async (req, res) => {
  if (req.body?.authorized !== true) {
    res.status(400).json({
      error: 'Please confirm you own or have permission to download this media.',
    });
    return;
  }

  const checked = await validateExternalUrl(req.body?.url);
  if (checked.error) {
    res.status(checked.status || 400).json({ error: checked.error });
    return;
  }

  const { url, parsed, host, directExt } = checked;

  if (directExt) {
    const isAudio = directExt === 'mp3' || directExt === 'm4a';
    let contentLength = 0;
    let contentType = '';
    try {
      const headRes = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
      if (!headRes.ok) {
        res.status(422).json({ error: `Media URL returned HTTP ${headRes.status}.` });
        return;
      }
      contentLength = Number(headRes.headers.get('content-length') || 0);
      contentType = headRes.headers.get('content-type') || '';
    } catch (err) {
      res.status(422).json({ error: `Could not reach media URL: ${err.message}` });
      return;
    }

    if (
      contentType &&
      !contentType.startsWith('video/') &&
      !contentType.startsWith('audio/') &&
      !contentType.includes('octet-stream')
    ) {
      res.status(422).json({ error: `URL did not return a playable media stream (${contentType}).` });
      return;
    }

    const fileName = parsed.pathname.split('/').filter(Boolean).pop() || `media.${directExt}`;
    res.json({
      result: {
        normalizedUrl: url,
        host,
        platformId: 'direct',
        platformName: 'Direct Media',
        title: decodeURIComponent(fileName).replace(/\.[^.]+$/, ''),
        uploader: host,
        duration: 'Direct Stream',
        thumbnailUrl: null,
        isDirectMedia: true,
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
      },
    });
    return;
  }

  await refreshCapabilities();
  if (!capabilities.ytDlp) {
    res.status(503).json({
      error: 'Media extraction binary (yt-dlp) is not installed on the server.',
    });
    return;
  }

  try {
    const info = await runYtDlpJson(url);
    if (info.has_drm || info._has_drm) {
      res.status(403).json({
        error: 'This media is DRM-protected and cannot be downloaded.',
      });
      return;
    }

    const formats = buildFormatsFromInfo(info, capabilities.ffmpeg);
    if (formats.length === 0) {
      res.status(422).json({
        error: 'No non-DRM downloadable formats were found for this link.',
      });
      return;
    }

    const platformName = info.extractor_key || info.extractor || host;
    res.json({
      result: {
        normalizedUrl: info.webpage_url || url,
        host,
        platformId: String(info.extractor_key || 'web').toLowerCase(),
        platformName,
        title: info.title || `Video from ${host}`,
        uploader: info.uploader || info.channel || host,
        duration: info.duration_string || formatDuration(info.duration),
        thumbnailUrl: info.thumbnail || null,
        isDirectMedia: false,
        formats,
      },
    });
  } catch (err) {
    res.status(422).json({
      error: `Could not extract media info: ${err.message}`,
    });
  }
});

async function runDirectDownloadJob(job, url, ext, title) {
  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!upstream.ok || !upstream.body) {
      throw new Error(`Upstream server returned HTTP ${upstream.status}`);
    }

    const totalBytes = Number(upstream.headers.get('content-length') || 0);
    const outPath = path.join(job.tempDir, `media.${ext}`);
    const writeStream = fs.createWriteStream(outPath);
    let downloadedBytes = 0;

    job.status = 'downloading';
    job.phase = 'Downloading direct media...';

    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      downloadedBytes += value.byteLength;
      if (!writeStream.write(Buffer.from(value))) {
        await new Promise((resolve) => writeStream.once('drain', resolve));
      }
      if (totalBytes > 0) {
        job.progress = Math.min(99, (downloadedBytes / totalBytes) * 100);
        job.speed = `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`;
      } else {
        job.progress = 50;
        job.speed = `${formatBytes(downloadedBytes)} downloaded`;
      }
    }

    await new Promise((resolve, reject) => {
      writeStream.end(resolve);
      writeStream.on('error', reject);
    });

    const stat = await fsp.stat(outPath);
    job.filePath = outPath;
    job.filename = sanitizeFilename(title, ext);
    job.size = stat.size;
    job.progress = 100;
    job.status = 'ready';
    job.phase = 'Ready to save';
  } catch (err) {
    job.status = 'error';
    job.error = err.message || 'Direct download failed.';
    await fsp.rm(job.tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

app.post('/api/jobs', async (req, res) => {
  if (req.body?.authorized !== true) {
    res.status(400).json({
      error: 'Please confirm you own or have permission to download this media.',
    });
    return;
  }

  const checked = await validateExternalUrl(req.body?.url);
  if (checked.error) {
    res.status(checked.status || 400).json({ error: checked.error });
    return;
  }

  const { url, directExt } = checked;
  const formatSelector = String(req.body?.formatSelector || 'best').trim();
  const ext = String(req.body?.ext || directExt || 'mp4')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const audioOnly = Boolean(req.body?.audioOnly);
  const title = String(req.body?.title || 'video-download-hub');

  if (!ALLOWED_FORMATS.has(ext)) {
    res.status(400).json({ error: `Unsupported output format: ${ext}` });
    return;
  }

  if (formatSelector !== 'direct' && !/^[a-zA-Z0-9_+[\]<=.,/*-]+$/.test(formatSelector)) {
    res.status(400).json({ error: 'Invalid format selector.' });
    return;
  }

  const jobId = crypto.randomUUID();
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vdh-'));

  const job = {
    id: jobId,
    status: 'starting',
    progress: 0,
    speed: '',
    eta: '',
    phase: 'Connecting to media stream...',
    tempDir,
    filePath: null,
    filename: sanitizeFilename(title, audioOnly ? 'mp3' : ext),
    size: 0,
    error: null,
    createdAt: Date.now(),
  };
  jobs.set(jobId, job);

  if (directExt || formatSelector === 'direct') {
    runDirectDownloadJob(job, url, directExt || ext, title);
    res.status(202).json({ jobId });
    return;
  }

  await refreshCapabilities();
  if (!capabilities.ytDlp) {
    await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    jobs.delete(jobId);
    res.status(503).json({ error: 'yt-dlp is not available on the server.' });
    return;
  }

  if (audioOnly && !capabilities.ffmpeg) {
    await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    jobs.delete(jobId);
    res.status(503).json({ error: 'FFmpeg is required for MP3 conversion but is not installed.' });
    return;
  }

  const outputTemplate = path.join(tempDir, 'media.%(ext)s');
  const args = [
    '--force-ipv4',
      '--js-runtimes',
    'node',
    '--extractor-args',
    'youtubepot-bgutilscript:server_home=/root/bgutil-ytdlp-pot-provider/server',
      '--extractor-args',
      'youtube:player_client=mweb',
    '--no-playlist',
    '--no-part',
    '--newline',
    '--socket-timeout',
    '25',
    '-f',
    formatSelector,
    '-o',
    outputTemplate,
  ];

  if (audioOnly && capabilities.ffmpeg) {
    args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
  } else if (!audioOnly && ext === 'mp4' && capabilities.ffmpeg) {
    args.push('--merge-output-format', 'mp4');
  }

  args.push('--', url);

  const proc = spawn('yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const timeoutHandle = setTimeout(() => {
    proc.kill('SIGTERM');
    job.status = 'error';
    job.error = 'Download timed out on server.';
  }, DOWNLOAD_TIMEOUT_MS);

  let stderrTail = '';

  const parseLine = (line) => {
    const progMatch = line.match(
      /\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?[\d.]+\w+)?(?:\s+at\s+([\d.]+\w+\/s))?(?:\s+ETA\s+(\S+))?/
    );
    if (progMatch) {
      job.status = 'downloading';
      job.progress = Math.min(99, Number(progMatch[1]) || 0);
      job.speed = progMatch[2] || '';
      job.eta = progMatch[3] || '';
      job.phase = 'Downloading media stream...';
    } else if (/\[Merger\]|\[ExtractAudio\]|\[Fixup/i.test(line)) {
      job.status = 'processing';
      job.progress = 99;
      job.phase = 'Merging / converting with FFmpeg...';
    }
  };

  proc.stdout.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) parseLine(line);
    }
  });

  proc.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    stderrTail = (stderrTail + text).slice(-2000);
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) parseLine(line);
    }
  });

  proc.on('close', async (code) => {
    clearTimeout(timeoutHandle);
    if (job.status === 'error') {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      return;
    }
    if (code !== 0) {
      job.status = 'error';
      job.error = stderrTail.trim().split('\n').pop() || 'Extraction failed during download.';
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      return;
    }

    try {
      const files = await fsp.readdir(tempDir);
      const mediaFile = files.find((f) => !f.endsWith('.part') && !f.endsWith('.ytdl')) || files[0];
      if (!mediaFile) {
        throw new Error('No output file was generated.');
      }
      const fullPath = path.join(tempDir, mediaFile);
      const stat = await fsp.stat(fullPath);
      if (stat.size <= 0) {
        throw new Error('Downloaded file is empty.');
      }
      const actualExt = path.extname(mediaFile).slice(1) || ext;
      job.filePath = fullPath;
      job.filename = sanitizeFilename(title, actualExt);
      job.size = stat.size;
      job.progress = 100;
      job.status = 'ready';
      job.phase = 'Ready to save';
    } catch (err) {
      job.status = 'error';
      job.error = err.message;
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  res.status(202).json({ jobId });
});

app.get('/api/jobs/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Download job not found or expired.' });
    return;
  }
  res.json({
    id: job.id,
    status: job.status,
    progress: job.progress,
    speed: job.speed,
    eta: job.eta,
    phase: job.phase,
    filename: job.filename,
    size: job.size,
    sizeFormatted: formatBytes(job.size),
    error: job.error,
  });
});

app.get('/api/jobs/:jobId/file', async (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job || job.status !== 'ready' || !job.filePath) {
    res.status(404).json({ error: 'File is not ready or has expired.' });
    return;
  }

  try {
    await fsp.access(job.filePath);
    res.download(job.filePath, job.filename);
  } catch {
    res.status(404).json({ error: 'Downloaded file is no longer available.' });
  }
});

app.get('/api/download-direct', async (req, res) => {
  if (req.query.authorized !== '1') {
    res.status(400).json({ error: 'Authorization confirmation is required.' });
    return;
  }

  const checked = await validateExternalUrl(req.query.url);
  if (checked.error) {
    res.status(checked.status || 400).json({ error: checked.error });
    return;
  }
  if (!checked.directExt) {
    res.status(400).json({ error: 'Direct download endpoint only supports authorized media files.' });
    return;
  }

  const filename = sanitizeFilename(req.query.title || 'video', checked.directExt);
  try {
    const upstream = await fetch(checked.url, { signal: AbortSignal.timeout(30000) });
    if (!upstream.ok || !upstream.body) {
      res.status(502).json({ error: `Upstream server responded with HTTP ${upstream.status}` });
      return;
    }

    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || 'application/octet-stream'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (err) {
    res.status(502).json({ error: `Direct download failed: ${err.message}` });
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

setInterval(async () => {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs.entries()) {
    if (job.createdAt < cutoff) {
      jobs.delete(id);
      if (job.tempDir) {
        await fsp.rm(job.tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}, 60 * 1000).unref();

refreshCapabilities().then((caps) => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `VIDEO DOWNLOAD HUB Express server listening on http://localhost:${PORT} (yt-dlp: ${caps.ytDlp}, ffmpeg: ${caps.ffmpeg})`
    );
  });
});
