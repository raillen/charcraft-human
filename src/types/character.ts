export type AssetCategoryId =
  | 'human'
  | 'creature'
  | 'animal'
  | 'vegetation'
  | 'vehicle'
  | 'building'
  | 'weapon'
  | 'prop';

export type ArtStyleId = 'mpfb2' | 'lowpolyres';

export type GenderPresentation = 'feminine' | 'neutral' | 'masculine';
export type AgeGroup = 'baby' | 'child' | 'teen' | 'adult' | 'elder';
export type TorsoShape = 'balanced' | 'athletic' | 'pear' | 'broad' | 'compact';
export type PostureType = 'upright' | 'heroic' | 'relaxed' | 'slouched';

export type HeadShape = 'oval' | 'round' | 'square' | 'diamond' | 'heart' | 'blocky' | 'oblong' | 'rectangle' | 'triangle';
export type NoseStyle = 'button' | 'straight' | 'pointed' | 'wide' | 'flat' | 'none';
export type EarStyle = 'normal' | 'round' | 'pointed' | 'large' | 'minimal';
export type FacialHairStyle = 'none' | 'stubble' | 'mustache' | 'goatee' | 'full_beard' | 'long_beard' | 'handlebar' | 'soul_patch' | 'chinstrap' | 'van_dyke' | 'sideburns';
export type MakeupStyle = 'none' | 'blush' | 'eyeliner' | 'lipstick' | 'warrior_paint' | 'cyber_lines' | 'star_cheek' | 'glitter' | 'star_eye' | 'half_mask';
export type ScarStyle = 'none' | 'eye_slash' | 'cheek_cross' | 'nose_bridge' | 'chin_nick' | 'diagonal' | 'vertical' | 'lip_cut' | 'temple' | 'cleft';

export type EyeStyle = 'expressive' | 'minimal' | 'large_cartoon' | 'anime' | 'pixel' | 'half_closed' | 'button' | 'determined';
export type EyebrowStyle = 'natural' | 'arched' | 'thick' | 'thin' | 'angry' | 'worried' | 'pixel';
export type MouthStyle = 'smile' | 'grin' | 'neutral' | 'sad' | 'angry' | 'open_happy' | 'smirk' | 'surprised' | 'comic_o';
export type FaceExpression = 'neutral' | 'happy' | 'confident' | 'surprised' | 'angry' | 'sad' | 'playful';
export type FaceTechnique = 'auto' | 'texture' | 'decal' | 'geometry' | 'hybrid';

export type HairStyleId =
  | 'bald'
  | 'short_crop'
  | 'spiky'
  | 'side_part'
  | 'bob'
  | 'long_straight'
  | 'long_curly'
  | 'lob'
  | 'shag'
  | 'wolf_cut'
  | 'buzz_cut'
  | 'quiff'
  | 'fauxhawk'
  | 'cornrows'
  | 'locs'
  | 'space_buns'
  | 'half_updo'
  | 'short_curly'
  | 'single_braid'
  | 'pixie'
  | 'wavy_shoulder'
  | 'curly_afro'
  | 'ponytail'
  | 'twin_buns'
  | 'high_bun'
  | 'braids'
  | 'mohawk'
  | 'pompadour'
  | 'undercut'
  | 'mullet'
  | 'afro_puffs'
  | 'messy_bun'
  | 'twists'
  | 'bob_curly';

export type HairTextureType = 'straight' | 'wavy' | 'curly' | 'coily';
export type BangsStyle = 'none' | 'straight' | 'side_swept' | 'curtain' | 'spiky' | 'blunt' | 'micro' | 'parted' | 'wispy';

export type TopStyleId =
  | 'tshirt'
  | 'shirt'
  | 'tank'
  | 'hoodie'
  | 'jacket'
  | 'coat'
  | 'vest'
  | 'sweater'
  | 'sport_jersey'
  | 'tunic'
  | 'armor_chest'
  | 'overall_top';

export type BottomStyleId =
  | 'pants'
  | 'jeans'
  | 'shorts'
  | 'skirt_short'
  | 'skirt_long'
  | 'dress_skirt'
  | 'joggers'
  | 'cargo_pants'
  | 'overalls';

export type ShoeStyleId =
  | 'sneakers'
  | 'boots'
  | 'loafers'
  | 'sandals'
  | 'high_tops'
  | 'combat_boots'
  | 'barefoot';

