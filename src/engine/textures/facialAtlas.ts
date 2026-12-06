import { drawEyeFeature, drawEyebrowFeature, drawMouthFeature } from './faceFeatures';
import { EyeStyle, EyebrowStyle, MouthStyle } from '../../types/character';

/**
 * Generates an exportable 1024x1024 Facial Feature Sprite Atlas containing the full library
 * of eyes, eyebrows, and mouths with transparent background.
 */
export function generateFacialAtlasCanvas(primaryColor = '#2E6F95', browColor = '#3B2314'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 1024);

  const eyeStyles: EyeStyle[] = [
    'expressive', 'large_cartoon', 'anime', 'minimal', 'pixel', 'half_closed', 'determined', 'button',
  ];
  const browStyles: EyebrowStyle[] = [
    'natural', 'arched', 'thick', 'thin', 'angry', 'worried', 'pixel',
  ];
  const mouthStyles: MouthStyle[] = [
    'smile', 'grin', 'neutral', 'smirk', 'open_happy', 'sad', 'angry', 'surprised', 'comic_o',
  ];

  eyeStyles.forEach((st, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = col * 256 + 128;
    const y = row * 220 + 110;
    drawEyeFeature(ctx, st, x - 48, y, 36, primaryColor, -1, st === 'pixel');
    drawEyeFeature(ctx, st, x + 48, y, 36, primaryColor, 1, st === 'pixel');
  });

  browStyles.forEach((st, i) => {
    const x = (i % 4) * 256 + 128;
    const y = 500 + Math.floor(i / 4) * 110;
    drawEyebrowFeature(ctx, st, x - 44, y, 64, 1.1, browColor, -1, st === 'pixel');
    drawEyebrowFeature(ctx, st, x + 44, y, 64, 1.1, browColor, 1, st === 'pixel');
  });

  mouthStyles.forEach((st, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = col * 204 + 102;
    const y = 760 + row * 130;
    drawMouthFeature(ctx, st, x, y, 92, '#C96F63', false);
  });

  return canvas;
}
