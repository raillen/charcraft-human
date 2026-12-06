import * as THREE from 'three';

export function buildSmoothOutlineGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = source.clone();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (!pos || !norm) return geo;

  const accum = new Map<string, [number, number, number]>();
  const keyOf = (i: number) =>
    `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;

  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    const cur = accum.get(k);
    if (cur) {
      cur[0] += norm.getX(i);
      cur[1] += norm.getY(i);
      cur[2] += norm.getZ(i);
    } else {
      accum.set(k, [norm.getX(i), norm.getY(i), norm.getZ(i)]);
    }
  }

  const smoothNorms = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = accum.get(keyOf(i))!;
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    smoothNorms[i * 3] = v[0] / len;
    smoothNorms[i * 3 + 1] = v[1] / len;
    smoothNorms[i * 3 + 2] = v[2] / len;
  }
  geo.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothNorms, 3));
  return geo;
}

/**
 * Creates a smooth inverted-hull ink outline material with subtle distance-aware width clamping.
 */
export function createOutlineMaterial(thickness: number, colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: /* glsl */ `
      #include <skinning_pars_vertex>
      attribute vec3 aSmoothNormal;
      uniform float uThickness;
      void main() {
        vec3 objectNormal = length(aSmoothNormal) > 0.01 ? aSmoothNormal : normal;
        vec3 transformed = vec3(position);
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>

        vec4 mvPos = modelViewMatrix * vec4(transformed, 1.0);
        float distScale = clamp(length(mvPos.xyz) * 0.28, 0.55, 1.35);
        vec3 n = normalize(objectNormal);
        vec3 pos = transformed + n * (uThickness * distScale);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
}
