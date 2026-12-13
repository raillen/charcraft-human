import { getStyleRules } from '../../core/styleRules';
import { ArtStyleId, FabricPatternId, MaterialSettings } from '../../types/character';
import { getOrCreateTexture } from './textureCache';
import { shiftHex } from '../colorUtils';
import * as THREE from 'three';

/**
 * Generates high-craft procedural fabric, weave, denim, knit, leather, tartan plaid,
 * and hand-painted cloth textures with crisp stitching seams and vertical shading depth.
 */
export function createFabricTexture(params: {
  pattern: FabricPatternId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  artStyle: ArtStyleId;
  resolution: MaterialSettings['textureResolution'];
  filter: 'nearest' | 'linear';
  seamDetail: boolean;
  handPainted: number;
}): THREE.Texture {
  const {
    pattern,
    primaryColor,
    secondaryColor,
    accentColor,
    artStyle,
    resolution,
    filter,
    seamDetail,
    handPainted,
  } = params;

  const size = getStyleRules(artStyle).blocky ? 64 : Math.min(256, resolution);
  const key = JSON.stringify({
    pattern,
    primaryColor,
    secondaryColor,
    accentColor,
    artStyle,
    seamDetail,
    handPainted,
  });

  return getOrCreateTexture(`fabric:${key}`, size, filter, true, (ctx, s) => {
    // Subtle vertical tonal shift (gentle enough that connected thigh/shin & sleeve joints match seamlessly!)
    const baseGrad = ctx.createLinearGradient(0, 0, 0, s);
    baseGrad.addColorStop(0, shiftHex(primaryColor, 0.024 * (0.4 + handPainted)));
    baseGrad.addColorStop(0.5, primaryColor);
    baseGrad.addColorStop(1, shiftHex(primaryColor, -0.028 * (0.4 + handPainted)));
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, s, s);

    // Note: automatic horizontal/vertical weave grid was removed in Phase 1 (5.1)
    // so solid, handpainted, emblem, camo, dots, and leather garments stay free of grid rings/stripes.

    if (pattern === 'stripes_h') {
      ctx.fillStyle = secondaryColor;
      const step = s / 8;
      for (let y = 0; y < s; y += step * 2) {
        ctx.fillRect(0, y, s, step * 0.72);
      }
    } else if (pattern === 'stripes_v') {
      ctx.fillStyle = secondaryColor;
      const step = s / 10;
      for (let x = 0; x < s; x += step * 2) {
        ctx.fillRect(x, 0, step * 0.58, s);
      }
    } else if (pattern === 'plaid') {
      const step = s / 6;
      ctx.fillStyle = secondaryColor;
      ctx.globalAlpha = 0.44;
      for (let i = 0; i < s; i += step * 2) {
        ctx.fillRect(i, 0, step * 0.68, s);
        ctx.fillRect(0, i, s, step * 0.68);
      }
      ctx.globalAlpha = 0.68;
      ctx.fillStyle = accentColor;
      for (let i = step * 0.28; i < s; i += step * 2) {
        ctx.fillRect(i, 0, Math.max(2, step * 0.14), s);
        ctx.fillRect(0, i, s, Math.max(2, step * 0.14));
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'dots') {
      ctx.fillStyle = secondaryColor;
      const step = s / 7;
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          const ox = (row % 2) * step * 0.5;
          ctx.beginPath();
          ctx.arc(col * step + ox, row * step + step * 0.4, step * 0.18, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (pattern === 'denim') {
      // Soft woven indigo/twill diagonal grain (subtle, tactile, zero vertical zebra striping)
      ctx.globalAlpha = 0.045;
      ctx.strokeStyle = shiftHex(primaryColor, 0.12);
      ctx.lineWidth = Math.max(1, s / 112);
      const step = Math.max(4, s / 32);
      for (let i = -s; i < s * 2; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s * 0.45, s);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'knit') {
      const step = Math.max(6, s / 18);
      ctx.globalAlpha = 0.11;
      ctx.strokeStyle = shiftHex(primaryColor, 0.11);
      ctx.lineWidth = Math.max(1, step * 0.18);
      for (let y = 0; y < s; y += step) {
        for (let x = 0; x < s; x += step) {
          ctx.beginPath();
          ctx.moveTo(x + step * 0.2, y + step * 0.2);
          ctx.lineTo(x + step * 0.5, y + step * 0.78);
          ctx.lineTo(x + step * 0.8, y + step * 0.2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 0.045;
      ctx.strokeStyle = shiftHex(primaryColor, -0.1);
      for (let x = 0; x < s; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, s);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'leather') {
      const grad = ctx.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, 'rgba(255,255,255,0.05)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.06)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.globalAlpha = 0.035;
      for (let i = 0; i < 14; i++) {
        const x = ((i * 53 + 11) % 100) * 0.01 * s;
        const y = ((i * 37 + 19) % 100) * 0.01 * s;
        ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#000000';
        ctx.beginPath();
        ctx.ellipse(x, y, s * 0.14, s * 0.09, 0.65 * (i % 4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === 'camo') {
      const blobs = [
        [0.2, 0.25, 0.22, secondaryColor],
        [0.72, 0.3, 0.26, accentColor],
        [0.45, 0.72, 0.28, secondaryColor],
        [0.82, 0.8, 0.2, shiftHex(primaryColor, -0.18)],
        [0.18, 0.78, 0.22, accentColor],
      ] as const;
      for (const [bx, by, br, col] of blobs) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(bx * s, by * s, br * s, br * s * 0.68, bx * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (pattern === 'emblem') {
      ctx.fillStyle = secondaryColor;
      ctx.fillRect(0, s * 0.4, s, s * 0.18);
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.32);
      ctx.lineTo(s * 0.62, s * 0.49);
      ctx.lineTo(s * 0.5, s * 0.66);
      ctx.lineTo(s * 0.38, s * 0.49);
      ctx.closePath();
      ctx.fill();
    } else if (pattern === 'handpainted' || handPainted > 0.2) {
      // Soft omnidirectional painterly dabs (organic stylized warmth, ZERO horizontal streaking!)
      ctx.globalAlpha = 0.025 + handPainted * 0.028;
      for (let i = 0; i < 18; i++) {
        const y = ((i * 47 + 13) % 92) * 0.01 * s;
        const x = ((i * 31 + 17) % 92) * 0.01 * s;
        const rad = s * (0.1 + (i % 3) * 0.04);
        ctx.fillStyle = i % 2 === 0 ? '#FFF8EE' : '#1A1C2C';
        ctx.beginPath();
        ctx.ellipse(x, y, rad, rad * 0.72, (i * 0.85) % Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Tailored subtle vertical side-seam stitching (zero top/bottom cap rings!)
    if (seamDetail && !getStyleRules(artStyle).blocky) {
      ctx.strokeStyle = pattern === 'denim' ? '#D6A45B' : shiftHex(primaryColor, -0.18);
      ctx.globalAlpha = pattern === 'denim' ? 0.32 : 0.22;
      ctx.lineWidth = Math.max(1, s / 128);
      ctx.setLineDash([Math.max(2, s / 42), Math.max(2, s / 42)]);
      ctx.beginPath();
      ctx.moveTo(s * 0.015, s * 0.12);
      ctx.lineTo(s * 0.015, s * 0.92);
      ctx.moveTo(s * 0.5, s * 0.12);
      ctx.lineTo(s * 0.5, s * 0.92);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Voxel crisp pixel bevel border
    if (getStyleRules(artStyle).blocky) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, s, Math.max(2, s / 16));
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, s - Math.max(2, s / 16), s, Math.max(2, s / 16));
    }
  });
}
