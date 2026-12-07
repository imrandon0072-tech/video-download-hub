import { useEffect, useMemo } from 'react';
import { createSignTexture } from './textures';

/* Reusable, cheap materials. Glass uses alpha transparency instead of
 * transmission so it stays affordable on mobile. */
const WALL = { color: '#1a2124', roughness: 0.82, metalness: 0.08 };
const FLOOR = { color: '#202a2b', roughness: 0.24, metalness: 0.32, envMapIntensity: 0.8 };
const DESK = { color: '#23292c', roughness: 0.55, metalness: 0.25 };
const DARK_METAL = { color: '#0d1113', roughness: 0.4, metalness: 0.6 };
const NEON = { color: '#0b1a14', emissive: '#34d399', emissiveIntensity: 2.4 };

function useTextureDispose(texture) {
  useEffect(() => () => texture?.dispose?.(), [texture]);
}

function Sign({ position, rotation = [0, 0, 0], title, subtitle, width = 4.4, height = 1.35 }) {
  const texture = useMemo(() => createSignTexture({ title, subtitle }), [title, subtitle]);
  useTextureDispose(texture);
  if (!texture) return null;
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
}

function GlassPanel({ position, rotation, args, opacity = 0.16 }) {
  return (
    <mesh position={position} rotation={rotation}>
      <boxGeometry args={args} />
      <meshPhysicalMaterial
        color="#b8e8d8"
        transparent
        opacity={Math.min(opacity + 0.035, 0.24)}
        roughness={0.16}
        metalness={0.12}
        side={2}
        depthWrite={false}
      />
    </mesh>
  );
}

function Plant({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.18, 0.44, 12]} />
        <meshStandardMaterial color="#20272a" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.75, 0]} castShadow>
        <icosahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color="#1f5138" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0.2, 1.05, 0.1]} castShadow>
        <icosahedronGeometry args={[0.28, 0]} />
        <meshStandardMaterial color="#2a6b47" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[-0.22, 0.98, -0.08]} castShadow>
        <icosahedronGeometry args={[0.24, 0]} />
        <meshStandardMaterial color="#235c3d" roughness={0.9} flatShading />
      </mesh>
    </group>
  );
}

function Chair({ position, rotation = [0, 0, 0] }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, 0.46, 0]} castShadow>
        <boxGeometry args={[0.52, 0.09, 0.5]} />
        <meshStandardMaterial color="#181d1f" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.82, 0.24]} rotation={[-0.16, 0, 0]} castShadow>
        <boxGeometry args={[0.52, 0.58, 0.08]} />
        <meshStandardMaterial color="#14181a" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.24, 0]}>
        <cylinderGeometry args={[0.04, 0.05, 0.42, 8]} />
        <meshStandardMaterial {...DARK_METAL} />
      </mesh>
      <mesh position={[0, 0.04, 0]}>
        <cylinderGeometry args={[0.28, 0.32, 0.05, 10]} />
        <meshStandardMaterial {...DARK_METAL} />
      </mesh>
    </group>
  );
}

