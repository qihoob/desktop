import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockExistsSync, mockReaddirSync, mockReadFileSync } = vi.hoisted(() => ({
  mockExistsSync: vi.fn(),
  mockReaddirSync: vi.fn(),
  mockReadFileSync: vi.fn(),
}));

vi.mock('fs', () => ({ existsSync: mockExistsSync, readdirSync: mockReaddirSync, readFileSync: mockReadFileSync }));
vi.mock('js-yaml', () => ({ load: vi.fn((s: string): unknown => JSON.parse(s) as unknown) }));

import { PackResolverService } from './pack-resolver.service';

function makeService() { return new PackResolverService(); }

const PACK1 = { id: 'send-msg', name: '发送消息', triggerState: 'chat', steps: [] };
const PACK2 = { id: 'follow', name: '关注', triggerState: 'profile', steps: [] };

describe('PackResolverService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('resolve returns pack by id', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([
        { name: 'send-msg.yml', isFile: () => true },
        { name: 'follow.yml', isFile: () => true },
      ])
      .mockReturnValueOnce([]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify(PACK1))
      .mockReturnValueOnce(JSON.stringify(PACK2));

    const svc = makeService();
    expect(svc.resolve('wechat', 'send-msg')?.id).toBe('send-msg');
    expect(svc.resolve('wechat', 'follow')?.id).toBe('follow');
  });

  it('resolve returns null for unknown pack', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync.mockReturnValue([]);
    const svc = makeService();
    expect(svc.resolve('wechat', 'missing')).toBeNull();
  });

  it('resolve returns null when packs dir missing', () => {
    mockExistsSync.mockReturnValue(false);
    const svc = makeService();
    expect(svc.resolve('wechat', 'anything')).toBeNull();
  });

  it('resolveByTriggerState filters by state', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([
        { name: 'send-msg.yml', isFile: () => true },
        { name: 'follow.yml', isFile: () => true },
      ])
      .mockReturnValueOnce([]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify(PACK1))
      .mockReturnValueOnce(JSON.stringify(PACK2));

    const svc = makeService();
    const results = svc.resolveByTriggerState('wechat', 'chat');
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('send-msg');
  });

  it('skips non-yml files in packs dir', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([
        { name: 'send-msg.yml', isFile: () => true },
        { name: '.DS_Store', isFile: () => true },
        { name: 'subdir', isFile: () => false },
      ])
      .mockReturnValueOnce([]);
    mockReadFileSync.mockReturnValue(JSON.stringify(PACK1));

    const svc = makeService();
    const all = svc.resolveByTriggerState('wechat', 'chat');
    expect(all).toHaveLength(1);
  });

  it('listAll returns all packs', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([
        { name: 'send-msg.yml', isFile: () => true },
        { name: 'follow.yml', isFile: () => true },
      ])
      .mockReturnValueOnce([]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify(PACK1))
      .mockReturnValueOnce(JSON.stringify(PACK2));

    const svc = makeService();
    expect(svc.listAll('wechat')).toHaveLength(2);
  });

  it('loads packs-v2 json files', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ name: 'send-msg.json', isFile: () => true }]);
    mockReadFileSync.mockReturnValue(JSON.stringify(PACK1));

    const svc = makeService();
    expect(svc.resolve('wechat', 'send-msg')?.id).toBe('send-msg');
  });

  it('prefers packs-v2 json over legacy yml on id collision', () => {
    const legacy = { ...PACK1, name: '旧版流程' };
    const v2 = { ...PACK1, name: '新版流程' };
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync
      .mockReturnValueOnce([{ name: 'send-msg.yml', isFile: () => true }])
      .mockReturnValueOnce([{ name: 'send-msg.json', isFile: () => true }]);
    mockReadFileSync
      .mockReturnValueOnce(JSON.stringify(legacy))
      .mockReturnValueOnce(JSON.stringify(v2));

    const svc = makeService();
    expect(svc.resolve('wechat', 'send-msg')?.name).toBe('新版流程');
  });

  it('invalidateCache forces reload', () => {
    mockExistsSync.mockReturnValue(true);
    mockReaddirSync.mockReturnValue([{ name: 'send-msg.yml', isFile: () => true }]);
    mockReadFileSync.mockReturnValue(JSON.stringify(PACK1));

    const svc = makeService();
    svc.resolve('wechat', 'send-msg');
    svc.invalidateCache('wechat');
    svc.resolve('wechat', 'send-msg');
    expect(mockReadFileSync).toHaveBeenCalledTimes(2);
  });
});
