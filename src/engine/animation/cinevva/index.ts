/**
 * Cinevva CC0 animation library (359 clips/poses) retargeted onto the
 * canonical HumanoidRig used by both the 'mpfb2' and 'lowpolyres' backends.
 *
 * Browser:  await loadCinevvaCatalogBrowser(); await loadCinevvaClip(id);
 *           evaluateCinevvaClipOnRig(rig, metrics, id, time);
 *           // or set RigPoseOptions.externalClipId in evaluateRigPose.
 * Node/tests: loadAllCinevvaFromDiskSync(); then evaluate synchronously.
 */
export {
  CINEVVA_DEFAULT_BASE_URL,
  getCinevvaCatalog,
  getCinevvaClipInfo,
  getCinevvaClipInfoBySource,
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
  registerCinevvaPack,
  type LoadedCinevvaClip,
} from './loader';
export {
  buildRetargetContext,
  createRetargetedExportClip,
  evaluateCinevvaClipOnRig,
  evaluateExternalClipOnRig,
  evaluateLoadedCinevvaClipOnRig,
  getRetargetContext,
  type EvaluateCinevvaOptions,
  type RetargetContext,
} from './retarget';
