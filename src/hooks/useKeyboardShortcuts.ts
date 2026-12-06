import { useEffect, useRef } from 'react';
import { ShortcutMap } from '../types/character';

export interface ShortcutActions {
  closeOverlays: () => void;
  undo: () => void;
  redo: () => void;
  savePreset: () => void;
  openExport: () => void;
  frame: () => void;
  randomize: () => void;
  toggleWireframe: () => void;
  toggleGrid: () => void;
  toggleUi: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Installs the global shortcut listener exactly once per shortcut map change.
 * Action callbacks are read from a ref, so editing the character does not
 * re-bind the listener on every keystroke.
 */
export function useKeyboardShortcuts(shortcuts: ShortcutMap, actions: ShortcutActions): void {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        actionsRef.current.closeOverlays();
        return;
      }

      if (isEditableTarget(event.target)) return;

      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          actionsRef.current.redo();
        } else {
          actionsRef.current.undo();
        }
        return;
      }

      if (modifier && key === shortcuts.savePreset) {
        event.preventDefault();
        actionsRef.current.savePreset();
        return;
      }

      if (modifier && key === shortcuts.exportAsset) {
        event.preventDefault();
        actionsRef.current.openExport();
        return;
      }

      if (modifier || event.altKey) return;

      if (key === shortcuts.frame) {
        event.preventDefault();
        actionsRef.current.frame();
      } else if (key === shortcuts.randomize) {
        event.preventDefault();
        actionsRef.current.randomize();
      } else if (key === shortcuts.wireframe) {
        event.preventDefault();
        actionsRef.current.toggleWireframe();
      } else if (key === shortcuts.grid) {
        event.preventDefault();
        actionsRef.current.toggleGrid();
      } else if (key === shortcuts.toggleUi) {
        event.preventDefault();
        actionsRef.current.toggleUi();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shortcuts]);
}
