import * as THREE from 'three';
import { BodyMetrics } from '../anatomy/bodyMetrics';

export interface BodyFitOptions {
  /** Project against the torso profile from hips through the base of the neck. */
  torso?: boolean;
  /** Project against the shoulder/deltoid spheres (stops sleeveless bleed). */
  shoulders?: boolean;
  /** Project against the arm capsules (sleeves). */
  arms?: boolean;
  /** Project against hip + leg capsules (bottoms/skirts). */
  legs?: boolean;
  /** Extra outward clearance so cloth sits clearly proud of the skin. */
  margin?: number;
}

interface Sphere { c: THREE.Vector3; r: number }
interface Capsule { a: THREE.Vector3; b: THREE.Vector3; r: number }

/**
 * Rest-space "shrinkwrap + offset" body fitting. Every garment/accessory vertex that
 * falls inside the actual body volume is projected outward to the body surface plus a
 * margin, so cloth adapts to ANY body type and skin can never poke through.
 */
export function applyBodyFit(group: THREE.Object3D, m: BodyMetrics, opts: BodyFitOptions = {}): void {
  const margin = opts.margin ?? 0.012;
  const spheres: Sphere[] = [];
  const capsules: Capsule[] = [];

  if (opts.shoulders) {
    for (const side of [-1, 1] as const) {
      spheres.push({
        c: new THREE.Vector3(side * m.shoulderX * 0.92, m.shoulderY - m.armRadius * 0.2, 0),
        r: m.armRadius * 1.32 + margin,
      });
    }
  }
  if (opts.arms) {
    for (const side of [-1, 1] as const) {
      const shoulder = new THREE.Vector3(side * m.shoulderX, m.shoulderY, 0);
      const elbow = new THREE.Vector3(side * m.shoulderX, m.shoulderY - m.upperArmLen, 0);
      const wrist = new THREE.Vector3(side * m.shoulderX, m.shoulderY - m.upperArmLen - m.forearmLen, 0);
      capsules.push({ a: shoulder, b: elbow, r: m.armRadius * 1.08 + margin });
      capsules.push({ a: elbow, b: wrist, r: m.armRadius * 0.9 + margin });
    }
  }
  if (opts.legs) {
    for (const side of [-1, 1] as const) {
      const hip = new THREE.Vector3(side * m.hipOffsetX, m.hipY, 0);
      const knee = new THREE.Vector3(side * m.hipOffsetX, m.hipY - m.thighLen, 0);
      const ankle = new THREE.Vector3(side * m.hipOffsetX, m.hipY - m.thighLen - m.shinLen, 0);
      capsules.push({ a: hip, b: knee, r: m.legRadius * 1.12 + margin });
      capsules.push({ a: knee, b: ankle, r: m.legRadius * 0.9 + margin });
    }
  }

  const torsoTop = m.hipY + m.torsoHeight;
  const radiiAt = (y: number): [number, number] => {
    const t = THREE.MathUtils.clamp((y - m.hipY) / m.torsoHeight, 0, 1);
    // Preserve the taper above the chest so fitted collars stay around the neck.
    const w = t < 0.45
      ? THREE.MathUtils.lerp(m.hipW, m.waistW, t / 0.45)
      : THREE.MathUtils.lerp(m.waistW, m.chestW, (t - 0.45) / 0.55);
    const trapezius = THREE.MathUtils.smoothstep(t, 0.81, 1);
    const neckWidth = Math.max(m.neckRadius * 1.15, m.chestW * 0.35);
    return [
      THREE.MathUtils.lerp(w, neckWidth, trapezius) + margin,
      THREE.MathUtils.lerp(m.torsoDepth, m.neckRadius * 1.11, trapezius) + margin,
    ];
  };

  const v = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ap = new THREE.Vector3();
  const closest = new THREE.Vector3();

  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();

  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!position) return;
    const toRoot = inv.clone().multiply(object.matrixWorld);
    const toLocal = toRoot.clone().invert();

    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(toRoot);

      for (let pass = 0; pass < 2; pass++) {
        if (opts.torso && v.y > m.hipY - 0.03 && v.y < torsoTop + 0.03) {
          const [wx, wz] = radiiAt(v.y);
          const n = (v.x / wx) ** 2 + (v.z / wz) ** 2;
          if (n < 1 && n > 1e-8) {
            const s = 1 / Math.sqrt(n);
            v.x *= s;
            v.z *= s;
          }
        }
        for (const s of spheres) {
          delta.copy(v).sub(s.c);
          const d = delta.length();
          if (d < s.r) {
            if (d < 1e-6) delta.set(0, 0, 1); else delta.divideScalar(d);
            v.copy(s.c).addScaledVector(delta, s.r);
          }
        }
        for (const c of capsules) {
          ab.copy(c.b).sub(c.a);
          ap.copy(v).sub(c.a);
          const t = THREE.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1);
          closest.copy(c.a).addScaledVector(ab, t);
          delta.copy(v).sub(closest);
          const d = delta.length();
          if (d < c.r) {
            if (d < 1e-6) delta.set(0, 0, 1); else delta.divideScalar(d);
            v.copy(closest).addScaledVector(delta, c.r);
          }
        }
      }

      v.applyMatrix4(toLocal);
      position.setXYZ(i, v.x, v.y, v.z);
    }

    // Smooth localized projection steps across connected vertices, then clamp back above body volume
    const idxAttr = object.geometry.getIndex();
    if (idxAttr && position.count >= 6 && position.count <= 25000) {
      const nb: number[][] = Array.from({ length: position.count }, () => []);
      for (let ti = 0; ti < idxAttr.count; ti += 3) {
        const a = idxAttr.getX(ti);
        const b = idxAttr.getX(ti + 1);
        const c = idxAttr.getX(ti + 2);
        nb[a].push(b, c);
        nb[b].push(a, c);
        nb[c].push(a, b);
      }
      const next = new Float32Array(position.count * 3);
      for (let sPass = 0; sPass < 2; sPass++) {
        for (let i = 0; i < position.count; i++) {
          const list = nb[i];
          const px = position.getX(i), py = position.getY(i), pz = position.getZ(i);
          if (list.length === 0) {
            next[i * 3] = px; next[i * 3 + 1] = py; next[i * 3 + 2] = pz;
            continue;
          }
          let ax = 0, ay = 0, az = 0;
          for (let k = 0; k < list.length; k++) {
            const ni = list[k];
            ax += position.getX(ni);
            ay += position.getY(ni);
            az += position.getZ(ni);
          }
          const invLen = 1 / list.length;
          v.set(
            px + (ax * invLen - px) * 0.22,
            py + (ay * invLen - py) * 0.22,
            pz + (az * invLen - pz) * 0.22
          ).applyMatrix4(toRoot);

          if (opts.torso && v.y > m.hipY - 0.03 && v.y < torsoTop + 0.03) {
            const [wx, wz] = radiiAt(v.y);
            const n = (v.x / wx) ** 2 + (v.z / wz) ** 2;
            if (n < 1 && n > 1e-8) {
              const s = 1 / Math.sqrt(n);
              v.x *= s;
              v.z *= s;
            }
          }
          for (const s of spheres) {
            delta.copy(v).sub(s.c);
            const d = delta.length();
            if (d < s.r) {
              if (d < 1e-6) delta.set(0, 0, 1); else delta.divideScalar(d);
              v.copy(s.c).addScaledVector(delta, s.r);
            }
          }
          for (const c of capsules) {
            ab.copy(c.b).sub(c.a);
            ap.copy(v).sub(c.a);
            const t = THREE.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1);
            closest.copy(c.a).addScaledVector(ab, t);
            delta.copy(v).sub(closest);
            const d = delta.length();
            if (d < c.r) {
              if (d < 1e-6) delta.set(0, 0, 1); else delta.divideScalar(d);
              v.copy(closest).addScaledVector(delta, c.r);
            }
          }
          v.applyMatrix4(toLocal);
          next[i * 3] = v.x;
          next[i * 3 + 1] = v.y;
          next[i * 3 + 2] = v.z;
        }
        for (let i = 0; i < position.count; i++) {
          position.setXYZ(i, next[i * 3], next[i * 3 + 1], next[i * 3 + 2]);
        }
      }
    }

    position.needsUpdate = true;
    object.geometry.computeVertexNormals();
    object.geometry.computeBoundingBox();
    object.geometry.computeBoundingSphere();
  });
}
