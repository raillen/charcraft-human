import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InteractiveDragProvider } from './context/InteractiveDragContext';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { ACCORDION_IDS, AccordionId } from './components/inspector/sectionMeta';
import { InspectorTabId, SearchFocusRequest } from './components/inspector/tabs';
import { SearchTarget } from './components/inspector/searchIndex';
import { QuickExportFormat } from './components/inspector/types';
import { ShortcutsModal } from './components/ShortcutsModal';
import { CreditsModal } from './components/CreditsModal';
import { TopToolbar } from './components/TopToolbar';
import { ViewportOverlay } from './components/ViewportOverlay';
import {
  ColorPalette,
  DEFAULT_ANIMATION_CHECK_STATE,
  DEFAULT_BONE_WEIGHT_DEBUG_STATE,
  DEFAULT_CHARACTER_CONFIG,
} from './core/catalog';
import {
  canRedo,
  canUndo,
  commitDragHistory,
  createHistory,
  pushHistory,
  redoHistory,
  replacePresentHistory,
  undoHistory,
} from './core/history';
import {
  applyArtStyleIdentity,
  enforceCompatibility,
  generateSeedCode,
  randomizeCharacter,
} from './core/prng';
import { applyColorPalette, resolveShaderSelection } from './core/configUpdate';
import { createQuickExportOptions, resolveExportFileName } from './core/exportDefaults';
import { useInspectorResize } from './hooks/useInspectorResize';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useNotice } from './hooks/useNotice';
import { usePersistedStudioState } from './hooks/usePersistedStudioState';
import { useStudioTestHarness } from './hooks/useStudioTestHarness';
import { parseCharacterJson, parseCharacterPreset } from './core/schema';
import { PersistedStudioState, SCHEMA_VERSION, loadPersistedState } from './core/storage';
import { exportCharacterAsset } from './engine/exporters';
import { StudioViewportEngine } from './engine/viewportEngine';
import {
  AnimationCheckState,
  ArtStyleId,
  BoneWeightDebugState,
  BoneWeightGroupStats,
  CameraPresetId,
  CharacterConfig,
  CharacterPreset,
  ExportOptions,
  LockableSection,
  ModelStats,
  RigIkTelemetry,
  ShaderId,
  ShortcutMap,
  ViewportSettings,
} from './types/character';

function createPresetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `custom_${crypto.randomUUID()}`;
  }
  return `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {  const initialStateRef = useRef<PersistedStudioState | null>(null);
  if (!initialStateRef.current) {
    initialStateRef.current = loadPersistedState();
  }
  const initial = initialStateRef.current;

  const [history, setHistory] = useState(() => createHistory<CharacterConfig>(initial.character));
  const [theme, setTheme] = useState<'light' | 'dark'>(initial.theme);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(initial.inspectorOpen);
  const [uiHidden, setUiHidden] = useState<boolean>(false);
  const [openAccordions, setOpenAccordions] = useState<string[]>(initial.openAccordions);
  const [viewport, setViewport] = useState<ViewportSettings>(initial.viewport);
  const [locks, setLocks] = useState(initial.locks);
  const [customPresets, setCustomPresets] = useState<CharacterPreset[]>(initial.customPresets);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(initial.shortcuts);
  const [stats, setStats] = useState<ModelStats>({
    triangles: 0,
    vertices: 0,
    materials: 0,
    meshes: 0,
    drawCalls: 0,
  });

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [creditsModalOpen, setCreditsModalOpen] = useState(false);
  const [animationCheck, setAnimationCheck] = useState<AnimationCheckState>(() =>
    structuredClone(DEFAULT_ANIMATION_CHECK_STATE)
  );
  const [boneWeightDebug, setBoneWeightDebug] = useState<BoneWeightDebugState>(() =>
    structuredClone(DEFAULT_BONE_WEIGHT_DEBUG_STATE)
  );
  const [boneWeightStats, setBoneWeightStats] = useState<BoneWeightGroupStats | null>(null);
  const [ikTelemetry, setIkTelemetry] = useState<RigIkTelemetry | null>(null);
  const { notice, showNotice } = useNotice();
  // 360px was the previous persisted default; new installs/docks open at the 392px blueprint width.
  const initialInspectorWidth = initial.inspectorWidth === 360 ? 392 : initial.inspectorWidth;
  const {
    width: inspectorWidth,
    separatorProps,
  } = useInspectorResize(initialInspectorWidth);
  const [activeInspectorTab, setActiveInspectorTab] = useState<InspectorTabId>('modelos');
  const [searchFocusRequest, setSearchFocusRequest] = useState<SearchFocusRequest | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const viewportAreaRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StudioViewportEngine | null>(null);
  const randomizeRevisionRef = useRef(0);
  const dragDepthRef = useRef(0);
  const dragStartConfigRef = useRef<CharacterConfig | null>(null);
  const [isDraggingControl, setIsDraggingControl] = useState(false);

  const config = history.present;
  const configRef = useRef(config);
  const viewportRef = useRef(viewport);
  configRef.current = config;
  viewportRef.current = viewport;

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Mount Three.js StudioViewportEngine ONCE inside the isolated ref container.
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new StudioViewportEngine(
      mount,
      initial.character,
      initial.viewport,
      (nextStats) => setStats(nextStats)
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // The engine owns the initial config; later changes flow through updateCharacter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push character and viewport changes into the engine incrementally.
  useEffect(() => {
    engineRef.current?.updateCharacter(config, { interactive: dragDepthRef.current > 0 });
  }, [config]);

  useEffect(() => {
    engineRef.current?.applyViewportSettings(viewport);
  }, [viewport]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setAnimationCheck(animationCheck);
    if (animationCheck.enabled) {
      setIkTelemetry(engine.getIkTelemetry());
    } else {
      setIkTelemetry(null);
    }
  }, [animationCheck]);

  useEffect(() => {
    if (!animationCheck.enabled) return;
    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      if (engine) {
        setIkTelemetry(engine.getIkTelemetry());
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [animationCheck.enabled]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const nextStats = engine.setBoneWeightDebug(boneWeightDebug);
    setBoneWeightStats(nextStats);
  }, [boneWeightDebug]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !boneWeightDebug.enabled) return;
    setBoneWeightStats(engine.getBoneWeightStats());
  }, [boneWeightDebug.enabled, config.artStyle, config.rig.boneWeightOverrides, stats.vertices]);

  useStudioTestHarness({
    getEngine: () => engineRef.current,
    getConfig: () => configRef.current,
    getViewport: () => viewportRef.current,
    commitConfig: (next) => setHistory((prev) => pushHistory(prev, next)),
  });

  usePersistedStudioState(
    {
      version: SCHEMA_VERSION,
      theme,
      inspectorWidth,
      inspectorOpen,
      openAccordions,
      character: config,
      viewport,
      locks,
      customPresets,
      shortcuts,
    },
    isDraggingControl
  );

  const beginDrag = useCallback(() => {
    dragDepthRef.current += 1;
    if (dragDepthRef.current === 1) {
      dragStartConfigRef.current = structuredClone(configRef.current);
      setIsDraggingControl(true);
      engineRef.current?.setInteractiveDrag(true, configRef.current);
    }
  }, []);

  const endDrag = useCallback(() => {
    if (dragDepthRef.current <= 0) return;
    dragDepthRef.current -= 1;
    if (dragDepthRef.current === 0) {
      const startSnapshot = dragStartConfigRef.current;
      const finalConfig = configRef.current;
      dragStartConfigRef.current = null;
      setIsDraggingControl(false);
      if (startSnapshot) {
        setHistory((prev) => {
          if (JSON.stringify(prev.present) === JSON.stringify(startSnapshot)) {
            return prev;
          }
          return commitDragHistory(prev, startSnapshot);
        });
      }
      engineRef.current?.setInteractiveDrag(false, finalConfig);
    }
  }, []);

  const dragContextValue = useMemo(
    () => ({ beginDrag, endDrag }),
    [beginDrag, endDrag]
  );

  const updateConfig = useCallback((updater: (prev: CharacterConfig) => CharacterConfig) => {
    if (dragDepthRef.current > 0) {
      const next = enforceCompatibility(updater(configRef.current));
      configRef.current = next;
      setHistory((prev) => replacePresentHistory(prev, next));
      return;
    }
    setHistory((prev) => {
      const next = enforceCompatibility(updater(prev.present));
      return pushHistory(prev, next);
    });
  }, []);

  const handleSelectArtStyle = useCallback((style: ArtStyleId) => {
    setHistory((prev) => pushHistory(prev, applyArtStyleIdentity(prev.present, style)));
  }, []);

  const handleRandomizeAll = useCallback(() => {
    const newSeed = generateSeedCode();
    setHistory((prev) => pushHistory(prev, randomizeCharacter(prev.present, newSeed, locks)));
    showNotice(`Personagem gerado (${newSeed})`);
  }, [locks, showNotice]);

  const handleRandomizeSection = useCallback(
    (section: LockableSection) => {
      // Each click advances a session counter, so the result is deterministic
      // for a given seed/edit sequence instead of depending on wall-clock time.
      const revision = randomizeRevisionRef.current++;
      const salt = `${config.seed}:section:${section}:${revision}`;
      setHistory((prev) =>
        pushHistory(prev, randomizeCharacter(prev.present, salt, locks, section))
      );
    },
    [config.seed, locks]
  );

  const handleApplySeed = useCallback(
    (seedStr: string) => {
      setHistory((prev) => pushHistory(prev, randomizeCharacter(prev.present, seedStr, locks)));
      showNotice(`Seed aplicada: ${seedStr}`);
    },
    [locks, showNotice]
  );

  const handleApplyPreset = useCallback(
    (preset: CharacterPreset) => {
      const validated = parseCharacterPreset(preset);
      if (!validated) {
        showNotice('Preset inválido: configuração ausente ou incompatível.');
        return;
      }
      setHistory((prev) => pushHistory(prev, validated.config));
      showNotice(`Preset carregado: ${validated.name}`);
    },
    [showNotice]
  );

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const current = configRef.current;
      const item: CharacterPreset = {
        id: createPresetId(),
        name,
        description: `Seed ${current.seed}`,
        artStyle: current.artStyle,
        isCustom: true,
        createdAt: Date.now(),
        config: structuredClone(current),
      };
      setCustomPresets((prev) => [item, ...prev]);
      showNotice(`Preset "${name}" salvo localmente.`);
    },
    [showNotice]
  );

  const handleDeleteCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleImportJson = useCallback(
    (jsonText: string) => {
      const loaded = parseCharacterJson(jsonText);
      if (!loaded) {
        showNotice('Arquivo JSON inválido para personagem PolyForge.');
        return;
      }
      setHistory((prev) => pushHistory(prev, loaded));
      showNotice(`Personagem importado (${loaded.seed}).`);
    },
    [showNotice]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    // Gently align the neutral studio backdrop unless the user picked a custom color.
    setViewport((vp) => {
      if ((vp.backgroundColor === '#EAECEF' || vp.backgroundColor === '#E2E5EA') && nextTheme === 'dark') {
        return { ...vp, backgroundColor: '#191D24' };
      }
      if (vp.backgroundColor === '#191D24' && nextTheme === 'light') {
        return { ...vp, backgroundColor: '#E2E5EA' };
      }
      return vp;
    });
  }, [theme]);

  const handleToggleAccordion = useCallback((id: AccordionId) => {
    setOpenAccordions((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleExpandCollapseAll = useCallback((expand: boolean) => {
    setOpenAccordions(expand ? [...ACCORDION_IDS] : []);
  }, []);

  const handleToggleLock = useCallback((key: string) => {
    setLocks((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleUpdateViewport = useCallback((patch: Partial<ViewportSettings>) => {
    setViewport((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRestoreDefaults = useCallback(() => {
    setHistory((prev) => pushHistory(prev, enforceCompatibility(structuredClone(DEFAULT_CHARACTER_CONFIG))));
    showNotice('Personagem padrão restaurado.');
  }, [showNotice]);

  const handleSearchNavigate = useCallback((target: SearchTarget) => {
    setInspectorOpen(true);
    setActiveInspectorTab(target.tab);
    setOpenAccordions((prev) => (prev.includes(target.section) ? prev : [...prev, target.section]));
    setSearchFocusRequest({ label: target.label, nonce: Date.now() });
  }, []);

  const handleChangePose = useCallback(
    (pose: CharacterConfig['rig']['pose']) => {
      updateConfig((prev) => ({
        ...prev,
        rig: { ...prev.rig, pose, isPlaying: false, externalClipId: null },
        mhpacks: { ...prev.mhpacks, poseId: null },
      }));
    },
    [updateConfig]
  );

  const handleChangeAnimation = useCallback(
    (animation: CharacterConfig['rig']['animation']) => {
      updateConfig((prev) => ({
        ...prev,
        rig: {
          ...prev.rig,
          animation,
          isPlaying: animation !== 'none',
          externalClipId: null,
        },
        mhpacks: { ...prev.mhpacks, poseId: null },
      }));
    },
    [updateConfig]
  );

  const handleChangeShader = useCallback(
    (shader: ShaderId) => {
      updateConfig((prev) => ({ ...prev, ...resolveShaderSelection(prev, shader) }));
    },
    [updateConfig]
  );

  const handleApplyPalette = useCallback(
    (palette: ColorPalette) => {
      updateConfig((prev) => applyColorPalette(prev, palette));
    },
    [updateConfig]
  );

  const handleCameraPreset = useCallback((preset: CameraPresetId) => {
    engineRef.current?.setCameraPreset(preset);
  }, []);

  const handleFrame = useCallback(() => {
    engineRef.current?.frameCharacter(true);
  }, []);

  const handleExport = useCallback(
    async (options: ExportOptions) => {
      const engine = engineRef.current;
      if (!engine) return;
      const restoreHeatmap = boneWeightDebug.enabled;
      if (restoreHeatmap) {
        engine.setBoneWeightDebug({ ...boneWeightDebug, enabled: false });
      }
      try {
        const result = await exportCharacterAsset({
          rig: engine.character.rig,
          metrics: engine.character.metrics,
          config: configRef.current,
          options,
          capturePng: (transparent, res) => engine.captureScreenshotPng(transparent, res),
        });
        showNotice(result.message);
      } finally {
        if (restoreHeatmap) {
          setBoneWeightStats(engine.setBoneWeightDebug(boneWeightDebug));
        }
      }
    },
    [boneWeightDebug, showNotice]
  );

  const handleQuickExport = useCallback(
    (format: QuickExportFormat) => {
      void handleExport(
        createQuickExportOptions(format, resolveExportFileName(undefined, configRef.current.seed))
      ).catch((error: unknown) => {
        showNotice(error instanceof Error ? error.message : 'Falha inesperada na exportação.');
      });
    },
    [handleExport, showNotice]
  );

  const handleScreenshot = useCallback(() => handleQuickExport('png'), [handleQuickExport]);
  const handleExportJson = useCallback(() => handleQuickExport('json'), [handleQuickExport]);
  const handleUndo = useCallback(() => setHistory((prev) => undoHistory(prev)), []);
  const handleRedo = useCallback(() => setHistory((prev) => redoHistory(prev)), []);
  const handleToggleInspector = useCallback(() => setInspectorOpen((v) => !v), []);
  const handleCollapseInspector = useCallback(() => setInspectorOpen(false), []);
  const handleOpenShortcuts = useCallback(() => setShortcutsModalOpen(true), []);
  const handleOpenCredits = useCallback(() => setCreditsModalOpen(true), []);
  const handleOpenExport = useCallback(() => setExportModalOpen(true), []);
  const handleHideUi = useCallback(() => setUiHidden(true), []);
  const handleTogglePlay = useCallback(() => {
    updateConfig((prev) => ({
      ...prev,
      rig: {
        ...prev.rig,
        isPlaying: !prev.rig.isPlaying,
        animation:
          !prev.rig.externalClipId && prev.rig.animation === 'none'
            ? 'idle'
            : prev.rig.animation,
      },
    }));
  }, [updateConfig]);
  const handleClearExternalClip = useCallback(() => {
    updateConfig((prev) => ({
      ...prev,
      rig: { ...prev.rig, externalClipId: null, animation: 'idle', isPlaying: true },
    }));
  }, [updateConfig]);
  const handleToggleSkeleton = useCallback(() => {
    updateConfig((prev) => ({ ...prev, rig: { ...prev.rig, showSkeleton: !prev.rig.showSkeleton } }));
  }, [updateConfig]);
  const handleToggleBaseMesh = useCallback(() => {
    updateConfig((prev) => ({ ...prev, rig: { ...prev.rig, showBaseMesh: !prev.rig.showBaseMesh } }));
  }, [updateConfig]);

  const handleToggleFullscreen = useCallback(() => {
    const el = viewportAreaRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useKeyboardShortcuts(shortcuts, {
    closeOverlays: () => {
      setExportModalOpen(false);
      setShortcutsModalOpen(false);
      setCreditsModalOpen(false);
    },
    undo: () => setHistory((prev) => undoHistory(prev)),
    redo: () => setHistory((prev) => redoHistory(prev)),
    savePreset: () => handleSaveCustomPreset(`Preset ${config.seed}`),
    openExport: () => setExportModalOpen(true),
    frame: handleFrame,
    randomize: handleRandomizeAll,
    toggleWireframe: () => setViewport((vp) => ({ ...vp, wireframe: !vp.wireframe })),
    toggleGrid: () => setViewport((vp) => ({ ...vp, showGrid: !vp.showGrid })),
    toggleUi: () => setUiHidden((prev) => !prev),
  });

  return (
    <InteractiveDragProvider value={dragContextValue}>
    <div
      data-art-style={config.artStyle}
      data-seed={config.seed}
      className="h-screen w-screen flex flex-col overflow-hidden bg-[#edf2f7] dark:bg-[#0f131b] text-slate-900 dark:text-slate-100"
    >
      {!uiHidden && (
        <TopToolbar
          seed={config.seed}
          onApplySeed={handleApplySeed}
          onRandomizeAll={handleRandomizeAll}
          canUndo={canUndo(history)}
          canRedo={canRedo(history)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          inspectorOpen={inspectorOpen}
          onToggleInspector={handleToggleInspector}
          onOpenShortcuts={handleOpenShortcuts}
          onOpenCredits={handleOpenCredits}
          onOpenExport={handleOpenExport}
          stats={stats}
          artStyleLabel={config.artStyle === 'mpfb2' ? 'MPFB2 Realista' : 'MakeHuman LowPolyRes'}
          onRestore={handleRestoreDefaults}
          onSearchNavigate={handleSearchNavigate}
        />
      )}

      <main className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Left: Dominant 3D Viewport Area */}
        <div
          ref={viewportAreaRef}
          className={`relative flex-1 min-w-0 h-full overflow-hidden ${
            viewport.transparentBg ? 'bg-checker-light' : ''
          }`}
        >
          {/* Isolated empty ref container strictly for the Three.js WebGL canvas */}
          <div
            ref={canvasMountRef}
            data-testid="three-viewport"
            className="w-full h-full"
          />

          <ViewportOverlay
            viewport={viewport}
            onUpdateViewport={handleUpdateViewport}
            activeShader={config.shader.activeShader}
            onChangeShader={handleChangeShader}
            onCameraPreset={handleCameraPreset}
            onFrame={handleFrame}
            onScreenshot={handleScreenshot}
            onToggleFullscreen={handleToggleFullscreen}
            stats={stats}
            isPlaying={config.rig.isPlaying}
            animation={config.rig.animation}
            onTogglePlay={handleTogglePlay}
            uiHidden={uiHidden}
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onHideUi={handleHideUi}
            onRandomizeAll={handleRandomizeAll}
            seed={config.seed}
            onApplySeed={handleApplySeed}
            onSaveCustomPreset={handleSaveCustomPreset}
            onImportJson={handleImportJson}
            onExportJson={handleExportJson}
            pose={config.rig.pose}
            externalClipId={config.rig.externalClipId}
            onChangePose={handleChangePose}
            onChangeAnimation={handleChangeAnimation}
            onClearExternalClip={handleClearExternalClip}
            showSkeleton={config.rig.showSkeleton}
            showBaseMesh={config.rig.showBaseMesh}
            onToggleSkeleton={handleToggleSkeleton}
            onToggleBaseMesh={handleToggleBaseMesh}
          />

          {/* Discrete restore UI button in Zen mode */}
          {uiHidden && (
            <button
              type="button"
              onClick={() => setUiHidden(false)}
              className="absolute top-3 right-3 z-20 px-3 py-1.5 text-[11.5px] font-medium rounded-lg border border-slate-200/90 dark:border-white/10 bg-white/95 dark:bg-[#151a24]/95 backdrop-blur text-slate-800 dark:text-slate-100 shadow-sm"
            >
              Exibir interface (H)
            </button>
          )}

          {/* Discreet transient feedback toast */}
          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="absolute bottom-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#191f2b] text-[12px] font-medium text-slate-800 dark:text-slate-100 shadow-md whitespace-nowrap"
            >
              {notice}
            </div>
          )}
        </div>

        {/* Resizable Split Handle + Right Inspector Panel */}
        {!uiHidden && inspectorOpen && (
          <>
            <div
              {...separatorProps}
              className="w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-[#0f6858]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6858] transition-colors z-10"
            />
            <div
              style={{ width: `${inspectorWidth}px` }}
              className="shrink-0 h-full max-md:absolute max-md:right-0 max-md:top-0 max-md:bottom-0 max-md:z-30 max-md:shadow-2xl max-md:w-[min(392px,92vw)]!"
            >
              <InspectorPanel
                config={config}
                viewport={viewport}
                locks={locks}
                openAccordions={openAccordions}
                customPresets={customPresets}
                onToggleAccordion={handleToggleAccordion}
                onExpandCollapseAll={handleExpandCollapseAll}
                onToggleLock={handleToggleLock}
                onUpdateConfig={updateConfig}
                onSelectArtStyle={handleSelectArtStyle}
                onRandomizeSection={handleRandomizeSection}
                onApplySeed={handleApplySeed}
                onApplyPreset={handleApplyPreset}
                onSaveCustomPreset={handleSaveCustomPreset}
                onDeleteCustomPreset={handleDeleteCustomPreset}
                onImportJson={handleImportJson}
                onApplyPalette={handleApplyPalette}
                onUpdateViewport={handleUpdateViewport}
                onChangeShader={handleChangeShader}
                onOpenExportModal={handleOpenExport}
                onQuickExportFormat={handleQuickExport}
                activeTab={activeInspectorTab}
                onTabChange={setActiveInspectorTab}
                onRandomizeAll={handleRandomizeAll}
                onCollapseInspector={handleCollapseInspector}
                focusRequest={searchFocusRequest}
                onOpenCredits={handleOpenCredits}
                animationCheck={animationCheck}
                onChangeAnimationCheck={setAnimationCheck}
                ikTelemetry={ikTelemetry}
                boneWeightDebug={boneWeightDebug}
                onChangeBoneWeightDebug={setBoneWeightDebug}
                boneWeightStats={boneWeightStats}
              />
            </div>
          </>
        )}
      </main>

      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        defaultFileName={config.seed || 'polyforge-character'}
        activeShader={config.shader.activeShader}
        onConfirmExport={handleExport}
      />

      <ShortcutsModal
        isOpen={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
        shortcuts={shortcuts}
        onUpdateShortcuts={setShortcuts}
      />

      <CreditsModal
        isOpen={creditsModalOpen}
        onClose={() => setCreditsModalOpen(false)}
      />
    </div>
    </InteractiveDragProvider>
  );
}
