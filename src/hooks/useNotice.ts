import { useCallback, useEffect, useRef, useState } from 'react';

export interface NoticeController {
  notice: string | null;
  showNotice: (message: string) => void;
}

/**
 * Transient status message with a single auto-dismiss timer that is cleared on
 * unmount (preventing a state update after the studio is gone).
 */
export function useNotice(timeoutMs = 3200): NoticeController {
  const [notice, setNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const showNotice = useCallback(
    (message: string) => {
      setNotice(message);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => setNotice(null), timeoutMs);
    },
    [timeoutMs]
  );

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    []
  );

  return { notice, showNotice };
}
