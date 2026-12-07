import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeUrl, createJob, getJob } from '../api/downloadClient';
import { analyzeVideoUrl } from '../utils/videoParser';
import { prefersReducedMotion } from './webgl';
import {
  DIALOGUE,
  PHASE_LABELS,
  SPEAKERS,
  TIMINGS,
  honestProgress,
  jobIsWorking,
  pickDefaultFormat,
} from './workflow';

/**
 * Single source of truth for the office experience.
 *
 * The state machine drives the camera and dialogue, but DOWNLOADING /
 * PROCESSING / COMPLETED are only reached from real backend responses.
 */
export function useOfficeWorkflow() {
  const [phase, setPhase] = useState('IDLE');
  const [phaseStartedAt, setPhaseStartedAt] = useState(() => Date.now());
  const [replayNonce, setReplayNonce] = useState(0);
  const [url, setUrl] = useState('');
  const [authorized, setAuthorized] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [job, setJob] = useState(null);
  const [jobId, setJobId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reducedMotion, setReducedMotion] = useState(() => prefersReducedMotion());
  const [manualCamera, setManualCamera] = useState(false);

  const phaseRef = useRef('IDLE');
  const analyzingRef = useRef(false);
  const jobStartRef = useRef(false);
  const analysisRef = useRef(null);
  const selectedIdRef = useRef('');
  const abortRef = useRef(null);
  const downloadStartedAtRef = useRef(0);
  const processingStartedAtRef = useRef(0);
  const deliveryTimerRef = useRef(null);

  useEffect(() => {
    analysisRef.current = analysis;
  }, [analysis]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => () => {
    abortRef.current?.abort();
    clearTimeout(deliveryTimerRef.current);
  }, []);

  const go = useCallback((next) => {
    if (phaseRef.current === next) return;
    phaseRef.current = next;
    setPhase(next);
    setPhaseStartedAt(Date.now());
  }, []);

  const selectedFormat = useMemo(() => {
    if (!analysis) return null;
    return analysis.formats.find((item) => item.id === selectedId) || null;
  }, [analysis, selectedId]);

  const resetAsyncState = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    clearTimeout(deliveryTimerRef.current);
    deliveryTimerRef.current = null;
    jobStartRef.current = false;
    downloadStartedAtRef.current = 0;
    processingStartedAtRef.current = 0;
    setJobId(null);
    setJob(null);
    setError('');
    setNotice('');
  }, []);

  /* ------------------------- auto phase advances ------------------------- */

  useEffect(() => {
    if (phase === 'IDLE') {
      const timer = setTimeout(() => go('WELCOME'), TIMINGS.IDLE);
      return () => clearTimeout(timer);
    }
    if (phase === 'WELCOME') {
      const timer = setTimeout(() => go('AWAITING_URL'), TIMINGS.WELCOME);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [phase, go]);

  useEffect(() => {
    if (phase === 'MANAGER_REVIEW') {
      const timer = setTimeout(() => go('WORKER_ASSIGNED'), TIMINGS.MANAGER_REVIEW);
      return () => clearTimeout(timer);
    }
    if (phase === 'WORKER_ASSIGNED') {
      const timer = setTimeout(() => go('WORKER_WALKING'), TIMINGS.WORKER_ASSIGNED);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [phase, go]);

  useEffect(() => {
    let timer;
    if (phase === 'DELIVERY') {
      timer = setTimeout(() => go('CUSTOMER_THANKS'),
        reducedMotion ? 0 : TIMINGS.RETURN);
    } else if (phase === 'CUSTOMER_THANKS') {
      timer = setTimeout(() => go('MANAGER_FAREWELL'),
        reducedMotion ? 0 : TIMINGS.CUSTOMER_THANKS);
    } else if (phase === 'MANAGER_FAREWELL') {
      timer = setTimeout(() => go('COMPLETED'),
        reducedMotion ? 0 : TIMINGS.MANAGER_FAREWELL);
    }
    return () => clearTimeout(timer);
  }, [phase, reducedMotion, go]);

  /* ---------------------------- analysis ------------------------------- */

  const submitRequest = useCallback(async (overrideUrl) => {
    if (analyzingRef.current) return;
    if (jobId && jobIsWorking(job)) return;

    if (!authorized) {
      setError('Please confirm you own or have permission to download this media.');
      return;
    }

    const candidate = String(overrideUrl ?? url ?? '').trim();
    const check = analyzeVideoUrl(candidate);
    if (check.error) {
      setError(check.error);
      if (phaseRef.current !== 'AWAITING_URL') go('AWAITING_URL');
      return;
    }

    resetAsyncState();
    const controller = new AbortController();
    abortRef.current = controller;
    analyzingRef.current = true;
    setAnalyzing(true);
    setError('');
    setNotice('');
    setAnalysis(null);
    setSelectedId('');
    go('URL_SUBMITTED');

    try {
      const payload = await analyzeUrl(check.result.normalizedUrl, {
        authorized: true,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setAnalysis(payload.result);
      const preferred = pickDefaultFormat(payload.result.formats);
      setSelectedId(preferred?.id || '');
      setNotice(
        payload.result.formats.length > 1
          ? `${payload.result.formats.length} real formats found — choose one below.`
          : 'One real format found and selected.'
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError(err.message || 'Could not inspect this link.');
      go('AWAITING_URL');
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  }, [authorized, url, jobId, job, go, resetAsyncState]);

  /* ---------------------------- job start ------------------------------ */

  const startRealJob = useCallback(async () => {
    if (jobStartRef.current) return;
    const currentAnalysis = analysisRef.current;
    if (!currentAnalysis) return;
    const option =
      currentAnalysis.formats.find((item) => item.id === selectedIdRef.current) ||
      pickDefaultFormat(currentAnalysis.formats);
    if (!option) {
      setError('No downloadable format was selected.');
      go('FAILED');
      return;
    }

    jobStartRef.current = true;
    setError('');
    setJob({
      status: 'starting',
      progress: 0,
      phase: 'Sending the request to the download engine...',
    });

    try {
      const { jobId: newJobId } = await createJob({
        url: currentAnalysis.normalizedUrl,
        formatSelector: option.formatSelector,
        ext: option.ext,
        audioOnly: Boolean(option.audioOnly),
        title: currentAnalysis.title,
        analysisId: currentAnalysis.analysisId,
        authorized: true,
      });
      downloadStartedAtRef.current = Date.now();
      setJobId(newJobId);
      go('DOWNLOADING');
    } catch (err) {
      setError(err.message || 'The download engine rejected this request.');
      go('FAILED');
    }
  }, [go]);

  useEffect(() => {
    if (phase !== 'WORKER_WALKING') return undefined;
    const timer = setTimeout(startRealJob, reducedMotion ? 0 : TIMINGS.WALK);
    return () => clearTimeout(timer);
  }, [phase, reducedMotion, startRealJob]);

  /* ----------------------------- polling ------------------------------- */

  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    let pollTimer = null;

    const scheduleDelivery = (data) => {
      const now = Date.now();
      let wait = 0;
      if (downloadStartedAtRef.current) {
        wait = Math.max(wait, TIMINGS.MIN_DOWNLOAD_DWELL - (now - downloadStartedAtRef.current));
      }
      if (processingStartedAtRef.current) {
        wait = Math.max(
          wait,
          TIMINGS.MIN_PROCESSING_DWELL - (now - processingStartedAtRef.current)
        );
      }
      clearTimeout(deliveryTimerRef.current);
      deliveryTimerRef.current = setTimeout(() => {
        if (!cancelled) go('DELIVERY');
      }, Math.max(0, wait));
      setNotice(
        data.sizeFormatted
          ? `File ready on the server (${data.sizeFormatted}).`
          : 'File ready on the server.'
      );
    };

    const tick = async () => {
      try {
        const data = await getJob(jobId);
        if (cancelled) return;
        setJob(data);

        if (data.status === 'ready') {
          scheduleDelivery(data);
          return;
        }
        if (data.status === 'error') {
          setError(data.error || 'The download failed on the server.');
          go('FAILED');
          return;
        }
        if (data.status === 'processing') {
          if (!processingStartedAtRef.current) processingStartedAtRef.current = Date.now();
          go('PROCESSING');
        } else if (data.status === 'downloading' || data.status === 'starting') {
          go('DOWNLOADING');
        }
        pollTimer = setTimeout(tick, TIMINGS.POLL);
      } catch (err) {
        if (cancelled) return;
        if (err?.status === 404) {
          setError('This download job expired on the server. Please submit the link again.');
        } else {
          setError(err.message || 'Lost contact with the download engine.');
        }
        go('FAILED');
      }
    };

    tick();
    return () => {
      cancelled = true;
      clearTimeout(pollTimer);
      clearTimeout(deliveryTimerRef.current);
    };
  }, [jobId, go]);

  /* ---------------------------- user actions --------------------------- */

  const confirmRequest = useCallback(() => {
    if (!analysis || !selectedFormat) {
      setError('Choose a format before sending the request to the manager.');
      return;
    }
    if (!authorized) {
      setError('Please confirm you own or have permission to download this media.');
      return;
    }
    setError('');
    go('MANAGER_REVIEW');
  }, [analysis, selectedFormat, authorized, go]);

  const skipIntro = useCallback(() => {
    if (phaseRef.current === 'IDLE' || phaseRef.current === 'WELCOME') {
      go('AWAITING_URL');
      setNotice('Intro skipped — the front desk is ready.');
    }
  }, [go]);

  const resetRequest = useCallback(() => {
    resetAsyncState();
    setAnalysis(null);
    setSelectedId('');
    setUrl('');
    setNotice('');
    setManualCamera(false);
    go('AWAITING_URL');
  }, [go, resetAsyncState]);

  const retryRequest = useCallback(() => {
    if (!analysisRef.current) {
      setError('');
      go('AWAITING_URL');
      return;
    }
    resetAsyncState();
    go('MANAGER_REVIEW');
  }, [go, resetAsyncState]);

  const replayTour = useCallback(() => {
    if (jobId && jobIsWorking(job)) return false;
    resetAsyncState();
    setAnalysis(null);
    setSelectedId('');
    setUrl('');
    setReplayNonce((value) => value + 1);
    go('WELCOME');
    return true;
  }, [jobId, job, go, resetAsyncState]);

  const toggleReducedMotion = useCallback(() => setReducedMotion((value) => !value), []);
  const toggleManualCamera = useCallback(() => setManualCamera((value) => !value), []);

  /* ------------------------------ derived ------------------------------ */

  const dialogue = useMemo(() => {
    const base = DIALOGUE[phase] || DIALOGUE.IDLE;
    if (phase === 'URL_SUBMITTED' && analysis && !analyzing) {
      return {
        speaker: 'receptionist',
        text: 'Great — choose a format and quality, then send the request to our manager.',
      };
    }
    if (phase === 'URL_SUBMITTED' && analyzing) {
      return {
        speaker: 'receptionist',
        text: 'Checking the link and reading the real available formats...',
      };
    }
    return base;
  }, [phase, analysis, analyzing]);

  const speaker = SPEAKERS[dialogue.speaker] || SPEAKERS.receptionist;
  const progress = honestProgress(job);
  const working = jobIsWorking(job);
  const fileUrl =
    jobId && job?.status === 'ready' ? `/api/jobs/${encodeURIComponent(jobId)}/file` : null;

  return {
    phase,
    phaseLabel: PHASE_LABELS[phase] || phase,
    phaseStartedAt,
    replayNonce,
    url,
    setUrl,
    authorized,
    setAuthorized,
    analyzing,
    analysis,
    selectedId,
    setSelectedId,
    selectedFormat,
    job,
    jobId,
    jobProgress: progress,
    jobWorking: working,
    fileUrl,
    error,
    notice,
    reducedMotion,
    manualCamera,
    dialogue,
    speaker,
    canConfirm:
      Boolean(analysis) &&
      Boolean(selectedFormat) &&
      !analyzing &&
      ['URL_SUBMITTED', 'AWAITING_URL'].includes(phase),
    canSkipIntro: phase === 'IDLE' || phase === 'WELCOME',
    submitRequest,
    confirmRequest,
    skipIntro,
    resetRequest,
    retryRequest,
    replayTour,
    toggleReducedMotion,
    toggleManualCamera,
    setError,
  };
}
