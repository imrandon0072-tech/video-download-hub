import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Loader2, MousePointer2, Volume2, VolumeX } from 'lucide-react';
import OfficeHud, { DialogueCard } from './ui/OfficeHud';
import Fallback2D from './ui/Fallback2D';
import { useOfficeWorkflow } from './useOfficeWorkflow';
import { detectWebGL } from './webgl';

const OfficeScene = lazy(() => import('./OfficeScene'));

class SceneBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-semibold text-white">The 3D renderer stopped.</p>
          <p className="max-w-sm text-xs text-zinc-400">
            Your downloader is still available in the lightweight interface.
          </p>
          <button
            type="button"
            onClick={this.props.onUse2D}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950"
          >
            Open 2D downloader
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function SceneLoading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#050807]">
      <Loader2 className="h-6 w-6 animate-spin text-emerald-400" aria-hidden="true" />
      <p className="text-xs font-semibold text-white">Opening the office…</p>
      <p className="text-[11px] text-zinc-500">Loading the 3D scene chunk.</p>
    </div>
  );
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const query = window.matchMedia('(max-width: 767px)');
    const handler = (event) => setMobile(event.matches);
    query.addEventListener?.('change', handler);
    return () => query.removeEventListener?.('change', handler);
  }, []);
  return mobile;
}

