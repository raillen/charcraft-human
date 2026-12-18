import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

const gauss = (x: number, center: number, sigma: number): number => {
  const d = (x - center) / Math.max(sigma, 1e-5);
  return Math.exp(-0.5 * d * d);
};

const compactAdjCache = new WeakMap<Uint32Array, Int32Array[]>();

function getCompactAdjacency(vertCount: number, indices: Uint32Array): Int32Array[] {
  const cached = compactAdjCache.get(indices);
  if (cached && cached.length === vertCount) return cached;
  const sets: Array<Set<number>> = Array.from({ length: vertCount }, () => new Set<number>());
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    sets[a].add(b); sets[a].add(c);
    sets[b].add(a); sets[b].add(c);
    sets[c].add(a); sets[c].add(b);
  }
  const adj = sets.map((s) => Int32Array.from(s));
  compactAdjCache.set(indices, adj);
  return adj;
}

export interface BoneWeightMaps {
  head: Float32Array;
  neck: Float32Array;
  chest: Float32Array;
  spineLow: Float32Array;
  pelvis: Float32Array;
  breastL: Float32Array;
  breastR: Float32Array;
  clavicleL: Float32Array;
  clavicleR: Float32Array;
  shoulderCapL: Float32Array;
  shoulderCapR: Float32Array;
  upperArmL: Float32Array;
  upperArmR: Float32Array;
  forearmL: Float32Array;
  forearmR: Float32Array;
  handL: Float32Array;
  handR: Float32Array;
  thighL: Float32Array;
  thighR: Float32Array;
  shinL: Float32Array;
  shinR: Float32Array;
  footL: Float32Array;
  footR: Float32Array;
}

export interface FingerBoneInfo {
  side: -1 | 1;
  digit: number; // 0..4
  seg: number; // 0..2
  head: [number, number, number];
  tail: [number, number, number];
  weights: Float32Array;
}

export function buildBoneWeightMaps(
  compactCount: number,
  map: Int32Array,
  weights: Record<string, Array<[number, number]>> | null
): BoneWeightMaps {
  const mk = () => new Float32Array(compactCount);
  const maps: BoneWeightMaps = {
    head: mk(),
    neck: mk(),
    chest: mk(),
    spineLow: mk(),
    pelvis: mk(),
    breastL: mk(),
    breastR: mk(),
    clavicleL: mk(),
    clavicleR: mk(),
    shoulderCapL: mk(),
    shoulderCapR: mk(),
    upperArmL: mk(),
    upperArmR: mk(),
    forearmL: mk(),
    forearmR: mk(),
    handL: mk(),
    handR: mk(),
    thighL: mk(),
    thighR: mk(),
    shinL: mk(),
    shinR: mk(),
    footL: mk(),
    footR: mk(),
  };
  if (!weights) return maps;

  const addTo = (dst: Float32Array, mhBone: string, scale = 1) => {
    const pairs = weights[mhBone];
    if (!pairs) return;
    for (const [gi, w] of pairs) {
      const ci = map[gi];
      if (ci >= 0 && ci < compactCount) dst[ci] += w * scale;
    }
  };

  for (const b of [
    'head', 'jaw', 'eye.L', 'eye.R', 'oculi01.L', 'oculi01.R',
    'orbicularis03.L', 'orbicularis03.R', 'orbicularis04.L', 'orbicularis04.R',
    'oris01', 'oris03.L', 'oris03.R', 'oris05', 'oris07.L', 'oris07.R',
    'risorius03.L', 'risorius03.R', 'special05.L', 'special05.R',
    'levator05.L', 'levator05.R', 'levator06.L', 'levator06.R',
    'tongue00', 'tongue01', 'tongue02', 'tongue03', 'tongue04',
    'tongue05.L', 'tongue05.R', 'tongue06.L', 'tongue06.R', 'tongue07.L', 'tongue07.R',
  ]) addTo(maps.head, b);

  for (const b of ['neck01', 'neck02', 'neck03']) addTo(maps.neck, b);
  for (const b of ['spine01', 'spine02', 'special04']) addTo(maps.chest, b);
  for (const b of ['spine03', 'spine04', 'spine05']) addTo(maps.spineLow, b);
  for (const b of ['root', 'pelvis.L', 'pelvis.R']) addTo(maps.pelvis, b);
  addTo(maps.breastL, 'breast.L');
  addTo(maps.breastR, 'breast.R');

  for (const s of ['L', 'R'] as const) {
    addTo(maps[`clavicle${s}`], `clavicle.${s}`);
    // Split shoulder01 consistently with skinWeights (25% clavicle / 75% deltoid cap)
    addTo(maps[`clavicle${s}`], `shoulder01.${s}`, 0.25);
    addTo(maps[`shoulderCap${s}`], `shoulder01.${s}`, 1.0);
    addTo(maps[`upperArm${s}`], `shoulder01.${s}`, 0.75);
    addTo(maps[`upperArm${s}`], `upperarm01.${s}`);
    addTo(maps[`upperArm${s}`], `upperarm02.${s}`);
    addTo(maps[`forearm${s}`], `lowerarm01.${s}`);
    addTo(maps[`forearm${s}`], `lowerarm02.${s}`);
    for (const hb of [`wrist.${s}`, `metacarpal1.${s}`, `metacarpal2.${s}`, `metacarpal3.${s}`, `metacarpal4.${s}`]) {
      addTo(maps[`hand${s}`], hb);
    }
    for (let f = 1; f <= 5; f++) {
      for (let k = 1; k <= 3; k++) {
        addTo(maps[`hand${s}`], `finger${f}-${k}.${s}`);
      }
    }
    addTo(maps[`thigh${s}`], `upperleg01.${s}`);
    addTo(maps[`thigh${s}`], `upperleg02.${s}`);
    addTo(maps[`shin${s}`], `lowerleg01.${s}`);
    addTo(maps[`shin${s}`], `lowerleg02.${s}`);
    addTo(maps[`foot${s}`], `foot.${s}`);
    for (let t = 1; t <= 5; t++) {
      for (let k = 1; k <= 3; k++) {
        addTo(maps[`foot${s}`], `toe${t}-${k}.${s}`);
      }
    }
  }
  return maps;
}

const HELPER_KNN = 6;

interface HelperTransferTable {
  helperGlobals: Uint32Array;
  neighborCompact: Uint32Array;
  neighborWeights: Float32Array;
}

const helperTransferCache = new WeakMap<Float32Array, HelperTransferTable>();

/**
 * Precomputes a static K=6 inverse-distance-weighted mapping from every unmorphed
 * `base.obj` helper vertex (`helper-tights`, `helper-skirt`, `helper-hair`, eye
 * helpers, skeleton joint cubes) to its nearest compact body vertices.
 *
 * Built once in ~4ms using a uniform spatial hash grid; applying body sculpt deltas
 * to all ~5,778 helper vertices then takes <0.15ms per bake and keeps clothing &
 * joint cubes in exact continuous C2 lockstep with the sculpted body surface.
 */
