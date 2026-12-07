import { useEffect, useRef, useState } from 'react';
import { MonitorPlay, RotateCw } from 'lucide-react';
import DownloaderHero from '../../components/DownloaderHero';
import { analyzeVideoUrl } from '../../utils/videoParser';

/**
 * WebGL-free path. It wraps the original, already-proven DownloaderHero
 * component, which talks to the same Express endpoints.
 */
export default function Fallback2D({ reason = '', onTry3D = null }) {
  const [urlInput, setUrlInput] = useState('');
  const [authorized, setAuthorized] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState('');

  const handleAnalyze = async (rawUrl) => {
    if (!authorized) {
      setError('Please confirm you own or have permission to download this media.');
      setAnalysis(null);
      return;
    }

    const clientCheck = analyzeVideoUrl(rawUrl);
    if (clientCheck.error) {
      setError(clientCheck.error);
      setAnalysis(null);
      return;
    }

    setError('');
    setAnalyzing(true);
    setAnalysis(null);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: clientCheck.result.normalizedUrl,
          authorized,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.result) {
        throw new Error(payload.error || 'Could not inspect this video link.');
      }
      setAnalysis(payload.result);
    } catch (err) {
      setError(err.message || 'Failed to reach the extraction backend.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleClear = () => {
    setUrlInput('');
    setAnalysis(null);
    setError('');
  };

  const handleSample = (sampleUrl) => {
    setUrlInput(sampleUrl);
    handleAnalyze(sampleUrl);
  };

  const analyzeRef = useRef(handleAnalyze);
  analyzeRef.current = handleAnalyze;

  useEffect(() => {
    const handler = (event) => {
      const raw = event?.detail;
      if (!raw) return;
      setUrlInput(raw);
      analyzeRef.current(raw);
      document.getElementById('office')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener('vdh:request-url', handler);
    return () => window.removeEventListener('vdh:request-url', handler);
  }, []);

  return (
    <section id="office" className="border-b border-emerald-500/15 bg-[#050706]">
      <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <div>
              <p className="text-xs font-bold text-amber-100">Lightweight 2D mode</p>
              <p className="text-[11px] leading-relaxed text-amber-100/80">
                {reason ||
                  'The 3D office needs WebGL. You still have the full downloader and the same live backend.'}
              </p>
            </div>
          </div>
          {onTry3D && (
            <button
              type="button"
              onClick={onTry3D}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/20"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Try 3D again
            </button>
          )}
        </div>
      </div>

      <DownloaderHero
        urlInput={urlInput}
        onUrlChange={setUrlInput}
        authorized={authorized}
        onAuthorizedChange={setAuthorized}
        onAnalyze={handleAnalyze}
        analyzing={analyzing}
        analysis={analysis}
        error={error}
        onClear={handleClear}
      />

      <div className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleSample('https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4')}
            className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-[11px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            Test direct MP4
          </button>
          <button
            type="button"
            onClick={() => handleSample('https://vimeo.com/76979871')}
            className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-[11px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            Test Vimeo
          </button>
        </div>
      </div>
    </section>
  );
}
