import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId, HairTextureType, MaterialSettings } from '../../types/character';
import { getOrCreateTexture } from './textureCache';

export type HairCardVariant = 'lock' | 'crown' | 'curl';

function drawPointedMask(
  ctx: CanvasRenderingContext2D,
  s: number,
  variant: HairCardVariant
): void {
  const tips = variant === 'crown'
    ? [
        { x: 0.16, y: 0.8, w: 0.12 },
        { x: 0.38, y: 0.94, w: 0.14 },
        { x: 0.62, y: 0.97, w: 0.14 },
        { x: 0.85, y: 0.82, w: 0.12 },
      ]
    : variant === 'curl'
      ? [
          { x: 0.2, y: 0.78, w: 0.13 },
          { x: 0.42, y: 0.96, w: 0.14 },
          { x: 0.63, y: 0.94, w: 0.14 },
          { x: 0.82, y: 0.76, w: 0.12 },
        ]
      : [
          { x: 0.22, y: 0.78, w: 0.12 },
          { x: 0.44, y: 0.98, w: 0.14 },
          { x: 0.66, y: 0.9, w: 0.13 },
          { x: 0.83, y: 0.76, w: 0.11 },
        ];

  const rootLeft = variant === 'crown' ? 0.01 : 0.04;
  const rootRight = variant === 'crown' ? 0.99 : 0.96;
  const splitY = variant === 'crown' ? 0.68 : 0.66;

  ctx.beginPath();
  ctx.moveTo(s * rootLeft, s * 0.03);
  ctx.quadraticCurveTo(s * 0.5, 0, s * rootRight, s * 0.03);
  ctx.quadraticCurveTo(s * (rootRight + 0.01), s * 0.42, s * Math.min(0.98, tips[tips.length - 1].x + 0.09), s * splitY);

  for (let i = tips.length - 1; i >= 0; i--) {
    const tip = tips[i];
    const rightEdge = Math.min(0.98, tip.x + tip.w * 0.55);
    const leftEdge = Math.max(0.02, tip.x - tip.w * 0.55);
    const curlShift = variant === 'curl' ? (i % 2 === 0 ? 0.035 : -0.035) : 0;
    ctx.quadraticCurveTo(s * (rightEdge + curlShift), s * (splitY + (tip.y - splitY) * 0.55), s * tip.x, s * tip.y);
    if (i > 0) {
      const prev = tips[i - 1];
      const valleyX = (tip.x + prev.x) * 0.5;
      const valleyY = splitY + (i % 2 === 0 ? 0.05 : 0.02);
      ctx.quadraticCurveTo(s * (leftEdge - curlShift), s * (splitY + (tip.y - splitY) * 0.5), s * valleyX, s * valleyY);
    } else {
      ctx.quadraticCurveTo(s * (leftEdge - curlShift), s * (splitY + (tip.y - splitY) * 0.5), s * Math.max(0.02, tip.x - 0.09), s * splitY);
    }
  }

  ctx.quadraticCurveTo(s * Math.max(0.0, rootLeft - 0.01), s * 0.42, s * rootLeft, 0);
  ctx.closePath();
}

/**
 * Procedural alpha-textured hair card inspired by low-poly game hair-card sheets:
 * solid strand-painted upper body (zero mid-card gaps) tapering cleanly at the bottom
 * into pointed multi-pronged lock tips with curved anisotropic sheen.
 */
export function createHairCardTexture(params: {
  texture: HairTextureType;
  artStyle: ArtStyleId;
  resolution: MaterialSettings['textureResolution'];
  filter: 'nearest' | 'linear';
  variant?: HairCardVariant;
}): THREE.Texture {
  const variant = params.variant ?? 'lock';
  const size = getStyleRules(params.artStyle).blocky ? 64 : Math.min(256, params.resolution);
  const key = JSON.stringify({ ...params, variant });
  const texture = getOrCreateTexture(`hair-card:${key}`, size, params.filter, true, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);

    ctx.save();
    drawPointedMask(ctx, s, variant);
    ctx.clip();

    const base = ctx.createLinearGradient(0, 0, 0, s);
    base.addColorStop(0, '#726961');
    base.addColorStop(0.2, '#b9b0a6');
    base.addColorStop(0.42, '#ebe5dd');
    base.addColorStop(0.7, '#d0c8be');
    base.addColorStop(1, '#ede8e1');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);

    // Curved anisotropic highlight band across the middle of the lock
    const sheen = ctx.createRadialGradient(s * 0.5, s * 0.36, s * 0.04, s * 0.5, s * 0.38, s * 0.42);
    sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.1)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, s, s);

    const strands = variant === 'curl' || params.texture === 'coily' ? 72 : 60;
    const waveFreq = variant === 'curl' || params.texture === 'coily'
      ? 5.0
      : params.texture === 'curly'
        ? 3.8
        : params.texture === 'wavy'
          ? 2.4
          : 1.0;
    const waveAmp = variant === 'curl' || params.texture === 'coily'
      ? 0.036
      : params.texture === 'curly'
        ? 0.025
        : params.texture === 'wavy'
          ? 0.015
          : 0.006;

    ctx.lineCap = 'round';
    for (let i = 0; i < strands; i++) {
      const fraction = (i + 0.5) / strands;
      const rootSpread = variant === 'crown' ? 0.98 : 0.92;
      const rootX = s * (0.5 + (fraction - 0.5) * rootSpread);
      const tuftCenter = Math.round(fraction * 3) / 3;
      const tipX = s * THREE.MathUtils.lerp(0.5 + (tuftCenter - 0.5) * 0.66, 0.5 + (fraction - 0.5) * 0.72, 0.55);
      const phase = i * 1.618;

      ctx.beginPath();
      ctx.moveTo(rootX, -s * 0.02);
      const segments = 10;
      for (let j = 1; j <= segments; j++) {
        const t = j / segments;
        const envelope = Math.sin(t * Math.PI);
        const wave = Math.sin(t * Math.PI * waveFreq + phase) * s * waveAmp * envelope;
        const pinch = THREE.MathUtils.lerp(rootX, tipX, Math.pow(t, 0.92));
        ctx.lineTo(pinch + wave, t * s);
      }

      if (i % 5 === 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.64)';
        ctx.lineWidth = Math.max(1, s * 0.008);
      } else if (i % 3 === 0) {
        ctx.strokeStyle = 'rgba(28,22,19,0.42)';
        ctx.lineWidth = Math.max(1, s * 0.01);
      } else if (i % 2 === 0) {
        ctx.strokeStyle = 'rgba(64,54,47,0.24)';
        ctx.lineWidth = Math.max(1, s * 0.007);
      } else {
        ctx.strokeStyle = 'rgba(235,230,224,0.34)';
        ctx.lineWidth = Math.max(1, s * 0.005);
      }
      ctx.stroke();
    }

    // Subtle tip-only separation slits between the bottom prongs (never cutting into upper 68%)
    ctx.globalCompositeOperation = 'destination-out';
    for (const gxFrac of [0.3, 0.54, 0.74]) {
      const gx = s * gxFrac;
      ctx.beginPath();
      ctx.moveTo(gx, s * 0.74);
      ctx.lineTo(gx - s * 0.018, s * 1.02);
      ctx.lineTo(gx + s * 0.018, s * 1.02);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fill();
    }

    ctx.restore();
  });

  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}
