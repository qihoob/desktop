import { useEffect, useLayoutEffect, useRef } from 'react';

export function useIpcOn<T>(channel: string, callback: (data: T) => void): void {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => { callbackRef.current = callback; });

  useEffect(() => {
    const unsubscribe = window.electronAPI.on(channel, (...args) => {
      callbackRef.current(args[0] as T);
    });
    return unsubscribe;
  }, [channel]);
}
