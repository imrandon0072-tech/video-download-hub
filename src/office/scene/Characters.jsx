import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { createNameplateTexture } from './textures';
import { SPEAKERS, TIMINGS, easeInOutCubic, quadraticPathPoint, workerHeading, workerPosition } from '../workflow';

const SKIN = {
  warm: '#c9976d',
  deep: '#9a6a48',
  light: '#d8ab82',
  tan: '#b57f55',
};

const ROLE_STYLE = {
  receptionist: {
    suit: '#17362b',
    shirt: '#d8efe3',
    accent: '#34d399',
    skin: SKIN.warm,
    hair: '#17120f',
    hairStyle: 'long',
  },
  manager: {
    suit: '#20262b',
    shirt: '#cfd9d5',
    accent: '#a3e635',
    skin: SKIN.tan,
    hair: '#241b15',
    hairStyle: 'short',
    glasses: true,
  },
  worker: {
    suit: '#15333d',
    shirt: '#d6eef2',
    accent: '#22d3ee',
    skin: SKIN.light,
    hair: '#1a1411',
    hairStyle: 'short',
  },
  processor: {
    suit: '#393120',
    shirt: '#efe6cf',
    accent: '#fbbf24',
    skin: SKIN.deep,
    hair: '#12100d',
    hairStyle: 'bun',
    glasses: true,
  },
  customer: {
    suit: '#302744',
    shirt: '#e8dcf5',
    accent: '#c084fc',
    skin: SKIN.warm,
    hair: '#211820',
    hairStyle: 'short',
  },
};

function Arm({ side, suit, shirt, skin, armRef }) {
  return (
    <group ref={armRef} position={[side * 0.29, 1.4, 0]}>
      <mesh position={[0, -0.18, 0]} castShadow>
        <capsuleGeometry args={[0.062, 0.24, 4, 8]} />
        <meshStandardMaterial color={suit} roughness={0.8} />
      </mesh>
      <mesh position={[0, -0.44, 0]} castShadow>
        <capsuleGeometry args={[0.055, 0.2, 4, 8]} />
        <meshStandardMaterial color={shirt} roughness={0.85} />
      </mesh>
      <mesh position={[0, -0.58, 0]} castShadow>
        <sphereGeometry args={[0.062, 8, 8]} />
        <meshStandardMaterial color={skin} roughness={0.75} />
      </mesh>
    </group>
  );
}

