import { getOrCreateTexture } from './textureCache';
import * as THREE from 'three';

/**
 * Generates a smooth studio sculpted MatCap ceramic/clay reflection sphere.
 */
export function createMatCapTexture(): THREE.Texture {
  return getOrCreateTexture('matcap:studio_ceramic_v2', 256, 'linear', true, (ctx, s) => {
    ctx.fillStyle = '#252A34';
    ctx.fillRect(0, 0, s, s);

    const base = ctx.createRadialGradient(s * 0.35, s * 0.3, s * 0.03, s * 0.5, s * 0.5, s * 0.5);
    base.addColorStop(0, '#FFFFFF');
    base.addColorStop(0.22, '#E4EAF2');
    base.addColorStop(0.54, '#8A98AE');
    base.addColorStop(0.84, '#3F495C');
    base.addColorStop(1, '#1B202A');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.5, s * 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Warm rim bounce on bottom-right
    const rim = ctx.createRadialGradient(s * 0.74, s * 0.76, s * 0.02, s * 0.7, s * 0.72, s * 0.3);
    rim.addColorStop(0, 'rgba(255, 224, 184, 0.58)');
    rim.addColorStop(1, 'rgba(255, 224, 184, 0)');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.5, s * 0.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

/**
 * Soft radial contact shadow texture placed beneath the character's feet.
 */
export function createContactShadowTexture(): THREE.Texture {
  const tex = getOrCreateTexture('contact_shadow', 256, 'linear', true, (ctx, s) => {
    const grad = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.04, s * 0.5, s * 0.5, s * 0.48);
    grad.addColorStop(0, 'rgba(15, 20, 30, 0.54)');
    grad.addColorStop(0.5, 'rgba(15, 20, 30, 0.22)');
    grad.addColorStop(1, 'rgba(15, 20, 30, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
