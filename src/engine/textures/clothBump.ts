import { FabricPatternId } from '../../types/character';
import { getOrCreateTexture } from './textureCache';
import * as THREE from 'three';

/**
 * Generates a smooth, non-grid procedural grayscale micro-bump map for cloth weave / knit / leather.
 * Avoids bordered square tiles (which caused 32x32 square checkerboard artifacts in Standard PBR).
 */
export function createClothBumpTexture(pattern: FabricPatternId): THREE.Texture {
  return getOrCreateTexture(`bump:v2:${pattern}`, 256, 'linear', false, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);

    if (pattern === 'knit') {
      // Soft knit stitch waves without sharp tile borders
      const step = 12;
      ctx.strokeStyle = '#8A8A8A';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let y = 0; y < s; y += step) {
        for (let x = 0; x < s; x += step) {
          ctx.beginPath();
          ctx.moveTo(x + step * 0.22, y + step * 0.25);
          ctx.lineTo(x + step * 0.5, y + step * 0.75);
          ctx.lineTo(x + step * 0.78, y + step * 0.25);
          ctx.stroke();
        }
      }
    } else if (pattern === 'denim') {
      // Subtle diagonal twill micro-ridges
      ctx.strokeStyle = '#868686';
      ctx.lineWidth = 1.5;
      for (let i = -s; i < s * 2; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s * 0.5, s);
        ctx.stroke();
      }
    } else if (pattern === 'leather') {
      // Organic soft pebble ellipses
      for (let i = 0; i < 48; i++) {
        const x = ((i * 53 + 17) % 97) * 0.01 * s;
        const y = ((i * 41 + 29) % 97) * 0.01 * s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(136,136,136,0.35)' : 'rgba(120,120,120,0.35)';
        ctx.beginPath();
        ctx.ellipse(x, y, s * 0.05, s * 0.035, (i * 0.7) % Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Soft painterly cotton micro-dabs (zero rectangular grid lines!)
      for (let i = 0; i < 36; i++) {
        const x = ((i * 61 + 13) % 96) * 0.01 * s;
        const y = ((i * 37 + 23) % 96) * 0.01 * s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(133,133,133,0.28)' : 'rgba(123,123,123,0.28)';
        ctx.beginPath();
        ctx.arc(x, y, s * 0.06, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}
