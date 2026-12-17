import * as THREE from 'three';
import type { CollisionValidationStatus } from '../../types/character';
import type { TorsoArmOverlaySnapshot } from './bodyCollisionPhysics';

const COLOR_CLEAR = 0x10b981; // emerald-500
const COLOR_PROXIMITY = 0xf59e0b; // amber-500
const COLOR_CONTACT = 0xf43f5e; // rose-500
const COLOR_TORSO = 0x0f766e; // teal-700

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _worldScale = new THREE.Vector3();

function statusColor(status: CollisionValidationStatus): number {
  if (status === 'contact') return COLOR_CONTACT;
  if (status === 'proximity') return COLOR_PROXIMITY;
  return COLOR_CLEAR;
}

/**
 * Lightweight, pre-allocated 3D visual debug overlay rendering the live torso collision
 * ellipsoids (pelvis, waist, chest), upper-limb capsules (upper arm, forearm, hand L/R),
 * and closest-point witness lines & markers for real-time torso-arm collision validation.
 */
export class TorsoArmCollisionOverlay {
  public readonly group: THREE.Group;

  private readonly torsoMeshes: THREE.Mesh[] = [];
  private readonly armMeshes: THREE.Mesh[] = [];
  private readonly armMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly witnessLines: THREE.Line[] = [];
  private readonly witnessLineMaterials: THREE.LineBasicMaterial[] = [];
  private readonly witnessArmMarkers: THREE.Mesh[] = [];
  private readonly witnessTorsoMarkers: THREE.Mesh[] = [];
  private readonly witnessMarkerMaterials: THREE.MeshBasicMaterial[] = [];

  private readonly sphereGeo: THREE.SphereGeometry;
  private readonly cylinderGeo: THREE.CylinderGeometry;
  private readonly markerGeo: THREE.SphereGeometry;
  private readonly torsoMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'TorsoArmCollisionOverlay';
    this.group.visible = false;
    this.group.renderOrder = 990;

    this.sphereGeo = new THREE.SphereGeometry(1, 16, 12);
    this.cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false);
    this.markerGeo = new THREE.SphereGeometry(0.014, 10, 8);

    this.torsoMat = new THREE.MeshBasicMaterial({
      color: COLOR_TORSO,
      wireframe: true,
      transparent: true,
      opacity: 0.34,
      depthTest: false,
    });

    // 3 torso ellipsoids (pelvis, waist, chest)
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(this.sphereGeo, this.torsoMat);
      m.renderOrder = 990;
      this.torsoMeshes.push(m);
      this.group.add(m);
    }

    // 6 upper-limb segments (3 left, 3 right)
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: COLOR_CLEAR,
        wireframe: true,
        transparent: true,
        opacity: 0.52,
        depthTest: false,
      });
      const m = new THREE.Mesh(this.cylinderGeo, mat);
      m.renderOrder = 991;
      this.armMaterials.push(mat);
      this.armMeshes.push(m);
      this.group.add(m);
    }

    // 2 closest-point witness connectors (left + right)
    for (let i = 0; i < 2; i++) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const lineMat = new THREE.LineBasicMaterial({
        color: COLOR_CLEAR,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.renderOrder = 992;
      this.witnessLines.push(line);
      this.witnessLineMaterials.push(lineMat);
      this.group.add(line);

      const markerMat = new THREE.MeshBasicMaterial({
        color: COLOR_CLEAR,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      });
      const armMarker = new THREE.Mesh(this.markerGeo, markerMat);
      const torsoMarker = new THREE.Mesh(this.markerGeo, markerMat);
      armMarker.renderOrder = 993;
      torsoMarker.renderOrder = 993;
      this.witnessMarkerMaterials.push(markerMat);
      this.witnessArmMarkers.push(armMarker);
      this.witnessTorsoMarkers.push(torsoMarker);
      this.group.add(armMarker, torsoMarker);
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public update(snapshot: TorsoArmOverlaySnapshot): void {
    // 1. Update torso ellipsoids
    for (let i = 0; i < this.torsoMeshes.length && i < snapshot.torsoEllipsoids.length; i++) {
      const item = snapshot.torsoEllipsoids[i];
      const mesh = this.torsoMeshes[i];
      item.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
      _pos.copy(item.centerLocal).applyMatrix4(item.matrixWorld);
      mesh.position.copy(_pos);
      mesh.quaternion.copy(_worldQuat);
      mesh.scale.set(
        Math.max(0.01, item.radii.x * _worldScale.x),
        Math.max(0.01, item.radii.y * _worldScale.y),
        Math.max(0.01, item.radii.z * _worldScale.z)
      );
    }

    // 2. Update upper-limb capsules
    for (let i = 0; i < this.armMeshes.length && i < snapshot.armCapsules.length; i++) {
      const cap = snapshot.armCapsules[i];
      const mesh = this.armMeshes[i];
      const mat = this.armMaterials[i];

      _dir.subVectors(cap.b, cap.a);
      const len = Math.max(0.01, _dir.length());
      _mid.addVectors(cap.a, cap.b).multiplyScalar(0.5);
      _dir.divideScalar(len);
      _quat.setFromUnitVectors(UP_AXIS, _dir);

      const avgR = Math.max(0.012, 0.5 * (cap.r0 + cap.r1));
      mesh.position.copy(_mid);
      mesh.quaternion.copy(_quat);
      _scale.set(avgR, len, avgR);
      mesh.scale.copy(_scale);

      mat.color.setHex(statusColor(cap.status));
      mat.opacity = cap.status === 'contact' ? 0.82 : cap.status === 'proximity' ? 0.68 : 0.42;
    }

    // 3. Update closest-point witness lines & spheres
    for (let i = 0; i < 2; i++) {
      const w = snapshot.witnesses[i];
      const line = this.witnessLines[i];
      const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, w.armPoint.x, w.armPoint.y, w.armPoint.z);
      posAttr.setXYZ(1, w.torsoPoint.x, w.torsoPoint.y, w.torsoPoint.z);
      posAttr.needsUpdate = true;
      line.geometry.computeBoundingSphere();

      const col = statusColor(w.status);
      this.witnessLineMaterials[i].color.setHex(col);
      this.witnessMarkerMaterials[i].color.setHex(col);
      this.witnessArmMarkers[i].position.copy(w.armPoint);
      this.witnessTorsoMarkers[i].position.copy(w.torsoPoint);

      const showMarkers = w.status !== 'clear' || w.clearanceMeters < 0.08;
      this.witnessArmMarkers[i].visible = showMarkers;
      this.witnessTorsoMarkers[i].visible = showMarkers;
      line.visible = showMarkers;
    }
  }

  public dispose(): void {
    this.sphereGeo.dispose();
    this.cylinderGeo.dispose();
    this.markerGeo.dispose();
    this.torsoMat.dispose();
    for (const m of this.armMaterials) m.dispose();
    for (const m of this.witnessLineMaterials) m.dispose();
    for (const m of this.witnessMarkerMaterials) m.dispose();
    for (const l of this.witnessLines) l.geometry.dispose();
  }
}
