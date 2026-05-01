// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Window session types and registry: DesktopSession, SessionState, SessionRegistry.
export type SessionState = 'locking' | 'active' | 'parked' | 'lost' | 'unlocking';

export type PackStatus = 'idle' | 'running' | 'paused' | 'error';

export interface WindowBoundsSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowFrameInsetsSnapshot {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface WindowPlacementSnapshot {
  flags: number;
  showCmd: number;
  minPosition: { x: number; y: number };
  maxPosition: { x: number; y: number };
  normalPosition: { left: number; top: number; right: number; bottom: number };
}

export interface DesktopSession {
  sessionId: string;
  hwnd: bigint | null;
  label: string;
  groupId: string;
  state: SessionState;
  packStatus: PackStatus;
  hasAiSuggestion: boolean;
  currentPackage: string | null;
  originalBounds: WindowBoundsSnapshot | null;
  originalFrameInsets: WindowFrameInsetsSnapshot | null;
  originalPlacement: WindowPlacementSnapshot | null;
  parkedBounds: WindowBoundsSnapshot | null;
  lockedBounds: WindowBoundsSnapshot | null;
  lockedAt: number;
  lastActiveAt: number;
  pendingTasks: number;
}

export class SessionRegistry {
  private sessions = new Map<string, DesktopSession>();

  add(session: DesktopSession): void {
    this.sessions.set(session.sessionId, session);
  }

  get(sessionId: string): DesktopSession | undefined {
    return this.sessions.get(sessionId);
  }

  getAll(): DesktopSession[] {
    return [...this.sessions.values()];
  }

  getActive(): DesktopSession | undefined {
    return this.getAll().find((s) => s.state === 'active');
  }

  update(sessionId: string, patch: Partial<DesktopSession>): boolean {
    const existing = this.sessions.get(sessionId);
    if (!existing) return false;
    this.sessions.set(sessionId, { ...existing, ...patch });
    return true;
  }

  remove(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }
}
