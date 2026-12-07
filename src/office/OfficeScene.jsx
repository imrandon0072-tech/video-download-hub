import { Suspense, useEffect, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { AdaptiveDpr } from '@react-three/drei';
import { ACESFilmicToneMapping } from 'three';
import OfficeRoom from './scene/OfficeRoom';
import Characters from './scene/Characters';
import CameraDirector from './scene/CameraDirector';
import { createMonitorTexture, createProcessorTexture } from './scene/textures';
import { honestProgress } from './workflow';

function useMonitorScreens({ phase, job, jobProgress }) {
  const workerScreen = useMemo(() => createMonitorTexture(), []);
  const processorScreen = useMemo(() => createProcessorTexture(), []);

  useEffect(
    () => () => {
      workerScreen?.texture?.dispose?.();
      processorScreen?.texture?.dispose?.();
    },
    [workerScreen, processorScreen]
  );

  useEffect(() => {
    let heading = 'SYSTEM READY';
    let detail = 'Awaiting a download request';
    let percent = null;

    if (phase === 'DOWNLOADING') {
      heading = 'DOWNLOADING';
      detail = job?.phase || 'Connecting to media stream...';
      percent = jobProgress;
    } else if (phase === 'PROCESSING') {
      heading = 'FFMPEG ENCODE';
      detail = job?.phase || 'Merging / converting with FFmpeg...';
      percent = jobProgress;
    } else if (phase === 'COMPLETED') {
      heading = 'FILE READY';
      detail = job?.filename || 'Delivered to reception';
      percent = 100;
    } else if (phase === 'FAILED') {
      heading = 'REQUEST FAILED';
      detail = 'Recovery available at reception';
      percent = null;
    }
    workerScreen?.update?.({ heading, detail, percent });
  }, [phase, job, jobProgress, workerScreen]);

  useEffect(() => {
    const processing = phase === 'PROCESSING';
    processorScreen?.update?.({
      detail: processing ? 'MPEG MERGE' : 'Queue empty',
      secondary: processing
        ? job?.phase || 'ffmpeg active'
        : job?.status === 'downloading'
          ? `stream ${Math.round(honestProgress(job) ?? 0)}%`
          : 'ffmpeg standby',
    });
  }, [phase, job, processorScreen]);

  return { workerScreen, processorScreen };
}

function Lights({ mobile }) {
  return (
    <>
      <ambientLight intensity={0.34} color="#cfe4da" />
      <hemisphereLight args={['#dcefe6', '#07100c', 0.45]} />
      <directionalLight
        position={[7, 9, 8]}
        intensity={1.35}
        color="#e6fff4"
        castShadow={!mobile}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-13}
        shadow-camera-right={13}
        shadow-camera-top={13}
        shadow-camera-bottom={-13}
        shadow-camera-near={0.5}
        shadow-camera-far={30}
        shadow-bias={-0.0006}
      />
      <pointLight position={[0, 3.1, 6.6]} intensity={26} distance={10} color="#b9ffe0" />
      <pointLight position={[5.8, 3.1, -1.4]} intensity={22} distance={9} color="#d8fff0" />
      <pointLight position={[-6.6, 3.0, -5.6]} intensity={18} distance={8} color="#e2ffd9" />
      <pointLight position={[-1.5, 1.4, 3.6]} intensity={6} distance={4} color="#34d399" />
    </>
  );
}

export default function OfficeScene({
  phase,
  phaseStartedAt,
  replayNonce,
  reducedMotion,
  manualCamera,
  mobile = false,
  job,
  onContextLost,
}) {
  const { workerScreen, processorScreen } = useMonitorScreens({
    phase,
    job,
    jobProgress: honestProgress(job),
  });

  return (
    <Canvas
      shadows={!mobile}
      dpr={[1, mobile ? 1.2 : 1.6]}
      gl={{ antialias: !mobile, powerPreference: 'high-performance' }}
      camera={{
        position: [0, 4.1, 16.9],
        fov: mobile ? 55 : 46,
        near: 0.1,
        far: 90,
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.02;
        const canvas = gl.domElement;
        canvas.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          onContextLost?.();
        });
      }}
    >
      <color attach="background" args={['#050807']} />
      <fog attach="fog" args={['#050807', 18, 46]} />
      <Suspense fallback={null}>
        <Lights mobile={mobile} />
        <OfficeRoom workerScreen={workerScreen} processorScreen={processorScreen} compact={mobile} />
        <Characters
          phase={phase}
          phaseStartedAt={phaseStartedAt}
          reducedMotion={reducedMotion}
        />
        <CameraDirector
          phase={phase}
          phaseStartedAt={phaseStartedAt}
          reducedMotion={reducedMotion}
          mobile={mobile}
          manualCamera={manualCamera}
          replayNonce={replayNonce}
        />
        <AdaptiveDpr pixelated />
      </Suspense>
    </Canvas>
  );
}
