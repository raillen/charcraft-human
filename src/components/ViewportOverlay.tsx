import React, { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  ArrowsClockwise,
  ArrowsOut,
  Bone,
  Camera,
  CaretDown,
  Cube,
  CubeTransparent,
  Crosshair,
  DiceFive,
  EyeSlash,
  FolderOpen,
  GridFour,
  Hand,
  Minus,
  NavigationArrow,
  Pause,
  Play,
  Plus,
  SunHorizon,
  VideoCamera,
} from '@phosphor-icons/react';
import { getCinevvaClipInfo } from '../engine/animation/cinevva';
import { PROCEDURAL_ANIMATION_CATALOG } from '../engine/animation/procedural';
import { useCinevvaCatalog } from '../hooks/useCinevvaCatalog';
import { SHADER_CATALOG } from '../core/catalog';
import { resolveCharacterDna } from '../core/prng';
import {
  AnimationId,
  CameraPresetId,
  LightingPresetId,
  ModelStats,
  PoseId,
  ShaderId,
  ViewportSettings,
} from '../types/character';

interface ViewportOverlayProps {
  viewport: ViewportSettings;
  onUpdateViewport: (patch: Partial<ViewportSettings>) => void;
  activeShader: ShaderId;
  onChangeShader: (shader: ShaderId) => void;
  onCameraPreset: (preset: CameraPresetId) => void;
  onFrame: () => void;
  onScreenshot: () => void;
  onToggleFullscreen: () => void;
  stats: ModelStats;
  isPlaying: boolean;
  animation: AnimationId;
  onTogglePlay: () => void;
  uiHidden: boolean;
  // Optional chrome actions wired by App (history / ui / seed / rig toggles).
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onHideUi?: () => void;
  onRandomizeAll?: () => void;
  seed?: string;
  onApplySeed?: (seed: string) => void;
  onSaveCustomPreset?: (name: string) => void;
  onImportJson?: (jsonText: string) => void;
  onExportJson?: () => void;
  pose?: PoseId;
  externalClipId?: string | null;
  onChangePose?: (pose: PoseId) => void;
  onChangeAnimation?: (animation: AnimationId) => void;
  onClearExternalClip?: () => void;
  showSkeleton?: boolean;
  showBaseMesh?: boolean;
  onToggleSkeleton?: () => void;
  onToggleBaseMesh?: () => void;
}

const CAMERA_VIEWS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'threeQuarter', label: '3/4' },
  { id: 'front', label: 'Frente' },
  { id: 'side', label: 'Lateral' },
  { id: 'back', label: 'Costas' },
  { id: 'top', label: 'Topo' },
  { id: 'face', label: 'Rosto' },
];

const LIGHTING_OPTIONS: Array<{ id: LightingPresetId; label: string }> = [
  { id: 'studio', label: 'Estúdio' },
  { id: 'warm', label: 'Quente' },
  { id: 'cool', label: 'Frio' },
  { id: 'dramatic', label: 'Dramático' },
  { id: 'flat', label: 'Neutro' },
];

const ANIMATION_OPTIONS: Array<{ id: AnimationId; label: string }> = [
  ...PROCEDURAL_ANIMATION_CATALOG.map((clip) => ({ id: clip.id as AnimationId, label: clip.shortLabel })),
  { id: 'none', label: 'Nenhuma' },
];

const chrome =
  'bg-white/95 dark:bg-[#151a24]/95 backdrop-blur border border-slate-200/90 dark:border-white/10 rounded-xl shadow-sm';
const iconButton = (active?: boolean) =>
  `p-1.5 rounded-lg transition-colors ${
    active
      ? 'bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
      : 'text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
  }`;

/** Zoom through the canvas' own wheel handler (OrbitControls) — the engine
 *  exposes no zoom API, and dispatching the native event keeps us off it. */
function dispatchCanvasZoom(direction: 1 | -1): void {
  const canvas = document.querySelector('[data-testid="three-viewport"] canvas');
  if (!canvas) return;
  canvas.dispatchEvent(
    new WheelEvent('wheel', { deltaY: direction * 120, bubbles: true, cancelable: true })
  );
}

