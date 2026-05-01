import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useStudioStore } from './store';

export interface StudioSelectOption {
  value: string;
  label: string;
}

export interface DebouncedPersistOptions {
  debounce?: boolean;
}

export function useStudioStateOptions(): StudioSelectOption[] {
  const states = useStudioStore((state) => state.states);
  return useMemo(
    () => Object.keys(states).map((stateId) => ({ value: stateId, label: stateId })),
    [states],
  );
}

export function useStudioAnchorOptions(): StudioSelectOption[] {
  const anchors = useStudioStore((state) => state.anchors);
  return useMemo(
    () => Object.values(anchors)
      .flatMap((stateAnchors) => Object.values(stateAnchors))
      .map((anchor) => ({ value: anchor.id, label: `${anchor.id} (${anchor.type})` })),
    [anchors],
  );
}

export function useDebouncedPersist<T>(persist: (value: T) => void, delay = 250) {
  const persistRef = useRef(persist);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    persistRef.current = persist;
  }, [persist]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return useCallback((value: T, options?: DebouncedPersistOptions) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (options?.debounce) {
      timerRef.current = setTimeout(() => {
        persistRef.current(value);
        timerRef.current = null;
      }, delay);
      return;
    }
    persistRef.current(value);
  }, [delay]);
}