function AvatarBody({ mode = 'idle', talking = false, namaste = false, style }) {
  const root = useRef(null);
  const torso = useRef(null);
  const head = useRef(null);
  const leftArm = useRef(null);
  const rightArm = useRef(null);
  const leftLeg = useRef(null);
  const rightLeg = useRef(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime + (style.hairStyle === 'long' ? 0.4 : 1.7);
    if (!root.current) return;

    const walk = mode === 'walk';
    const work = mode === 'work';

    root.current.position.y = walk ? 0 : Math.sin(t * 1.9) * 0.006;
    root.current.rotation.z = walk ? Math.sin(t * 6) * 0.025 : Math.sin(t * 0.8) * 0.008;

    if (torso.current) torso.current.rotation.x = work ? 0.1 : 0;
    if (head.current) {
      head.current.rotation.y = Math.sin(t * 0.7) * 0.1;
      head.current.rotation.x = namaste ? 0.22 : (talking ? Math.sin(t * 4.2) * 0.06 : 0) + (work ? 0.12 : 0);
    }

    if (leftLeg.current && rightLeg.current) {
      if (walk) {
        const swing = Math.sin(t * 7) * 0.62;
        leftLeg.current.rotation.x = swing;
        rightLeg.current.rotation.x = -swing;
      } else {
        leftLeg.current.rotation.x = 0;
        rightLeg.current.rotation.x = 0;
      }
    }

    if (leftArm.current && rightArm.current) {
      if (namaste) {
        leftArm.current.rotation.x = 0;
        rightArm.current.rotation.x = 0;
        leftArm.current.rotation.z = 2.3;
        rightArm.current.rotation.z = -2.3;
      } else if (walk) {
        const swing = Math.sin(t * 7) * 0.5;
        leftArm.current.rotation.x = -swing;
        rightArm.current.rotation.x = swing;
        leftArm.current.rotation.z = 0;
        rightArm.current.rotation.z = 0;
      } else if (work) {
        leftArm.current.rotation.x = -0.95 + Math.sin(t * 9) * 0.08;
        rightArm.current.rotation.x = -0.95 + Math.cos(t * 9) * 0.08;
        leftArm.current.rotation.z = 0.18;
        rightArm.current.rotation.z = -0.18;
      } else if (talking) {
        rightArm.current.rotation.x = -0.45 + Math.sin(t * 3.4) * 0.12;
        rightArm.current.rotation.z = -0.32 + Math.sin(t * 2.1) * 0.08;
        leftArm.current.rotation.x = Math.sin(t * 1.6) * 0.05;
        leftArm.current.rotation.z = 0.08;
      } else {
        leftArm.current.rotation.x = Math.sin(t * 1.7) * 0.04;
        rightArm.current.rotation.x = Math.cos(t * 1.5) * 0.04;
        leftArm.current.rotation.z = 0.06;
        rightArm.current.rotation.z = -0.06;
      }
    }
  });

  const { suit, shirt, accent, skin, hair, hairStyle, glasses } = style;

  return (
    <group ref={root}>
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.36, 16]} />
        <meshBasicMaterial color="#020604" transparent opacity={0.35} />
      </mesh>

      {[-0.15, 0.15].map((x, index) => (
        <group key={x} ref={index === 0 ? leftLeg : rightLeg} position={[x, 0.88, 0]}>
          <mesh position={[0, -0.36, 0]} castShadow>
            <capsuleGeometry args={[0.075, 0.5, 4, 8]} />
            <meshStandardMaterial color="#151a1d" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.66, 0.045]} castShadow>
            <boxGeometry args={[0.15, 0.1, 0.25]} />
            <meshStandardMaterial color="#090c0d" roughness={0.7} />
          </mesh>
        </group>
      ))}

      <group ref={torso}>
        <mesh position={[0, 1.18, 0]} castShadow>
          <capsuleGeometry args={[0.22, 0.4, 6, 12]} />
          <meshStandardMaterial color={suit} roughness={0.72} />
        </mesh>
        <mesh position={[0, 1.3, 0.19]} castShadow>
          <boxGeometry args={[0.16, 0.42, 0.04]} />
          <meshStandardMaterial color={shirt} roughness={0.85} />
        </mesh>
        <mesh position={[0, 1.23, 0.215]}>
          <boxGeometry args={[0.05, 0.24, 0.012]} />
          <meshStandardMaterial
            color="#08120e"
            emissive={accent}
            emissiveIntensity={1.6}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[0, 1.42, 0.14]}>
          <boxGeometry args={[0.24, 0.05, 0.05]} />
          <meshStandardMaterial color={shirt} roughness={0.9} />
        </mesh>
      </group>

      <Arm side={-1} suit={suit} shirt={shirt} skin={skin} armRef={leftArm} />
      <Arm side={1} suit={suit} shirt={shirt} skin={skin} armRef={rightArm} />

      <group ref={head} position={[0, 1.51, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[0.155, 16, 16]} />
          <meshStandardMaterial color={skin} roughness={0.68} />
        </mesh>
        <mesh position={[0, 0.055, -0.012]} scale={[1.02, 0.82, 1.02]} castShadow>
          <sphereGeometry args={[0.158, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.66]} />
          <meshStandardMaterial color={hair} roughness={0.9} />
        </mesh>
        {hairStyle === 'long' && (
          <mesh position={[0, -0.08, -0.13]} castShadow>
            <capsuleGeometry args={[0.12, 0.22, 4, 8]} />
            <meshStandardMaterial color={hair} roughness={0.9} />
          </mesh>
        )}
        {hairStyle === 'bun' && (
          <mesh position={[0, 0.12, -0.16]} castShadow>
            <sphereGeometry args={[0.099, 12, 12]} />
            <meshStandardMaterial color={hair} roughness={0.9} />
          </mesh>
        )}
        <mesh position={[0, -0.02, 0.152]}>
          <sphereGeometry args={[0.022, 8, 8]} />
          <meshStandardMaterial color={skin} roughness={0.7} />
        </mesh>
        {glasses && (
          <group position={[0, 0.01, 0.15]}>
            <mesh>
              <boxGeometry args={[0.2, 0.035, 0.014]} />
              <meshStandardMaterial color="#0a0f10" metalness={0.6} roughness={0.35} />
            </mesh>
            <mesh position={[-0.062, 0.012, 0]}>
              <torusGeometry args={[0.038, 0.008, 6, 12]} />
              <meshStandardMaterial color="#0a0f10" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0.062, 0.012, 0]}>
              <torusGeometry args={[0.038, 0.008, 6, 12]} />
              <meshStandardMaterial color="#0a0f10" metalness={0.7} roughness={0.3} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
}

