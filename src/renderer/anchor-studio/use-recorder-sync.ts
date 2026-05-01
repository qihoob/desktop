import { useEffect } from 'react';
import { useStudioStore } from './store';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

export function useRecorderSync(): void {
  const setRecorderStatus = useStudioStore((s) => s.setRecorderStatus);
  const addRecordedStep = useStudioStore((s) => s.addRecordedStep);

  useEffect(() => {
    void window.electronAPI.invoke('as:recorder-status').then((next) => {
      setRecorderStatus(next as RecorderStatus);
    });

    const offStatus = window.electronAPI.on('as:recorder-status', (next) => {
      setRecorderStatus(next as RecorderStatus);
    });
    const offStep = window.electronAPI.on('as:recorder-step', (step) => {
      addRecordedStep(step as RecorderStep);
    });

    return () => {
      offStatus();
      offStep();
    };
  }, [setRecorderStatus, addRecordedStep]);
}
