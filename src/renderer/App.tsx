import React, { useState, useCallback, useEffect } from 'react';
import { useIpcOn } from './shared/use-ipc-on';
import { TabBar } from './tab-bar/TabBar';
import { ControlPanel } from './control-panel/ControlPanel';
import { DropZone } from './drop-zone/DropZone';
import { StatusBar } from './status-bar/StatusBar';
import { ContactBookPage } from './contact-book/ContactBookPage';
import { DataDashboard } from './data-dashboard/DataDashboard';
import { PythonSetupModal } from './bootstrap/python-setup-modal';
import { AddSessionModal } from './add-session/AddSessionModal';
import { SettingsModal } from './settings/SettingsModal';
import { SessionLostModal } from './session-lost/SessionLostModal';
import { IntentConfirmModal } from './intent-confirm/IntentConfirmModal';
import { useRecorderSync } from './anchor-studio/use-recorder-sync';
import type { InteractionIntent } from './shared/bridge-types';

// Shell layout structural constants — must match main process size-lock constants
export const TAB_BAR_HEIGHT    = 40;
export const STATUS_BAR_HEIGHT = 28;
export const CONTROL_WIDTH     = 380;

export type SessionState = 'locking' | 'active' | 'parked' | 'lost' | 'unlocking';
export type PackStatus   = 'idle' | 'running' | 'paused' | 'error';
export type AiMode       = 'off' | 'semi' | 'full';
export type ToolTab      = 'contacts' | 'data';

export interface RendererSession {
  sessionId: string;
  hwnd: string | null;
  label: string;
  groupId: string;
  state: SessionState;
  packStatus: PackStatus;
  hasAiSuggestion: boolean;
  currentPackage: string | null;
  lockedAt: number;
  lastActiveAt: number;
  pendingTasks: number;
}

export interface AiRecommendation {
  sessionId: string;
  customerName: string;
  messagePreview: string;
  suggestions: string[];
  confidence: number;
  receivedAt: number;
}

const MAX_RECS = 20;