export type FabricPatternId =
  | 'solid'
  | 'stripes_h'
  | 'stripes_v'
  | 'plaid'
  | 'dots'
  | 'camo'
  | 'denim'
  | 'knit'
  | 'leather'
  | 'emblem'
  | 'handpainted';

export type HeadwearId = 'none' | 'cap' | 'beanie' | 'fedora' | 'wizard_hat' | 'helmet' | 'crown' | 'headband' | 'beret';
export type EyewearId = 'none' | 'round_glasses' | 'square_glasses' | 'sunglasses' | 'visor' | 'goggles' | 'monocle';
export type NeckwearId = 'none' | 'scarf' | 'necklace' | 'tie' | 'choker' | 'bandana';
export type BackAccessoryId = 'none' | 'backpack' | 'cape' | 'satchel' | 'quiver' | 'jetpack' | 'wings_mini';
export type HandAccessoryId = 'none' | 'gloves' | 'fingerless' | 'watch' | 'bracelets';
export type FacewearId = 'none' | 'mask_surgical' | 'bandana_mask' | 'cyber_mask';
export type EarringId = 'none' | 'studs' | 'hoops' | 'drops';
export type BeltStyleId = 'none' | 'classic' | 'utility' | 'sash';

export type ShaderId =
  | 'standard'
  | 'toon'
  | 'cel'
  | 'flat'
  | 'unlit'
  | 'pixelart'
  | 'retro_ps1'
  | 'retro_n64'
  | 'hand_painted'
  | 'clay'
  | 'matcap'
  | 'wireframe'
  | 'outline';

export type PoseId = 'neutral' | 'tpose' | 'apose' | 'heroic' | 'relaxed' | 'wave' | 'custom';
export type AnimationId =
  | 'none'
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'sneak'
  | 'crouch_idle'
  | 'jump'
  | 'combat_idle'
  | 'punch_combo'
  | 'kick'
  | 'wave'
  | 'celebrate'
  | 'dance_groove'
  | 'stretch'
  | 'look_around';

export type CameraPresetId = 'threeQuarter' | 'front' | 'side' | 'back' | 'top' | 'face';
export type LightingPresetId = 'studio' | 'warm' | 'cool' | 'dramatic' | 'flat';

export interface JointRotation {
  x: number;
  y: number;
  z: number;
}

export interface CustomJointOverrides {
  hips: JointRotation;
  spine: JointRotation;
  head: JointRotation;
  upperArmL: JointRotation;
  upperArmR: JointRotation;
  forearmL: JointRotation;
  forearmR: JointRotation;
  thighL: JointRotation;
  thighR: JointRotation;
  shinL: JointRotation;
  shinR: JointRotation;
}

export type BasewearId = 'none' | 'athletic' | 'shorts';

export interface BodyParams {
  gender: GenderPresentation;
  age: AgeGroup;
  height: number; // 0.72 - 1.25
  weight: number; // 0.7 - 1.35
  musculature: number; // 0 - 1
  muscleDefinition: number; // 0 - 1 (anatomical groove & ridge definition)
  bodyFat: number; // 0 - 1 (lean to plus-size: belly/softness)
  build: number; // 0 - 1 (slim to sturdy skeletal frame)
  headRatio: number; // 0.75 - 1.45
  torsoLength: number; // 0.82 - 1.2
  armLength: number; // 0.8 - 1.2
  legLength: number; // 0.8 - 1.25
  shoulderWidth: number; // 0.75 - 1.35
  shoulderSlope: number; // 0 - 1 (0 = square, 0.5 = neutral, 1 = sloped)
  chestDepth: number; // 0.75 - 1.35
  bustVolume: number; // 0 - 1 (pectoral / breast projection)
  waistWidth: number; // 0.72 - 1.35
  abdomenVolume: number; // 0 - 1 (belly projection)
  hipWidth: number; // 0.75 - 1.35
  gluteVolume: number; // 0 - 1 (gluteal projection)
  thighThickness: number; // 0.75 - 1.35
  calfThickness: number; // 0.75 - 1.35
  armThickness: number; // 0.75 - 1.35
  neckLength: number;
  neckWidth: number;
  neckDefinition: number;
  fingerLength: number;
  palmWidth: number;
  fingerThickness: number;
  handSize: number; // 0.75 - 1.35
  footSize: number; // 0.8 - 1.3
  torsoShape: TorsoShape;
  posture: PostureType;
  skinColor: string;
  basewear: BasewearId;
  basewearColor: string;
  basewearTrimColor: string;
}

