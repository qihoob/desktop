import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockExistsSync, mockReadFileSync } = vi.hoisted(() => ({
  mockExistsSync: vi.fn(),
  mockReadFileSync: vi.fn(),
}));

vi.mock('fs', () => ({ existsSync: mockExistsSync, readFileSync: mockReadFileSync }));
vi.mock('js-yaml', () => ({ load: vi.fn((s: string): unknown => JSON.parse(s) as unknown) }));

import { NavigationRunnerService } from './navigation-runner.service';

function makeService() { return new NavigationRunnerService(); }

const NAV_DOC = JSON.stringify({
  edges: [
    { from: 'main', to: 'chat', packId: 'open-chat' },
    { from: 'chat', to: 'main', packId: 'go-back' },
    { from: 'main', to: 'contacts', packId: 'open-contacts' },
    { from: 'contacts', to: 'chat', packId: 'start-chat-from-contacts' },
  ],
});

describe('NavigationRunnerService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns empty steps when from === to', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(NAV_DOC);
    const svc = makeService();
    const path = svc.findPath('wechat', 'main', 'main');
    expect(path).toEqual({ steps: [] });
  });

  it('finds direct edge', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(NAV_DOC);
    const svc = makeService();
    const path = svc.findPath('wechat', 'main', 'chat');
    expect(path?.steps).toHaveLength(1);
    expect(path?.steps[0].packId).toBe('open-chat');
  });

  it('finds multi-hop path', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(NAV_DOC);
    const svc = makeService();
    const path = svc.findPath('wechat', 'main', 'chat');
    expect(path?.steps[0].from).toBe('main');
    expect(path?.steps[0].to).toBe('chat');
  });

  it('returns null when no path exists', () => {
    mockExistsSync.mockReturnValue(true);
    // isolated state 'search' has no outgoing edges
    const doc = JSON.stringify({
      edges: [
        { from: 'main', to: 'chat', packId: 'open-chat' },
        { from: 'main', to: 'search', packId: 'open-search' },
      ],
    });
    mockReadFileSync.mockReturnValue(doc);
    const svc = makeService();
    const path = svc.findPath('wechat', 'search', 'chat');
    expect(path).toBeNull();
  });

  it('returns null when navigation.yml does not exist', () => {
    mockExistsSync.mockReturnValue(false);
    const svc = makeService();
    const path = svc.findPath('wechat', 'main', 'chat');
    expect(path).toBeNull();
  });

  it('invalidateCache forces reload on next call', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(NAV_DOC);
    const svc = makeService();
    svc.findPath('wechat', 'main', 'chat');
    svc.invalidateCache('wechat');
    svc.findPath('wechat', 'main', 'chat');
    expect(mockReadFileSync).toHaveBeenCalledTimes(2);
  });

  it('prefers shorter path (BFS)', () => {
    const doc = JSON.stringify({
      edges: [
        { from: 'main', to: 'chat', packId: 'open-chat' },         // direct
        { from: 'main', to: 'contacts', packId: 'open-contacts' },  // longer
        { from: 'contacts', to: 'chat', packId: 'contacts-chat' },
      ],
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(doc);
    const svc = makeService();
    const path = svc.findPath('wechat', 'main', 'chat');
    expect(path?.steps).toHaveLength(1);
    expect(path?.steps[0].packId).toBe('open-chat');
  });
});
