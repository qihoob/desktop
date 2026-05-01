import { describe, it, expect, beforeEach } from 'vitest';
import { SessionRegistry } from './multi-session';
import type { DesktopSession } from './multi-session';

function makeSession(id: string): DesktopSession {
  return {
    sessionId: id,
    hwnd: null,
    label: `Session ${id}`,
    groupId: 'g1',
    state: 'parked',
    packStatus: 'idle',
    hasAiSuggestion: false,
    currentPackage: null,
    originalBounds: null,
    originalFrameInsets: null,
    originalPlacement: null,
    parkedBounds: null,
    lockedBounds: null,
    lockedAt: 0,
    lastActiveAt: 0,
    pendingTasks: 0,
  };
}

describe('SessionRegistry', () => {
  let registry: SessionRegistry;

  beforeEach(() => {
    registry = new SessionRegistry();
  });

  it('starts empty', () => {
    expect(registry.getAll()).toHaveLength(0);
  });

  it('adds and retrieves a session', () => {
    const s = makeSession('a1');
    registry.add(s);
    expect(registry.get('a1')).toEqual(s);
  });

  it('getAll returns all sessions', () => {
    registry.add(makeSession('a1'));
    registry.add(makeSession('a2'));
    const all = registry.getAll();
    expect(all).toHaveLength(2);
    expect(all.map((s) => s.sessionId)).toContain('a1');
    expect(all.map((s) => s.sessionId)).toContain('a2');
  });

  it('getActive returns the active session', () => {
    registry.add(makeSession('a1'));
    registry.add({ ...makeSession('a2'), state: 'active' });
    expect(registry.getActive()?.sessionId).toBe('a2');
  });

  it('getActive returns undefined when no active session', () => {
    registry.add(makeSession('a1'));
    expect(registry.getActive()).toBeUndefined();
  });

  it('update patches fields', () => {
    registry.add(makeSession('a1'));
    const ok = registry.update('a1', { packStatus: 'running', currentPackage: 'pkg-001' });
    expect(ok).toBe(true);
    expect(registry.get('a1')?.packStatus).toBe('running');
    expect(registry.get('a1')?.currentPackage).toBe('pkg-001');
  });

  it('update state field correctly', () => {
    registry.add(makeSession('a1'));
    registry.update('a1', { state: 'active' });
    expect(registry.get('a1')?.state).toBe('active');
  });

  it('update preserves untouched fields', () => {
    registry.add(makeSession('a1'));
    registry.update('a1', { packStatus: 'paused' });
    expect(registry.get('a1')?.label).toBe('Session a1');
  });

  it('update returns false for unknown session', () => {
    expect(registry.update('missing', { packStatus: 'error' })).toBe(false);
  });

  it('remove deletes session and returns true', () => {
    registry.add(makeSession('a1'));
    expect(registry.remove('a1')).toBe(true);
    expect(registry.get('a1')).toBeUndefined();
  });

  it('remove returns false for unknown session', () => {
    expect(registry.remove('missing')).toBe(false);
  });

  it('get returns undefined for unknown session', () => {
    expect(registry.get('nope')).toBeUndefined();
  });

  it('add overwrites existing session with same id', () => {
    registry.add(makeSession('a1'));
    const updated = { ...makeSession('a1'), label: 'New Label' };
    registry.add(updated);
    expect(registry.get('a1')?.label).toBe('New Label');
    expect(registry.getAll()).toHaveLength(1);
  });
});