export interface HeadParams {
  headShape: HeadShape;
  faceHeight: number;
  foreheadWidth: number;
  jawAngle: number;
  chinWidth: number;
  noseWidth: number;
  noseProjection: number;
  faceWidth: number; // 0.8 - 1.2
  jawWidth: number; // 0.7 - 1.25
  chinProjection: number;
  noseBridge: number;
  chinLength: number; // 0.75 - 1.25
  cheekFullness: number; // 0 - 1
  cheekbone: number; // 0 - 1
  faceDepth: number; // 0.85 - 1.15
  browProminence: number; // 0 - 1
  eyeSocketDepth: number; // 0 - 1
  philtrum: number; // 0 - 1
  noseStyle: NoseStyle;
  noseSize: number; // 0.6 - 1.4
  earStyle: EarStyle;
  earSize: number; // 0.6 - 1.4
  earTilt: number; // -15 - 15 deg
  earForward: number; // -1 - 1
}

export interface FaceDetailsParams {
  freckles: number; // 0 - 1
  freckleDensity: number; // 0.4 - 1.6
  scar: ScarStyle;
  scarIntensity: number; // 0 - 1
  makeup: MakeupStyle;
  makeupIntensity: number; // 0 - 1
  makeupColor: string;
  facialHair: FacialHairStyle;
  facialHairColor: string;
  technique: FaceTechnique;
}

export interface EyesAndExpressionParams {
  eyeStyle: EyeStyle;
  eyeColor: string;
  eyeScale: number; // 0.65 - 1.4
  eyeSpacing: number; // 0.75 - 1.3
  eyeHeight: number; // -0.15 - 0.15
  eyeRotation: number; // -20 - 20 deg
  irisSize: number; // 0.6 - 1.4
  pupilSize: number; // 0.6 - 1.3
  eyeRoundness: number; // 0.7 - 1.3
  lashLength: number; // 0 - 1
  blinkSpeed: number; // 0.5 - 2
  blinkAmount: number; // 0 - 1
  eyebrowStyle: EyebrowStyle;
  eyebrowColor: string;
  eyebrowThickness: number; // 0.6 - 1.5
  eyebrowArch: number; // 0 - 1
  eyebrowLength: number; // 0.8 - 1.2
  mouthStyle: MouthStyle;
  mouthScale: number; // 0.65 - 1.4
  mouthWidth: number; // 0.8 - 1.2
  mouthHeight: number; // -0.15 - 0.15
  lipFullness: number; // 0 - 1
  lipColor: string;
  expression: FaceExpression;
}

export interface HairParams {
  style: HairStyleId;
  texture: HairTextureType;
  bangs: BangsStyle;
  sidePart: number; // -1 to 1
  length: number; // 0.6 - 1.4
  volume: number; // 0.7 - 1.4
  waveAmount: number; // 0 - 1
  curlAmount: number; // 0 - 1
  strandThickness: number; // 0.6 - 1.5
  strandDensity: number; // 0.6 - 1.5
  bangsLength: number; // 0 - 1
  bangsSweep: number; // -1 - 1
  flyaways: number; // 0 - 1
  primaryColor: string;
  secondaryColor: string;
  highlights: number; // 0 - 1
  /** Root→tip two-tone gradient strength (0 = solid, 1 = full secondary at tips). */
  gradient: number; // 0 - 1
  /** Accent streak (mechas) color blended into a subset of locks. */
  streakColor: string;
  streakAmount: number; // 0 - 1
}

export interface TopClothingParams {
  style: TopStyleId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  pattern: FabricPatternId;
  sleeveLength: number; // 0 - 1
  fit: number; // 0 - 1 (slim to oversized)
  collarDetail: boolean;
  pocketDetail: boolean;
  materialRoughness: number; // 0.1 - 1
  materialMetalness: number; // 0 - 1
}

export interface BottomClothingParams {
  style: BottomStyleId;
  primaryColor: string;
  secondaryColor: string;
  pattern: FabricPatternId;
  length: number; // 0.3 - 1
  volume: number; // 0.8 - 1.35
  cuffDetail: boolean;
  materialRoughness: number;
}