export default function OfficeExperience() {
  const [supported] = useState(() => detectWebGL());
  const [mode, setMode] = useState(supported ? '3d' : '2d');
  const [reason, setReason] = useState(
    supported ? '' : 'This browser or device did not provide a WebGL context.'
  );
  const [sceneKey, setSceneKey] = useState(0);
  const mobile = useIsMobile();
  const workflow = useOfficeWorkflow();
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('Voice off');

  const hindiDialogues = {
    IDLE: 'नमस्ते सर! वीडियो डाउनलोड हब में आपका स्वागत है।',
    WELCOME: 'नमस्ते सर! वीडियो डाउनलोड हब में आपका स्वागत है।',
    AWAITING_URL: 'कृपया अपना वीडियो लिंक पेस्ट करें और फॉर्मेट चुनें।',
    URL_SUBMITTED: workflow.dialogue?.text?.includes('Checking')
      ? 'आपका लिंक चेक किया जा रहा है और उपलब्ध फॉर्मेट देखे जा रहे हैं।'
      : 'आपका लिंक मिल गया है। कृपया फॉर्मेट और क्वालिटी चुनें।',
    MANAGER_REVIEW: 'कृपया इस रिक्वेस्ट को हमारे वीडियो प्रोसेसर को सौंप दें।',
    WORKER_ASSIGNED: 'मुझे आपकी रिक्वेस्ट मिल गई है। मैं अब इसे प्रोसेस करूँगा।',
    WORKER_WALKING: 'मैं अपने वर्कस्टेशन पर जा रहा हूँ।',
    DOWNLOADING: 'वीडियो डाउनलोड हो रहा है। सर्वर का लाइव स्टेटस यहाँ दिख रहा है।',
    PROCESSING: 'सर, आपका वीडियो प्रोसेस हो रहा है।',
    DELIVERY: 'सर, आपका वीडियो तैयार है। यह लीजिए।',
    CUSTOMER_THANKS: 'धन्यवाद!',
    MANAGER_FAREWELL: 'दोबारा ज़रूर आइएगा!',
    FAILED: 'सर्वर आपकी रिक्वेस्ट पूरी नहीं कर सका। कृपया एरर देखकर दोबारा कोशिश करें।',
    COMPLETED: '',
  };

  const subtitleText = hindiDialogues[workflow.phase] ?? workflow.dialogue?.text ?? '';

  const speakText = (text) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setVoiceStatus('Speech not supported in this browser');
      return false;
    }

    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'hi-IN';
    utterance.rate = 0.9;
    utterance.pitch = 1;
    utterance.volume = 1;

    const voices = synth.getVoices();
    const hindiVoice = voices.find((voice) => /^hi[-_]/i.test(voice.lang));
    if (hindiVoice) utterance.voice = hindiVoice;

    utterance.onstart = () => setVoiceStatus(hindiVoice ? `Speaking: ${hindiVoice.name}` : 'Speaking with device default voice');
    utterance.onend = () => setVoiceStatus('Voice ready');
    utterance.onerror = (event) => setVoiceStatus(`Voice error: ${event.error || 'playback failed'}`);

    synth.resume();
    synth.speak(utterance);
    return true;
  };

  useEffect(() => {
    if (!voiceEnabled || !subtitleText) return undefined;
    speakText(subtitleText);

    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [voiceEnabled, workflow.phase, subtitleText, workflow.replayNonce]);

  const toggleVoice = () => {
    if (voiceEnabled) {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      setVoiceEnabled(false);
      setVoiceStatus('Voice muted');
      return;
    }

    // Start speech directly inside the user's tap.
    const started = speakText(subtitleText || 'Namaste sir, aapka swagat hai.');
    if (started) setVoiceEnabled(true);
  };

  const workflowRef = useRef(workflow);
  workflowRef.current = workflow;
  const sectionRef = useRef(null);

  useEffect(() => {
    const handler = (event) => {
      if (mode !== '3d') return;
      const raw = event?.detail;
      if (!raw) return;
      workflowRef.current.setUrl(raw);
      workflowRef.current.submitRequest(raw);
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener('vdh:request-url', handler);
    return () => window.removeEventListener('vdh:request-url', handler);
  }, [mode]);

  const switchTo2D = (why = 'You chose the lightweight interface.') => {
    if (workflow.jobWorking) return;
    setReason(why);
    setMode('2d');
  };

  const try3D = () => {
    setReason('');
    setSceneKey((value) => value + 1);
    setMode('3d');
  };

  if (mode === '2d') {
    return (
      <Fallback2D
        reason={reason}
        onTry3D={supported ? try3D : null}
      />
    );
  }

  return (
    <section
      id="office"
      ref={sectionRef}
      className="relative overflow-hidden border-b border-emerald-500/15 bg-[#050706]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-72 w-[42rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl"
      />

      <div className="relative mx-auto max-w-[1500px] px-3 pb-10 pt-6 sm:px-5 lg:px-8">
        <div className="mb-3 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
              Live 3D workflow
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Step inside the Video Download Hub office
            </h1>
          </div>
          <p className="max-w-md text-[11px] leading-relaxed text-zinc-400 sm:text-right sm:text-xs">
            Your link is checked at reception, approved by the manager and downloaded by the
            engineer. Every status comes from the live server.
          </p>
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_390px]">
          <div className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#050807] shadow-2xl shadow-black/50">
            <div className="relative h-[46vh] min-h-[330px] sm:h-[56vh] lg:h-[72vh]">
              <SceneBoundary
                key={sceneKey}
                onError={() => switchTo2D('The 3D scene hit a rendering error.')}
                onUse2D={() => switchTo2D('The 3D scene hit a rendering error.')}
              >
                <Suspense fallback={<SceneLoading />}>
                  <OfficeScene
                    phase={workflow.phase}
                    phaseStartedAt={workflow.phaseStartedAt}
                    replayNonce={workflow.replayNonce}
                    reducedMotion={workflow.reducedMotion}
                    manualCamera={workflow.manualCamera}
                    mobile={mobile}
                    job={workflow.job}
                    onContextLost={() =>
                      switchTo2D('The WebGL context was lost on this device.')
                    }
                  />
                </Suspense>
              </SceneBoundary>

              {/* overlay chrome */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 backdrop-blur">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  3D office · {workflow.phaseLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-black/60 px-2.5 py-1 text-[10px] font-medium text-zinc-300 backdrop-blur">
                  <MousePointer2 className="h-3 w-3" aria-hidden="true" />
                  {workflow.manualCamera ? 'Manual camera' : 'Auto camera'}
                </span>
                <button
                  type="button"
                  onClick={toggleVoice}
                  aria-label={voiceEnabled ? 'Mute voice' : 'Enable Hindi voice'}
                  className="pointer-events-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-black/80 px-3 py-1.5 text-[10px] font-semibold text-emerald-200 backdrop-blur"
                >
                  {voiceEnabled
                    ? <><Volume2 className="h-3.5 w-3.5" /> Mute</>
                    : <><VolumeX className="h-3.5 w-3.5" /> Enable Voice</>}
                </button>
                <span className="pointer-events-none max-w-[120px] truncate text-[9px] text-zinc-300" aria-live="polite">{voiceStatus}</span>
              </div>

              <div className="pointer-events-none absolute inset-x-3 bottom-3 hidden max-w-md sm:block">
                <DialogueCard speaker={workflow.speaker} text={subtitleText} />
              </div>
            </div>
          </div>

          <OfficeHud
            workflow={{
              ...workflow,
              dialogue: { ...workflow.dialogue, text: subtitleText },
            }}
            onUse2D={() => switchTo2D()}
          />
        </div>

        <p className="mt-2.5 text-[10px] leading-relaxed text-zinc-500">
          Real engines: yt-dlp and FFmpeg on the Express server. Progress is shown only when the
          backend reports it; otherwise the indicator stays indeterminate. Employees are original
          procedural avatars, not stock models.
        </p>
      </div>
    </section>
  );
}
