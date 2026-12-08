import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_FORMATS,
  createFetcherStack,
  fetchWithSafeRedirects,
  formatBytes,
  friendlyInstagramError,
  getInstagramShortcode,
  sanitizeFilename,
  validateCdnUrl,
  validateExternalUrl,
  validateInstagramCdnUrl,
} from './fetchers/index.js';
import { toPublicMessage } from './fetchers/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);
const JOB_TTL_MS = 15 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

const jobs = new Map();
const igAnalyses = new Map();
const apiAnalyses = new Map();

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

const { engine: fetcherEngine } = createFetcherStack({
  igAnalyses,
  apiAnalyses,
  capabilitiesProvider: refreshCapabilities,
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', async (_req, res) => {
  await refreshCapabilities();
  res.json({ ok: true, ...capabilities });
});

app.get('/api/fetchers', async (_req, res) => {
  const fetchers = await fetcherEngine.getStatus();
  res.json({ fetchers });
});

app.post('/api/analyze', async (req, res) => {
  if (req.body?.authorized !== true) {
    res.status(400).json({
      error: 'Please confirm you own or have permission to download this media.',
    });
    return;
  }

  try {
    const { result, fetcherId, attempts } = await fetcherEngine.analyze(req.body?.url, {
      capabilities: await refreshCapabilities(),
      stores: { igAnalyses, apiAnalyses },
    });
    res.json({
      result,
      fetcher: fetcherId,
      attempts: (attempts || []).map(({ fetcherId: id, code, status }) => ({ fetcherId: id, code, status })),
    });
  } catch (err) {
    res.status(err.status || 422).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.attempts
        ? {
            attempts: err.attempts.map(({ fetcherId: id, code, status }) => ({
              fetcherId: id,
              code,
              status,
            })),
          }
        : {}),
    });
  }
});

async function runDirectDownloadJob(job, url, ext, title) {
  try {
    const upstream = await fetchWithSafeRedirects(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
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

  const isIgMediaSelector = /^ig-media:\d+$/.test(formatSelector);
  const isApiMediaSelector = /^api-media:\d+$/.test(formatSelector);
  if (
    !isIgMediaSelector &&
    !isApiMediaSelector &&
    formatSelector !== 'direct' &&
    !/^[a-zA-Z0-9_+[\]<=.,/*-]+$/.test(formatSelector)
  ) {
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

  if (isIgMediaSelector) {
    const igIdx = Number(formatSelector.slice('ig-media:'.length));
    const igAnalysis = igAnalyses.get(String(req.body?.analysisId || ''));
    const incomingShortcode = getInstagramShortcode(checked.parsed);
    if (!igAnalysis || !incomingShortcode || igAnalysis.postUrl !== checked.url) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(410).json({
        error: 'This Instagram analysis has expired. Please analyze the link again.',
      });
      return;
    }
    const igItem = igAnalysis.items[igIdx];
    if (!igItem) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(404).json({ error: 'The selected media item was not found.' });
      return;
    }
    const cdnCheck = await validateInstagramCdnUrl(igItem.url);
    if (cdnCheck.error) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(403).json({ error: cdnCheck.error });
      return;
    }
    runDirectDownloadJob(job, cdnCheck.url, igItem.ext, title);
    res.status(202).json({ jobId });
    return;
  }

  if (isApiMediaSelector) {
    const apiIdx = Number(formatSelector.slice('api-media:'.length));
    const apiAnalysis = apiAnalyses.get(String(req.body?.analysisId || ''));
    if (!apiAnalysis || apiAnalysis.pageUrl !== checked.url) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(410).json({
        error: 'This media analysis has expired. Please analyze the link again.',
      });
      return;
    }
    const apiItem = apiAnalysis.items[apiIdx];
    if (!apiItem) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(404).json({ error: 'The selected media item was not found.' });
      return;
    }
    const cdnCheck = await validateCdnUrl(apiItem.url, {
      allowedExactHosts: [apiItem.host],
      label: 'API media',
    });
    if (cdnCheck.error) {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      jobs.delete(jobId);
      res.status(403).json({ error: cdnCheck.error });
      return;
    }
    runDirectDownloadJob(job, cdnCheck.url, apiItem.ext, title);
    res.status(202).json({ jobId });
    return;
  }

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
      'youtube:player_client=default,mweb',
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
      const raw = stderrTail.trim().split('\n').pop() || '';
      const friendly =
        (checked.host.includes('instagram') ? friendlyInstagramError(raw) : null) ||
        toPublicMessage(raw, { fallback: 'Download failed. Please try again.' });
      job.error = friendly;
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
    const upstream = await fetchWithSafeRedirects(checked.url, {
      signal: AbortSignal.timeout(30000),
    });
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
  for (const [id, analysis] of igAnalyses.entries()) {
    if (analysis.createdAt < cutoff) {
      igAnalyses.delete(id);
    }
  }
  for (const [id, analysis] of apiAnalyses.entries()) {
    if (analysis.createdAt < cutoff) {
      apiAnalyses.delete(id);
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