export const ViewportOverlay: React.FC<ViewportOverlayProps> = React.memo(({
  viewport,
  onUpdateViewport,
  activeShader,
  onChangeShader,
  onCameraPreset,
  onFrame,
  onScreenshot,
  onToggleFullscreen,
  isPlaying,
  animation,
  onTogglePlay,
  uiHidden,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onHideUi,
  onRandomizeAll,
  seed,
  onApplySeed,
  onSaveCustomPreset,
  onImportJson,
  onExportJson,
  pose,
  externalClipId,
  onChangePose,
  onChangeAnimation,
  onClearExternalClip,
  showSkeleton,
  showBaseMesh,
  onToggleSkeleton,
  onToggleBaseMesh,
}) => {
  const { clips: cineClips } = useCinevvaCatalog();
  const activeExternalClip = externalClipId
    ? cineClips.find((c) => c.id === externalClipId) ?? getCinevvaClipInfo(externalClipId)
    : undefined;
  const [controlMode, setControlMode] = useState<'orbit' | 'pan'>('orbit');
  const [anglesOpen, setAnglesOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [seedDraft, setSeedDraft] = useState(seed ?? '');

  useEffect(() => setSeedDraft(seed ?? ''), [seed]);

  if (uiHidden) return null;

  const dna = seed ? resolveCharacterDna(seed) : null;

  const handleJsonUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onImportJson?.(reader.result);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  return (
    <>
      {/* Top-center floating pill: history, hide UI, shader, lighting, projection */}
      <div className={`absolute top-3 left-1/2 -translate-x-1/2 z-10 ${chrome} flex items-center gap-0.5 px-1.5 py-1 max-w-[calc(100vw-180px)]`}>
        {onUndo && (
          <button type="button" onClick={onUndo} disabled={!canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer" className={`${iconButton()} disabled:opacity-35 disabled:pointer-events-none`}>
            <ArrowCounterClockwise size={15} />
          </button>
        )}
        {onRedo && (
          <button type="button" onClick={onRedo} disabled={!canRedo} title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer" className={`${iconButton()} disabled:opacity-35 disabled:pointer-events-none`}>
            <ArrowClockwise size={15} />
          </button>
        )}
        {onHideUi && (
          <button
            type="button"
            onClick={onHideUi}
            title="Ocultar interface (H)"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg whitespace-nowrap"
          >
            <EyeSlash size={14} />
            <span className="hidden sm:inline">Ocultar UI</span>
          </button>
        )}

        <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10 mx-1" />

        <label className="flex items-center gap-1 px-1">
          <span className="sr-only">Shader rápido</span>
          <select
            aria-label="Shader rápido"
            value={activeShader}
            onChange={(e) => onChangeShader(e.target.value as ShaderId)}
            className="bg-transparent text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer max-w-28"
          >
            {SHADER_CATALOG.map((shader) => (
              <option key={shader.id} value={shader.id} className="bg-white dark:bg-[#151a24]">
                {shader.label}
              </option>
            ))}
          </select>
        </label>

        <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10 mx-1" />

        <label className="flex items-center gap-1 px-1">
          <SunHorizon size={14} className="text-slate-400 shrink-0" />
          <span className="sr-only">Iluminação rápida</span>
          <select
            aria-label="Iluminação rápida"
            value={viewport.lightingPreset}
            onChange={(e) => onUpdateViewport({ lightingPreset: e.target.value as LightingPresetId })}
            className="bg-transparent text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer max-w-24"
          >
            {LIGHTING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#151a24]">
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10 mx-1 hidden sm:block" />

        <button
          type="button"
          onClick={() =>
            onUpdateViewport({
              projection: viewport.projection === 'perspective' ? 'orthographic' : 'perspective',
            })
          }
          title="Alternar Perspectiva / Ortográfica"
          aria-pressed={viewport.projection === 'orthographic'}
          className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg whitespace-nowrap"
        >
          <VideoCamera size={14} />
          Perspectiva / Orto
        </button>
      </div>

      {/* Top-right camera compass: N/E/S/W quick views + face/top shortcuts */}
      <div className="absolute top-3 right-3 z-10 hidden md:flex flex-col items-center gap-1.5">
        <div className="relative w-[68px] h-[68px] bg-white/95 dark:bg-[#151a24]/95 backdrop-blur border border-slate-200/90 dark:border-white/10 shadow-sm rounded-full" aria-label="Bússola de câmera">
          <NavigationArrow size={16} weight="fill" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[#0f6858] dark:text-teal-300 rotate-[38deg]" />
          <button type="button" onClick={() => onCameraPreset('front')} title="Frente (N)" aria-label="Câmera frontal" className="absolute left-1/2 -translate-x-1/2 -top-0.5 text-[9px] font-bold text-slate-500 dark:text-slate-300 hover:text-[#0f6858] dark:hover:text-teal-300">N</button>
          <button type="button" onClick={() => onCameraPreset('back')} title="Costas (S)" aria-label="Câmera traseira" className="absolute left-1/2 -translate-x-1/2 -bottom-0.5 text-[9px] font-bold text-slate-500 dark:text-slate-300 hover:text-[#0f6858] dark:hover:text-teal-300">S</button>
          <button type="button" onClick={() => onCameraPreset('side')} title="Lateral E" aria-label="Câmera lateral esquerda" className="absolute top-1/2 -translate-y-1/2 -right-0.5 text-[9px] font-bold text-slate-500 dark:text-slate-300 hover:text-[#0f6858] dark:hover:text-teal-300">E</button>
          <button type="button" onClick={() => onCameraPreset('side')} title="Lateral D" aria-label="Câmera lateral direita" className="absolute top-1/2 -translate-y-1/2 -left-0.5 text-[9px] font-bold text-slate-500 dark:text-slate-300 hover:text-[#0f6858] dark:hover:text-teal-300">W</button>
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={() => onCameraPreset('face')} className="px-2 py-1 text-[10px] font-medium rounded-lg bg-white/95 dark:bg-[#151a24]/95 border border-slate-200/90 dark:border-white/10 text-slate-600 dark:text-slate-200 hover:text-[#0f6858] dark:hover:text-teal-300 shadow-sm">Rosto</button>
          <button type="button" onClick={() => onCameraPreset('top')} className="px-2 py-1 text-[10px] font-medium rounded-lg bg-white/95 dark:bg-[#151a24]/95 border border-slate-200/90 dark:border-white/10 text-slate-600 dark:text-slate-200 hover:text-[#0f6858] dark:hover:text-teal-300 shadow-sm">Topo</button>
        </div>
      </div>

      {/* Bottom-left camera & view pill toolbar */}
      <div className={`absolute bottom-3 left-3 z-10 ${chrome} flex items-center gap-0.5 px-1.5 py-1 max-w-[calc(100vw-24px)] overflow-x-auto studio-scroll`}>
        {/* shortcut: engine OrbitControls exposes no mouse-button API; orbit = left-drag, pan = right-drag/two-finger. Toggle only announces the mode. */}
        <button
          type="button"
          onClick={() => setControlMode((mode) => (mode === 'orbit' ? 'pan' : 'orbit'))}
          aria-pressed={controlMode === 'pan'}
          title={controlMode === 'orbit' ? 'Orbitar: arraste com botão esquerdo. Trocar para deslizar (botão direito)' : 'Deslizar: arraste com botão direito. Trocar para orbitar'}
          aria-label={controlMode === 'orbit' ? 'Modo orbitar' : 'Modo deslizar'}
          className={iconButton(controlMode === 'pan')}
        >
          {controlMode === 'orbit' ? <ArrowsClockwise size={15} /> : <Hand size={15} />}
        </button>
        <button type="button" onClick={() => dispatchCanvasZoom(1)} title="Afastar" aria-label="Afastar zoom" className={iconButton()}>
          <Minus size={15} />
        </button>
        <button type="button" onClick={() => dispatchCanvasZoom(-1)} title="Aproximar" aria-label="Aproximar zoom" className={iconButton()}>
          <Plus size={15} />
        </button>
        <button type="button" onClick={onFrame} title="Enquadrar personagem (F)" aria-label="Enquadrar personagem" className={iconButton()}>
          <Crosshair size={15} />
        </button>
        <button type="button" onClick={onScreenshot} title="Capturar screenshot PNG" aria-label="Capturar screenshot PNG" className={iconButton()}>
          <Camera size={15} />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-pressed={isPlaying}
          title={isPlaying ? 'Pausar animação' : 'Reproduzir animação'}
          aria-label={isPlaying ? 'Pausar animação' : 'Reproduzir animação'}
          className={iconButton(isPlaying)}
        >
          {isPlaying ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ autoRotate: !viewport.autoRotate })}
          aria-pressed={viewport.autoRotate}
          title="Rotação automática"
          aria-label="Alternar rotação automática"
          className={iconButton(viewport.autoRotate)}
        >
          <ArrowsClockwise size={15} className={viewport.autoRotate ? 'animate-spin [animation-duration:3s]' : ''} />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ showGrid: !viewport.showGrid })}
          aria-pressed={viewport.showGrid}
          title="Alternar Grid (G)"
          aria-label="Alternar grid"
          className={iconButton(viewport.showGrid)}
        >
          <GridFour size={15} />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ wireframe: !viewport.wireframe })}
          aria-pressed={viewport.wireframe}
          title="Alternar Wireframe (W)"
          aria-label="Alternar wireframe"
          className={iconButton(viewport.wireframe)}
        >
          <CubeTransparent size={15} />
        </button>
        {onToggleSkeleton && (
          <button type="button" onClick={onToggleSkeleton} aria-pressed={Boolean(showSkeleton)} title="Exibir esqueleto" aria-label="Alternar esqueleto" className={iconButton(Boolean(showSkeleton))}>
            <Bone size={15} />
          </button>
        )}
        {onToggleBaseMesh && (
          <button type="button" onClick={onToggleBaseMesh} aria-pressed={Boolean(showBaseMesh)} title="Exibir malha-base" aria-label="Alternar malha-base" className={iconButton(Boolean(showBaseMesh))}>
            <Cube size={15} />
          </button>
        )}

        <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10 mx-1" />

        <div className="relative">
          <button
            type="button"
            onClick={() => setAnglesOpen((v) => !v)}
            aria-expanded={anglesOpen}
            title="Ângulos de câmera"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg whitespace-nowrap"
          >
            <VideoCamera size={14} />
            <span className="hidden lg:inline">Ângulos</span>
            <CaretDown size={11} />
          </button>
          {anglesOpen && (
            <div className={`absolute left-0 bottom-full mb-1.5 ${chrome} p-1 flex flex-col min-w-28 z-20`}>
              {CAMERA_VIEWS.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => {
                    onCameraPreset(view.id);
                    setAnglesOpen(false);
                  }}
                  className="px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-[#e6f4f0] dark:hover:bg-teal-950/70 rounded-lg whitespace-nowrap"
                >
                  {view.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button type="button" onClick={onToggleFullscreen} title="Tela cheia" aria-label="Alternar tela cheia" className={iconButton()}>
          <ArrowsOut size={15} />
        </button>

        <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10 mx-1 hidden md:block" />
        <label className="hidden md:flex items-center gap-1 px-1" title="Fundo da viewport (Alpha = transparente)">
          <input
            type="color"
            aria-label="Cor de fundo da viewport"
            value={viewport.backgroundColor}
            disabled={viewport.transparentBg}
            onChange={(e) => onUpdateViewport({ backgroundColor: e.target.value })}
            className="w-4 h-4 bg-transparent border-0 cursor-pointer disabled:opacity-40"
          />
          <button
            type="button"
            onClick={() => onUpdateViewport({ transparentBg: !viewport.transparentBg })}
            aria-pressed={viewport.transparentBg}
            className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded-md ${
              viewport.transparentBg
                ? 'bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            Alpha
          </button>
        </label>
      </div>

      {/* Bottom-right: randomize, pose/anim switcher, seed & file popover */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
        {onRandomizeAll && (
          <button
            type="button"
            onClick={onRandomizeAll}
            title="Randomizar personagem (R)"
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-[11.5px] font-medium ${chrome} text-slate-700 dark:text-slate-100 hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors`}
          >
            <DiceFive size={15} />
            Aleatório
          </button>
        )}

        {onChangeAnimation && (
          <div className={`hidden sm:flex items-center gap-1 px-2 py-1.5 ${chrome}`}>
            {activeExternalClip ? (
              <div className="flex items-center gap-1.5 px-1">
                <span className="text-[11px] font-semibold text-[#0f6858] dark:text-teal-300 max-w-36 truncate" title={activeExternalClip.label}>
                  {activeExternalClip.label}
                </span>
                {onClearExternalClip && (
                  <button
                    type="button"
                    onClick={onClearExternalClip}
                    title="Voltar para animações padrão"
                    className="text-[10px] text-slate-400 hover:text-rose-500"
                  >
                    ✕
                  </button>
                )}
              </div>
            ) : (
              <>
                <label className="sr-only" htmlFor="vp-quick-animation">Animação rápida</label>
                <select
                  id="vp-quick-animation"
                  value={animation}
                  onChange={(e) => onChangeAnimation(e.target.value as AnimationId)}
                  className="bg-transparent text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer max-w-28"
                >
                  {ANIMATION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#151a24]">{opt.label}</option>
                  ))}
                </select>
              </>
            )}
            {pose && onChangePose && (
              <>
                <span aria-hidden="true" className="w-px h-4 bg-slate-200 dark:bg-white/10" />
                <label className="sr-only" htmlFor="vp-quick-pose">Pose rápida</label>
                <select
                  id="vp-quick-pose"
                  value={pose}
                  onChange={(e) => onChangePose(e.target.value as PoseId)}
                  className="bg-transparent text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer max-w-28"
                >
                  {(
                    [
                      ['neutral', 'Pose Neutra'],
                      ['tpose', 'T-Pose'],
                      ['apose', 'A-Pose'],
                      ['heroic', 'Heroica'],
                      ['relaxed', 'Relaxada'],
                      ['wave', 'Acenando'],
                      ['custom', 'Personalizada'],
                    ] as Array<[PoseId, string]>
                  ).map(([id, label]) => (
                    <option key={id} value={id} className="bg-white dark:bg-[#151a24]">{label}</option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}

        {(seed || onImportJson || onExportJson) && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setFileOpen((v) => !v)}
              aria-expanded={fileOpen}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[11.5px] font-medium ${chrome} text-slate-700 dark:text-slate-100 hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors`}
            >
              <FolderOpen size={15} />
              Arquivo
              <CaretDown size={11} />
            </button>
            {fileOpen && (
              <div className={`absolute right-0 bottom-full mb-1.5 ${chrome} p-3 w-64 z-20 space-y-2.5`}>
                {seed && (
                  <>
                    <label htmlFor="vp-seed-input" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Seed &amp; DNA
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="vp-seed-input"
                        type="text"
                        value={seedDraft}
                        onChange={(e) => setSeedDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && seedDraft.trim()) onApplySeed?.(seedDraft.trim());
                        }}
                        className="flex-1 min-w-0 px-2 py-1 font-mono-num text-[11px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0f6858]"
                      />
                      <button
                        type="button"
                        onClick={() => seedDraft.trim() && onApplySeed?.(seedDraft.trim())}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-lg bg-slate-900 dark:bg-teal-600 text-white hover:opacity-90 whitespace-nowrap"
                      >
                        Aplicar
                      </button>
                    </div>
                    {dna && (
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        DNA: <strong className="text-slate-700 dark:text-slate-200">{dna.archetypeLabel}</strong> · {dna.theme.label}
                      </p>
                    )}
                  </>
                )}
                {onSaveCustomPreset && seed && (
                  <button
                    type="button"
                    onClick={() => onSaveCustomPreset(`Preset ${seed}`)}
                    className="w-full px-2.5 py-1.5 text-[11.5px] font-medium rounded-lg border border-slate-200/90 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-[#0f6858] hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors"
                  >
                    Salvar preset atual
                  </button>
                )}
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-white/10">
                  {onImportJson && (
                    <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200/90 dark:border-white/10 text-slate-600 dark:text-slate-200 hover:text-[#0f6858] dark:hover:text-teal-300 cursor-pointer">
                      Importar JSON
                      <input type="file" accept=".json,application/json" onChange={handleJsonUpload} className="sr-only" />
                    </label>
                  )}
                  {onExportJson && (
                    <button
                      type="button"
                      onClick={onExportJson}
                      className="flex-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200/90 dark:border-white/10 text-slate-600 dark:text-slate-200 hover:text-[#0f6858] dark:hover:text-teal-300 transition-colors"
                    >
                      Exportar JSON
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
});
