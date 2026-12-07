import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Vector3 } from 'three';
import { shotForPhase, workerPosition } from '../workflow';

const EXTERIOR = new Vector3(0, 4.1, 16.9);
const INITIAL_TARGET = new Vector3(0, 1.4, 5.2);

export default function CameraDirector({
  phase,
  phaseStartedAt,
  reducedMotion = false,
  mobile = false,
  manualCamera = false,
  replayNonce = 0,
}) {
  const camera = useThree((state) => state.camera);
  const desiredPosition = useRef(new Vector3());
  const desiredTarget = useRef(new Vector3());
  const currentTarget = useRef(INITIAL_TARGET.clone());

  useEffect(() => {
    camera.position.copy(EXTERIOR);
    currentTarget.current.copy(INITIAL_TARGET);
    camera.lookAt(INITIAL_TARGET);
    camera.updateProjectionMatrix();
    // Reset only when a replay is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayNonce]);

  useFrame((_, delta) => {
    if (manualCamera) return;
    const now = Date.now();
    const worker = workerPosition(phase, phaseStartedAt, now, reducedMotion);
    const shot = shotForPhase(phase, {
      now,
      phaseStartedAt,
      reducedMotion,
      mobile,
      worker,
    });

    desiredPosition.current.set(shot.position[0], shot.position[1], shot.position[2]);
    desiredTarget.current.set(shot.target[0], shot.target[1], shot.target[2]);

    const dt = Math.min(delta, 0.08);
    const factor = 1 - Math.exp(-(reducedMotion ? 14 : 3.1) * dt);

    if (reducedMotion) {
      camera.position.copy(desiredPosition.current);
      currentTarget.current.copy(desiredTarget.current);
    } else {
      camera.position.lerp(desiredPosition.current, factor);
      currentTarget.current.lerp(desiredTarget.current, factor);
    }

    camera.lookAt(currentTarget.current);

    const targetFov = shot.fov;
    if (Math.abs(camera.fov - targetFov) > 0.02) {
      camera.fov += (targetFov - camera.fov) * factor;
      camera.updateProjectionMatrix();
    }
  });

  if (manualCamera) {
    return (
      <OrbitControls
        makeDefault
        target={[0, 1.3, 5.4]}
        enablePan
        enableZoom
        enableDamping
        dampingFactor={0.08}
        minDistance={2.5}
        maxDistance={24}
        maxPolarAngle={Math.PI * 0.88}
      />
    );
  }
  return null;
}
