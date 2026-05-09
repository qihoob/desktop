import React from 'react';
import type { RendererSession, AiMode } from '../App';
import { AI_MODE_ICON, AI_MODE_LABEL } from '../shared/platform-constants';
import { APP_VERSION } from '../shared/version';

interface Props {
  backendOk: boolean;
  aiMode: AiMode;
  activeSession: RendererSession | null;
  sessions: RendererSession[];
}

export function StatusBar({ backendOk, aiMode, activeSession, sessions }: Props): React.ReactElement {
  const totalPending = sessions.reduce((s, sess) => s + sess.pendingTasks, 0);
  const isConnecting = sessions.length > 0 && !backendOk && sessions.some((s) => s.state === 'locking');

  return (
    <div className="status-bar">
      <StatusSegment
        color={backendOk ? '#10B981' : isConnecting ? '#F59E0B' : '#EF4444'}
        label={
          backendOk ? '● 后端 OK' :
          isConnecting ? '● 连接中…' :
          '● 后端 断连'
        }
      />
      <StatusDivider />
      <StatusSegment label={`AI ${AI_MODE_ICON[aiMode]}${AI_MODE_LABEL[aiMode]}`} />
      <StatusDivider />
      <StatusSegment label={`📡${totalPending.toString()}任务`} />
      {activeSession && (
        <>
          <StatusDivider />
          <StatusSegment label={`🖱️ ${activeSession.label}`} />
        </>
      )}
      <div style={{ flex: 1 }} />
      <StatusSegment label={`v${APP_VERSION}`} />
    </div>
  );
}

function StatusSegment({ label, color }: { label: string; color?: string }): React.ReactElement {
  return (
    <span className="status-segment" style={color ? { color } : undefined}>
      {label}
    </span>
  );
}

function StatusDivider(): React.ReactElement {
  return <span className="status-divider">│</span>;
}