function Nameplate({ name, role, accent, y = 2.02 }) {
  const texture = useMemo(() => createNameplateTexture(name, role, accent), [name, role, accent]);
  useEffect(() => () => texture?.dispose?.(), [texture]);
  if (!texture) return null;
  return (
    <sprite position={[0, y, 0]} scale={[1.25, 0.39, 1]}>
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function Character({ role, position = [0, 0, 0], rotation = 0, mode = 'idle', talking = false, namaste = false }) {
  const style = ROLE_STYLE[role];
  const speaker = SPEAKERS[role];
  return (
    <group position={position} rotation={[0, rotation, 0]} userData={{ role }}>
      <AvatarBody mode={mode} talking={talking} namaste={namaste} style={style} />
      <Nameplate name={speaker.name} role={speaker.role} accent={style.accent} />
    </group>
  );
}

/** Worker follows the same pure path as the camera director. */
function WorkerCharacter({ phase, phaseStartedAt, reducedMotion, mode, talking }) {
  const ref = useRef(null);
  const heading = useRef(Math.PI);

  useFrame((_, delta) => {
    if (!ref.current) return;
    const now = Date.now();
    const [x, y, z] = workerPosition(phase, phaseStartedAt, now, reducedMotion);
    ref.current.position.set(x, y, z);

    let targetHeading;
    if (phase === 'DOWNLOADING' || phase === 'PROCESSING') {
      targetHeading = Math.PI;
    } else if (phase === 'WORKER_WALKING') {
      targetHeading = workerHeading(phase, phaseStartedAt, now);
    } else {
      targetHeading = 0;
    }
    if (reducedMotion && phase === 'WORKER_WALKING') targetHeading = Math.PI;

    const diff = ((targetHeading - heading.current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    heading.current += diff * (1 - Math.exp(-9 * Math.min(delta, 0.1)));
    ref.current.rotation.y = heading.current;
  });

  return (
    <group ref={ref}>
      <AvatarBody mode={mode} talking={talking} style={ROLE_STYLE.worker} />
      <Nameplate
        name={SPEAKERS.worker.name}
        role={SPEAKERS.worker.role}
        accent={ROLE_STYLE.worker.accent}
      />
    </group>
  );
}


/** Delivery Boy walks from the workstation to reception only after the server is ready. */
function DeliveryBoyCharacter({ phase, phaseStartedAt, reducedMotion, talking }) {
  const ref = useRef(null);
  const heading = useRef(0);

  useFrame((_, delta) => {
    if (!ref.current) return;

    let pathT = 0;
    if (phase === 'DELIVERY') {
      const t = reducedMotion
        ? 1
        : easeInOutCubic((Date.now() - phaseStartedAt) / TIMINGS.RETURN);
      pathT = 1 - t;
    }

    const point = quadraticPathPoint(pathT);
    ref.current.position.set(point[0], point[1], point[2]);

    let targetHeading = 0;
    if (phase === 'DELIVERY' && pathT > 0.01) {
      const ahead = quadraticPathPoint(Math.max(0, pathT - 0.02));
      targetHeading = Math.atan2(ahead[0] - point[0], ahead[2] - point[2]);
    }

    const diff = ((targetHeading - heading.current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    heading.current += diff * (1 - Math.exp(-9 * Math.min(delta, 0.1)));
    ref.current.rotation.y = heading.current;
  });

  return (
    <group ref={ref}>
      <AvatarBody mode={phase === 'DELIVERY' && !reducedMotion ? 'walk' : 'idle'}
        talking={talking} style={ROLE_STYLE.processor} />
      <Nameplate
        name={SPEAKERS.processor.name}
        role={SPEAKERS.processor.role}
        accent={ROLE_STYLE.processor.accent}
      />
    </group>
  );
}

export default function Characters({ phase, phaseStartedAt, reducedMotion = false }) {
  const walking = !reducedMotion && phase === 'WORKER_WALKING';
  const workerMode = walking
    ? 'walk'
    : phase === 'DOWNLOADING' || phase === 'PROCESSING'
      ? 'work'
      : 'idle';

  const receptionistTalking = [
    'WELCOME', 'AWAITING_URL', 'URL_SUBMITTED', 'FAILED',
  ].includes(phase);

  const managerTalking = phase === 'MANAGER_REVIEW' || phase === 'MANAGER_FAREWELL';
  const workerTalking = [
    'WORKER_ASSIGNED', 'WORKER_WALKING', 'DOWNLOADING', 'PROCESSING',
  ].includes(phase);

  return (
    <group>
      <Character
        role="receptionist"
        position={[0, 0, 5.2]}
        talking={receptionistTalking}
        namaste={phase === 'WELCOME'}
      />
      <Character
        role="manager"
        position={[-6.8, 0, -6.9]}
        mode={managerTalking ? 'idle' : 'work'}
        talking={managerTalking}
      />
      <WorkerCharacter
        phase={phase}
        phaseStartedAt={phaseStartedAt}
        reducedMotion={reducedMotion}
        mode={workerMode}
        talking={workerTalking}
      />
      <DeliveryBoyCharacter
        phase={phase}
        phaseStartedAt={phaseStartedAt}
        reducedMotion={reducedMotion}
        talking={phase === 'DELIVERY'}
      />
      <Character
        role="customer"
        position={[1.2, 0, 7.6]}
        rotation={Math.PI}
        talking={phase === 'CUSTOMER_THANKS'}
      />
    </group>
  );
}
