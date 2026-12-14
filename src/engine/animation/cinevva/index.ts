/**
 * Cinevva CC0 animation library (359 clips/poses) retargeted onto the
 * canonical HumanoidRig used by both the 'mpfb2' and 'lowpolyres' backends.
 *
 * Browser:  await loadCinevvaCatalogBrowser(); await loadCinevvaClip(id);
 *           evaluateCinevvaClipOnRig(rig, metrics, id, time);
 *           // or set RigPoseOptions.externalClipId in evaluateRigPose.
 * Node/tests: loadAllCinevvaFromDiskSync(); then evaluate synchronously.
 *
 * The retarget also reads Mixamo-named rigs; a few Mixamo test clips
 * (mixamoSamples.ts) are fetched at runtime from the three.js examples.
 * BVH mocap: CMU cycles are bundled (public/assets/animations/cmu) and the
 * Bandai Namco test clips are fetched at runtime (mocapLibraries.ts).
 */
export {
  CINEVVA_DEFAULT_BASE_URL,
  getBandaiCatalog,
  getCinevvaCatalog,
  getCinevvaClipInfo,
  getCinevvaClipInfoBySource,
  getCmuCatalog,
  getMixamoSampleCatalog,
  listCinevvaClips,
  loadCinevvaCatalogBrowser,
  registerCinevvaCatalog,
  type CinevvaClipGroup,
  type CinevvaClipInfo,
  type CinevvaClipKind,
  type CinevvaManifest,
} from './catalog';
export {
  parseGlbPack,
  sampleSourceClip,
  wrapClipTime,
  type BoneTrack,
  type ParsedClip,
  type ParsedPack,
  type SourceBone,
  type SourceSkeleton,
} from './glb';
export {
  getLoadedCinevvaClip,
  getLoadedCinevvaPack,
  loadAllCinevvaFromDiskSync,
  loadBandaiClipsFromDiskSync,
  loadCinevvaCatalogFromDisk,
  loadCinevvaClip,
  loadCinevvaPack,
  loadCinevvaPackFromBuffer,
  loadCinevvaPackSyncFromDisk,
  loadCmuClipsFromDiskSync,
  loadMixamoSamplesFromDiskSync,
  loadMocapPackFromText,
  registerCinevvaPack,
  type LoadedCinevvaClip,
} from './loader';
export {
  buildRetargetContext,
  detectSourceRigProfile,
  createRetargetedExportClip,
  evaluateCinevvaClipOnRig,
  evaluateExternalClipOnRig,
  evaluateLoadedCinevvaClipOnRig,
  getRetargetContext,
  type EvaluateCinevvaOptions,
  type RetargetContext,
  type SourceRigProfile,
} from './retarget';
export {
  isMixamoSamplePack,
  MIXAMO_SAMPLE_CACHE_DIR,
  MIXAMO_SAMPLE_CLIPS,
  MIXAMO_SAMPLE_FILES,
  MIXAMO_SAMPLE_REMOTE_BASE,
  mixamoSampleUrl,
} from './mixamoSamples';
export {
  findBvhLoop,
  parseBvh,
  parseBvhToPack,
  bvhToPack,
  type BvhDocument,
  type BvhJoint,
  type BvhPackOptions,
} from './bvh';
export {
  BANDAI_CACHE_DIR,
  BANDAI_CLIPS,
  BANDAI_REMOTE_BASE,
  bandaiUrl,
  CMU_CLIPS,
  isBandaiPack,
  isCmuPack,
  mocapBvhOptions,
} from './mocapLibraries';
