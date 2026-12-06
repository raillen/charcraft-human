import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

const MIN_WIDTH = 290;
const MAX_WIDTH = 520;
const KEYBOARD_STEP = 16;

export interface InspectorResizeController {
  width: number;
  startResizing: () => void;
  separatorProps: {
    role: 'separator';
    tabIndex: number;
    'aria-orientation': 'vertical';
    'aria-label': string;
    'aria-valuenow': number;
    'aria-valuemin': number;
    'aria-valuemax': number;
    onMouseDown: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
}

/**
 * Width state for the resizable inspector, with mouse dragging and keyboard
 * support (Left/Right arrows, Home/End) so resizing is not pointer-only.
 */
export function useInspectorResize(initialWidth: number): InspectorResizeController {
  const [width, setWidth] = useState(() => clampWidth(initialWidth));
  const resizingRef = useRef(false);

  const applyWidth = useCallback((next: number) => {
    setWidth(clampWidth(next));
  }, []);

  const startResizing = useCallback(() => {
    resizingRef.current = true;
    document.body.style.cursor = 'col-resize';
  }, []);

  useEffect(() => {
    const handleMove = (event: MouseEvent) => {
      if (!resizingRef.current) return;
      applyWidth(window.innerWidth - event.clientX);
    };
    const handleUp = () => {
      if (!resizingRef.current) return;
      resizingRef.current = false;
      document.body.style.cursor = '';
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      document.body.style.cursor = '';
    };
  }, [applyWidth]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setWidth((current) => clampWidth(current + KEYBOARD_STEP));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setWidth((current) => clampWidth(current - KEYBOARD_STEP));
      } else if (event.key === 'Home') {
        event.preventDefault();
        setWidth(MAX_WIDTH);
      } else if (event.key === 'End') {
        event.preventDefault();
        setWidth(MIN_WIDTH);
      }
    },
    []
  );

  return {
    width,
    startResizing,
    separatorProps: {
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': 'vertical',
      'aria-label': 'Redimensionar painel de propriedades',
      'aria-valuenow': width,
      'aria-valuemin': MIN_WIDTH,
      'aria-valuemax': MAX_WIDTH,
      onMouseDown: startResizing,
      onKeyDown: handleKeyDown,
    },
  };
}

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));
}
