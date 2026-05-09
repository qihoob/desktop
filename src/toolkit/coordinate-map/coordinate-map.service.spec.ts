import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockReadFileSync, mockYamlLoad } = vi.hoisted(() => ({
  mockReadFileSync: vi.fn(),
  mockYamlLoad: vi.fn(),
}));

vi.mock('fs', () => ({ readFileSync: mockReadFileSync, existsSync: vi.fn(), statSync: vi.fn() }));
vi.mock('js-yaml', () => ({ load: mockYamlLoad }));

import { CoordinateMapService } from './coordinate-map.service';
import type { CoordMapYaml } from './types';

const FIXTURE: CoordMapYaml = {
  group: 'wechat',
  version: '1.0.0',
  states: {
    main: {
      send_btn: { id: 'send_btn', type: 'Point', x: 100, y: 200 },
    },
    '*': {
      back_btn: { id: 'back_btn', type: 'Point', x: 10, y: 10 },
    },
  },
};

describe('CoordinateMapService', () => {
  let svc: CoordinateMapService;

  beforeEach(() => {
    svc = new CoordinateMapService();
    vi.clearAllMocks();
    mockReadFileSync.mockReturnValue('yaml-content');
    mockYamlLoad.mockReturnValue(structuredClone(FIXTURE));
    svc.load('wechat', '/path/to/map.yaml');
  });

  it('getAnchor returns anchor for matching state', () => {
    const a = svc.getAnchor('wechat', 'main', 'send_btn');
    expect(a).not.toBeNull();
    expect((a as NonNullable<typeof a>).x).toBe(100);
    expect((a as NonNullable<typeof a>).y).toBe(200);
  });

  it('getAnchor falls back to * when state not found', () => {
    const a = svc.getAnchor('wechat', 'unknown_state', 'back_btn');
    expect(a).not.toBeNull();
    expect((a as NonNullable<typeof a>).id).toBe('back_btn');
  });

  it('getAnchor returns null for missing anchor id', () => {
    expect(svc.getAnchor('wechat', 'main', 'nonexistent')).toBeNull();
  });

  it('getAnchor returns null for unknown groupId', () => {
    expect(svc.getAnchor('other', 'main', 'send_btn')).toBeNull();
  });

  it('getStateAnchors returns all anchors for state', () => {
    const anchors = svc.getStateAnchors('wechat', 'main');
    expect(Object.keys(anchors)).toContain('send_btn');
  });

  it('getStateAnchors falls back to * for unknown state', () => {
    const anchors = svc.getStateAnchors('wechat', 'unknown');
    expect(Object.keys(anchors)).toContain('back_btn');
  });

  it('markStale sets stale flag on anchor', () => {
    svc.markStale('wechat', 'main', 'send_btn');
    const a = svc.getAnchor('wechat', 'main', 'send_btn');
    expect((a as NonNullable<typeof a>).stale).toBe(true);
  });

  it('markStale is safe for unknown anchor', () => {
    expect(() => { svc.markStale('wechat', 'main', 'ghost'); }).not.toThrow();
  });

  it('getVersion returns the map version', () => {
    expect(svc.getVersion('wechat')).toBe('1.0.0');
  });

  it('getVersion returns null for unknown group', () => {
    expect(svc.getVersion('other')).toBeNull();
  });
});
