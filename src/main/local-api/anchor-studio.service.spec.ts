import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockExistsSync, mockReaddirSync, mockReadFileSync, mockMkdirSync, mockWriteFileSync, mockUnlinkSync } = vi.hoisted(() => ({
  mockExistsSync: vi.fn(),
  mockReaddirSync: vi.fn(),
  mockReadFileSync: vi.fn(),
  mockMkdirSync: vi.fn(),
  mockWriteFileSync: vi.fn(),
  mockUnlinkSync: vi.fn(),
}));

vi.mock('fs', () => ({
  existsSync: mockExistsSync,
  readdirSync: mockReaddirSync,
  readFileSync: mockReadFileSync,
  mkdirSync: mockMkdirSync,
  writeFileSync: mockWriteFileSync,
  unlinkSync: mockUnlinkSync,
}));

vi.mock('js-yaml', () => ({
  load: vi.fn((s: string): unknown => JSON.parse(s) as unknown),
  dump: vi.fn((o: unknown): string => JSON.stringify(o)),
}));

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, BrowserWindow: vi.fn() }));

// Import after mocks
import { AnchorStudioService, type GroupMeta } from './anchor-studio.service';

const mockScreenshot = { capture: vi.fn() };
const mockOcr = { recognize: vi.fn() };
const mockWindowBind = { sessions: { get: vi.fn() } };
const mockCoordMap = { load: vi.fn() };
const mockStateDetector = { invalidateCache: vi.fn() };
const mockPackResolver = { invalidateCache: vi.fn(), listAll: vi.fn(), listAtoms: vi.fn() };
const mockPackRunner = { run: vi.fn(), runAtom: vi.fn(), previewAtomMatches: vi.fn(), stop: vi.fn() };
const mockHttp = { isConfigured: false, get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() };

type AnchorStudioDeps = ConstructorParameters<typeof AnchorStudioService>;
type AtomMatch = { scenarioId: string; scenarioName: string; score: number; selected?: boolean };
type AnchorStudioServiceAccess = {
  activeGroupId: string | null;
  listGroups(): Promise<GroupMeta[]>;
  createGroup(meta: GroupMeta): void;
  takeScreenshot(sessionId: string): Promise<string>;
  exportGroupDocs(docs: { coordMap: unknown; statesDoc: unknown }): Promise<void>;
  loadPacks(): Promise<unknown[]>;
  savePack(pack: { id: string }): Promise<void>;
  matchAtom(sessionId: string, atomId: string): Promise<AtomMatch[]>;
  runAtom(sessionId: string, atomId: string, scenarioId?: string, variables?: Record<string, string>): Promise<AtomMatch>;
  deletePack(id: string): Promise<void>;
};

function makeService(): AnchorStudioService {
  return new AnchorStudioService(
    mockScreenshot as unknown as AnchorStudioDeps[0],
    mockOcr as unknown as AnchorStudioDeps[1],
    mockWindowBind as unknown as AnchorStudioDeps[2],
    mockCoordMap as unknown as AnchorStudioDeps[3],
    mockStateDetector as unknown as AnchorStudioDeps[4],
    mockPackResolver as unknown as AnchorStudioDeps[5],
    mockPackRunner as unknown as AnchorStudioDeps[6],
    mockHttp as unknown as AnchorStudioDeps[7],
  );
}

function accessService(service: AnchorStudioService): AnchorStudioServiceAccess {
  return service as unknown as AnchorStudioServiceAccess;
}