export interface FootwearParams {
  style: ShoeStyleId;
  primaryColor: string;
  secondaryColor: string;
  soleColor: string;
  soleHeight: number; // 0.7 - 1.4
  laces: boolean;
}

export interface AccessoriesParams {
  headwear: HeadwearId;
  headwearColor: string;
  eyewear: EyewearId;
  eyewearColor: string;
  neckwear: NeckwearId;
  neckwearColor: string;
  back: BackAccessoryId;
  backColor: string;
  hands: HandAccessoryId;
  handsColor: string;
  facewear: FacewearId;
  facewearColor: string;
  earrings: EarringId;
  earringsColor: string;
  belt: BeltStyleId;
  beltColor: string;
}

export interface MaterialSettings {
  polyDensity: number; // 0.5 - 1.5
  textureResolution: 64 | 128 | 256 | 512 | 1024 | 2048;
  textureFilter: 'nearest' | 'linear';
  skinRoughness: number;
  clothDetailStrength: number;
  seamDetail: boolean;
  handPaintedShading: number; // 0 - 1
}

export interface ShaderParams {
  activeShader: ShaderId;
  lightIntensity: number; // 0.3 - 2.2
  shadowSteps: number; // 2 - 6
  outlineEnabled: boolean;
  outlineThickness: number; // 0.005 - 0.045
  outlineColor: string;
  saturation: number; // 0 - 2
  contrast: number; // 0.5 - 1.8
  dithering: number; // 0 - 1
  grain: number; // 0 - 1
  posterize: number; // 0 - 16 (0 = off)
  specularStrength: number; // 0 - 1
  virtualResolution: number; // 64 - 512
  aoStrength: number; // 0 - 1
  ps1VertexSnap: number; // 0 - 1
  ps1AffineWarp: number; // 0 - 1
  ps1Jitter: number; // 0 - 1
}

export type AnimationCheckRegion =
  | 'headNeck'
  | 'torso'
  | 'arms'
  | 'hands'
  | 'legs'
  | 'feet';

export type AnimationCheckMode = 'isolate' | 'calibrate';

export interface AnimationCheckState {
  enabled: boolean;
  mode: AnimationCheckMode;
  regions: Record<AnimationCheckRegion, boolean>;
  /** Renders live 3D torso/upper-limb collision capsules & closest-point markers in the viewport. */
  showCollisionOverlay?: boolean;
}

export type CollisionValidationStatus = 'clear' | 'proximity' | 'contact';
export type UpperLimbSegmentId = 'upperArm' | 'forearm' | 'hand';
export type TorsoZoneId = 'chest' | 'waist' | 'pelvis';

export interface ArmTorsoValidationSide {
  status: CollisionValidationStatus;
  /** Signed surface-to-surface clearance in millimeters (> 0 clear, <= 0 contact/overlap). */
  clearanceMm: number;
  closestSegment: UpperLimbSegmentId;
  closestTorsoZone: TorsoZoneId;
  correctedContacts: number;
}

export interface TorsoArmCollisionTelemetry {
  overallStatus: CollisionValidationStatus;
  minClearanceMm: number;
  activeCorrections: number;
  left: ArmTorsoValidationSide;
  right: ArmTorsoValidationSide;
}

export interface RigIkTelemetry {
  kneeLeftDeg: number;
  kneeRightDeg: number;
  elbowLeftDeg: number;
  elbowRightDeg: number;
  spineTiltDeg: number;
  headYawDeg: number;
  torsoArmCollision?: TorsoArmCollisionTelemetry;
}

export type BoneWeightGroupId =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'shoulders'
  | 'upperArms'
  | 'forearms'
  | 'hands'
  | 'thighs'
  | 'shins'
  | 'feet';

export type BoneWeightSideFilter = 'both' | 'L' | 'R';

export interface BoneWeightAdjustment {
  /** Multiplier applied to this bone group's influence before renormalization (0.2 - 2.5). */
  gain: number;
  /** Number of Laplacian mesh-edge smoothing iterations (0 - 6). */
  smooth: number;
  /** Power-curve falloff sharpness (0.4 - 2.2; >1 sharpens, <1 softens). */
  contrast: number;
}