function getOrBuildHelperTransferTable(
  baseFullPositions: Float32Array,
  globalToCompact: Int32Array,
  compactToGlobal: Int32Array
): HelperTransferTable {
  const cached = helperTransferCache.get(baseFullPositions);
  if (cached) return cached;

  const fullCount = baseFullPositions.length / 3;
  const compactCount = compactToGlobal.length;
  const cellSize = 0.45; // decimeters (~4.5 cm)
  const invCell = 1 / cellSize;

  const grid = new Map<number, number[]>();
  const hashCell = (cx: number, cy: number, cz: number): number =>
    ((cx + 512) & 1023) | (((cy + 512) & 1023) << 10) | (((cz + 512) & 1023) << 20);

  const bodyX = new Float32Array(compactCount);
  const bodyY = new Float32Array(compactCount);
  const bodyZ = new Float32Array(compactCount);

  for (let ci = 0; ci < compactCount; ci++) {
    const go = compactToGlobal[ci] * 3;
    const x = baseFullPositions[go];
    const y = baseFullPositions[go + 1];
    const z = baseFullPositions[go + 2];
    bodyX[ci] = x;
    bodyY[ci] = y;
    bodyZ[ci] = z;
    const key = hashCell(
      Math.floor(x * invCell),
      Math.floor(y * invCell),
      Math.floor(z * invCell)
    );
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(ci);
  }

  const helperList: number[] = [];
  for (let gi = 0; gi < fullCount; gi++) {
    if (globalToCompact[gi] < 0) helperList.push(gi);
  }

  const helperCount = helperList.length;
  const helperGlobals = new Uint32Array(helperList);
  const neighborCompact = new Uint32Array(helperCount * HELPER_KNN);
  const neighborWeights = new Float32Array(helperCount * HELPER_KNN);

  const bestIdx = new Int32Array(HELPER_KNN);
  const bestDist2 = new Float64Array(HELPER_KNN);
  const eps2 = 0.025 * 0.025; // ~2.5mm smoothing kernel in decimeter base units

  const insertCandidate = (ci: number, d2: number) => {
    if (d2 >= bestDist2[HELPER_KNN - 1]) return;
    let pos = HELPER_KNN - 1;
    while (pos > 0 && d2 < bestDist2[pos - 1]) {
      bestDist2[pos] = bestDist2[pos - 1];
      bestIdx[pos] = bestIdx[pos - 1];
      pos--;
    }
    bestDist2[pos] = d2;
    bestIdx[pos] = ci;
  };

  for (let hi = 0; hi < helperCount; hi++) {
    const gi = helperGlobals[hi];
    const go = gi * 3;
    const hx = baseFullPositions[go];
    const hy = baseFullPositions[go + 1];
    const hz = baseFullPositions[go + 2];
    const gcx = Math.floor(hx * invCell);
    const gcy = Math.floor(hy * invCell);
    const gcz = Math.floor(hz * invCell);

    bestIdx.fill(0);
    bestDist2.fill(Infinity);

    let found = 0;
    for (let ring = 0; ring <= 4; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dy = -ring; dy <= ring; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (ring > 0 && Math.abs(dx) < ring && Math.abs(dy) < ring && Math.abs(dz) < ring) {
              continue;
            }
            const bucket = grid.get(hashCell(gcx + dx, gcy + dy, gcz + dz));
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const ci = bucket[b];
              const vx = bodyX[ci] - hx;
              const vy = bodyY[ci] - hy;
              const vz = bodyZ[ci] - hz;
              const d2 = vx * vx + vy * vy + vz * vz;
              insertCandidate(ci, d2);
              found++;
            }
          }
        }
      }
      if (found >= HELPER_KNN) {
        const ringBound = ring * cellSize;
        if (bestDist2[HELPER_KNN - 1] <= ringBound * ringBound) break;
      }
    }

    // Fallback scan for any outlier helper vertex further than 4 cells from skin
    if (!Number.isFinite(bestDist2[HELPER_KNN - 1])) {
      for (let ci = 0; ci < compactCount; ci++) {
        const vx = bodyX[ci] - hx;
        const vy = bodyY[ci] - hy;
        const vz = bodyZ[ci] - hz;
        insertCandidate(ci, vx * vx + vy * vy + vz * vz);
      }
    }

    const baseOut = hi * HELPER_KNN;
    let wSum = 0;
    for (let k = 0; k < HELPER_KNN; k++) {
      const w = 1 / (bestDist2[k] + eps2);
      neighborCompact[baseOut + k] = bestIdx[k];
      neighborWeights[baseOut + k] = w;
      wSum += w;
    }
    const invSum = wSum > 0 ? 1 / wSum : 1 / HELPER_KNN;
    for (let k = 0; k < HELPER_KNN; k++) {
      neighborWeights[baseOut + k] *= invSum;
    }
  }

  const table: HelperTransferTable = {
    helperGlobals,
    neighborCompact,
    neighborWeights,
  };
  helperTransferCache.set(baseFullPositions, table);
  return table;
}

/**
 * Transfers a compact body vertex displacement field (`positions - preSculptCompact`)
 * smoothly onto all `full` helper vertices (`helper-tights`, `helper-skirt`,
 * `helper-hair`, eye helpers, and skeleton joint cubes).
 */
export function syncHm08HelpersFromCompactDelta(
  compactPositions: Float32Array,
  preSculptCompact: Float32Array,
  full: Float32Array,
  compactToGlobal: Int32Array,
  baseFullPositions?: Float32Array,
  globalToCompact?: Int32Array
): void {
  const compactCount = compactToGlobal.length;
  const fullCount = full.length / 3;
  for (let ci = 0; ci < compactCount; ci++) {
    const go = compactToGlobal[ci] * 3;
    const co = ci * 3;
    full[go] = compactPositions[co];
    full[go + 1] = compactPositions[co + 1];
    full[go + 2] = compactPositions[co + 2];
  }

  const bodyDelta = new Float32Array(compactCount * 3);
  for (let i = 0; i < compactCount * 3; i++) {
    bodyDelta[i] = compactPositions[i] - preSculptCompact[i];
  }

  let table: HelperTransferTable;
  if (baseFullPositions && globalToCompact) {
    table = getOrBuildHelperTransferTable(baseFullPositions, globalToCompact, compactToGlobal);
  } else {
    const g2c = new Int32Array(fullCount).fill(-1);
    for (let ci = 0; ci < compactCount; ci++) g2c[compactToGlobal[ci]] = ci;
    table = getOrBuildHelperTransferTable(full, g2c, compactToGlobal);
  }

  const { helperGlobals, neighborCompact, neighborWeights } = table;
  const helperCount = helperGlobals.length;
  for (let hi = 0; hi < helperCount; hi++) {
    const go = helperGlobals[hi] * 3;
    const baseK = hi * HELPER_KNN;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (let k = 0; k < HELPER_KNN; k++) {
      const co = neighborCompact[baseK + k] * 3;
      const w = neighborWeights[baseK + k];
      dx += bodyDelta[co] * w;
      dy += bodyDelta[co + 1] * w;
      dz += bodyDelta[co + 2] * w;
    }
    full[go] += dx;
    full[go + 1] += dy;
    full[go + 2] += dz;
  }
}

function resolveTorsoShapeOffsets(shape: CharacterConfig['body']['torsoShape']) {
  switch (shape) {
    case 'athletic':
      return { shoulder: 1.015, chest: 1.03, waist: 0.985, hip: 0.98, glute: 0.02 };
    case 'broad':
      return { shoulder: 1.06, chest: 1.06, waist: 1.05, hip: 1.03, glute: 0.04 };
    case 'pear':
      return { shoulder: 0.94, chest: 0.95, waist: 0.94, hip: 1.08, glute: 0.14 };
    case 'compact':
      return { shoulder: 1.0, chest: 1.02, waist: 1.05, hip: 1.03, glute: 0.05 };
    default:
      return { shoulder: 1.0, chest: 1.0, waist: 1.0, hip: 1.0, glute: 0.0 };
  }
}

/**
 * Applies anatomically coherent regional body & facial sculpting to MakeHuman
 * `compact` body vertices, then transfers the exact continuous C2 displacement
 * field onto all `full` helper vertices (`helper-tights`, `helper-skirt`,
 * `helper-hair`, eye helpers, and skeleton joint cubes) so clothing and rig
 * joints track every anatomical contour seamlessly.
 *
 * Input coordinates are normalized meters (feet near y=0, pelvis/ankles centered near Z=0).
 */
