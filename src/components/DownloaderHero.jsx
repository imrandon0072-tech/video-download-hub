import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  ClipboardPaste,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  ShieldCheck,
  X,
} from 'lucide-react';
import { HERO_STATS, SAMPLE_LINKS, SITE_INFO } from '../data/siteData';

const FORMAT_TABS = [
  { id: 'all', label: 'All Formats' },
  { id: 'video', label: 'Video (MP4)' },
  { id: 'audio', label: 'Audio (MP3/M4A)' },
];

function triggerBrowserSave(downloadUrl, filename) {
  const anchor = document.createElement('a');
  anchor.href = downloadUrl;
  if (filename) anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export default function DownloaderHero({
  urlInput,
  onUrlChange,
  authorized,
  onAuthorizedChange,
  onAnalyze,
  analyzing,
  analysis,
  error,
  onClear,
}) {
  const [activeTab, setActiveTab] = useState('all');
  const [pasteHint, setPasteHint] = useState('');
  const [thumbFailed, setThumbFailed] = useState(false);
  const [jobsByFormat, setJobsByFormat] = useState({});
  const pollersRef = useRef(new Map());

  const clearPollers = () => {
    for (const timer of pollersRef.current.values()) {
      clearInterval(timer);
    }
    pollersRef.current.clear();
  };

  useEffect(() => () => clearPollers(), []);

  useEffect(() => {
    clearPollers();
    setJobsByFormat({});
    setThumbFailed(false);
    setActiveTab('all');
  }, [analysis?.normalizedUrl]);

  const handleSubmit = (event) => {
    event.preventDefault();
    setPasteHint('');
    onAnalyze(urlInput);
  };

  const handleSampleClick = (sampleUrl) => {
    setPasteHint('');
    onUrlChange(sampleUrl);
    onAnalyze(sampleUrl);
  };

  const handlePaste = async () => {
    setPasteHint('');
    try {
      if (!navigator.clipboard?.readText) {
        setPasteHint('Use Ctrl+V / Cmd+V to paste your link in the input box.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        onUrlChange(text.trim());
        onAnalyze(text.trim());
      } else {
        setPasteHint('Clipboard is empty. Copy a video link first.');
      }
    } catch {
      setPasteHint('Clipboard access blocked—paste directly into the box with Ctrl+V / Cmd+V.');
    }
  };

  const handleStartDownload = async (option) => {
    if (!analysis) return;

    if (!authorized) {
      setJobsByFormat((prev) => ({
        ...prev,
        [option.id]: {
          status: 'error',
          error: 'Please confirm you own or have permission to download this media.',
        },
      }));
      return;
    }

    const existingTimer = pollersRef.current.get(option.id);
    if (existingTimer) {
      clearInterval(existingTimer);
      pollersRef.current.delete(option.id);
    }

    setJobsByFormat((prev) => ({
      ...prev,
      [option.id]: {
        status: 'starting',
        progress: 0,
        phase: 'Starting download...',
      },
    }));

    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: analysis.normalizedUrl,
          formatSelector: option.formatSelector,
          ext: option.ext,
          audioOnly: Boolean(option.audioOnly),
          title: analysis.title,
          analysisId: analysis.analysisId,
          authorized,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.jobId) {
        throw new Error(data.error || 'Could not start download job.');
      }

      const { jobId } = data;
      const poll = async () => {
        try {
          const statusRes = await fetch(`/api/jobs/${jobId}`);
          const statusData = await statusRes.json();
          if (!statusRes.ok) {
            throw new Error(statusData.error || 'Failed to read download status.');
          }

          if (statusData.status === 'ready') {
            const timer = pollersRef.current.get(option.id);
            if (timer) {
              clearInterval(timer);
              pollersRef.current.delete(option.id);
            }
            const fileUrl = `/api/jobs/${jobId}/file`;
            setJobsByFormat((prev) => ({
              ...prev,
              [option.id]: {
                ...statusData,
                downloadUrl: fileUrl,
              },
            }));
            triggerBrowserSave(fileUrl, statusData.filename);
          } else if (statusData.status === 'error') {
            const timer = pollersRef.current.get(option.id);
            if (timer) {
              clearInterval(timer);
              pollersRef.current.delete(option.id);
            }
            setJobsByFormat((prev) => ({
              ...prev,
              [option.id]: statusData,
            }));
          } else {
            setJobsByFormat((prev) => ({
              ...prev,
              [option.id]: statusData,
            }));
          }
        } catch (err) {
          const timer = pollersRef.current.get(option.id);
          if (timer) {
            clearInterval(timer);
            pollersRef.current.delete(option.id);
          }
          setJobsByFormat((prev) => ({
            ...prev,
            [option.id]: {
              status: 'error',
              error: err.message,
            },
          }));
        }
      };

      await poll();
      const intervalId = setInterval(poll, 700);
      pollersRef.current.set(option.id, intervalId);
    } catch (err) {
      setJobsByFormat((prev) => ({
        ...prev,
        [option.id]: {
          status: 'error',
          error: err.message,
        },
      }));
    }
  };

  const filteredFormats = analysis
    ? analysis.formats.filter((item) => activeTab === 'all' || item.type === activeTab)
    : [];

  return (
    <section
      id="top"
      className="relative overflow-hidden border-b border-emerald-500/15 bg-[#050706] bg-grid-pattern"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 h-96 w-[46rem] -translate-x-1/2 rounded-full bg-emerald-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-1/3 h-72 w-72 rounded-full bg-lime-400/10 blur-3xl"
      />

      <div
        id="downloader"
        className="relative mx-auto max-w-5xl px-4 pb-16 pt-12 sm:px-6 sm:pb-24 sm:pt-16 lg:px-8"
      >
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            {SITE_INFO.badgeText}
          </div>

          <h1 className="mt-5 text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl lg:text-6xl">
            <span className="bg-gradient-to-r from-white via-zinc-100 to-emerald-400 bg-clip-text text-transparent">
              {SITE_INFO.name}
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            Save online videos and crystal-clear MP3 audio in seconds. Paste any link from YouTube,
            Instagram, TikTok, Facebook, X, or Vimeo and pick your preferred resolution.
          </p>
        </div>

        {/* Main Downloader Input Box */}
        <div className="mt-9 rounded-2xl border border-emerald-500/25 bg-zinc-950/90 p-4 shadow-2xl shadow-emerald-950/30 backdrop-blur sm:p-6">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex flex-1 items-center rounded-xl border border-zinc-800 bg-black/80 transition focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-500/20">
              <Link2 className="ml-3.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <label htmlFor="video-url-input" className="sr-only">
                Video URL
              </label>
              <input
                id="video-url-input"
                type="url"
                value={urlInput}
                onChange={(event) => onUrlChange(event.target.value)}
                placeholder="Paste your video link here (e.g. https://youtube.com/watch?v=...)"
                className="min-h-[52px] w-full bg-transparent px-3 py-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none sm:text-base"
              />
              {urlInput && (
                <button
                  type="button"
                  onClick={() => {
                    setPasteHint('');
                    onClear();
                  }}
                  aria-label="Clear URL input"
                  className="mr-1.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handlePaste}
                className="mr-2 inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Paste</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex min-h-[52px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-green-500 px-7 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-emerald-500/25 transition hover:from-emerald-400 hover:to-green-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed disabled:opacity-70 sm:text-base"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  Fetching...
                </>
              ) : (
                <>
                  <ArrowDownToLine className="h-5 w-5 stroke-[2.5]" aria-hidden="true" />
                  Download
                </>
              )}
            </button>
          </form>

          {error && (
            <p role="alert" className="mt-3 text-xs font-medium text-rose-400 sm:text-sm">
              {error}
            </p>
          )}
          {pasteHint && !error && (
            <p className="mt-3 text-xs font-medium text-emerald-300">{pasteHint}</p>
          )}

          <div className="mt-4 flex flex-col gap-3 border-t border-zinc-900 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-zinc-500">Try sample link:</span>
              {SAMPLE_LINKS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  disabled={analyzing}
                  onClick={() => handleSampleClick(sample.url)}
                  className="rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-300 disabled:opacity-50"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
              <input
                type="checkbox"
                checked={authorized}
                onChange={(e) => onAuthorizedChange(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
              />
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                I own or have permission to download this media
              </span>
            </label>
          </div>
        </div>

        {/* Loading skeleton while extracting metadata */}
        {analyzing && (
          <div className="mt-6 rounded-2xl border border-emerald-500/25 bg-zinc-950/90 p-6 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-emerald-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-white">
              Inspecting video URL &amp; loading available formats...
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Fetching live resolutions, audio tracks, and file sizes.
            </p>
          </div>
        )}

        {/* Parsed Video Result & Format Picker */}
        {!analyzing && analysis && (
          <div className="mt-6 rounded-2xl border border-emerald-500/30 bg-zinc-950/95 p-5 shadow-xl shadow-black/70 sm:p-6">
            <div className="grid gap-6 md:grid-cols-12">
              <div className="md:col-span-5">
                <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
                  {analysis.thumbnailUrl && !thumbFailed ? (
                    <img
                      src={analysis.thumbnailUrl}
                      alt={`${analysis.title} thumbnail`}
                      onError={() => setThumbFailed(true)}
                      className="aspect-video w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-video w-full flex-col items-center justify-center bg-gradient-to-br from-emerald-950/60 via-zinc-950 to-black p-4 text-center">
                      <Film className="h-10 w-10 text-emerald-400" aria-hidden="true" />
                      <p className="mt-2 font-display text-sm font-semibold text-white">
                        {analysis.platformName} Media Ready
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">{analysis.host}</p>
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      {analysis.platformName}
                    </span>
                    <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300">
                      {analysis.duration}
                    </span>
                    {analysis.uploader && (
                      <span className="truncate rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-400">
                        {analysis.uploader}
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold leading-snug text-white">{analysis.title}</h2>
                  <p className="truncate text-xs text-zinc-500" title={analysis.normalizedUrl}>
                    {analysis.normalizedUrl}
                  </p>
                </div>
              </div>

              <div className="md:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                  <div
                    role="tablist"
                    aria-label="Filter download formats"
                    className="flex flex-wrap gap-1.5"
                  >
                    {FORMAT_TABS.map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActiveTab(tab.id)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            isActive
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'bg-zinc-900 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs text-zinc-400">
                    {filteredFormats.length} option{filteredFormats.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {filteredFormats.map((option) => {
                    const job = jobsByFormat[option.id];
                    const isWorking =
                      job && ['starting', 'downloading', 'processing'].includes(job.status);

                    return (
                      <div
                        key={option.id}
                        className="rounded-xl border border-zinc-800/90 bg-black/60 p-3.5 transition hover:border-emerald-500/40"
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
                              {option.type === 'image' ? (
                                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                              ) : option.type === 'audio' ? (
                                <Music className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Film className="h-4 w-4" aria-hidden="true" />
                              )}
                            </span>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-white">
                                  {option.quality}
                                </span>
                                <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300">
                                  {option.format}
                                </span>
                                {option.recommended && (
                                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                                    Recommended
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-zinc-400">
                                {option.resolution} · {option.size}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {job?.status === 'ready' && job.downloadUrl ? (
                              <a
                                href={job.downloadUrl}
                                download={job.filename}
                                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-zinc-950 sm:flex-initial"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Save Again{job.sizeFormatted ? ` (${job.sizeFormatted})` : ''}
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(isWorking)}
                                onClick={() => handleStartDownload(option)}
                                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-70 sm:flex-initial"
                              >
                                {isWorking ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    {Math.round(job.progress || 0)}%
                                  </>
                                ) : (
                                  <>
                                    <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                                    Download
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {isWorking && (
                          <div className="mt-3">
                            <div className="flex items-center justify-between text-[11px] text-zinc-400">
                              <span>{job.phase}</span>
                              <span>
                                {Math.round(job.progress || 0)}%
                                {job.speed ? ` · ${job.speed}` : ''}
                                {job.eta ? ` · ETA ${job.eta}` : ''}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-all duration-300"
                                style={{ width: `${Math.max(4, Math.min(100, job.progress || 0))}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {job?.status === 'error' && (
                          <p role="alert" className="mt-2.5 text-xs text-rose-400">
                            {job.error || 'Download failed. Try another format.'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Quick Stats Strip */}
        <dl className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {HERO_STATS.map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 text-center"
            >
              <dt className="text-xs font-medium text-zinc-400">{stat.label}</dt>
              <dd className="mt-1 font-display text-xl font-bold text-emerald-400 sm:text-2xl">
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
