import { useEffect } from 'react';

type Handler = (e: KeyboardEvent) => void;

export function useKeyboardShortcut(key: string, handler: Handler, deps: unknown[] = []) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const parts = key.toLowerCase().split('+');
      const needCtrl  = parts.includes('ctrl');
      const needAlt   = parts.includes('alt');
      const needShift = parts.includes('shift');
      const keyPart   = parts.filter(p => !['ctrl','alt','shift'].includes(p))[0];

      if (needCtrl  && !e.ctrlKey)  return;
      if (needAlt   && !e.altKey)   return;
      if (needShift && !e.shiftKey) return;
      if (!needCtrl  && e.ctrlKey)  return;
      if (!needAlt   && e.altKey)   return;

      if (e.key.toLowerCase() !== keyPart && e.code.toLowerCase() !== keyPart) return;
      handler(e);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);
}
