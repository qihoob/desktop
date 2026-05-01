import React, { useEffect, useState } from 'react';
import { Button } from 'antd';
import type { RecorderStatus } from '@shared/anchor-studio-recorder';

const IDLE_STATUS: RecorderStatus = {
  state: 'idle',
  sessionId: null,
  groupId: null,
  label: null,
  stepCount: 0,
  bounds: null,
};

export function RecorderOverlayApp(): React.ReactElement | null {
  const [status, setStatus] = useState<RecorderStatus>(IDLE_STATUS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void window.electronAPI.invoke('as:recorder-status').then((next) => {
      setStatus(next as RecorderStatus);
    });

    return window.electronAPI.on('as:recorder-status', (next) => {
      setStatus(next as RecorderStatus);
    });
  }, []);

  if (status.state !== 'recording') return null;

  const handleStop = async () => {
    setBusy(true);
    try {
      await window.electronAPI.invoke('as:recorder-stop');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenStudio = async () => {
    setBusy(true);
    try {
      await window.electronAPI.invoke('as:overlay-open-studio');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="recorder-overlay-window">
      <div className="recorder-overlay-card recorder-overlay-drag">
        <div className="recorder-overlay-main">
          <div className="recorder-overlay-title">
            <span className="recorder-overlay-dot" />
            <span>录制中 · {status.stepCount} 步</span>
          </div>
          {status.label && <div className="recorder-overlay-subtitle">{status.label}</div>}
        </div>
        <div className="recorder-overlay-actions recorder-overlay-no-drag">
          <Button size="small" onClick={() => void handleOpenStudio()} disabled={busy}>
            查看步骤
          </Button>
          <Button size="small" danger onClick={() => void handleStop()} loading={busy}>
            停止
          </Button>
        </div>
      </div>
    </div>
  );
}