export type BoneWeightOverrides = Partial<Record<BoneWeightGroupId, BoneWeightAdjustment>>;

export interface BoneWeightDebugState {
  enabled: boolean;
  selectedGroup: BoneWeightGroupId;
  side: BoneWeightSideFilter;
}

export interface BoneWeightGroupStats {
  affectedVertices: number;
  totalVertices: number;
  avgWeight: number;
  maxWeight: number;
  matchedBoneNames: string[];
}

export interface RigParams {
  pose: PoseId;
  animation: AnimationId;
  externalClipId: string | null;
  externalRootMotion: 'in-place' | 'full';
  animationSpeed: number; // 0.25 - 2.5
  isPlaying: boolean;
  /** Enables 2-Bone Analytical IK for procedural animations. */
  ikEnabled: boolean;
  /** Locks stance feet to the floor plane (ankleRestY). */
  footLocking: boolean;
  /** Bendy Spine Hermite spline + Ribbon limb arc intensity (0 - 1). */
  bendyStrength: number;
  /** Head/neck Look-At stabilization intensity (0 - 1). */
  lookAtStrength: number;
  showSkeleton: boolean;
  showBaseMesh: boolean;
  preventIntersections: boolean;
  /** Extra safety clearance (meters) for full-body self-collision physics (0 - 0.04). */
  collisionMargin: number;
  gripLeft: number;
  gripRight: number;
  customJoints: CustomJointOverrides;
  /** Optional non-destructive per-bone-group skinning weight corrections. */
  boneWeightOverrides?: BoneWeightOverrides;
}

export type MhPackSlotId =
  | 'hair'
  | 'top'
  | 'bottom'
  | 'dress'
  | 'suit'
  | 'underwear'
  | 'footwear'
  | 'hat'
  | 'gloves'
  | 'eyewear'
  | 'facewear'
  | 'facialhair'
  | 'accessory'
  | 'eyebrows'
  | 'eyelashes'
  | 'eyes'
  | 'teeth'
  | 'tongue';

export interface MhPacksAccessorySelection {
  id: string;
  materialId?: string | null;
}

export interface MhPacksParams {
  enabled: boolean;
  hairId: string | null;
  hairMaterialId: string | null;
  skinId: string | null;
  proxyId: string | null;
  topId: string | null;
  topMaterialId: string | null;
  bottomId: string | null;
  bottomMaterialId: string | null;
  dressId: string | null;
  dressMaterialId: string | null;
  suitId: string | null;
  suitMaterialId: string | null;
  underwearId: string | null;
  underwearMaterialId: string | null;
  footwearId: string | null;
  footwearMaterialId: string | null;
  hatId: string | null;
  hatMaterialId: string | null;
  glovesId: string | null;
  glovesMaterialId: string | null;
  eyewearId: string | null;
  eyewearMaterialId: string | null;
  facewearId: string | null;
  facewearMaterialId: string | null;
  facialhairId: string | null;
  facialhairMaterialId: string | null;
  eyebrowsId: string | null;
  eyebrowsMaterialId: string | null;
  eyelashesId: string | null;
  eyelashesMaterialId: string | null;
  eyesId: string | null;
  eyesMaterialId: string | null;
  teethId: string | null;
  teethMaterialId: string | null;
  tongueId: string | null;
  tongueMaterialId: string | null;
  accessories: MhPacksAccessorySelection[];
  /** Additional layered clothing items stacked freely alongside primary slots. */
  extraClothes?: MhPacksAccessorySelection[];
  morphTargets: Record<string, number>;
  poseId: string | null;
}

export type Mpfb2RigPreset = 'default' | 'game_engine' | 'game_engine_with_breast' | 'mixamo';

export interface Mpfb2Params {
  ancestryAfrican: number; // 0 - 1
  ancestryAsian: number; // 0 - 1
  ancestryCaucasian: number; // 0 - 1
  proportions: number; // 0 - 1 (uncommon to ideal)
  breastCupSize: number; // 0 - 1 (mincup to maxcup)
  breastFirmness: number; // 0 - 1 (minfirmness to maxfirmness)
  subdivisionLevel: 0 | 1;
  rigPreset: Mpfb2RigPreset;
  facialMorphExpressions: boolean;
  asymmetry: number; // 0 - 1
}

