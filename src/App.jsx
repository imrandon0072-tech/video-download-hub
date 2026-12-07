import { Component, Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import Faq from './components/Faq';
import Features from './components/Features';
import Footer from './components/Footer';
import HowItWorks from './components/HowItWorks';
import Navbar from './components/Navbar';
import SupportedPlatforms from './components/SupportedPlatforms';
import Fallback2D from './office/ui/Fallback2D';

const OfficeExperience = lazy(() => import('./office/OfficeExperience'));

class OfficeBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Fallback2D reason="The 3D office bundle could not load. The full downloader is available in 2D mode." />
      );
    }
    return this.props.children;
  }
}

function OfficeLoading() {
  return (
    <section
      id="office"
      className="flex min-h-[62vh] flex-col items-center justify-center gap-4 border-b border-emerald-500/15 bg-[#050706] px-4 text-center"
    >
      <Loader2 className="h-7 w-7 animate-spin text-emerald-400" aria-hidden="true" />
      <div>
        <p className="font-display text-lg font-bold text-white">Preparing the office…</p>
        <p className="mt-1 text-xs text-zinc-400">
          Loading the 3D workflow. The live downloader appears in a moment.
        </p>
      </div>
    </section>
  );
}

export default function App() {
  const handleSelectPlatformSample = (sampleUrl) => {
    window.dispatchEvent(new CustomEvent('vdh:request-url', { detail: sampleUrl }));
    const officeEl = document.getElementById('office');
    if (officeEl) officeEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div id="top" className="min-h-screen overflow-x-hidden bg-[#050706] text-zinc-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-zinc-950"
      >
        Skip to main content
      </a>
      <Navbar />
      <main id="main-content">
        <OfficeBoundary>
          <Suspense fallback={<OfficeLoading />}>
            <OfficeExperience />
          </Suspense>
        </OfficeBoundary>
        <SupportedPlatforms onSelectSample={handleSelectPlatformSample} />
        <HowItWorks />
        <Features />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
