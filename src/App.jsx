import { useState } from 'react';
import DownloaderHero from './components/DownloaderHero';
import Faq from './components/Faq';
import Features from './components/Features';
import Footer from './components/Footer';
import HowItWorks from './components/HowItWorks';
import Navbar from './components/Navbar';
import SupportedPlatforms from './components/SupportedPlatforms';
import { analyzeVideoUrl } from './utils/videoParser';

export default function App() {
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
      setError(err.message || 'Failed to reach extraction backend.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleClear = () => {
    setUrlInput('');
    setAnalysis(null);
    setError('');
  };

  const handleSelectPlatformSample = (sampleUrl) => {
    setUrlInput(sampleUrl);
    handleAnalyze(sampleUrl);
    const downloaderEl = document.getElementById('downloader');
    if (downloaderEl) {
      downloaderEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#050706] text-zinc-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-zinc-950"
      >
        Skip to main content
      </a>
      <Navbar />
      <main id="main-content">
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
        <SupportedPlatforms onSelectSample={handleSelectPlatformSample} />
        <HowItWorks />
        <Features />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
