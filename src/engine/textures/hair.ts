import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId, HairTextureType, MaterialSettings } from '../../types/character';
import { getOrCreateTexture } from './textureCache';

/**
 * Subtle grayscale strand grain multiplied by the hair's vertex/base color.
 * It adds directional readability without adding geometry or external assets.
 */
export function createHairStrandTexture(params: {
  texture: HairTextureType;
  artStyle: ArtStyleId;
  resolution: MaterialSettings['textureResolution'];
  filter: 'nearest' | 'linear';
}): THREE.Texture {
  const size = getStyleRules(params.artStyle).blocky ? 64 : Math.min(256, params.resolution);
  const key = JSON.stringify(params);
  const texture = getOrCreateTexture(`hair-strands:${key}`, size, params.filter, true, (ctx, s) => {
    ctx.fillStyle = '#f4f2ef';
    ctx.fillRect(0, 0, s, s);
    const count = params.texture === 'coily' ? 46 : params.texture === 'curly' ? 40 : 34;
    const step = s / count;
    const waveAmplitude = params.texture === 'straight'
      ? s * 0.002
      : params.texture === 'wavy'
        ? s * 0.012
        : s * 0.022;
    const waveFrequency = params.texture === 'coily' ? 10 : params.texture === 'curly' ? 7 : 3;

    ctx.lineCap = 'round';
    for (let i = 0; i <= count; i++) {
      const x = i * step;
      const phase = (i % 3) * 0.7;
      ctx.beginPath();
      for (let y = -4; y <= s + 4; y += 3) {
        const wave = Math.sin((y / s) * Math.PI * waveFrequency + phase) * waveAmplitude;
        const px = x + wave;
        if (y === -4) ctx.moveTo(px, y);
        else ctx.lineTo(px, y);
      }
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(70,62,58,0.13)' : 'rgba(92,82,76,0.08)';
      ctx.lineWidth = Math.max(1, step * (i % 4 === 0 ? 0.2 : 0.11));
      ctx.stroke();

      if (i % 4 === 1) {
        ctx.beginPath();
        for (let y = -4; y <= s + 4; y += 3) {
          const wave = Math.sin((y / s) * Math.PI * waveFrequency + phase) * waveAmplitude;
          const px = x + wave + step * 0.24;
          if (y === -4) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.lineWidth = Math.max(1, step * 0.08);
        ctx.stroke();
      }
    }
  });
  texture.repeat.set(1.5, 1.5);
  return texture;
}
