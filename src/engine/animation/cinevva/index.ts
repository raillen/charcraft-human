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
 */
export {
  CINEVVA_DEFAULT_BASE_URL,
  getCinevvaCatalog,
  getCinevvaClipInfo,
  getCinevvaClipInfoBySource,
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
  loadCinevvaCatalogFromDisk,
  loadCinevvaClip,
  loadCinevvaPack,
  loadCinevvaPackFromBuffer,
  loadCinevvaPackSyncFromDisk,
  loadMixamoSamplesFromDiskSync,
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
