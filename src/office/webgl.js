/**
 * Cheap WebGL capability probe. Deliberately does not import Three.js so App can
 * decide whether to download the 3D chunk at all.
 */
export function detectWebGL() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const lose = gl.getExtension?.('WEBGL_lose_context');
    lose?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
