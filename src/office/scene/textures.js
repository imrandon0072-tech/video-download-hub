import { CanvasTexture, SRGBColorSpace } from 'three';

/**
 * All textures in the office are generated at runtime with 2D canvas.
 * No external image/HDR requests, so the scene cannot break on a CDN outage
 * and adds zero asset weight to the bundle.
 */

function createCanvas(width, height) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function finish(canvas) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let lines = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      line = words[i];
      y += lineHeight;
      lines += 1;
      if (lines >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, y);
  return y + lineHeight;
}

/** Wall / reception signage. */
export function createSignTexture({
  title = 'VIDEO DOWNLOAD HUB',
  subtitle = 'DOWNLOAD PROCESSING DEPARTMENT',
  accent = '#34d399',
  width = 1024,
  height = 320,
  align = 'center',
} = {}) {
  const created = createCanvas(width, height);
  if (!created) return null;
  const { canvas, ctx } = created;

  ctx.fillStyle = '#050807';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(52, 211, 153, 0.5)';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, width - 16, height - 16);

  ctx.fillStyle = accent;
  ctx.fillRect(width * 0.5 - 60, 34, 120, 6);

  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4faf7';
  ctx.font = '700 68px "Space Grotesk", "Inter", sans-serif';
  ctx.fillText(title, width / 2, height * 0.44);

  ctx.fillStyle = 'rgba(163, 230, 53, 0.9)';
  ctx.font = '500 28px "Inter", sans-serif';
  ctx.fillText(subtitle, width / 2, height * 0.72);

  return finish(canvas);
}

/** Glowing monitor face used at the workstations. */
export function createMonitorTexture() {
  const created = createCanvas(640, 360);
  if (!created) return null;
  const { canvas, ctx } = created;

  const drawBar = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  const update = ({ heading = 'SYSTEM READY', detail = 'Awaiting request', percent = null } = {}) => {
    ctx.fillStyle = '#040a08';
    ctx.fillRect(0, 0, 640, 360);

    // back glow
    const grad = ctx.createRadialGradient(560, 40, 10, 560, 40, 320);
    grad.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
    grad.addColorStop(1, 'rgba(4, 10, 8, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 640, 360);

    drawBar(0, 0, 640, 44, '#07120e');
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(28, 22, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8fb8a8';
    ctx.font = '500 16px ui-monospace, "SFMono-Regular", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('VDH // DOWNLOAD ENGINE', 46, 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#465f55';
    ctx.fillText('yt-dlp · ffmpeg', 612, 22);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#eafbf3';
    ctx.font = '700 40px ui-monospace, "SFMono-Regular", monospace';
    ctx.fillText(String(heading).slice(0, 22), 28, 104);

    ctx.fillStyle = '#8fb8a8';
    ctx.font = '400 18px ui-monospace, "SFMono-Regular", monospace';
    wrapText(ctx, detail, 28, 148, 584, 26, 3);

    // progress track
    drawBar(28, 238, 584, 18, '#0d1a16');
    if (Number.isFinite(percent)) {
      const width = Math.max(6, Math.min(100, percent)) * 5.64;
      const barGrad = ctx.createLinearGradient(28, 0, 612, 0);
      barGrad.addColorStop(0, '#10b981');
      barGrad.addColorStop(1, '#a3e635');
      ctx.fillStyle = barGrad;
      ctx.fillRect(28, 238, width, 18);
      ctx.fillStyle = '#eafbf3';
      ctx.font = '600 16px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(percent)}%`, 612, 288);
    } else {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.55)';
      ctx.fillRect(28, 238, 150, 18);
      ctx.fillStyle = '#eafbf3';
      ctx.font = '600 16px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('LIVE', 612, 288);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#465f55';
    ctx.font = '400 14px ui-monospace, monospace';
    ctx.fillText('real server status · no simulated progress', 28, 322);

    const texture = canvas.__texture;
    if (texture) texture.needsUpdate = true;
    return texture;
  };

  const texture = finish(canvas);
  canvas.__texture = texture;
  update({});
  return { texture, update: (state) => update(state) };
}

/** Small terminal screen for the processing engineer. */
export function createProcessorTexture() {
  const created = createCanvas(512, 288);
  if (!created) return null;
  const { canvas, ctx } = created;

  const update = ({ detail = 'Queue empty', secondary = 'ffmpeg standby' } = {}) => {
    ctx.fillStyle = '#050908';
    ctx.fillRect(0, 0, 512, 288);
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 492, 268);

    ctx.fillStyle = '#a3e635';
    ctx.font = '600 18px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('ENCODE NODE 02', 26, 26);

    ctx.fillStyle = '#e8f8ee';
    ctx.font = '700 30px ui-monospace, monospace';
    wrapText(ctx, String(detail).slice(0, 26), 26, 76, 460, 36, 2);

    ctx.fillStyle = '#7fa596';
    ctx.font = '400 16px ui-monospace, monospace';
    wrapText(ctx, secondary, 26, 168, 460, 22, 2);

    ctx.fillStyle = '#123024';
    for (let i = 0; i < 12; i += 1) {
      ctx.fillRect(26 + i * 38, 234, 26, 6 + (i % 4) * 5);
    }
    ctx.fillStyle = '#34d399';
    ctx.fillRect(380, 234, 106, 6);

    const texture = canvas.__texture;
    if (texture) texture.needsUpdate = true;
    return texture;
  };

  const texture = finish(canvas);
  canvas.__texture = texture;
  update({});
  return { texture, update: (state) => update(state) };
}

/** Premium metallic-glass nameplate shared by all office characters. */
export function createNameplateTexture(name, role, accent = '#34d399') {
  const created = createCanvas(640, 190);
  if (!created) return null;
  const { canvas, ctx } = created;

  const panel = ctx.createLinearGradient(0, 0, 0, 190);
  panel.addColorStop(0, '#192321');
  panel.addColorStop(0.5, '#050c0b');
  panel.addColorStop(1, '#0c1412');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.roundRect(5, 5, 630, 180, 22);
  ctx.fill();

  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(7, 7, 626, 176, 20);
  ctx.stroke();
  ctx.shadowBlur = 0;

  const rail = ctx.createLinearGradient(0, 18, 0, 172);
  rail.addColorStop(0, '#fff0bd');
  rail.addColorStop(0.5, accent);
  rail.addColorStop(1, '#8b7442');
  ctx.fillStyle = rail;
  ctx.beginPath();
  ctx.roundRect(17, 20, 9, 150, 5);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const title = String(name || '').toUpperCase();
  let size = 52;
  ctx.font = `800 ${size}px "Space Grotesk", "Inter", sans-serif`;
  while (ctx.measureText(title).width > 565 && size > 30) {
    size -= 2;
    ctx.font = `800 ${size}px "Space Grotesk", "Inter", sans-serif`;
  }

  ctx.shadowColor = 'rgba(255, 219, 145, 0.38)';
  ctx.shadowBlur = 10;
  const gold = ctx.createLinearGradient(0, 45, 0, 112);
  gold.addColorStop(0, '#fff9df');
  gold.addColorStop(0.42, '#e9d49a');
  gold.addColorStop(1, '#b99a58');
  ctx.fillStyle = gold;
  ctx.fillText(title, 48, 77);
  ctx.shadowBlur = 0;

  ctx.fillStyle = 'rgba(221, 235, 228, 0.88)';
  ctx.font = '600 23px "Inter", sans-serif';
  ctx.fillText(String(role || '').toUpperCase(), 50, 139);
  return finish(canvas);
}