export function applyAnatomicalSculpting(
  positions: Float32Array,
  full: Float32Array,
  compactToGlobal: Int32Array,
  joints: Record<string, [number, number, number]>,
  maps: BoneWeightMaps,
  config: CharacterConfig,
  baseFullPositions?: Float32Array,
  globalToCompact?: Int32Array,
  compactIndices?: Uint32Array
): void {
  const { body, head, eyes } = config;
  const compactCount = positions.length / 3;
  const fullCount = full.length / 3;

  // Snapshot pre-sculpt compact body positions for exact helper displacement transfer
  const preSculptCompact = new Float32Array(positions);

  const j = (k: string, fb: [number, number, number]): [number, number, number] => joints[k] ?? fb;

  const pelvisC = j('spine05____head', [0, 0.92, 0]);
  const spineLowC = j('spine03____head', [0, 1.05, 0]);
  const chestC = j('spine01____head', [0, 1.29, 0]);
  const neckBaseC = j('neck01____head', [0, 1.44, 0]);
  const headBaseC = j('head____head', [0, 1.54, 0]);
  const headTopC = j('head____tail', [0, 1.71, 0]);
  const eyeLC = j('eye.L____head', [0.032, 1.58, 0.11]);
  const eyeRC = j('eye.R____head', [-0.032, 1.58, 0.11]);

  const clavL = j('clavicle.L____head', [0.028, 1.38, 0.05]);
  const upArmL = j('upperarm01.L____head', [0.17, 1.40, 0]);
  const upArmR = j('upperarm01.R____head', [-0.17, 1.40, 0]);
  const lowArmL = j('lowerarm01.L____head', [0.31, 1.21, 0]);
  const lowArmR = j('lowerarm01.R____head', [-0.31, 1.21, 0]);
  const wristL = j('wrist.L____head', [0.43, 1.09, 0.16]);
  const wristR = j('wrist.R____head', [-0.43, 1.09, 0.16]);

  const hipL = j('upperleg01.L____head', [0.11, 0.89, 0]);
  const hipR = j('upperleg01.R____head', [-0.11, 0.89, 0]);
  const kneeL = j('lowerleg01.L____head', [0.15, 0.48, 0.02]);
  const kneeR = j('lowerleg01.R____head', [-0.15, 0.48, 0.02]);
  const ankleL = j('foot.L____head', [0.21, 0.08, -0.01]);
  const ankleR = j('foot.R____head', [-0.21, 0.08, -0.01]);
  const breastTailL = j('breast.L____tail', [0.08, 1.24, 0.15]);
  const breastTailR = j('breast.R____tail', [-0.08, 1.24, 0.15]);

  const hipY = (hipL[1] + hipR[1]) * 0.5;
  const kneeY = (kneeL[1] + kneeR[1]) * 0.5;
  const ankleY = (ankleL[1] + ankleR[1]) * 0.5;
  const shoulderY = (upArmL[1] + upArmR[1]) * 0.5;
  const neckY = neckBaseC[1];
  const headY = headBaseC[1];
  const headH = Math.max(0.14, headTopC[1] - headBaseC[1]);

  // True anatomical torso landmarks (pelvis ~0.93m, narrowest waist ~1.09m, ribcage ~1.22m, chest ~1.31m)
  const torsoSpan = Math.max(0.24, neckY - pelvisC[1]);
  const waistY = pelvisC[1] + torsoSpan * 0.34;
  const ribY = pelvisC[1] + torsoSpan * 0.58;
  const chestY = pelvisC[1] + torsoSpan * 0.77;

  // Spine Z centerline helper along Y
  const spineZAt = (y: number): number => {
    if (y <= pelvisC[1]) return pelvisC[2];
    if (y <= spineLowC[1]) {
      const t = (y - pelvisC[1]) / Math.max(1e-4, spineLowC[1] - pelvisC[1]);
      return pelvisC[2] * (1 - t) + spineLowC[2] * t;
    }
    if (y <= chestC[1]) {
      const t = (y - spineLowC[1]) / Math.max(1e-4, chestC[1] - spineLowC[1]);
      return spineLowC[2] * (1 - t) + chestC[2] * t;
    }
    if (y <= neckY) {
      const t = (y - chestC[1]) / Math.max(1e-4, neckY - chestC[1]);
      return chestC[2] * (1 - t) + neckBaseC[2] * t;
    }
    return neckBaseC[2];
  };

  const shapeMul = resolveTorsoShapeOffsets(body.torsoShape);
  const isFem = body.gender === 'feminine';
  const isMasc = body.gender === 'masculine';
  const genderMasc = isMasc ? 1 : isFem ? 0 : 0.5;
  const isAdultLike = body.age !== 'baby' && body.age !== 'child';
  const phenotypeStrength = isAdultLike ? 1 : 0.25;
  const postureStrength = body.age === 'elder' ? 0.35 : 1.0;

  const buildNorm = clamp(body.build, 0, 1);
  const musc = clamp(body.musculature, 0, 1);
  const muscDef = clamp(body.muscleDefinition ?? 0.48, 0, 1);
  const fat = clamp(body.bodyFat, 0, 1);

  // Phenotype-calibrated shoulder breadth & diagonal acromion slope
  const genderShoulderBias = (genderMasc - 0.60) * 0.048 * phenotypeStrength;
  const shoulderWidthScale =
    clamp(body.shoulderWidth, 0.75, 1.35) * shapeMul.shoulder * (1 + genderShoulderBias);
  const shoulderSlopeDelta =
    (clamp(body.shoulderSlope ?? 0.45, 0, 1) - 0.45) * -0.040;
  const chestDepthScale = clamp(body.chestDepth ?? 1.0, 0.75, 1.35);
  const bustNeutral = isFem ? 0.46 : isMasc ? 0.30 : 0.36;
  const bustDelta = clamp(body.bustVolume ?? bustNeutral, 0, 1) - bustNeutral;
  const waistScale = clamp(body.waistWidth ?? 1.0, 0.72, 1.35) * shapeMul.waist;
  const abdomenDelta = clamp(body.abdomenVolume ?? 0.22, 0, 1) - 0.25;
  const hipScale = clamp(body.hipWidth, 0.75, 1.35) * shapeMul.hip;
  const gluteDelta = (clamp(body.gluteVolume ?? 0.42, 0, 1) - 0.42) + shapeMul.glute;
  const thighScale = clamp(body.thighThickness ?? 1.0, 0.75, 1.35);
  const calfScale = clamp(body.calfThickness ?? 1.0, 0.75, 1.35);
  const armScale = clamp(body.armThickness ?? 1.0, 0.75, 1.35);
  const neckWScale = clamp(body.neckWidth, 0.75, 1.3);
  const neckDef = clamp(body.neckDefinition, 0, 1);
  const buildFrameScale = 1 + (buildNorm - 0.5) * 0.14;

  // Segment length factors
  const legLenMul = clamp(body.legLength, 0.8, 1.25);
  const torsoLenMul = clamp(body.torsoLength ?? 1.0, 0.82, 1.2);
  const neckLenMul = clamp(body.neckLength, 0.75, 1.4);
  const armLenMul = clamp(body.armLength, 0.8, 1.2);
  const headScale = clamp(body.headRatio, 0.75, 1.45);
  const handScale = clamp(body.handSize, 0.75, 1.35);
  const palmScale = clamp(body.palmWidth, 0.82, 1.23);
  const fingerLenScale = clamp(body.fingerLength, 0.78, 1.28);
  const fingerThickScale = clamp(body.fingerThickness, 0.76, 1.24);
  const footScale = clamp(body.footSize, 0.8, 1.3);

  // Measure real head center & face plane in baked space for facial sculpting
  let hSumX = 0, hSumY = 0, hSumZ = 0, hW = 0;
  let hMaxZ = -Infinity, hMaxX = 0;
  for (let v = 0; v < compactCount; v++) {
    const hw = maps.head[v];
    if (hw < 0.5) continue;
    const o = v * 3;
    hSumX += positions[o] * hw;
    hSumY += positions[o + 1] * hw;
    hSumZ += positions[o + 2] * hw;
    hW += hw;
    hMaxZ = Math.max(hMaxZ, positions[o + 2]);
    hMaxX = Math.max(hMaxX, Math.abs(positions[o]));
  }
  const hCenter: [number, number, number] = hW > 0
    ? [hSumX / hW, hSumY / hW, hSumZ / hW]
    : [0, headY + headH * 0.45, headBaseC[2]];
  const hRadiusX = Math.max(0.06, hMaxX);
  const hFrontSpan = Math.max(0.07, hMaxZ - hCenter[2]);

  // Lateral shoulder offset computed once so Pass 1 torso/arm field and Pass 2 stay aligned.
  // Aligns LowPolyRes shoulder joint span cleanly with MPFB2 ideal proportions without boxy shelf.
  const baseShoulderSpread = (0.004 + 0.005 * genderMasc) * phenotypeStrength;
  const shDeltaX = baseShoulderSpread + (shoulderWidthScale - 1) * Math.abs(upArmL[0]) * 0.65;

  // Evaluate Pass 1 anatomical sculpting on compact body vertices (real .mhw weights)
  const evalCompactPass1 = (
    px: number, py: number, pz: number,
    ci: number
  ): [number, number, number] => {
    let x = px, y = py, z = pz;

    const side = x >= 0 ? 1 : -1;
    const absX = Math.abs(x);

    const wHead = maps.head[ci];
    const wNeck = maps.neck[ci];
    const wClav = clamp(maps.clavicleL[ci] + maps.clavicleR[ci], 0, 1);
    const wShoulderCap = clamp(maps.shoulderCapL[ci] + maps.shoulderCapR[ci], 0, 1);
    const wUpperArm = clamp(maps.upperArmL[ci] + maps.upperArmR[ci], 0, 1);
    const wForearm = clamp(maps.forearmL[ci] + maps.forearmR[ci], 0, 1);
    const wHand = clamp(maps.handL[ci] + maps.handR[ci], 0, 1);
    const wArmPure = clamp(wUpperArm + wForearm + wHand, 0, 1);
    const wFoot = clamp(maps.footL[ci] + maps.footR[ci], 0, 1);
    const wShin = clamp(maps.shinL[ci] + maps.shinR[ci], 0, 1);
    const wThigh = clamp(maps.thighL[ci] + maps.thighR[ci], 0, 1);
    const wBreast = clamp(maps.breastL[ci] + maps.breastR[ci], 0, 1);

    const wTorsoCore = clamp(
      (maps.pelvis[ci] + maps.spineLow[ci] + maps.chest[ci] + wBreast) * (1 - wArmPure * 0.85),
      0,
      1
    );
    const wPelvisThigh = clamp(
      wTorsoCore + wThigh * smoothstep(kneeY + 0.12, hipY, py),
      0,
      1
    );

    const sz = spineZAt(py);

    // --- 0. Upright Ideal Vertical Proportions (raises low pelvis/knee slightly to match MPFB2, head & shoulder crest untouched) ---
    if (phenotypeStrength > 0.1 && wHead < 0.45) {
      const upFromAnkle = smoothstep(ankleY + 0.04, hipY - 0.02, py);
      const downBeforeHead = 1 - smoothstep(chestY - 0.02, neckY + 0.03, py);
      y += 0.022 * upFromAnkle * downBeforeHead * phenotypeStrength * (1 - wHead) * (1 - wArmPure * 0.65);
    }

    // --- 1. Torso Phenotype, Ribcage/Latissimus Fill, Waist, Pelvis, Glutes, Chest/Bust ---
    if (wTorsoCore > 0.01 || wClav > 0.01 || wPelvisThigh > 0.01) {
      const torsoWeight = clamp(wTorsoCore + wClav * 0.55, 0, 1);
      const waistEnv = gauss(py, waistY + 0.008, 0.042);
      const ribEnv =
        gauss(py, ribY - 0.036, 0.068) * smoothstep(waistY - 0.032, ribY - 0.062, py);
      const upperLatEnv =
        gauss(py, chestY - 0.028, 0.066) * smoothstep(waistY - 0.002, ribY - 0.022, py);
      const chestEnv = gauss(py, chestY, 0.105) * smoothstep(waistY + 0.010, chestY, py);
      const hipEnv = gauss(py, hipY - 0.018, 0.072) * (1 - smoothstep(pelvisC[1] + torsoSpan * 0.22, waistY - 0.012, py));
      const iliacEnv =
        gauss(py, pelvisC[1] + torsoSpan * 0.145, 0.048) *
        (1 - smoothstep(pelvisC[1] + torsoSpan * 0.175, waistY - 0.018, py));

      // Phenotype anatomical corrections calibrated to MPFB2 proportions:
      // - Smooth iliac-to-waist-to-ribcage taper without hip flare or waist pinch
      const ribPhenotypeFill = (0.014 + genderMasc * 0.195 + musc * 0.022) * phenotypeStrength;
      const upperLatFill = (0.014 + genderMasc * 0.110 + musc * 0.022) * phenotypeStrength;
      const waistPhenotypeFill = (0.012 * (1 - genderMasc) + 0.032 * genderMasc) * phenotypeStrength;
      const hipPhenotypeAdjust = (-0.084 * genderMasc + 0.036 * (1 - genderMasc)) * phenotypeStrength;
      const iliacPhenotypeAdjust = (-0.205 * genderMasc - 0.045 * (1 - genderMasc)) * phenotypeStrength;
      const chestPhenotypeFill = (0.022 + genderMasc * 0.048 + musc * 0.018) * phenotypeStrength;

      const latMul =
        1 +
        torsoWeight * (
          (buildFrameScale - 1) * 0.82 +
          ((waistScale - 1) + waistPhenotypeFill) * waistEnv +
          ribPhenotypeFill * ribEnv +
          upperLatFill * upperLatEnv +
          ((shapeMul.chest - 1) + chestPhenotypeFill + (shoulderWidthScale - 1) * 0.24) * chestEnv
        ) +
        wPelvisThigh * (
          ((hipScale - 1) + hipPhenotypeAdjust) * hipEnv +
          ((hipScale - 1) * 0.42 + iliacPhenotypeAdjust) * iliacEnv
        );
      x *= latMul;

      const frontMask = smoothstep(sz - 0.01, sz + 0.06, pz);
      const backMask = smoothstep(sz + 0.01, sz - 0.06, pz);

      let dz = 0;
      const relZ = pz - sz;
      dz += relZ * torsoWeight * (
        (chestDepthScale - 1) * chestEnv * 0.85 +
        (waistScale - 1) * 0.42 * waistEnv +
        (hipScale - 1) * 0.22 * hipEnv +
        (buildFrameScale - 1) * 0.48
      );

      // Subtle anterior lower-belly moderation on feminine so pelvis stays sleek under trousers
      if (genderMasc < 0.95 && frontMask > 0.01) {
        const femLowerBelly =
          gauss(py, hipY + 0.045, 0.065) *
          gauss(absX, 0, 0.115) *
          frontMask *
          wTorsoCore;
        dz -= 0.014 * (1 - genderMasc) * phenotypeStrength * femLowerBelly;
      }

      // Trim excessive anterior & posterior hip/upper-thigh projection on masculine
      if (genderMasc > 0.05) {
        const lowerHipTrimEnv = gauss(py, hipY - 0.025, 0.085) * wPelvisThigh;
        dz -= 0.006 * genderMasc * phenotypeStrength * lowerHipTrimEnv * (frontMask - backMask * 0.7);
      }

      // Fill slight lateral/posterior latissimus depth on masculine/athletic upper back
      if (backMask > 0.01) {
        const latBackEnv = ribEnv * smoothstep(0.03, 0.12, absX) * backMask * wTorsoCore;
        dz -= (0.004 + genderMasc * 0.008 + musc * 0.007) * phenotypeStrength * latBackEnv;
      }

      // Abdomen / Belly (anterior midline between pubis and lower ribs)
      const bellyEnv =
        gauss(py, pelvisC[1] * 0.48 + waistY * 0.52, 0.11) *
        gauss(absX, 0, 0.11) *
        frontMask *
        wTorsoCore;
      dz += abdomenDelta * 0.072 * bellyEnv;
      x += side * Math.max(0, abdomenDelta) * 0.02 * bellyEnv * smoothstep(0.02, 0.09, absX);

      // Glutes (posterior pelvis & upper thigh fold)
      const gluteEnv =
        gauss(py, hipY - 0.015, 0.11) *
        gauss(absX, hipL[0] * 0.72, 0.075) *
        backMask *
        clamp(wTorsoCore + wThigh * 0.6, 0, 1);
      dz -= gluteDelta * 0.048 * gluteEnv;
      x += side * gluteDelta * 0.012 * gluteEnv;

      // Bust / Pectorals / Sternum-Xiphoid Contour
      // Flattens protruding xiphoid/solar-plexus & residual female breast domes on masculine
      // while preserving smooth monotonic pectoral slope matching MPFB2.
      const bCenter = side > 0 ? breastTailL : breastTailR;
      const bSpatial =
        gauss(py, bCenter[1], 0.068) *
        gauss(absX, Math.abs(bCenter[0]), 0.064) *
        frontMask;
      const bEnv = Math.max(wBreast, bSpatial * 0.85) * (1 - wArmPure * 0.75);

      const xiphoidY = pelvisC[1] + torsoSpan * 0.44;
      const bustClear =
        1 - (1 - genderMasc) * smoothstep(bCenter[1] - 0.045, bCenter[1] + 0.002, py);
      const xiphoidEnv =
        gauss(py, xiphoidY, 0.052) *
        gauss(absX, 0, 0.068) *
        frontMask *
        wTorsoCore *
        bustClear;
      dz -= (0.014 + 0.008 * genderMasc) * phenotypeStrength * xiphoidEnv;

      // Soften forward-jutting manubrium/upper-chest slope near collarbones (1.36..1.45)
      const manubriumEnv =
        gauss(py, neckY - 0.044, 0.040) *
        gauss(absX, 0, 0.135) *
        frontMask *
        clamp(wTorsoCore + wClav * 0.65, 0, 1);
      dz -= (0.007 + 0.003 * genderMasc) * phenotypeStrength * manubriumEnv;

      if (genderMasc > 0.05 && phenotypeStrength > 0.1) {
        // Fill MakeHuman's deep inframammary crease loop (pre-sculpt ~1.216..1.230 -> baked ~1.236..1.250, lateral x up to 0.15m)
        const underPecFoldEnv =
          gauss(py, bCenter[1] - 0.020, 0.025) *
          gauss(absX, Math.abs(bCenter[0]) * 1.18, 0.084) *
          smoothstep(0.022, 0.055, absX) *
          frontMask *
          wTorsoCore *
          (1 - wArmPure * 0.55);
        dz += genderMasc * phenotypeStrength * 0.018 * underPecFoldEnv;

        // Flatten residual female breast dome (pre-sculpt ~1.256 -> baked ~1.276) smoothly into pectoral plane
        const breastApex =
          gauss(py, bCenter[1] + 0.015, 0.026) *
          gauss(absX, Math.abs(bCenter[0]) * 1.08, 0.082) *
          frontMask;
        const apexEnv = Math.max(wBreast * 0.52, breastApex) * (1 - wArmPure * 0.68);
        dz -= genderMasc * phenotypeStrength * (0.029 * (1 - musc * 0.18)) * apexEnv;

        // Subtle midline sternum ease so central chest stays flat/slightly recessed between pecs
        const sternumValleyEnv =
          gauss(py, bCenter[1] - 0.022, 0.065) *
          gauss(absX, 0, 0.038) *
          frontMask *
          wTorsoCore;
        dz -= genderMasc * phenotypeStrength * (0.012 + musc * 0.002) * sternumValleyEnv;

        // Upper/mid pectoral plate fill (1.29..1.36) replaces conical lower tip with a flat athletic slab
        const flatPecPlate =
          gauss(py, bCenter[1] + 0.062, 0.044) *
          gauss(absX, Math.abs(bCenter[0]) * 0.98, 0.085) *
          frontMask *
          wTorsoCore;
        dz += genderMasc * phenotypeStrength * (0.006 + Math.max(0, musc - 0.30) * 0.006) * flatPecPlate;
      }

      // Feminine chest definition: recess anterior rib/sternum plane slightly while keeping natural bust contour
      if (genderMasc < 0.95 && phenotypeStrength > 0.1) {
        const femWeight = (1 - genderMasc) * phenotypeStrength;
        const femSternumEase =
          gauss(py, bCenter[1] - 0.015, 0.090) *
          gauss(absX, 0, 0.052) *
          frontMask *
          wTorsoCore *
          (1 - wBreast * 0.45);
        dz -= femWeight * 0.012 * femSternumEase;

        const femBustShape =
          gauss(py, bCenter[1] - 0.008, 0.036) *
          gauss(absX, Math.abs(bCenter[0]), 0.042) *
          frontMask *
          smoothstep(0.032, 0.060, absX);
        dz += femWeight * 0.009 * Math.max(wBreast, femBustShape) * (1 - wArmPure * 0.75);
      }

      dz += bustDelta * 0.046 * bEnv;
      y -= Math.max(0, bustDelta) * 0.008 * bEnv;

      // Subtle lean muscle contour (linea alba groove + rectus relief)
      const defStrength = muscDef * clamp(0.4 + musc * 0.6, 0, 1) * (1 - fat * 0.75);
      if (defStrength > 0.05 && wTorsoCore > 0.2) {
        const lineaAlba = gauss(absX, 0, 0.012) * gauss(py, waistY + 0.04, 0.13) * frontMask;
        const rectusBellies = gauss(absX, 0.036, 0.024) * gauss(py, waistY + 0.03, 0.12) * frontMask;
        dz += defStrength * (rectusBellies * 0.0065 - lineaAlba * 0.0055) * wTorsoCore;
      }

      // Clean upright spinal posture alignment: brings MakeHuman's forward-pitched ribcage
      // smoothly back over the pelvis/ankles to match MPFB2 thorax balance without thinning depth.
      if (postureStrength > 0.1 && wTorsoCore > 0.05) {
        const lumbarForwardEase = gauss(py, waistY + 0.04, 0.12);
        const upperThoraxBalance = gauss(py, chestY - 0.065, 0.100);
        dz -= 0.007 * postureStrength * lumbarForwardEase * wTorsoCore;
        dz -= (0.004 + 0.004 * genderMasc) * postureStrength * upperThoraxBalance * wTorsoCore;
      }

      z += dz;
    }

    // --- 2. Continuous Torso -> Trapezius -> Shoulder -> Arm Lateral Width & Natural Slope ---
    const upperTorsoLatCouple =
      wTorsoCore *
      smoothstep(waistY - 0.02, shoulderY, py) *
      (1 - smoothstep(shoulderY + 0.008, neckY - 0.012, py) * 0.65) *
      smoothstep(0.025, Math.abs(upArmL[0]) * 0.92, absX) *
      0.72;
    const shBlend = clamp(
      wArmPure +
        wClav *
          smoothstep(clavL[0] * 0.45, Math.abs(upArmL[0]) * 0.92, absX) *
          (1 - smoothstep(shoulderY + 0.010, neckY - 0.010, py) * 0.55) +
        upperTorsoLatCouple,
      0,
      1
    );
    x += side * shDeltaX * shBlend;

    // Taper outer superior shoulder/clavicle crest (Y=1.41..1.50) subtly inward to prevent wide boxy shelf
    if (phenotypeStrength > 0.1 && py > shoulderY - 0.015 && (wClav > 0.05 || wShoulderCap > 0.05 || wTorsoCore > 0.05)) {
      const collarInwardTaper =
        smoothstep(shoulderY - 0.010, neckY - 0.015, py) *
        (1 - smoothstep(neckY - 0.005, neckY + 0.045, py)) *
        smoothstep(0.055, 0.170, absX) *
        clamp(wClav + wTorsoCore * 0.65 + wShoulderCap * 0.78, 0, 1) *
        (1 - wArmPure * 0.38);
      x -= side * 0.016 * phenotypeStrength * collarInwardTaper;
      y -= 0.010 * phenotypeStrength * collarInwardTaper * smoothstep(0.11, 0.195, absX);
    }

    // Diagonal trapezius-to-acromion collar slope: strictly restricted to superior/posterior crest
    // (excluded from anterior sternoclavicular / upper-pectoral skin so chest never shelves forward/up)
    const frontUpperChestExclusion =
      smoothstep(sz + 0.025, sz + 0.080, pz) * (1 - smoothstep(neckY - 0.035, neckY + 0.015, py));
    const trapeziusRidge =
      clamp(wClav * 0.85 + wNeck * 0.72 + wTorsoCore * 0.25 + wShoulderCap * 0.22, 0, 1) *
      smoothstep(0.175, 0.038, absX) *
      smoothstep(neckY - 0.068, neckY + 0.015, py) *
      (1 - frontUpperChestExclusion * 0.88) *
      (1 - wHead * 0.75) *
      (1 - wArmPure * 0.88);
    y += 0.034 * phenotypeStrength * (0.82 + 0.18 * genderMasc) * trapeziusRidge;

    // Only apply user shoulderSlope slider delta (no artificial downward shear on upperArm vs shoulder01)
    if (Math.abs(shoulderSlopeDelta) > 1e-4) {
      const slopeBlend = clamp(
        wArmPure +
          wClav * smoothstep(clavL[0] * 0.55, Math.abs(upArmL[0]), absX) +
          wTorsoCore * 0.25 * smoothstep(0.095, Math.abs(upArmL[0]), absX) * smoothstep(chestY, neckY, py),
        0,
        1
      );
      y += shoulderSlopeDelta * slopeBlend;
    }

    // Ease forward-rounded anterior clavicle posture back cleanly over ribcage
    if ((wClav > 0.05 || wShoulderCap > 0.05) && pz > sz) {
      const clavFrontEnv =
        clamp(wClav + wShoulderCap * 0.45, 0, 1) *
        smoothstep(sz, sz + 0.05, pz) *
        smoothstep(chestY, neckY - 0.01, py) *
        (1 - wArmPure * 0.6);
      z -= 0.014 * phenotypeStrength * clavFrontEnv;
    }

    // --- 3. Neck Width & Definition ---
    if (wNeck > 0.01) {
      const neckEnv = wNeck * (1 - wHead * 0.5) * (1 - wTorsoCore * 0.3);
      const genderNeckBias = (genderMasc - 0.45) * 0.09 * phenotypeStrength;
      const nScale = neckWScale * (1 + (buildNorm - 0.5) * 0.08 + genderNeckBias);
      x += px * (nScale - 1) * neckEnv;
      z += (pz - sz) * (nScale - 1) * neckEnv * 0.85;
      const scmHollow = gauss(py, neckY + 0.015, 0.032) * gauss(absX, 0.015, 0.025) * smoothstep(sz, sz + 0.04, pz);
      z -= (neckDef - 0.5) * 0.009 * scmHollow * wNeck;
    }

    // --- 4. Anatomical Limb Cross-Sections (Deltoid Cap, Mid-Arm, Forearm, Thigh, Calf) ---
    const scaleRadial = (
      a: [number, number, number],
      b: [number, number, number],
      weight: number,
      factor: number,
      tPeakCenter = 0.5,
      tPeakStrength = 0,
      tPeakSigma = 0.25,
      tSecondCenter = -1,
      tSecondStrength = 0,
      tSecondSigma = 0.2
    ) => {
      if (weight <= 0.01 || (Math.abs(factor - 1) < 1e-4 && tPeakStrength === 0 && tSecondStrength === 0)) return;
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const len2 = abx * abx + aby * aby + abz * abz;
      if (len2 < 1e-6) return;
      const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
      const t = (apx * abx + apy * aby + apz * abz) / len2;
      if (t < -0.24 || t > 1.22) return;
      const env = smoothstep(-0.22, 0.04, t) * (1 - smoothstep(0.92, 1.22, t)) * weight;
      const cx = a[0] + abx * t, cy = a[1] + aby * t, cz = a[2] + abz * t;
      const rx = px - cx, ry = py - cy, rz = pz - cz;
      const belly1 = tPeakStrength * gauss(t, tPeakCenter, tPeakSigma);
      const belly2 = tSecondStrength !== 0 ? tSecondStrength * gauss(t, tSecondCenter, tSecondSigma) : 0;
      const mul = (factor - 1) + belly1 + belly2;
      x += rx * mul * env;
      y += ry * mul * env;
      z += rz * mul * env;
    };

    const upArmA = side > 0 ? upArmL : upArmR;
    const lowArmA = side > 0 ? lowArmL : lowArmR;
    const wrA = side > 0 ? wristL : wristR;
    const armDefPeak = muscDef * musc * 0.065 * (1 - fat * 0.55);

    // Match MPFB2 smooth monotonic arm taper (~62mm shoulder -> 55mm mid-deltoid -> 46mm mid-arm -> 43mm elbow)
    const upperArmBase =
      (1.005 + 0.028 * genderMasc * phenotypeStrength + musc * 0.040) *
      armScale *
      buildFrameScale;
    const forearmBase =
      (0.968 + 0.028 * genderMasc * phenotypeStrength + musc * 0.036) *
      (1 + (armScale - 1) * 0.84) *
      buildFrameScale;

    const wUpperArmAndDeltoid = clamp(wUpperArm + wShoulderCap * 0.38, 0, 1);
    const bicepTricepBoost =
      (0.068 + 0.028 * genderMasc * phenotypeStrength + musc * 0.038 + armDefPeak * 0.55) *
      armScale;
    const elbowTransitionBoost =
      (0.022 + 0.016 * genderMasc * phenotypeStrength + musc * 0.018) * armScale;
    scaleRadial(
      upArmA,
      lowArmA,
      wUpperArmAndDeltoid,
      upperArmBase,
      0.28,
      bicepTricepBoost,
      0.36,
      0.92,
      elbowTransitionBoost,
      0.24
    );

    const brachioradialisBoost =
      (0.034 + 0.024 * genderMasc * phenotypeStrength + musc * 0.028 + armDefPeak * 0.45) *
      (1 + (armScale - 1) * 0.85);
    scaleRadial(
      lowArmA,
      wrA,
      wForearm,
      forearmBase,
      0.18,
      brachioradialisBoost,
      0.30
    );

    // Smoothly round/tuck the outer boxy deltoid cap corner so shoulder flows gracefully into upper arm
    if (wShoulderCap > 0.05) {
      const capDx = px - upArmA[0];
      const capDy = py - upArmA[1];
      const capDz = pz - upArmA[2];
      const capDist = Math.hypot(capDx, capDy, capDz);
      if (capDist > 0.015 && capDist < 0.13) {
        const capEnv = wShoulderCap * smoothstep(0.125, 0.045, capDist) * smoothstep(0.015, 0.038, capDist);
        const outerCorner = smoothstep(0.018, 0.068, side * capDx) * smoothstep(-0.020, 0.032, capDy);
        x -= side * 0.009 * phenotypeStrength * outerCorner * capEnv;
        y -= 0.008 * phenotypeStrength * outerCorner * capEnv;
        const capScale = (0.010 + 0.012 * genderMasc * phenotypeStrength + musc * 0.016) * clamp(armScale, 0.75, 1.35);
        z += capDz * capScale * capEnv * 0.45;
      }
    }

    // Bring MakeHuman's backward-set arm forward below shoulder crest without jutting deltoid top forward
    const wArmForward = clamp(wArmPure + wShoulderCap * 0.35, 0, 1);
    if (wArmForward > 0.02 && phenotypeStrength > 0.1) {
      const armAlignEnv =
        smoothstep(wristL[1] - 0.05, shoulderY - 0.06, py) *
        (1 - smoothstep(shoulderY - 0.025, shoulderY + 0.025, py));
      z += 0.010 * phenotypeStrength * armAlignEnv * wArmForward;
    }
    if (wArmPure > 0.02 && phenotypeStrength > 0.1) {
      const elbowWidenEnv = smoothstep(shoulderY + 0.030, upArmA[1] * 0.45 + lowArmA[1] * 0.55, py) * wArmPure;
      x += side * 0.024 * phenotypeStrength * elbowWidenEnv;
    }

    const hA = side > 0 ? hipL : hipR;
    const kA = side > 0 ? kneeL : kneeR;
    const aA = side > 0 ? ankleL : ankleR;
    const legDefPeak = muscDef * musc * 0.07 * (1 - fat * 0.6);
    scaleRadial(hA, kA, wThigh, thighScale * (1 + (buildNorm - 0.5) * 0.08), 0.45, legDefPeak);
    scaleRadial(kA, aA, wShin, calfScale * (1 + (buildNorm - 0.5) * 0.06), 0.34, legDefPeak * 1.1);

    // Gently narrow MakeHuman's overly splayed A-pose leg stance toward upright MPFB2 stance
    const wLegAll = clamp(wThigh + wShin + wFoot, 0, 1);
    if (phenotypeStrength > 0.1 && wLegAll > 0.05) {
      const stanceAdduct = smoothstep(hipY - 0.02, ankleY + 0.05, py) * wLegAll;
      x -= side * 0.022 * phenotypeStrength * stanceAdduct;
    }

    // Prevent inner thighs from intersecting at extreme thigh thickness
    if (wThigh > 0.2 && thighScale > 1.05 && absX < 0.065) {
      const innerPush = (thighScale - 1.05) * 0.022 * smoothstep(0.065, 0.005, absX) * wThigh;
      x += side * innerPush;
    }

    // Straighten MakeHuman's excessive rest-pose forward knee bend (~1.3cm back, ankles locked!)
    const wLegMid = clamp(wThigh + wShin, 0, 1);
    if (postureStrength > 0.1 && wLegMid > 0.05) {
      const kneeAlignEnv =
        gauss(py, kneeY, 0.165) *
        smoothstep(ankleY + 0.04, kneeY - 0.04, py) *
        (1 - smoothstep(hipY - 0.08, hipY + 0.04, py)) *
        wLegMid;
      z -= 0.014 * postureStrength * kneeAlignEnv;
    }

    // --- 5. Hands & Fingers ---
    if (wHand > 0.01) {
      const wr = side > 0 ? wristL : wristR;
      const armEnd = lowArmA;
      const ax = wr[0] - armEnd[0], ay = wr[1] - armEnd[1], az = wr[2] - armEnd[2];
      const alen = Math.hypot(ax, ay, az) || 1;
      const ux = ax / alen, uy = ay / alen, uz = az / alen;
      const dx = px - wr[0], dy = py - wr[1], dz = pz - wr[2];
      const along = dx * ux + dy * uy + dz * uz;
      const palmCut = 0.078;
      const isFinger = smoothstep(palmCut * 0.7, palmCut * 1.15, along);

      const axialScale = handScale * (1 + (fingerLenScale - 1) * isFinger);
      const radialScale = handScale * (1 + (palmScale - 1) * (1 - isFinger * 0.75) + (fingerThickScale - 1) * isFinger);

      const pxAlong = along * axialScale;
      const rx = dx - ux * along;
      const ry = dy - uy * along;
      const rz = dz - uz * along;
      const targetX = wr[0] + ux * pxAlong + rx * radialScale;
      const targetY = wr[1] + uy * pxAlong + ry * radialScale;
      const targetZ = wr[2] + uz * pxAlong + rz * radialScale;
      x += (targetX - px) * wHand;
      y += (targetY - py) * wHand;
      z += (targetZ - pz) * wHand;
    }

    // --- 6. Feet (grounded at y=0) ---
    if (wFoot > 0.01 && Math.abs(footScale - 1) > 1e-4) {
      const fAnkle = side > 0 ? ankleL : ankleR;
      const footEnv = wFoot * smoothstep(ankleY + 0.04, ankleY - 0.02, py);
      x += (px - fAnkle[0]) * (footScale - 1) * footEnv;
      z += (pz - fAnkle[2]) * (footScale - 1) * footEnv;
      y += py * (footScale - 1) * 0.35 * footEnv;
    }

    // --- 7. Head & Facial Anatomical Sculpting ---
    if (wHead > 0.05) {
      const eyeMidY = (eyeLC[1] + eyeRC[1]) * 0.5;
      const eyeMidX = (Math.abs(eyeLC[0]) + Math.abs(eyeRC[0])) * 0.5;
      const submentalY = Math.min(eyeMidY - 0.145, neckY + 0.025);
      const hw = wHead * smoothstep(submentalY, submentalY + 0.045, py);
      const hx = px - hCenter[0];
      const hy = py - hCenter[1];
      const hz = pz - hCenter[2];
      const faceSpan = Math.max(0.095, eyeMidY - (eyeMidY - 0.115));
      const fy = (py - (eyeMidY - faceSpan)) / faceSpan;
      const ny = clamp(hy / (headH * 0.65), -1.1, 1.1);
      const nz = clamp(hz / hFrontSpan, -1.2, 1.2);
      const nxAbs = clamp(absX / hRadiusX, 0, 1.2);
      const frontFace = smoothstep(0.12, 0.55, nz);

      let dhx = 0, dhy = 0, dhz = 0;

      dhx += hx * (head.faceWidth - 1) * 0.75;
      dhy += (py - headBaseC[1]) * (head.faceHeight - 1) * 0.65;
      dhz += hz * (head.faceDepth - 1) * 0.8;

      const fhMask = smoothstep(0.18, 0.7, ny);
      dhx += hx * (head.foreheadWidth - 1) * 0.55 * fhMask;

      const jawMask = smoothstep(0.88, 0.52, fy) * smoothstep(-0.08, 0.22, fy);
      const chinMask = smoothstep(0.35, -0.05, fy) * smoothstep(0.55, 0.0, nxAbs) * frontFace;
      dhx += hx * (head.jawWidth - 1) * 0.75 * jawMask;
      dhy -= (head.jawAngle - 0.5) * 0.012 * jawMask * smoothstep(0.3, 0.85, nxAbs);
      dhx += hx * (head.chinWidth - 1) * 0.55 * chinMask;
      dhy -= (head.chinLength - 1) * 0.026 * smoothstep(0.42, -0.1, fy);
      dhz += (head.chinProjection - 0.5) * 0.022 * chinMask;

      const malarMask = gauss(fy, 0.78, 0.24) * gauss(nxAbs, 0.58, 0.26) * frontFace;
      const buccalMask = gauss(fy, 0.48, 0.24) * gauss(nxAbs, 0.45, 0.28) * frontFace;
      dhz += (head.cheekbone - 0.45) * 0.016 * malarMask;
      dhx += side * (head.cheekbone - 0.45) * 0.01 * malarMask;
      dhz += (head.cheekFullness - 0.45) * 0.015 * buccalMask;
      dhx += side * (head.cheekFullness - 0.45) * 0.009 * buccalMask;

      const browMask = gauss(py, eyeMidY + 0.022, 0.018) * gauss(absX, eyeMidX, 0.032) * frontFace;
      const socketMask = gauss(py, eyeMidY, 0.017) * gauss(absX, eyeMidX, 0.022) * frontFace;
      dhz += (head.browProminence - 0.45) * 0.011 * browMask;
      dhz -= (head.eyeSocketDepth - 0.5) * 0.009 * socketMask;

      const eyeZone = gauss(py, eyeMidY, 0.025) * gauss(absX, eyeMidX, 0.024) * frontFace;
      dhx += side * (eyes.eyeSpacing - 1.0) * 0.012 * eyeZone;
      dhy += eyes.eyeHeight * 0.045 * eyeZone;

      const noseCenterY = eyeMidY - 0.032;
      const noseEnv = gauss(py, noseCenterY, 0.026) * gauss(absX, 0, 0.022) * smoothstep(0.62, 0.90, nz);
      const bridgeEnv = gauss(py, eyeMidY - 0.01, 0.018) * gauss(absX, 0, 0.014) * smoothstep(0.62, 0.90, nz);
      const tipEnv = gauss(py, noseCenterY - 0.004, 0.018) * gauss(absX, 0, 0.018) * smoothstep(0.68, 0.94, nz);
      dhx += hx * ((head.noseWidth - 1) * 0.42 + (head.noseSize - 1) * 0.3) * noseEnv;
      dhy -= (head.noseSize - 1) * 0.01 * tipEnv;
      dhz += (head.noseProjection - 1) * 0.022 * tipEnv + (head.noseBridge - 0.5) * 0.012 * bridgeEnv;

      const mouthCenterY = eyeMidY - 0.056;
      const mouthZone = gauss(py, mouthCenterY, 0.018) * gauss(absX, 0, 0.034) * smoothstep(0.62, 0.90, nz);
      dhx += hx * (eyes.mouthWidth - 1) * 0.35 * mouthZone;
      dhy += eyes.mouthHeight * 0.035 * mouthZone;
      dhz += (eyes.lipFullness - 0.45) * 0.008 * gauss(py, mouthCenterY, 0.011) * gauss(absX, 0, 0.024) * smoothstep(0.68, 0.94, nz);

      const earEnv = smoothstep(hRadiusX * 0.72, hRadiusX * 0.95, absX) * gauss(py, eyeMidY - 0.014, 0.04) * smoothstep(0.4, -0.25, nz);
      if (earEnv > 0.01) {
        const earAnchorX = side * hRadiusX * 0.85;
        const earAnchorY = eyeMidY - 0.014;
        const earAnchorZ = hCenter[2] - 0.01;
        dhx += (px - earAnchorX) * (head.earSize - 1) * 0.65 * earEnv;
        dhy += (py - earAnchorY) * (head.earSize - 1) * 0.65 * earEnv;
        dhz += (pz - earAnchorZ) * (head.earSize - 1) * 0.65 * earEnv;
        dhz += head.earForward * 0.012 * earEnv;
        dhy += (px - earAnchorX) * side * (head.earTilt * Math.PI / 180) * 0.5 * earEnv;
      }

      x += dhx * hw;
      y += dhy * hw;
      z += dhz * hw;
    }

    return [x, y, z];
  };

  // --- Apply Pass 1 (Volume, Phenotype, Posture & Facial Sculpting) to Compact Body ---
  for (let ci = 0; ci < compactCount; ci++) {
    const o = ci * 3;
    const [nx, ny, nz] = evalCompactPass1(positions[o], positions[o + 1], positions[o + 2], ci);
    positions[o] = nx;
    positions[o + 1] = ny;
    positions[o + 2] = nz;
  }

  // --- Masculine Pectoral / Inframammary Crease Tangential Relaxation ---
  // Smooths MakeHuman's dense 5.6mm sub-mammary fold ring on masculine/neutral torsos
  // (spreading both Y loop spacing and Z depth) so no dark shadow ledge survives beneath pectorals.
  if (compactIndices && genderMasc > 0.05 && phenotypeStrength > 0.1) {
    const adj = getCompactAdjacency(compactCount, compactIndices);
    const activeVerts: number[] = [];
    const vertMask = new Float32Array(compactCount);
    const pecCenterY = (breastTailL[1] + breastTailR[1]) * 0.5 + 0.006;
    for (let ci = 0; ci < compactCount; ci++) {
      const o = ci * 3;
      const x = positions[o];
      const y = positions[o + 1];
      const z = positions[o + 2];
      const absX = Math.abs(x);
      if (absX < 0.012 || absX > 0.178 || y < pecCenterY - 0.082 || y > pecCenterY + 0.085) continue;
      const sz = spineZAt(y);
      if (z < sz + 0.025) continue;
      const wArm = clamp(maps.upperArmL[ci] + maps.upperArmR[ci], 0, 1);
      const wFront = smoothstep(sz + 0.025, sz + 0.080, z);
      const wRegion =
        Math.max(maps.breastL[ci] + maps.breastR[ci], gauss(y, pecCenterY, 0.056) * gauss(absX, 0.095, 0.080)) *
        wFront *
        (1 - wArm * 0.72) *
        genderMasc *
        phenotypeStrength;
      if (wRegion > 0.02) {
        vertMask[ci] = Math.min(1, wRegion);
        activeVerts.push(ci);
      }
    }
    if (activeVerts.length > 0) {
      const scratchY = new Float32Array(compactCount);
      const scratchZ = new Float32Array(compactCount);
      for (let pass = 0; pass < 10; pass++) {
        for (let k = 0; k < activeVerts.length; k++) {
          const ci = activeVerts[k];
          const nbrs = adj[ci];
          if (nbrs.length === 0) continue;
          let sumY = 0;
          let sumZ = 0;
          for (let j = 0; j < nbrs.length; j++) {
            const no = nbrs[j] * 3;
            sumY += positions[no + 1];
            sumZ += positions[no + 2];
          }
          const avgY = sumY / nbrs.length;
          const avgZ = sumZ / nbrs.length;
          const m = vertMask[ci];
          const o = ci * 3;
          scratchY[ci] = positions[o + 1] + (avgY - positions[o + 1]) * 0.48 * m;
          scratchZ[ci] = positions[o + 2] + (avgZ - positions[o + 2]) * 0.60 * m;
        }
        for (let k = 0; k < activeVerts.length; k++) {
          const ci = activeVerts[k];
          const o = ci * 3;
          positions[o + 1] = scratchY[ci];
          positions[o + 2] = scratchZ[ci];
        }
      }
    }
  }

  // --- Pass 2: Skeletal Length Proportions & Head Ratio (decoupled from total stature!) ---
  const legDeltaY = (legLenMul - 1) * (hipY - ankleY);
  const torsoDeltaY = (torsoLenMul - 1) * (neckY - hipY);
  const neckDeltaY = (neckLenMul - 1) * (headY - neckY);
  const hasLengths =
    Math.abs(legLenMul - 1) > 1e-4 ||
    Math.abs(torsoLenMul - 1) > 1e-4 ||
    Math.abs(neckLenMul - 1) > 1e-4 ||
    Math.abs(armLenMul - 1) > 1e-4 ||
    Math.abs(headScale - 1) > 1e-4;

  if (hasLengths) {
    const getPosArm = (side: -1 | 1) => {
      const sh = side > 0 ? upArmL : upArmR;
      const el = side > 0 ? lowArmL : lowArmR;
      const wr = side > 0 ? wristL : wristR;
      return {
        sh: [sh[0] + side * shDeltaX, sh[1] + shoulderSlopeDelta, sh[2]] as [number, number, number],
        el: [el[0] + side * shDeltaX, el[1] + shoulderSlopeDelta, el[2]] as [number, number, number],
        wr: [wr[0] + side * shDeltaX, wr[1] + shoulderSlopeDelta, wr[2]] as [number, number, number],
      };
    };
    const armL = getPosArm(1);
    const armR = getPosArm(-1);
    const headPivot: [number, number, number] = [0, headBaseC[1], headBaseC[2]];

    for (let ci = 0; ci < compactCount; ci++) {
      const o = ci * 3;
      let x = positions[o];
      let y = positions[o + 1];
      let z = positions[o + 2];
      const px = x, py = y, pz = z;
      const side = x >= 0 ? 1 : -1;

      const wHead = maps.head[ci];
      const wArmTotal = clamp(
        maps.upperArmL[ci] + maps.upperArmR[ci] + maps.forearmL[ci] + maps.forearmR[ci] + maps.handL[ci] + maps.handR[ci],
        0,
        1
      );

      if (Math.abs(armLenMul - 1) > 1e-4 && wArmTotal > 0.01) {
        const a = side > 0 ? armL : armR;
        const uVec: [number, number, number] = [a.el[0] - a.sh[0], a.el[1] - a.sh[1], a.el[2] - a.sh[2]];
        const fVec: [number, number, number] = [a.wr[0] - a.el[0], a.wr[1] - a.el[1], a.wr[2] - a.el[2]];
        const uLen2 = uVec[0] ** 2 + uVec[1] ** 2 + uVec[2] ** 2 || 1;
        const fLen2 = fVec[0] ** 2 + fVec[1] ** 2 + fVec[2] ** 2 || 1;
        const tU = clamp(((px - a.sh[0]) * uVec[0] + (py - a.sh[1]) * uVec[1] + (pz - a.sh[2]) * uVec[2]) / uLen2, 0, 1);
        const tF = clamp(((px - a.el[0]) * fVec[0] + (py - a.el[1]) * fVec[1] + (pz - a.el[2]) * fVec[2]) / fLen2, 0, 1);
        x += (uVec[0] * tU + fVec[0] * tF) * (armLenMul - 1) * wArmTotal;
        y += (uVec[1] * tU + fVec[1] * tF) * (armLenMul - 1) * wArmTotal;
        z += (uVec[2] * tU + fVec[2] * tF) * (armLenMul - 1) * wArmTotal;
      }

      const nonArmLegT = clamp((py - ankleY) / Math.max(0.1, hipY - ankleY), 0, 1);
      y += legDeltaY * Math.max(nonArmLegT, wArmTotal);

      const rawTorsoT = clamp((py - hipY) / Math.max(0.1, neckY - hipY), 0, 1);
      const armAttachT = clamp((shoulderY - hipY) / Math.max(0.1, neckY - hipY), 0, 1);
      y += torsoDeltaY * (rawTorsoT * (1 - wArmTotal) + armAttachT * wArmTotal);

      const neckT = (1 - wArmTotal) * clamp((py - neckY) / Math.max(0.05, headY - neckY), 0, 1);
      y += neckDeltaY * neckT;

      if (Math.abs(headScale - 1) > 1e-4 && wHead > 0.05) {
        const pivY = headPivot[1] + legDeltaY + torsoDeltaY + neckDeltaY;
        const hs = 1 + (headScale - 1) * wHead;
        x = headPivot[0] + (x - headPivot[0]) * hs;
        y = pivY + (y - pivY) * hs;
        z = headPivot[2] + (z - headPivot[2]) * hs;
      }

      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
    }
  }

  // --- Copy Sculpted Compact Body Positions Into `full` ---
  for (let ci = 0; ci < compactCount; ci++) {
    const go = compactToGlobal[ci] * 3;
    const co = ci * 3;
    full[go] = positions[co];
    full[go + 1] = positions[co + 1];
    full[go + 2] = positions[co + 2];
  }

  // --- Synchronize ALL Helper Vertices (`helper-tights`, `helper-skirt`, `helper-hair`, eye helpers, joint cubes) ---
  // Transfers the exact smooth C2 body displacement field onto every helper vertex so
  // garments bound to helpers never diverge or clip into the sculpted skin.
  const bodyDelta = new Float32Array(compactCount * 3);
  for (let i = 0; i < compactCount * 3; i++) {
    bodyDelta[i] = positions[i] - preSculptCompact[i];
  }

  if (baseFullPositions && globalToCompact) {
    const table = getOrBuildHelperTransferTable(baseFullPositions, globalToCompact, compactToGlobal);
    const { helperGlobals, neighborCompact, neighborWeights } = table;
    const helperCount = helperGlobals.length;
    for (let hi = 0; hi < helperCount; hi++) {
      const go = helperGlobals[hi] * 3;
      const baseK = hi * HELPER_KNN;
      let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < HELPER_KNN; k++) {
        const co = neighborCompact[baseK + k] * 3;
        const w = neighborWeights[baseK + k];
        dx += bodyDelta[co] * w;
        dy += bodyDelta[co + 1] * w;
        dz += bodyDelta[co + 2] * w;
      }
      full[go] += dx;
      full[go + 1] += dy;
      full[go + 2] += dz;
    }
  } else {
    // Fallback if caller didn't supply static baseFullPositions/globalToCompact
    const g2c = new Int32Array(fullCount).fill(-1);
    for (let ci = 0; ci < compactCount; ci++) g2c[compactToGlobal[ci]] = ci;
    const table = getOrBuildHelperTransferTable(full, g2c, compactToGlobal);
    const { helperGlobals, neighborCompact, neighborWeights } = table;
    for (let hi = 0; hi < helperGlobals.length; hi++) {
      const go = helperGlobals[hi] * 3;
      const baseK = hi * HELPER_KNN;
      let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < HELPER_KNN; k++) {
        const co = neighborCompact[baseK + k] * 3;
        const w = neighborWeights[baseK + k];
        dx += bodyDelta[co] * w;
        dy += bodyDelta[co + 1] * w;
        dz += bodyDelta[co + 2] * w;
      }
      full[go] += dx;
      full[go + 1] += dy;
      full[go + 2] += dz;
    }
  }

  // Re-ground minY = 0 on body mesh cleanly
  let minY = Infinity;
  for (let i = 1; i < positions.length; i += 3) minY = Math.min(minY, positions[i]);
  if (Number.isFinite(minY) && Math.abs(minY) > 1e-6) {
    for (let i = 1; i < positions.length; i += 3) positions[i] -= minY;
    for (let i = 1; i < full.length; i += 3) full[i] -= minY;
  }
}