describe('AnchorStudioService', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('listGroups', () => {
    it('returns empty when groups dir does not exist', async () => {
      mockExistsSync.mockReturnValue(false);
      const svc = accessService(makeService());
      await expect(svc.listGroups()).resolves.toEqual([]);
    });

    it('returns groups from group.yml files', async () => {
      mockExistsSync.mockReturnValue(true);
      mockReaddirSync.mockReturnValue([{ name: 'wechat', isDirectory: (): boolean => true }]);
      mockReadFileSync.mockReturnValue(JSON.stringify({ id: 'wechat', displayName: '微信', type: 'native_app' }));
      const svc = accessService(makeService());
      const groups = await svc.listGroups();
      expect(groups).toHaveLength(1);
      expect(groups[0].id).toBe('wechat');
    });

    it('skips entries without group.yml', async () => {
      mockExistsSync.mockImplementation((p: string) => !p.endsWith('group.yml'));
      mockReaddirSync.mockReturnValue([{ name: 'incomplete', isDirectory: (): boolean => true }]);
      const svc = accessService(makeService());
      await expect(svc.listGroups()).resolves.toEqual([]);
    });
  });

  describe('createGroup', () => {
    it('creates directory and writes group.yml', () => {
      mockExistsSync.mockReturnValue(false);
      const svc = accessService(makeService());
      svc.createGroup({ id: 'test', displayName: 'Test', type: 'native_app' });
      expect(mockMkdirSync).toHaveBeenCalledTimes(3);
      expect(mockWriteFileSync).toHaveBeenCalledTimes(3); // group.yml + coord-map.yml + states.yml
    });

    it('does not overwrite existing coord-map.yml', () => {
      mockExistsSync.mockImplementation((p: string) => !p.endsWith('group.yml'));
      const svc = accessService(makeService());
      svc.createGroup({ id: 'test', displayName: 'Test', type: 'native_app' });
      // Only group.yml should be written (coord-map.yml and states.yml skipped)
      expect(mockWriteFileSync).toHaveBeenCalledTimes(1);
    });
  });

  describe('takeScreenshot', () => {
    it('calls screenshot with hwnd from session', async () => {
      const hwnd = Buffer.from('aabbccdd', 'hex');
      mockWindowBind.sessions.get.mockReturnValue({ hwnd });
      mockScreenshot.capture.mockResolvedValue({ pngBase64: 'base64data' });
      const svc = accessService(makeService());
      const result = await svc.takeScreenshot('session-1');
      expect(result).toBe('base64data');
      expect(mockScreenshot.capture).toHaveBeenCalledWith({ hwnd });
    });

    it('calls screenshot without hwnd when session not found', async () => {
      mockWindowBind.sessions.get.mockReturnValue(undefined);
      mockScreenshot.capture.mockResolvedValue({ pngBase64: 'nodata' });
      const svc = accessService(makeService());
      await svc.takeScreenshot('missing');
      expect(mockScreenshot.capture).toHaveBeenCalledWith({ hwnd: undefined });
    });
  });

  describe('pack file operations', () => {
    beforeEach(() => {
      // Set activeGroupId via registerIpc so packsDir resolves
    });

    it('exportGroupDocs writes both yaml files and invalidates caches', async () => {
      mockExistsSync.mockReturnValue(true);
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      await svc.exportGroupDocs({ coordMap: { platform: 'wechat' }, statesDoc: { platform: 'wechat' } });
      expect(mockWriteFileSync).toHaveBeenCalledWith(expect.stringContaining('coord-map.yml'), expect.any(String), 'utf8');
      expect(mockWriteFileSync).toHaveBeenCalledWith(expect.stringContaining('states.yml'), expect.any(String), 'utf8');
      expect(mockCoordMap.load).toHaveBeenCalled();
      expect(mockStateDetector.invalidateCache).toHaveBeenCalledWith('wechat');
    });

    it('loadPacks returns empty when no activeGroupId', async () => {
      const svc = accessService(makeService());
      await expect(svc.loadPacks()).resolves.toEqual([]);
      expect(mockPackResolver.listAll).not.toHaveBeenCalled();
    });

    it('loadPacks delegates to packResolver for active group', async () => {
      const pack = { id: 'p1', name: 'Pack 1', steps: [] };
      mockPackResolver.listAll.mockReturnValue([pack]);
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      const packs = await svc.loadPacks();
      expect(packs).toEqual([pack]);
      expect(mockPackResolver.listAll).toHaveBeenCalledWith('wechat');
    });

    it('savePack writes json file to packs-v2', async () => {
      mockExistsSync.mockReturnValue(true);
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      const pack = { id: 'p1', name: 'Pack 1', steps: [] };
      await svc.savePack(pack);
      expect(mockWriteFileSync).toHaveBeenCalledWith(expect.stringContaining('p1.json'), expect.any(String), 'utf8');
    });

    it('savePack does nothing when no activeGroupId', async () => {
      const svc = accessService(makeService());
      await svc.savePack({ id: 'p1', name: 'P1', steps: [] });
      expect(mockWriteFileSync).not.toHaveBeenCalled();
    });

    it('matchAtom delegates to packRunner', async () => {
      mockPackRunner.previewAtomMatches.mockResolvedValue([{ scenarioId: 'wechat-chat', scenarioName: '微信聊天窗', score: 5 }]);
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      const result = await svc.matchAtom('session-1', 'comment-reply');
      expect(result).toEqual([{ scenarioId: 'wechat-chat', scenarioName: '微信聊天窗', score: 5 }]);
      expect(mockPackRunner.previewAtomMatches).toHaveBeenCalledWith('session-1', 'wechat', 'comment-reply');
    });

    it('runAtom delegates to packRunner', async () => {
      mockPackRunner.runAtom.mockResolvedValue({ scenarioId: 'wechat-chat', scenarioName: '微信聊天窗', score: 5, selected: true });
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      const result = await svc.runAtom('session-1', 'comment-reply', 'wechat-chat', { foo: 'bar' });
      expect(result).toMatchObject({ scenarioId: 'wechat-chat', selected: true });
      expect(mockPackRunner.runAtom).toHaveBeenCalledWith('session-1', 'wechat', 'comment-reply', 'wechat-chat', { foo: 'bar' });
    });

    it('deletePack unlinks both json and yml files', async () => {
      mockExistsSync.mockReturnValue(true);
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      await svc.deletePack('p1');
      expect(mockUnlinkSync).toHaveBeenCalledWith(expect.stringContaining('p1.json'));
      expect(mockUnlinkSync).toHaveBeenCalledWith(expect.stringContaining('p1.yml'));
    });

    it('deletePack swallows ENOENT when file does not exist', async () => {
      const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      mockUnlinkSync.mockImplementation(() => { throw err; });
      const svc = accessService(makeService());
      svc.activeGroupId = 'wechat';
      await expect(svc.deletePack('p1')).resolves.toBeUndefined();
      expect(mockUnlinkSync).toHaveBeenCalled();
    });
  });
});