export type CreatureMorphology =
  | 'humanoid'
  | 'minotaur'
  | 'faun'
  | 'werewolf'
  | 'naga'
  | 'mermaid';

export type CreatureLegType = 'human' | 'digitigrade' | 'hoofed' | 'pawed';
export type CreatureTailType = 'none' | 'bovine' | 'lupine' | 'serpent' | 'mermaid';
export type CreatureHornStyle = 'none' | 'bull' | 'ram' | 'devil' | 'stag' | 'crest';
export type CreatureEarStyle = 'human' | 'pointed_elf' | 'lupine' | 'feline' | 'bovine' | 'fin';
export type CreaturePupilShape = 'round' | 'slit_vertical' | 'goat_horizontal' | 'glow';
export type CreatureSkinPattern = 'none' | 'scales' | 'fur' | 'stripes' | 'spots' | 'chitin';

export interface CreatureParams {
  morphology: CreatureMorphology;
  legType: CreatureLegType;
  tailType: CreatureTailType;
  tailLength: number; // 0.6 - 1.6
  tailThickness: number; // 0.6 - 1.5
  tailCoil: number; // 0 - 1
  finScale: number; // 0 - 1.4
  snoutLength: number; // 0 - 1
  snoutWidth: number; // 0.7 - 1.35
  fangSize: number; // 0 - 1
  hornStyle: CreatureHornStyle;
  hornSize: number; // 0.5 - 1.6
  hornColor: string;
  beastEarStyle: CreatureEarStyle;
  pupilShape: CreaturePupilShape;
  skinPattern: CreatureSkinPattern;
  skinPatternColor: string;
  skinPatternIntensity: number; // 0 - 1
}

export interface CharacterConfig {
  assetCategory: AssetCategoryId;
  artStyle: ArtStyleId;
  seed: string;
  body: BodyParams;
  head: HeadParams;
  face: FaceDetailsParams;
  eyes: EyesAndExpressionParams;
  hair: HairParams;
  top: TopClothingParams;
  bottom: BottomClothingParams;
  footwear: FootwearParams;
  accessories: AccessoriesParams;
  materials: MaterialSettings;
  shader: ShaderParams;
  rig: RigParams;
  creature: CreatureParams;
  mpfb2: Mpfb2Params;
  mhpacks: MhPacksParams;
}

export interface ViewportSettings {
  projection: 'perspective' | 'orthographic';
  showGrid: boolean;
  gridSize: number;
  showAxes: boolean;
  backgroundColor: string;
  transparentBg: boolean;
  autoRotate: boolean;
  wireframe: boolean;
  lightingPreset: LightingPresetId;
  keyLightIntensity: number;
  ambientIntensity: number;
  environmentIntensity: number;
  shadowsEnabled: boolean;
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  materials: number;
  meshes: number;
  drawCalls: number;
}

export type LockableSection =
  | 'artStyle'
  | 'body'
  | 'head'
  | 'face'
  | 'eyes'
  | 'hair'
  | 'top'
  | 'bottom'
  | 'footwear'
  | 'accessories'
  | 'materials'
  | 'shader'
  | 'creature'
  | 'mhpacks';

export type LocksMap = Record<string, boolean>;

export interface CharacterPreset {
  id: string;
  name: string;
  description: string;
  artStyle: ArtStyleId;
  isCustom?: boolean;
  createdAt?: number;
  config: CharacterConfig;
}

export interface ShortcutMap {
  frame: string;
  randomize: string;
  wireframe: string;
  grid: string;
  toggleUi: string;
  savePreset: string;
  exportAsset: string;
}

export type ExportFormat = 'glb' | 'gltf' | 'obj' | 'json' | 'png' | 'atlas';
export type TargetEngine = 'generic' | 'blender' | 'unity' | 'unreal' | 'godot';

export interface ExportOptions {
  format: ExportFormat;
  targetEngine: TargetEngine;
  includeRig: boolean;
  includeAnimations: boolean;
  includeTextures: boolean;
  includeMorphTargets?: boolean;
  mergeMeshes: boolean;
  consolidateMaterials: boolean;
  scale: number;
  lodLevel: 'high' | 'medium' | 'low';
  optimizeGeometry: boolean;
  pngTransparent: boolean;
  pngResolution: 1024 | 2048;
  fileName: string;
}
