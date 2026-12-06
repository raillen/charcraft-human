import * as THREE from 'three';
import { ShaderParams } from '../../types/character';
import { SceneLightState } from './types';
import { shaderIdToMode } from './shaderMode';

export function updateShaderUniformsOnTree(
  root: THREE.Object3D,
  shader: ShaderParams,
  elapsedSeconds: number,
  lightState?: SceneLightState
): void {
  const mode = shaderIdToMode(shader.activeShader);
  const isRetroPs1 = shader.activeShader === 'retro_ps1';
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.ShaderMaterial && mat.userData.isCustomShader) {
        const u = mat.uniforms;
        u.uMode.value = mode;
        u.uLightIntensity.value = shader.lightIntensity;
        u.uShadowSteps.value = shader.shadowSteps;
        u.uSaturation.value = shader.saturation;
        u.uContrast.value = shader.contrast;
        u.uDithering.value = shader.dithering;
        u.uGrain.value = shader.grain;
        u.uPosterize.value = shader.posterize;
        u.uSpecular.value = shader.specularStrength;
        u.uVirtualRes.value = shader.virtualResolution;
        u.uAoStrength.value = shader.aoStrength;
        u.uVertexSnap.value = isRetroPs1 ? Math.max(0.25, shader.ps1VertexSnap) : 0.0;
        u.uAffineWarp.value = isRetroPs1 ? shader.ps1AffineWarp : 0.0;
        u.uJitter.value = isRetroPs1 ? shader.ps1Jitter : 0.0;
        u.uTime.value = elapsedSeconds;
        if (lightState) {
          (u.uLightDir.value as THREE.Vector3).copy(lightState.keyDir);
          (u.uKeyColor.value as THREE.Color).copy(lightState.keyColor);
          (u.uFillSkyColor.value as THREE.Color).copy(lightState.fillSkyColor);
          (u.uFillGroundColor.value as THREE.Color).copy(lightState.fillGroundColor);
          (u.uRimColor.value as THREE.Color).copy(lightState.rimColor);
        }
      }
    }
  });
}