function Workstation({ x, z, screenRef, accent = '#34d399' }) {
  return (
    <group position={[x, 0, z]}>
      {/* desk top + legs */}
      <mesh position={[0, 0.76, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.0, 0.08, 1.0]} />
        <meshStandardMaterial {...DESK} />
      </mesh>
      {[-0.9, 0.9].map((dx) => (
        <mesh key={dx} position={[dx, 0.38, 0]} castShadow>
          <boxGeometry args={[0.08, 0.76, 0.8]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
      ))}
      {/* monitor */}
      <group position={[0, 0.82, -0.28]}>
        <mesh position={[0, 0.3, 0]} rotation={[0, 0, 0]} castShadow>
          <boxGeometry args={[1.25, 0.7, 0.05]} />
          <meshStandardMaterial color="#050807" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.3, 0.035]}>
          <planeGeometry args={[1.17, 0.62]} />
          <meshStandardMaterial
            color="#ffffff"
            emissive="#7ff0c0"
            emissiveIntensity={0.55}
            toneMapped={false}
            map={screenRef?.texture || null}
          />
        </mesh>
        <mesh position={[0, -0.06, 0]}>
          <boxGeometry args={[0.08, 0.18, 0.08]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
        <mesh position={[0, -0.16, 0.02]}>
          <boxGeometry args={[0.42, 0.03, 0.22]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
      </group>
      {/* keyboard */}
      <mesh position={[0, 0.805, 0.22]} rotation={[0, 0, 0]}>
        <boxGeometry args={[0.72, 0.025, 0.24]} />
        <meshStandardMaterial color="#0c1113" roughness={0.7} />
      </mesh>
      {/* accent light under shelf */}
      <mesh position={[0, 0.72, 0.49]}>
        <boxGeometry args={[1.7, 0.015, 0.015]} />
        <meshStandardMaterial
          color="#07120d"
          emissive={accent}
          emissiveIntensity={2.2}
          toneMapped={false}
        />
      </mesh>
      <Chair position={[0, 0, 0.95]} rotation={[0, Math.PI, 0]} />
    </group>
  );
}

export default function OfficeRoom({ workerScreen, processorScreen, compact = false }) {
  return (
    <group>
      {/* ---------------- shell ---------------- */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.25]} receiveShadow>
        <planeGeometry args={[22, 17.8]} />
        <meshStandardMaterial {...FLOOR} />
      </mesh>
      <gridHelper args={[22, 22, '#1c2f27', '#0f1815']} position={[0, 0.008, 0.25]} />

      {/* reception rug */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 6.4]} receiveShadow>
        <planeGeometry args={[9, 5.2]} />
        <meshStandardMaterial color="#0c1512" roughness={0.95} />
      </mesh>

      {/* back + side walls */}
      <mesh position={[0, 1.8, -8.55]} receiveShadow>
        <boxGeometry args={[22.2, 3.6, 0.2]} />
        <meshStandardMaterial {...WALL} />
      </mesh>
      <mesh position={[-11.05, 1.8, 0.25]} receiveShadow>
        <boxGeometry args={[0.2, 3.6, 17.8]} />
        <meshStandardMaterial {...WALL} />
      </mesh>
      <mesh position={[11.05, 1.8, 0.25]} receiveShadow>
        <boxGeometry args={[0.2, 3.6, 17.8]} />
        <meshStandardMaterial {...WALL} />
      </mesh>

      {/* front glass façade with central doorway */}
      <GlassPanel position={[-6.3, 1.75, 9.05]} args={[9.4, 3.5, 0.08]} opacity={0.13} />
      <GlassPanel position={[6.3, 1.75, 9.05]} args={[9.4, 3.5, 0.08]} opacity={0.13} />
      <mesh position={[0, 3.32, 9.05]}>
        <boxGeometry args={[22.2, 0.55, 0.14]} />
        <meshStandardMaterial {...WALL} />
      </mesh>
      {[-11, -1.55, 0, 1.55, 11].map((x) => (
        <mesh key={x} position={[x, 1.75, 9.05]}>
          <boxGeometry args={[0.09, 3.5, 0.14]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
      ))}
      {/* door handles */}
      {[-0.35, 0.35].map((x) => (
        <mesh key={x} position={[x, 1.15, 9.0]}>
          <boxGeometry args={[0.05, 0.5, 0.05]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
      ))}

      {/* ceiling + light panels */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 3.62, 0.25]}>
        <planeGeometry args={[22, 17.8]} />
        <meshStandardMaterial color="#0a0f10" roughness={0.95} />
      </mesh>
      {[
        [-6.5, -2],
        [3.5, -2],
        [3.5, 4.5],
        [-6.5, 4.5],
      ].map(([x, z]) => (
        <mesh key={`${x}-${z}`} position={[x, 3.56, z]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[2.4, 0.7]} />
          <meshStandardMaterial
            color="#f2fff9"
            emissive="#d8fff0"
            emissiveIntensity={1.5}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* neon base strips */}
      <mesh position={[0, 0.06, -8.4]}>
        <boxGeometry args={[21.4, 0.04, 0.04]} />
        <meshStandardMaterial {...NEON} />
      </mesh>
      <mesh position={[-10.9, 0.06, 0]}>
        <boxGeometry args={[0.04, 0.04, 16.6]} />
        <meshStandardMaterial {...NEON} />
      </mesh>

      {/* ---------------- manager cabin ---------------- */}
      <GlassPanel position={[-3.85, 1.65, -5.4]} args={[0.07, 3.3, 4.0]} opacity={0.18} />
      <GlassPanel position={[-8.05, 1.65, -3.42]} args={[4.7, 3.3, 0.07]} opacity={0.18} />
      <mesh position={[-3.85, 3.3, -5.4]}>
        <boxGeometry args={[0.12, 0.08, 4.1]} />
        <meshStandardMaterial {...DARK_METAL} />
      </mesh>
      {[-7.35, -3.85].map((x) => (
        <mesh key={x} position={[x, 1.65, -3.42]}>
          <boxGeometry args={[0.1, 3.3, 0.12]} />
          <meshStandardMaterial {...DARK_METAL} />
        </mesh>
      ))}
      <mesh position={[-5.65, 1.65, -3.42]}>
        <boxGeometry args={[0.08, 3.3, 0.1]} />
        <meshStandardMaterial {...DARK_METAL} />
      </mesh>

      {/* manager desk */}
      <group position={[-6.8, 0, -6.0]}>
        <mesh position={[0, 0.76, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.6, 0.08, 1.15]} />
          <meshStandardMaterial {...DESK} />
        </mesh>
        <mesh position={[0, 0.4, -0.42]} castShadow>
          <boxGeometry args={[2.2, 0.72, 0.18]} />
          <meshStandardMaterial color="#1c2326" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.9, 0.12]} rotation={[0.12, 0, 0]}>
          <boxGeometry args={[0.5, 0.02, 0.34]} />
          <meshStandardMaterial color="#0b1012" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.84, 0.3]}>
          <boxGeometry args={[0.34, 0.14, 0.03]} />
          <meshStandardMaterial color="#dfe9e5" roughness={0.5} />
        </mesh>
        <Chair position={[0, 0, -0.95]} />
      </group>

      {/* cabin wall art */}
      <Sign
        position={[-8.6, 2.55, -3.38]}
        title="OPERATIONS"
        subtitle="MANAGER CABIN"
        width={2.6}
        height={0.82}
      />

      {/* ---------------- premium reception ---------------- */}
      <group position={[0, 0, 6.0]}>
        {/* Main desk body */}
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
          <boxGeometry args={[6.2, 1.1, 0.95]} />
          <meshStandardMaterial
            color="#182326"
            roughness={0.32}
            metalness={0.38}
          />
        </mesh>

        {/* Polished countertop */}
        <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
          <boxGeometry args={[6.42, 0.09, 1.16]} />
          <meshStandardMaterial
            color="#465356"
            roughness={0.2}
            metalness={0.62}
          />
        </mesh>

        {/* Metallic front border */}
        <mesh position={[0, 1.095, 0.575]}>
          <boxGeometry args={[6.28, 0.025, 0.025]} />
          <meshStandardMaterial
            color="#c5a96a"
            metalness={0.8}
            roughness={0.22}
          />
        </mesh>

        {/* Emerald front light */}
        <mesh position={[0, 0.62, 0.49]}>
          <boxGeometry args={[5.5, 0.035, 0.025]} />
          <meshStandardMaterial
            color="#08120e"
            emissive="#34d399"
            emissiveIntensity={2.6}
            toneMapped={false}
          />
        </mesh>

        {/* Center logo panel */}
        <mesh position={[0, 0.33, 0.505]}>
          <boxGeometry args={[1.35, 0.34, 0.025]} />
          <meshStandardMaterial
            color="#071510"
            emissive="#0f5138"
            emissiveIntensity={0.9}
          />
        </mesh>

        {/* Floating lower plinth */}
        <mesh position={[0, 0.075, 0]}>
          <boxGeometry args={[5.65, 0.15, 0.72]} />
          <meshStandardMaterial
            color="#303b3d"
            metalness={0.58}
            roughness={0.3}
          />
        </mesh>

        {/* Gold side accents */}
        {[-2.95, 2.95].map((x) => (
          <mesh key={x} position={[x, 0.57, 0.485]}>
            <boxGeometry args={[0.035, 0.92, 0.025]} />
            <meshStandardMaterial
              color="#c5a96a"
              metalness={0.8}
              roughness={0.25}
            />
          </mesh>
        ))}
      </group>

      {/* Premium reception branding wall */}
      <mesh position={[-0.2, 1.5, 3.4]} castShadow receiveShadow>
        <boxGeometry args={[5.6, 1.6, 0.32]} />
        <meshStandardMaterial
          color="#101b1d"
          roughness={0.3}
          metalness={0.42}
        />
      </mesh>

      {/* Metallic gold frame and emerald accents */}
      <group position={[-0.2, 1.5, 3.19]}>
        {[
          [0, 0.77, 5.48, 0.035],
          [0, -0.77, 5.48, 0.035],
          [-2.72, 0, 0.035, 1.55],
          [2.72, 0, 0.035, 1.55],
        ].map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, 0]}>
            <boxGeometry args={[w, h, 0.035]} />
            <meshStandardMaterial
              color="#c5a96a"
              metalness={0.85}
              roughness={0.22}
            />
          </mesh>
        ))}

        {[-0.69, 0.69].map((y) => (
          <mesh key={y} position={[0, y, 0.025]}>
            <boxGeometry args={[4.9, 0.018, 0.018]} />
            <meshStandardMaterial
              color="#34d399"
              emissive="#34d399"
              emissiveIntensity={2.2}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>

      {/* Original brand sign preserved */}
      <Sign
        position={[-0.2, 1.7, 3.22]}
        title="VIDEO DOWNLOAD HUB"
        subtitle="FRONT DESK"
        width={4.6}
        height={1.42}
      />

      {/* hanging welcome sign above reception (faces the entrance) */}
      <Sign
        position={[0, 3.0, 6.1]}
        title="VIDEO DOWNLOAD HUB"
        subtitle="WELCOME · DOWNLOAD PROCESSING DEPARTMENT"
        width={5.4}
        height={1.68}
      />

      {/* ---------------- workstations ---------------- */}
      <Workstation x={4.8} z={-1.7} screenRef={workerScreen} />
      <Workstation x={8.4} z={-1.7} screenRef={processorScreen} accent="#a3e635" />
      <Sign
        position={[6.6, 2.9, -8.35]}
        title="DOWNLOAD PROCESSING"
        subtitle="REAL TRANSFER · YT-DLP · FFMPEG"
        width={5.6}
        height={1.75}
      />

      {/* ---------------- delivery desk ---------------- */}
      <group position={[7.8, 0, 6.4]}>
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.2, 1.1, 0.85]} />
          <meshStandardMaterial color="#1b2225" roughness={0.65} />
        </mesh>
        <mesh position={[0, 1.13, 0]}>
          <boxGeometry args={[2.3, 0.06, 0.95]} />
          <meshStandardMaterial {...DESK} />
        </mesh>
        <mesh position={[0, 0.56, 0.44]}>
          <boxGeometry args={[1.8, 0.03, 0.02]} />
          <meshStandardMaterial
            color="#08120e"
            emissive="#a3e635"
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
        {/* parcel stacks */}
        <mesh position={[-0.4, 1.22, 0]} castShadow>
          <boxGeometry args={[0.5, 0.14, 0.4]} />
          <meshStandardMaterial color="#24302a" roughness={0.8} />
        </mesh>
        <mesh position={[0.2, 1.28, 0.02]} castShadow>
          <boxGeometry args={[0.42, 0.2, 0.34]} />
          <meshStandardMaterial color="#2d3b34" roughness={0.8} />
        </mesh>
      </group>

      {/* plants */}
      <Plant position={[-9.7, 0, 7.0]} scale={1.15} />
      <Plant position={[9.9, 0, 5.2]} />
      <Plant position={[-2.9, 0, -2.4]} scale={0.9} />
      {!compact && <Plant position={[9.8, 0, -6.9]} scale={1.1} />}

      {/* realistic outdoor entrance: landscape, sidewalks and road */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 23]}>
        <planeGeometry args={[36, 30]} />
        <meshStandardMaterial color="#315b38" roughness={1} />
      </mesh>

      {/* asphalt road outside the main entrance */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 22]}>
        <planeGeometry args={[8, 26]} />
        <meshStandardMaterial color="#343b3d" roughness={0.94} />
      </mesh>

      {/* pedestrian sidewalks */}
      {[-5.2, 5.2].map((x) => (
        <mesh key={`walk-${x}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.025, 22]}>
          <planeGeometry args={[2.2, 26]} />
          <meshStandardMaterial color="#929995" roughness={0.9} />
        </mesh>
      ))}

      {/* road kerbs */}
      {[-4.1, 4.1].map((x) => (
        <mesh key={`kerb-${x}`} position={[x, 0.13, 22]}>
          <boxGeometry args={[0.18, 0.22, 26]} />
          <meshStandardMaterial color="#c2c7c2" roughness={0.85} />
        </mesh>
      ))}

      {/* subtle road lane markings */}
      {[-1.2, 1.2].map((x) => (
        <mesh key={`lane-${x}`} position={[x, 0.035, 22]}>
          <boxGeometry args={[0.055, 0.012, 26]} />
          <meshBasicMaterial color="#d7d4b8" />
        </mesh>
      ))}

      {/* landscaped trees outside */}
      {[-1, 1].map((side) =>
        [13, 21, 29, 35].map((z) => (
          <group key={`tree-${side}-${z}`} position={[side * 8.5, 0, z]}>
            <mesh position={[0, 0.8, 0]} castShadow>
              <cylinderGeometry args={[0.13, 0.2, 1.6, 8]} />
              <meshStandardMaterial color="#60452d" roughness={1} />
            </mesh>
            <mesh position={[0, 2, 0]} castShadow>
              <sphereGeometry args={[0.95, 10, 8]} />
              <meshStandardMaterial color="#397847" roughness={1} />
            </mesh>
          </group>
        ))
      )}
    </group>
  );
}
