import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
} from 'lucide-react';
import { SAMPLE_LINKS } from '../../data/siteData';
import { sanitizeDownloadName } from '../../api/downloadClient';
import { formatFamily, formatFamilyLabel } from '../workflow';

const CONTROL =
  'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed disabled:opacity-40';

function IconForFormat({ family, className = 'h-4 w-4' }) {
  if (family === 'audio') return <Music className={className} aria-hidden="true" />;
  if (family === 'image') return <ImageIcon className={className} aria-hidden="true" />;
  return <Film className={className} aria-hidden="true" />;
}

function PhaseChip({ phase, label }) {
  const tone =
    phase === 'FAILED'
      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
      : phase === 'COMPLETED'
        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${tone}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

export function DialogueCard({ speaker, text, className = '', compact = false }) {
  return (
    <div
      aria-live="polite"
      className={`rounded-xl border border-emerald-500/25 bg-[#050b08]/90 p-3 shadow-xl shadow-black/50 backdrop-blur ${
        compact ? '' : 'sm:p-4'
      } ${className}`}
    >
      <div className="flex items-center gap-2">
        <span
          className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-zinc-950"
          style={{ backgroundColor: speaker?.accent || '#34d399' }}
          aria-hidden="true"
        >
          {(speaker?.name || 'VDH').slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-white">{speaker?.name}</p>
          <p className="truncate text-[10px] uppercase tracking-wide text-emerald-300/80">
            {speaker?.role}
          </p>
        </div>
        <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-emerald-300/70">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
          live
        </span>
      </div>
      <p className={`mt-2 text-zinc-200 ${compact ? 'text-xs' : 'text-sm'} leading-relaxed`}>
        {text}
      </p>
    </div>
  );
}

function UrlForm({ workflow }) {
  const {
    url,
    setUrl,
    authorized,
    setAuthorized,
    analyzing,
    submitRequest,
    notice,
    error,
  } = workflow;
  const [pasteHint, setPasteHint] = useState('');

  const handlePaste = async () => {
    setPasteHint('');
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text?.trim()) setUrl(text.trim());
      else setPasteHint('Clipboard is empty — paste with Ctrl+V / Cmd+V.');
    } catch {
      setPasteHint('Clipboard blocked — use Ctrl+V / Cmd+V in the field.');
    }
  };

  return (
    <div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitRequest();
        }}
        noValidate
        className="space-y-2.5"
      >
        <label htmlFor="office-video-url" className="block text-xs font-semibold text-zinc-300">
          Video or audio link
        </label>
        <div className="flex items-center rounded-xl border border-zinc-800 bg-black/70 transition focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-500/20">
          <input
            id="office-video-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            autoComplete="off"
            spellCheck={false}
            className="min-h-[48px] w-full bg-transparent px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handlePaste}
            className="mr-1.5 inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            Paste
          </button>
        </div>

        <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-zinc-400">
          <input
            type="checkbox"
            checked={authorized}
            onChange={(event) => setAuthorized(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
          />
          <span className="inline-flex items-start gap-1">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            I own this media or have permission to download it.
          </span>
        </label>

        <button
          type="submit"
          disabled={analyzing}
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-green-500 px-4 py-2.5 text-sm font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-green-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {analyzing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Checking the link…
            </>
          ) : (
            <>
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              Send link to reception
            </>
          )}
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
          Try
        </span>
        {SAMPLE_LINKS.map((sample) => (
          <button
            key={sample.url}
            type="button"
            onClick={() => setUrl(sample.url)}
            className="rounded-full border border-zinc-800 bg-zinc-900/70 px-2 py-0.5 text-[10px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            {sample.label}
          </button>
        ))}
      </div>

      {pasteHint && <p className="mt-2 text-[11px] text-emerald-300">{pasteHint}</p>}
      {notice && !error && <p className="mt-2 text-[11px] text-emerald-300">{notice}</p>}
    </div>
  );
}

