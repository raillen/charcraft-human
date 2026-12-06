import * as THREE from 'three';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { HumanoidRig } from '../rigSystem';

export interface ClothCollisionState {
  starts: THREE.Vector4[];
  ends: THREE.Vector4[];
  radii: number[];
}

/** Four capsules: left/right thigh and left/right shin. */
export function createClothCollisionState(): ClothCollisionState {
  return {
    starts: Array.from({ length: 4 }, () => new THREE.Vector4()),
    ends: Array.from({ length: 4 }, () => new THREE.Vector4()),
    radii: [0, 0, 0, 0],
  };
}

const COLLISION_GLSL = /* glsl */ `
  uniform vec4 uLegCapsuleStart[4];
  uniform vec4 uLegCapsuleEnd[4];
  uniform float uLegCapsuleRadius[4];
  uniform float uClothHipY;

  vec3 pushOutsideCapsule(vec3 p, vec3 a, vec3 b, float radius) {
    vec3 ab = b - a;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.00001), 0.0, 1.0);
    vec3 closest = a + ab * t;
    vec3 delta = p - closest;
    float distanceToAxis = length(delta);
    float clearance = radius + 0.014;
    if (distanceToAxis >= clearance) return p;

    // Keep the correction on the garment's exterior. A front panel must never
    // be pushed behind the leg (and vice versa) merely because that is shorter.
    vec3 radial = normalize(vec3(position.x, 0.0, position.z) + vec3(0.00001, 0.0, 0.0));
    vec3 direction = distanceToAxis > 0.0001
      ? delta / distanceToAxis
      : radial;
    if (dot(direction, radial) < 0.12) direction = radial;
    direction = normalize(mix(direction, radial, 0.78));
    return closest + direction * clearance;
  }

  vec3 resolveSkirtLegCollision(vec3 p) {
    if (p.y > uClothHipY + 0.045) return p;
    for (int pass = 0; pass < 2; pass++) {
      for (int i = 0; i < 4; i++) {
        p = pushOutsideCapsule(
          p,
          uLegCapsuleStart[i].xyz,
          uLegCapsuleEnd[i].xyz,
          uLegCapsuleRadius[i]
        );
      }
    }
    return p;
  }
`;

/** Adds post-skinning leg clearance to PBR, custom toon and outline materials. */
export function attachClothLegCollision(
  material: THREE.Material,
  state: ClothCollisionState,
  hipY: number
): void {
  if (material.userData.clothLegCollision) return;
  const uniforms: Record<string, THREE.IUniform> = {
    uLegCapsuleStart: { value: state.starts },
    uLegCapsuleEnd: { value: state.ends },
    uLegCapsuleRadius: { value: state.radii },
    uClothHipY: { value: hipY },
  };
  material.userData.clothLegCollision = true;
  material.userData.clothCollisionState = state;
  material.userData.clothCollisionHipY = hipY;

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `${COLLISION_GLSL}\n${shader.vertexShader}`.replace(
      '#include <skinning_vertex>',
      `#include <skinning_vertex>
       transformed = resolveSkirtLegCollision(transformed);`
    );
  };

  if (material instanceof THREE.ShaderMaterial) {
    Object.assign(material.uniforms, uniforms);
    material.vertexShader = `${COLLISION_GLSL}\n${material.vertexShader}`.replace(
      '#include <skinning_vertex>',
      `#include <skinning_vertex>
       transformed = resolveSkirtLegCollision(transformed);`
    );
    material.needsUpdate = true;
  } else {
    material.onBeforeCompile = patch;
    material.needsUpdate = true;
  }
  material.customProgramCacheKey = () => 'polyforge-skirt-leg-collision-v1';
}

const worldA = new THREE.Vector3();
const worldB = new THREE.Vector3();

/** Refreshes capsules in the rig root's rest/world space after every pose update. */
export function updateClothLegCollision(
  state: ClothCollisionState,
  rig: HumanoidRig,
  metrics: BodyMetrics
): void {
  rig.root.updateMatrixWorld(true);
  const capsules = [
    [rig.thighL, rig.shinL, metrics.legRadius * 1.28],
    [rig.shinL, rig.footL, metrics.legRadius * 1.08],
    [rig.thighR, rig.shinR, metrics.legRadius * 1.28],
    [rig.shinR, rig.footR, metrics.legRadius * 1.08],
  ] as const;
  for (let i = 0; i < capsules.length; i++) {
    const [from, to, radius] = capsules[i];
    from.getWorldPosition(worldA);
    to.getWorldPosition(worldB);
    rig.root.worldToLocal(worldA);
    rig.root.worldToLocal(worldB);
    state.starts[i].set(worldA.x, worldA.y, worldA.z, 1);
    state.ends[i].set(worldB.x, worldB.y, worldB.z, 1);
    state.radii[i] = radius;
  }
}


/** Refreshes each registered collision state once per frame. */
export function updateRegisteredClothCollisions(
  root: THREE.Object3D,
  rig: HumanoidRig,
  metrics: BodyMetrics
): void {
  const visited = new Set<ClothCollisionState>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const state = material.userData.clothCollisionState as ClothCollisionState | undefined;
      if (!state || visited.has(state)) continue;
      visited.add(state);
      updateClothLegCollision(state, rig, metrics);
    }
  });
}
