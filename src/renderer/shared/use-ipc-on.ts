import { useEffect, useLayoutEffect, useRef } from 'react';

export function useIpcOn(channel: string, callback: (data: unknown) => void): void {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => { callbackRef.current = callback; });

  useEffect(() => {
    const unsubscribe = window.electronAPI.on(channel, (...args) => {
      callbackRef.current(args[0]);
    });
    return unsubscribe;
  }, [channel]);
}