function FormatPicker({ workflow }) {
  const {
    analysis,
    selectedId,
    setSelectedId,
    selectedFormat,
    confirmRequest,
    canConfirm,
    resetRequest,
  } = workflow;
  const formats = analysis?.formats || [];
  const families = useMemo(() => {
    const seen = [];
    for (const item of formats) {
      const family = formatFamily(item);
      if (!seen.includes(family)) seen.push(family);
    }
    return seen;
  }, [formats]);

  const [family, setFamily] = useState('video');
  useEffect(() => {
    if (!formats.length) return;
    const current = formats.find((item) => item.id === selectedId);
    setFamily(current ? formatFamily(current) : formatFamily(formats[0]));
    // Only re-sync when a new analysis arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);

  const visible = formats.filter((item) => formatFamily(item) === family);
  const active = visible.find((item) => item.id === selectedId) || visible[0] || null;

  const chooseFamily = (next) => {
    setFamily(next);
    const first = formats.find((item) => formatFamily(item) === next);
    if (first) setSelectedId(first.id);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-emerald-500/20 bg-black/40 p-3">
        <div className="flex items-start gap-2.5">
          {analysis?.thumbnailUrl ? (
            <img
              src={analysis.thumbnailUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-14 w-24 shrink-0 rounded-md border border-zinc-800 object-cover"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          ) : (
            <span className="flex h-14 w-24 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900">
              <Film className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="line-clamp-2 text-xs font-semibold text-white">{analysis?.title}</p>
            <p className="mt-1 truncate text-[10px] text-zinc-400">
              {analysis?.platformName} · {analysis?.duration}
            </p>
            <p className="truncate text-[10px] text-zinc-500">{analysis?.uploader}</p>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-semibold text-zinc-300">Format</p>
        <div className="grid grid-cols-2 gap-1.5">
          {families.map((item) => {
            const activeFamily = item === family;
            return (
              <button
                key={item}
                type="button"
                aria-pressed={activeFamily}
                onClick={() => chooseFamily(item)}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition ${
                  activeFamily
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-emerald-500/40'
                }`}
              >
                <IconForFormat family={item} className="h-3.5 w-3.5" />
                {item === 'audio' ? 'Audio / MP3' : item === 'image' ? 'Image' : 'Video / MP4'}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="office-quality" className="mb-1.5 block text-xs font-semibold text-zinc-300">
          Quality
        </label>
        <select
          id="office-quality"
          value={active?.id || ''}
          onChange={(event) => setSelectedId(event.target.value)}
          className="min-h-[44px] w-full rounded-lg border border-zinc-800 bg-black/70 px-3 text-xs text-white focus:border-emerald-400 focus:outline-none"
        >
          {visible.map((item) => (
            <option key={item.id} value={item.id}>
              {item.quality} · {formatFamilyLabel(item)} · {item.size}
            </option>
          ))}
        </select>
        {active && (
          <p className="mt-1.5 text-[10px] text-zinc-500">
            {active.resolution} · {active.format} · {active.size}
            {active.recommended ? ' · recommended' : ''}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={confirmRequest}
        disabled={!canConfirm}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        Confirm download request
      </button>
      <button
        type="button"
        onClick={resetRequest}
        className="w-full text-center text-[11px] font-medium text-zinc-400 underline-offset-2 hover:text-emerald-300 hover:underline"
      >
        Choose another link
      </button>
    </div>
  );
}

function ProgressPanel({ workflow }) {
  const { phase, job, jobId, jobProgress, selectedFormat } = workflow;
  const determined = Number.isFinite(jobProgress);
  const preparing = !jobId;
  const copy = preparing
    ? job?.phase || 'Coordinating with the team…'
    : job?.phase || 'Waiting for the download engine…';

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-zinc-800 bg-black/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-white">
            {job?.status === 'processing' || phase === 'PROCESSING'
              ? 'Processing with FFmpeg'
              : job?.status === 'ready'
                ? 'File ready at reception'
                : 'Transferring your media'}
          </p>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300/80">
            {determined ? `${Math.round(jobProgress)}%` : 'live'}
          </span>
        </div>

        {determined ? (
          <div
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(jobProgress)}
            aria-label="Download progress from server"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-[width] duration-500"
              style={{ width: `${Math.max(3, Math.min(100, jobProgress))}%` }}
            />
          </div>
        ) : (
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full w-1/3 animate-[office-indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-emerald-500 to-lime-400" />
          </div>
        )}

        <p className="mt-2 text-[11px] text-zinc-400">{copy}</p>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-zinc-500">
          {job?.speed && <span>{job.speed}</span>}
          {job?.eta && <span>ETA {job.eta}</span>}
          {selectedFormat && <span>{selectedFormat.quality}</span>}
        </div>
        <p className="mt-2 text-[10px] text-zinc-600">
          {determined
            ? 'Live values reported by the download server.'
            : 'The server did not report a percentage, so this stays indeterminate.'}
        </p>
      </div>

      <ol className="space-y-1.5 text-[11px]">
        {[
          ['MANAGER_REVIEW', 'Manager review'],
          ['WORKER_ASSIGNED', 'Worker assigned'],
          ['WORKER_WALKING', 'Walk to workstation'],
          ['DOWNLOADING', 'Download'],
          ['PROCESSING', 'FFmpeg processing'],
          ['DELIVERY', 'Delivery to reception'],
        ].map(([key, label]) => {
          const order = [
            'MANAGER_REVIEW',
            'WORKER_ASSIGNED',
            'WORKER_WALKING',
            'DOWNLOADING',
            'PROCESSING',
            'DELIVERY',
          ];
          const currentIndex = Math.max(0, order.indexOf(phase));
          const index = order.indexOf(key);
          const postDelivery = ['CUSTOMER_THANKS', 'MANAGER_FAREWELL', 'COMPLETED'].includes(phase);
          const done = index < currentIndex || postDelivery;
          const active = key === phase || (postDelivery && key === 'DELIVERY');
          return (
            <li key={key} className="flex items-center gap-2">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full border text-[8px] ${
                  done
                    ? 'border-emerald-400 bg-emerald-500 text-zinc-950'
                    : active
                      ? 'border-emerald-400 text-emerald-300'
                      : 'border-zinc-700 text-zinc-600'
                }`}
                aria-hidden="true"
              >
                {done ? '✓' : active ? '•' : ''}
              </span>
              <span className={done || active ? 'text-zinc-200' : 'text-zinc-500'}>{label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ResultPanel({ workflow }) {
  const { job, fileUrl, resetRequest } = workflow;
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden="true" />
          <p className="text-sm font-bold text-white">Your download is ready</p>
        </div>
        <p className="mt-1 break-words text-xs text-zinc-200">{job?.filename}</p>
        <p className="text-[10px] text-emerald-300/80">
          {job?.sizeFormatted || 'Size unavailable'} · real file on the server
        </p>
        {fileUrl ? (
          <a
            href={fileUrl}
            download={sanitizeDownloadName(job?.filename)}
            className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400"
          >
            <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
            Download file
          </a>
        ) : (
          <p className="mt-2 text-[11px] text-rose-300">
            The server file link is unavailable. Please submit the link again.
          </p>
        )}
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-[#10251e] via-[#0b1714] to-[#101827] p-4 text-center shadow-xl">
        <div className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-emerald-400/10 blur-2xl" />
        <p className="relative text-lg font-black tracking-wide text-white">
          Thank You!
        </p>
        <p className="relative mt-1 text-xs text-emerald-200">
          Enjoyed our service? Share your feedback
        </p>
        <div className="relative mx-auto mt-4 w-full max-w-[210px] rounded-xl bg-white p-2 shadow-lg">
          <img
            src="/feedback-qr.png"
            alt="WhatsApp feedback QR code"
            className="block h-auto w-full rounded-lg"
          />
        </div>
        <p className="relative mt-3 text-sm font-extrabold text-white">
          Send Feedback
        </p>
        <p className="relative mt-1 text-2xl font-black text-emerald-300">
          ₹1
        </p>
        <p className="relative mt-1 text-[10px] text-zinc-400">
          Scan the QR code to send feedback on WhatsApp
        </p>
      </div>
      <p className="text-[11px] leading-relaxed text-zinc-400">
        Thank you for waiting. The receptionist has released your file — the button above
        streams it directly from the download engine.
      </p>
      <button
        type="button"
        onClick={resetRequest}
        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        Start another request
      </button>
    </div>
  );
}

function ErrorPanel({ workflow }) {
  const { error, retryRequest, resetRequest, analysis } = workflow;
  return (
    <div className="space-y-3">
      <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
          <div>
            <p className="text-xs font-bold text-rose-200">Request could not be completed</p>
            <p className="mt-1 text-[11px] leading-relaxed text-rose-100/90">
              {error || 'The server did not complete this download.'}
            </p>
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        {analysis && (
          <button
            type="button"
            onClick={retryRequest}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry this request
          </button>
        )}
        <button
          type="button"
          onClick={resetRequest}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
        >
          Start a new request
        </button>
      </div>
    </div>
  );
}

function Employees({ phase }) {
  const rows = [
    ['receptionist', 'Assistant', 'Assistant', '#34d399'],
    ['manager', 'Manager Sir', 'Manager Sir', '#d6b66f'],
    ['worker', 'Video Processor', 'Video Processor', '#22d3ee'],
    ['processor', 'Delivery Boy', 'Delivery Boy', '#fbbf24'],
    ['customer', 'Customer', 'Customer', '#c084fc'],
  ];

  const status = {
    receptionist: {
      WELCOME: 'Greeting you',
      AWAITING_URL: 'Waiting for your link',
      URL_SUBMITTED: 'Checking your link',
      MANAGER_REVIEW: 'Informing Sir',
      WORKER_ASSIGNED: 'Coordinating handoff',
      DELIVERY: 'Receiving delivery',
      CUSTOMER_THANKS: 'Welcoming customer',
      MANAGER_FAREWELL: 'Farewell',
      COMPLETED: 'Delivery confirmed',
      FAILED: 'Handling recovery',
    },
    manager: {
      MANAGER_REVIEW: 'Reviewing request',
      WORKER_ASSIGNED: 'Assignment sent',
      MANAGER_FAREWELL: 'Saying farewell',
    },
    worker: {
      WORKER_ASSIGNED: 'Request received',
      WORKER_WALKING: 'Walking to station',
      DOWNLOADING: 'Downloading media',
      PROCESSING: 'Running FFmpeg',
    },
    processor: {
      DELIVERY: 'Delivering file',
      CUSTOMER_THANKS: 'Delivery complete',
      MANAGER_FAREWELL: 'Handoff complete',
      COMPLETED: 'Queue clear',
    },
    customer: {
      DELIVERY: 'Receiving video',
      CUSTOMER_THANKS: 'Saying thank you',
      MANAGER_FAREWELL: 'Listening',
      COMPLETED: 'Request complete',
    },
  };

  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-zinc-300">Office status</p>
      <ul className="space-y-1">
        {rows.map(([id, name, role, accent]) => {
          const text = status[id]?.[phase] ||
            (id === 'receptionist' ? 'At the front desk' : 'Standing by');

          const active =
            (id === 'worker' && ['WORKER_ASSIGNED', 'WORKER_WALKING', 'DOWNLOADING', 'PROCESSING'].includes(phase)) ||
            (id === 'manager' && ['MANAGER_REVIEW', 'MANAGER_FAREWELL'].includes(phase)) ||
            (id === 'receptionist' && ['WELCOME', 'AWAITING_URL', 'URL_SUBMITTED', 'DELIVERY', 'COMPLETED', 'FAILED'].includes(phase)) ||
            (id === 'processor' && phase === 'DELIVERY') ||
            (id === 'customer' && phase === 'CUSTOMER_THANKS');

          return (
            <li
              key={id}
              className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                active ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-zinc-800/70 bg-black/30'
              }`}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: accent }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-300">
                <span className="font-semibold text-white">{name}</span> · {role}
              </span>
              <span className="shrink-0 text-[10px] text-zinc-400">{text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TourControls({ workflow, onUse2D }) {
  const {
    phase,
    canSkipIntro,
    skipIntro,
    replayTour,
    reducedMotion,
    toggleReducedMotion,
    manualCamera,
    toggleManualCamera,
    jobWorking,
  } = workflow;

  return (
    <div className="space-y-2 border-t border-zinc-800 pt-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        Camera &amp; access
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={toggleManualCamera}
          aria-pressed={manualCamera}
          className={`${CONTROL} ${
            manualCamera
              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
              : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-emerald-500/40'
          }`}
        >
          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          {manualCamera ? 'Cinematic camera' : 'Look around'}
        </button>
        <button
          type="button"
          onClick={toggleReducedMotion}
          aria-pressed={reducedMotion}
          className={`${CONTROL} ${
            reducedMotion
              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
              : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-emerald-500/40'
          }`}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Reduce motion
        </button>
        {canSkipIntro && (
          <button
            type="button"
            onClick={skipIntro}
            className={`${CONTROL} border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-emerald-500/40`}
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            Skip intro
          </button>
        )}
        <button
          type="button"
          onClick={replayTour}
          disabled={jobWorking || phase === 'WELCOME' || phase === 'IDLE'}
          className={`${CONTROL} border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-emerald-500/40 ${
            canSkipIntro ? '' : 'col-span-2'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Replay tour
        </button>
      </div>
      <button
        type="button"
        onClick={onUse2D}
        disabled={jobWorking}
        className="w-full text-center text-[10px] font-medium text-zinc-500 underline-offset-2 hover:text-emerald-300 hover:underline disabled:opacity-40"
      >
        Switch to lightweight 2D downloader
      </button>
    </div>
  );
}

export default function OfficeHud({ workflow, onUse2D }) {
  const {
    phase,
    phaseLabel,
    analyzing,
    analysis,
    error,
    job,
    jobId,
    canConfirm,
  } = workflow;

  const showForm = ['IDLE', 'WELCOME', 'AWAITING_URL'].includes(phase);
  const showPicker = phase === 'URL_SUBMITTED' && analysis && !analyzing;
  const showProgress =
    !['COMPLETED', 'FAILED'].includes(phase) &&
    (Boolean(jobId) ||
      ['MANAGER_REVIEW', 'WORKER_ASSIGNED', 'WORKER_WALKING', 'DOWNLOADING', 'PROCESSING', 'DELIVERY', 'CUSTOMER_THANKS', 'MANAGER_FAREWELL'].includes(phase));

  return (
    <aside id="downloader" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-emerald-500/20 bg-[#070b09] shadow-2xl shadow-black/40 lg:h-[72vh]">
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-400/80">
            Front desk terminal
          </p>
          <h2 className="font-display text-sm font-bold text-white">Download request</h2>
        </div>
        <PhaseChip phase={phase} label={phaseLabel} />
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="sm:hidden">
          <DialogueCard
            compact
            speaker={workflow.speaker}
            text={workflow.dialogue?.text}
          />
        </div>

        {error && phase !== 'FAILED' && (
          <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5">
            <p className="text-[11px] leading-relaxed text-rose-200">{error}</p>
          </div>
        )}

        {showForm && <UrlForm workflow={workflow} />}

        {analyzing && (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-300" aria-hidden="true" />
              <p className="text-xs font-semibold text-white">Receptionist is checking your link</p>
            </div>
            <p className="mt-1 text-[11px] text-zinc-400">
              Live metadata and format discovery are running on the server.
            </p>
          </div>
        )}

        {showPicker && <FormatPicker workflow={workflow} />}

        {showProgress && <ProgressPanel workflow={workflow} />}

        {phase === 'COMPLETED' && <ResultPanel workflow={workflow} />}

        {phase === 'FAILED' && <ErrorPanel workflow={workflow} />}

        {canConfirm && !showPicker && (
          <p className="text-[11px] text-zinc-500">
            A link is already loaded. Choose its format to send the request.
          </p>
        )}

        <Employees phase={phase} />

        {job?.status === 'ready' && phase !== 'COMPLETED' && (
          <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2 text-[10px] text-emerald-200">
            Server file ready — the worker is delivering it to reception now.
          </p>
        )}

        <TourControls workflow={workflow} onUse2D={onUse2D} />
      </div>
    </aside>
  );
}
