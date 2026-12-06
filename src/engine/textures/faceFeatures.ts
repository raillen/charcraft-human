import { EyeStyle, EyebrowStyle, MouthStyle } from '../../types/character';
import { shiftHex } from '../colorUtils';

/**
 * Draws a studio-quality stylized eye centered at (cx, cy) with radius r.
 */
export function drawEyeFeature(
  ctx: CanvasRenderingContext2D,
  style: EyeStyle,
  cx: number,
  cy: number,
  r: number,
  irisColor: string,
  side: -1 | 1,
  pixelMode: boolean,
  feminineLashes = false,
  controls?: { irisSize?: number; pupilSize?: number; eyeRoundness?: number; lashLength?: number }
): void {
  const irisSize = controls?.irisSize ?? 1;
  const pupilSize = controls?.pupilSize ?? 1;
  const eyeRoundness = controls?.eyeRoundness ?? 1;
  const lashLength = controls?.lashLength ?? 0.45;
  ctx.save();
  ctx.translate(cx, cy);

  if (style === 'pixel' || pixelMode) {
    const unit = Math.max(2, Math.round(r * 0.42));
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(-unit * 1.5, -unit * 1.1, unit * 3, unit * 2.2);
    ctx.fillStyle = irisColor;
    ctx.fillRect(-unit * 0.55 + side * unit * 0.12, -unit * 1.1, unit * 1.65, unit * 2.2);
    ctx.fillStyle = '#12151C';
    ctx.fillRect(-unit * 0.15 + side * unit * 0.12, -unit * 0.72, unit * 0.9, unit * 1.45);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-unit * 0.55, -unit * 0.85, unit * 0.65, unit * 0.65);
    ctx.restore();
    return;
  }

  if (style === 'minimal') {
    ctx.fillStyle = '#171A21';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.54, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-r * 0.16, -r * 0.24, r * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (style === 'button') {
    ctx.fillStyle = '#1D2028';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3B4250';
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.stroke();
    ctx.fillStyle = '#E2E6EE';
    const d = r * 0.24;
    for (const [dx, dy] of [[-d, -d], [d, -d], [-d, d], [d, d]]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const rx = style === 'large_cartoon' ? r * 1.1 : style === 'anime' ? r * 1.06 : r * 0.96;
  const ry = (
    style === 'large_cartoon'
      ? r * 1.2
      : style === 'anime'
      ? r * 1.22
      : style === 'half_closed'
      ? r * 0.64
      : style === 'determined'
      ? r * 0.8
      : r * 1.0) * eyeRoundness;

  // Soft socket ambient shadow around sclera
  ctx.save();
  ctx.fillStyle = 'rgba(72, 36, 28, 0.14)';
  ctx.beginPath();
  ctx.ellipse(0, -ry * 0.08, rx * 1.15, ry * 1.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sclera with subtle top-to-bottom shading
  const scleraGrad = ctx.createLinearGradient(0, -ry, 0, ry);
  scleraGrad.addColorStop(0, '#DFE4EC');
  scleraGrad.addColorStop(0.28, '#FFFFFF');
  scleraGrad.addColorStop(1, '#F6F7FA');
  ctx.fillStyle = scleraGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Clip inside sclera for detailed iris, limbal ring, pupil, and catchlights
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();

  const irisR = (style === 'anime' ? r * 0.78 : r * 0.66) * irisSize;
  // Dark outer limbal ring
  ctx.fillStyle = shiftHex(irisColor, -0.32);
  ctx.beginPath();
  ctx.ellipse(0, r * 0.05, irisR * 0.98, irisR * 1.08, 0, 0, Math.PI * 2);
  ctx.fill();

  // Luminous radial iris gradient
  const grad = ctx.createRadialGradient(0, r * 0.22, irisR * 0.08, 0, 0, irisR);
  grad.addColorStop(0, shiftHex(irisColor, 0.24));
  grad.addColorStop(0.55, irisColor);
  grad.addColorStop(1, shiftHex(irisColor, -0.26));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.05, irisR * 0.88, irisR * 0.97, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lower bounce light crescent inside iris
  ctx.fillStyle = shiftHex(irisColor, 0.34);
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.ellipse(0, irisR * 0.48, irisR * 0.46, irisR * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Pupil
  ctx.fillStyle = '#11141B';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.05, irisR * 0.46 * pupilSize, irisR * 0.52 * pupilSize, 0, 0, Math.PI * 2);
  ctx.fill();

  // Upper eyelid soft cast shadow inside eye
  ctx.fillStyle = 'rgba(20, 24, 36, 0.22)';
  ctx.fillRect(-rx * 1.2, -ry * 1.15, rx * 2.4, ry * (style === 'half_closed' ? 0.85 : 0.42));

  // Crisp dual specular catchlights
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(-irisR * 0.34, -irisR * 0.3, irisR * 0.27, irisR * 0.23, -0.3, 0, Math.PI * 2);
  ctx.fill();
  if (style === 'anime' || style === 'large_cartoon' || style === 'expressive') {
    ctx.beginPath();
    ctx.arc(irisR * 0.28, irisR * 0.32, irisR * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Tapered upper lash line + optional feminine winged lashes
  ctx.strokeStyle = '#161820';
  ctx.lineWidth = Math.max(2.2, r * (style === 'anime' || feminineLashes ? 0.24 : 0.17) * (0.45 + lashLength * 0.9));
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (style === 'determined') {
    ctx.moveTo(-rx * 1.06, -ry * (side < 0 ? 0.56 : 0.2));
    ctx.quadraticCurveTo(0, -ry * 0.96, rx * 1.06, -ry * (side < 0 ? 0.2 : 0.56));
  } else {
    ctx.ellipse(0, 0, rx * 1.02, ry * 1.02, 0, Math.PI * 1.08, Math.PI * 1.92);
  }
  ctx.stroke();

  if (feminineLashes) {
    ctx.strokeStyle = '#161820';
    ctx.lineWidth = Math.max(1.8, r * 0.15);
    ctx.beginPath();
    const ox = side * rx * 0.95;
    ctx.moveTo(ox * 0.86, -ry * 0.34);
    ctx.quadraticCurveTo(ox * 1.15, -ry * 0.45, ox * 1.32, -ry * 0.72);
    ctx.moveTo(ox * 0.92, -ry * 0.14);
    ctx.quadraticCurveTo(ox * 1.14, -ry * 0.2, ox * 1.26, -ry * 0.38);
    ctx.stroke();
  }

  // Subtle upper eyelid crease arc
  ctx.strokeStyle = 'rgba(65, 34, 24, 0.32)';
  ctx.lineWidth = Math.max(1.1, r * 0.07);
  ctx.beginPath();
  ctx.ellipse(0, -ry * 0.18, rx * 0.96, ry * 1.05, 0, Math.PI * 1.2, Math.PI * 1.8);
  ctx.stroke();

  ctx.restore();
}

export function drawEyebrowFeature(
  ctx: CanvasRenderingContext2D,
  style: EyebrowStyle,
  cx: number,
  cy: number,
  w: number,
  thickness: number,
  color: string,
  side: -1 | 1,
  pixelMode: boolean,
  archAmount = 0.45,
  lengthScale = 1
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  w *= lengthScale;

  if (style === 'pixel' || pixelMode) {
    const h = Math.max(3, Math.round(w * 0.24 * thickness));
    ctx.fillRect(-w * 0.55, -h * 0.5, w * 1.1, h);
    ctx.restore();
    return;
  }

  // Tapered calligraphic brow polygon (thicker at inner brow, gracefully pointed at outer tail)
  const baseH =
    w *
    0.115 *
    thickness *
    (style === 'thick' ? 1.45 : style === 'thin' ? 0.6 : 1.0);

  const innerX = -side * w * 0.52;
  const outerX = side * w * 0.56;
  const midX = side * w * 0.06;

  let innerY = w * 0.04;
  let midY = -w * (0.04 + archAmount * 0.12);
  let outerY = w * 0.05;

  if (style === 'arched') {
    innerY = w * 0.06;
    midY = -w * (0.1 + archAmount * 0.2);
    outerY = w * 0.04;
  } else if (style === 'angry') {
    innerY = w * 0.18;
    midY = 0;
    outerY = -w * 0.14;
  } else if (style === 'worried') {
    innerY = -w * 0.14;
    midY = -w * 0.05;
    outerY = w * 0.16;
  }

  ctx.beginPath();
  ctx.moveTo(innerX, innerY - baseH * 0.85);
  ctx.quadraticCurveTo(midX, midY - baseH * 0.9, outerX, outerY - baseH * 0.2);
  ctx.lineTo(outerX, outerY + baseH * 0.22);
  ctx.quadraticCurveTo(midX, midY + baseH * 0.55, innerX, innerY + baseH * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawMouthFeature(
  ctx: CanvasRenderingContext2D,
  style: MouthStyle,
  cx: number,
  cy: number,
  w: number,
  lipColor: string,
  pixelMode: boolean,
  fullLips = false,
  lipFullness = 0.45
): void {
  ctx.save();
  ctx.translate(cx, cy);

  if (pixelMode) {
    const u = Math.max(2, Math.round(w * 0.16));
    ctx.fillStyle = '#4A2520';
    if (style === 'open_happy' || style === 'grin' || style === 'surprised') {
      ctx.fillRect(-u * 2.5, -u, u * 5, u * 2.2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-u * 2, -u, u * 4, u * 0.9);
    } else if (style === 'sad' || style === 'angry') {
      ctx.fillRect(-u * 2.5, 0, u * 5, u);
      ctx.fillRect(-u * 2.5, u, u, u * 0.8);
      ctx.fillRect(u * 1.5, u, u, u * 0.8);
    } else {
      ctx.fillRect(-u * 2.5, 0, u * 5, u);
      if (style === 'smile') {
        ctx.fillRect(-u * 3, -u * 0.7, u, u);
        ctx.fillRect(u * 2, -u * 0.7, u, u);
      }
    }
    ctx.restore();
    return;
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Soft lower-lip shadow / fullness for refined cartoon mouths
  const sculptedLips = fullLips || lipFullness > 0.55;
  if (sculptedLips && (style === 'smile' || style === 'neutral' || style === 'smirk')) {
    ctx.fillStyle = lipColor;
    ctx.globalAlpha = 0.88;
    // Upper cupid's bow lip
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, 0);
    ctx.quadraticCurveTo(-w * 0.18, -w * 0.22, 0, -w * 0.12);
    ctx.quadraticCurveTo(w * 0.18, -w * 0.22, w * 0.5, 0);
    ctx.quadraticCurveTo(0, w * (style === 'smile' ? 0.34 : 0.22), -w * 0.5, 0);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Subtle lip gloss highlight
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath();
    ctx.ellipse(0, w * (style === 'smile' ? 0.15 : 0.09), w * 0.16, w * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (style === 'smile') {
    ctx.strokeStyle = '#3B1E1A';
    ctx.lineWidth = Math.max(2, w * 0.085);
    ctx.beginPath();
    ctx.moveTo(-w * 0.54, -w * 0.04);
    ctx.quadraticCurveTo(0, w * 0.32, w * 0.54, -w * 0.04);
    ctx.stroke();
    if (!sculptedLips) {
      // Subtle lower lip crease shadow
      ctx.strokeStyle = 'rgba(90, 42, 34, 0.26)';
      ctx.lineWidth = Math.max(1.5, w * 0.06);
      ctx.beginPath();
      ctx.moveTo(-w * 0.22, w * 0.28);
      ctx.quadraticCurveTo(0, w * 0.36, w * 0.22, w * 0.28);
      ctx.stroke();
    }
  } else if (style === 'grin' || style === 'open_happy') {
    ctx.fillStyle = '#571D25';
    ctx.beginPath();
    ctx.moveTo(-w * 0.6, -w * 0.08);
    ctx.quadraticCurveTo(0, -w * 0.02, w * 0.6, -w * 0.08);
    ctx.quadraticCurveTo(0, w * (style === 'open_happy' ? 0.64 : 0.42), -w * 0.6, -w * 0.08);
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-w * 0.5, -w * 0.12, w * 1.0, w * 0.22);
    if (style === 'open_happy') {
      ctx.fillStyle = '#E06B74';
      ctx.beginPath();
      ctx.ellipse(0, w * 0.32, w * 0.32, w * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = '#3B1E1A';
    ctx.lineWidth = Math.max(1.8, w * 0.068);
    ctx.beginPath();
    ctx.moveTo(-w * 0.6, -w * 0.08);
    ctx.quadraticCurveTo(0, -w * 0.02, w * 0.6, -w * 0.08);
    ctx.quadraticCurveTo(0, w * (style === 'open_happy' ? 0.64 : 0.42), -w * 0.6, -w * 0.08);
    ctx.stroke();
  } else if (style === 'smirk') {
    ctx.strokeStyle = '#3B1E1A';
    ctx.lineWidth = Math.max(2, w * 0.09);
    ctx.beginPath();
    ctx.moveTo(-w * 0.46, w * 0.08);
    ctx.quadraticCurveTo(w * 0.12, w * 0.16, w * 0.56, -w * 0.15);
    ctx.stroke();
  } else if (style === 'sad') {
    ctx.strokeStyle = '#3B1E1A';
    ctx.lineWidth = Math.max(2, w * 0.09);
    ctx.beginPath();
    ctx.moveTo(-w * 0.48, w * 0.18);
    ctx.quadraticCurveTo(0, -w * 0.16, w * 0.48, w * 0.18);
    ctx.stroke();
  } else if (style === 'angry') {
    ctx.fillStyle = '#521E24';
    ctx.beginPath();
    ctx.moveTo(-w * 0.54, w * 0.16);
    ctx.quadraticCurveTo(0, -w * 0.16, w * 0.54, w * 0.16);
    ctx.quadraticCurveTo(0, w * 0.26, -w * 0.54, w * 0.16);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-w * 0.34, 0, w * 0.68, w * 0.1);
  } else if (style === 'surprised' || style === 'comic_o') {
    ctx.fillStyle = '#521E24';
    ctx.beginPath();
    ctx.ellipse(0, w * 0.06, w * 0.24, w * (style === 'comic_o' ? 0.34 : 0.26), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3B1E1A';
    ctx.lineWidth = Math.max(1.8, w * 0.075);
    ctx.stroke();
  } else {
    ctx.strokeStyle = fullLips ? '#522424' : lipColor;
    ctx.lineWidth = Math.max(1.8, w * 0.075);
    ctx.beginPath();
    ctx.moveTo(-w * 0.44, 0);
    ctx.quadraticCurveTo(0, w * 0.05, w * 0.44, 0);
    ctx.stroke();
  }
  ctx.restore();
}