export function App(): React.ReactElement {
  const [sessions, setSessions] = useState<RendererSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeToolTab, setActiveToolTab] = useState<ToolTab | null>(null);
  const [aiMode, setAiMode] = useState<AiMode>('semi');
  const [recommendations, setRecommendations] = useState<AiRecommendation[]>([]);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useRecorderSync();
  const [settingsInitialTab, setSettingsInitialTab] = useState<'connection' | 'studio'>('connection');
  const [lostSessionId, setLostSessionId] = useState<string | null>(null);
  const [backendOk, setBackendOk] = useState(false);
  const [pendingIntent, setPendingIntent] = useState<InteractionIntent | null>(null);

  useIpcOn<RendererSession[]>('sessions:update', (updated) => {
    setSessions(updated);
    const active = updated.find((s) => s.state === 'active');
    setActiveSessionId((prev) => {
      if (prev && updated.find((s) => s.sessionId === prev)) return prev;
      return active?.sessionId ?? null;
    });
  });

  useIpcOn<{ ok: boolean }>('backend:status', ({ ok }) => { setBackendOk(ok); });

  useIpcOn<string>('session:lost', (sessionId) => {
    setSessions((prev) => prev.map((s) => s.sessionId === sessionId ? { ...s, state: 'lost' } : s));
    setLostSessionId(sessionId);
  });

  useIpcOn<InteractionIntent>('intent:confirm_needed', (intent) => { setPendingIntent(intent); });

  useIpcOn<AiRecommendation>('ai:suggestion', (rec) => {
    setRecommendations((prev) => {
      const filtered = prev.filter((r) => r.sessionId !== rec.sessionId);
      const next = [...filtered, rec];
      return next.length > MAX_RECS ? next.slice(-MAX_RECS) : next;
    });
    setSessions((prev) => {
      if (!prev.some((s) => s.sessionId === rec.sessionId)) return prev;
      return prev.map((s) => s.sessionId === rec.sessionId ? { ...s, hasAiSuggestion: true } : s);
    });
  });

  useIpcOn('as:open-studio', () => {
    handleOpenAnchorStudio();
  });

  const handleSelectSession = useCallback(async (sessionId: string) => {
    await window.electronAPI.invoke('session:set-active', sessionId);
    setActiveSessionId(sessionId);
    setActiveToolTab(null);
  }, []);

  const handleCloseSession = useCallback(async (sessionId: string) => {
    await window.electronAPI.invoke('session:destroy', sessionId);
  }, []);

  const handleSelectTool = useCallback((tab: ToolTab) => {
    setActiveToolTab(tab);
    setActiveSessionId(null);
  }, []);

  const handleOpenAnchorStudio = useCallback(() => {
    setSettingsInitialTab('studio');
    setSettingsOpen(true);
    setActiveSessionId(null);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsInitialTab('connection');
    setSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsInitialTab('connection');
  }, []);

  // Hide the active locked window whenever any overlay (modal / tool tab) is
  // open so Electron UI appears on top of WeChat.  Restore when everything is
  // dismissed.  WeChat re-appears via doShow() when a session becomes active.
  const needsOverlay = activeToolTab !== null || addModalOpen || settingsOpen
    || pendingIntent !== null || lostSessionId !== null;

  useEffect(() => {
    if (sessions.length === 0) return; // no locked window to manage yet
    if (needsOverlay) {
      void window.electronAPI.invoke('session:hide-for-overlay');
    } else {
      void window.electronAPI.invoke('session:restore-after-overlay');
    }
  }, [needsOverlay, sessions.length]);

  const activeSession = sessions.find((s) => s.sessionId === activeSessionId) ?? null;
  const activeRec = recommendations.find((r) => r.sessionId === activeSessionId) ?? null;
  const hasActiveSession = sessions.some((s) => s.state === 'active');
  const lostSession = sessions.find((s) => s.sessionId === lostSessionId) ?? null;

  return (
    <div className="shell">
      <TabBar
        sessions={sessions}
        activeSessionId={activeSessionId}
        activeToolTab={activeToolTab}
        onSelectSession={handleSelectSession}
        onCloseSession={handleCloseSession}
        onSelectTool={handleSelectTool}
        onAddSession={() => setAddModalOpen(true)}
        onMinimize={() => void window.electronAPI.invoke('window:minimize')}
        onClose={() => void window.electronAPI.invoke('window:close')}
        onOpenAnchorStudio={handleOpenAnchorStudio}
        onOpenSettings={handleOpenSettings}
      />

      <div className="work-area">
        <ControlPanel
          session={activeSession}
          aiMode={aiMode}
          recommendation={activeRec}
          sessions={sessions}
          onAiModeChange={setAiMode}
          onClearRec={(sessionId) => {
            setRecommendations((prev) => prev.filter((r) => r.sessionId !== sessionId));
            void window.electronAPI.invoke('ai:clear-suggestion', sessionId);
          }}
          onDestroySession={handleCloseSession}
          onSelectSession={handleSelectSession}
        />

        <div className="drop-zone-area">
          {activeToolTab === 'contacts' ? (
            <ContactBookPage sessions={sessions} onNavigateToSession={handleSelectSession} />
          ) : activeToolTab === 'data' ? (
            <DataDashboard />
          ) : !hasActiveSession ? (
            <DropZone onAddSession={() => setAddModalOpen(true)} />
          ) : null}
        </div>
      </div>

      <StatusBar
        backendOk={backendOk}
        aiMode={aiMode}
        activeSession={activeSession}
        sessions={sessions}
      />

      <PythonSetupModal />

      <AddSessionModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onLocked={() => setAddModalOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        onClose={handleCloseSettings}
      />

      <SessionLostModal
        session={lostSession}
        onDismiss={() => setLostSessionId(null)}
        onDestroy={(sessionId) => { void handleCloseSession(sessionId); setLostSessionId(null); }}
        onRelock={() => { setLostSessionId(null); setAddModalOpen(true); }}
      />

      <IntentConfirmModal
        intent={pendingIntent}
        sessions={sessions}
        onClose={() => setPendingIntent(null)}
      />

    </div>
  );
}
