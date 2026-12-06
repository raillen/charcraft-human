import React from 'react';
import {
  ArrowsClockwise,
  ArrowsOut,
  Camera,
  Crosshair,
  CubeTransparent,
  GridFour,
  Pause,
  Play,
  SunHorizon,
  Compass,
} from '@phosphor-icons/react';
import { SHADER_CATALOG } from '../core/catalog';
import {
  AnimationId,
  CameraPresetId,
  LightingPresetId,
  ModelStats,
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

export const ViewportOverlay: React.FC<ViewportOverlayProps> = ({
  viewport,
  onUpdateViewport,
  activeShader,
  onChangeShader,
  onCameraPreset,
  onFrame,
  onScreenshot,
  onToggleFullscreen,
  stats,
  isPlaying,
  animation,
  onTogglePlay,
  uiHidden,
}) => {
  if (uiHidden) return null;

  return (
    <>
      {/* Top-Left Compact Viewport Tool Strip (solid flat surfaces, zero backdrop-blur) */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none">
        <div className="pointer-events-auto flex items-center bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded p-0.5 shadow-xs">
          {CAMERA_VIEWS.map((view) => (
            <button
              key={view.id}
              type="button"
              onClick={() => onCameraPreset(view.id)}
              className="px-2 py-1 text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#181A1F] dark:hover:text-white hover:bg-[#F1F3F6] dark:hover:bg-[#232833] rounded-sm transition-colors whitespace-nowrap"
            >
              {view.label}
            </button>
          ))}
        </div>

        <div className="pointer-events-auto flex items-center gap-0.5 bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded p-0.5 shadow-xs">
          <button
            type="button"
            onClick={() =>
              onUpdateViewport({
                projection: viewport.projection === 'perspective' ? 'orthographic' : 'perspective',
              })
            }
            title="Alternar Perspectiva / Ortográfica"
            className="px-2 py-1 text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833] rounded-sm whitespace-nowrap"
          >
            {viewport.projection === 'perspective' ? 'Persp' : 'Orto'}
          </button>

          <button
            type="button"
            onClick={() => onUpdateViewport({ wireframe: !viewport.wireframe })}
              aria-pressed={viewport.wireframe}
            title="Alternar Wireframe (W)"
            aria-label="Alternar wireframe"
            className={`p-1.5 rounded-sm transition-colors ${
              viewport.wireframe
                ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833]'
            }`}
          >
            <CubeTransparent size={15} />
          </button>

          <button
            type="button"
            onClick={() => onUpdateViewport({ showGrid: !viewport.showGrid })}
              aria-pressed={viewport.showGrid}
            title="Alternar Grid (G)"
            aria-label="Alternar grid"
            className={`p-1.5 rounded-sm transition-colors ${
              viewport.showGrid
                ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833]'
            }`}
          >
            <GridFour size={15} />
          </button>

          <button
            type="button"
            onClick={() => onUpdateViewport({ showAxes: !viewport.showAxes })}
              aria-pressed={viewport.showAxes}
            title="Exibir eixos XYZ"
            aria-label="Exibir eixos XYZ"
            className={`p-1.5 rounded-sm transition-colors ${
              viewport.showAxes
                ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833]'
            }`}
          >
            <Compass size={15} />
          </button>

          <button
            type="button"
            onClick={() => onUpdateViewport({ autoRotate: !viewport.autoRotate })}
              aria-pressed={viewport.autoRotate}
            title="Rotação automática"
            aria-label="Alternar rotação automática"
            className={`p-1.5 rounded-sm transition-colors ${
              viewport.autoRotate
                ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833]'
            }`}
          >
            <ArrowsClockwise size={15} />
          </button>

          <button
            type="button"
            onClick={onFrame}
            title="Enquadrar personagem (F)"
            aria-label="Enquadrar personagem"
            className="p-1.5 rounded-sm text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833] transition-colors"
          >
            <Crosshair size={15} />
          </button>

          <button
            type="button"
            onClick={onScreenshot}
            title="Capturar screenshot PNG"
            aria-label="Capturar screenshot PNG"
            className="p-1.5 rounded-sm text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833] transition-colors"
          >
            <Camera size={15} />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title="Tela cheia"
            aria-label="Alternar tela cheia"
            className="p-1.5 rounded-sm text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F3F6] dark:hover:bg-[#232833] transition-colors"
          >
            <ArrowsOut size={15} />
          </button>
        </div>
      </div>

      {/* Top-Right Compact Shader & Lighting Quick Selectors */}
      <div className="absolute top-3 right-3 z-10 hidden md:flex items-center gap-1.5 pointer-events-auto">
        <div className="flex items-center gap-1 bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded px-2 py-1 shadow-xs">
          <SunHorizon size={14} className="text-[#64748B]" />
          <label htmlFor="vp-lighting-select" className="sr-only">
            Ambiente de iluminação
          </label>
          <select
            id="vp-lighting-select"
            value={viewport.lightingPreset}
            onChange={(e) => onUpdateViewport({ lightingPreset: e.target.value as LightingPresetId })}
            className="bg-transparent text-[11px] font-medium text-[#334155] dark:text-[#E2E8F0] focus:outline-none cursor-pointer"
          >
            {LIGHTING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#171A21]">
                Luz: {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded px-2 py-1 shadow-xs">
          <label htmlFor="vp-shader-select" className="sr-only">
            Shader ativo
          </label>
          <select
            id="vp-shader-select"
            value={activeShader}
            onChange={(e) => onChangeShader(e.target.value as ShaderId)}
            className="bg-transparent text-[11px] font-medium text-[#334155] dark:text-[#E2E8F0] focus:outline-none cursor-pointer"
          >
            {SHADER_CATALOG.map((sh) => (
              <option key={sh.id} value={sh.id} className="bg-white dark:bg-[#171A21]">
                Shader: {sh.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded px-1.5 py-0.5 shadow-xs">
          <input
            type="color"
            aria-label="Cor de fundo da viewport"
            title="Cor de fundo da viewport"
            value={viewport.backgroundColor}
            disabled={viewport.transparentBg}
            onChange={(e) => onUpdateViewport({ backgroundColor: e.target.value })}
            className="w-4 h-4 bg-transparent border-0 cursor-pointer disabled:opacity-40"
          />
          <button
            type="button"
            onClick={() => onUpdateViewport({ transparentBg: !viewport.transparentBg })}
              aria-pressed={viewport.transparentBg}
            title="Fundo transparente"
            className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded-sm ${
              viewport.transparentBg
                ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#60A5FA]'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#181A1F]'
            }`}
          >
            Alpha
          </button>
        </div>
      </div>

      {/* Bottom-Left Discreet Unboxed Technical Mesh Telemetry (zero pill boxes!) */}
      <div
        data-testid="model-stats"
        className="absolute bottom-3 left-3 z-10 pointer-events-none flex items-center gap-2 text-[11px] font-mono-num text-[#475569] dark:text-[#94A3B8] bg-white/85 dark:bg-[#14171D]/85 border border-[#E2E5EA] dark:border-[#262B35] rounded px-2.5 py-1"
      >
        <span>{stats.triangles.toLocaleString('pt-BR')} tris</span>
        <span aria-hidden="true">·</span>
        <span>{stats.vertices.toLocaleString('pt-BR')} verts</span>
        <span aria-hidden="true">·</span>
        <span>{stats.meshes} meshes</span>
        <span aria-hidden="true">·</span>
        <span>{stats.materials} mats</span>
        <span aria-hidden="true">·</span>
        <span>{stats.drawCalls} calls</span>
      </div>

      {/* Bottom-Right Quick Animation Play/Pause Pill-Free Control */}
      <div className="absolute bottom-3 right-3 z-10 pointer-events-auto flex items-center gap-1.5 bg-white/95 dark:bg-[#171A21]/95 border border-[#DCE0E6] dark:border-[#2A303C] rounded px-2 py-1 shadow-xs">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pausar animação' : 'Reproduzir animação'}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#181A1F] dark:text-[#F1F3F5] hover:text-[#2563EB] transition-colors"
        >
          {isPlaying ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
          <span>{isPlaying ? `Animando: ${animation}` : 'Reproduzir animação'}</span>
        </button>
      </div>
    </>
  );
};
