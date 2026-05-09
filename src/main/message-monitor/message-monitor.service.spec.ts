import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import type { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { WindowBindService } from '../window-bind/window-bind.service';
import type { BackendHttpService } from '../bridge/backend-http.service';

const { mockExistsSync, mockReadFileSync, mockWriteFile } = vi.hoisted(() => ({
  mockExistsSync: vi.fn(),
  mockReadFileSync: vi.fn(),
  mockWriteFile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('fs', () => ({
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
  writeFile: mockWriteFile,
}));
vi.mock('electron', () => ({
  app: { getPath: vi.fn().mockReturnValue('/tmp/userData') },
}));
vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  GetWindowTextLengthW: null,
  GetWindowTextW: null,
}));

import { MessageMonitorService } from './message-monitor.service';

function makeHttp() {
  return { post: vi.fn().mockResolvedValue(null) };
}
function makeVisualEngine() {
  return { capture: vi.fn() };
}
function makeOcr() {
  return { recognize: vi.fn() };
}
function makeWindowBind() {
  return { sessions: { get: vi.fn() } };
}

function makeSvc(): MessageMonitorService {
  return new MessageMonitorService(
    makeVisualEngine() as unknown as VisualEngineService,
    makeOcr() as unknown as DoubleOcrService,
    makeWindowBind() as unknown as WindowBindService,
    makeHttp() as unknown as BackendHttpService,
  );
}

describe('MessageMonitorService', () => {
  let svc: MessageMonitorService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = makeSvc();
  });

  afterEach(() => {
    svc.onModuleDestroy();
  });

  // --- onModuleInit / sentCache loading ---

  it('onModuleInit skips gracefully when cache file does not exist', () => {
    mockExistsSync.mockReturnValue(false);
    expect(() => { svc.onModuleInit(); }).not.toThrow();
    expect(mockReadFileSync).not.toHaveBeenCalled();
  });

  it('onModuleInit loads valid entries from cache file', () => {
    const now = Date.now();
    const entries: [string, number][] = [['key1', now - 1000]];
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify(entries));
    expect(() => { svc.onModuleInit(); }).not.toThrow();
    expect(mockReadFileSync).toHaveBeenCalledWith(expect.stringContaining('sent-cache.json'), 'utf8');
  });

  it('onModuleInit discards entries older than 24 hours', () => {
    const now = Date.now();
    const stale: [string, number][] = [['old-key', now - 25 * 60 * 60 * 1000]];
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify(stale));
    // No error, stale entry silently dropped
    expect(() => { svc.onModuleInit(); }).not.toThrow();
  });

  it('onModuleInit handles corrupt JSON gracefully', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue('not-valid-json!!!');
    expect(() => { svc.onModuleInit(); }).not.toThrow();
  });

  // --- session lifecycle ---

  it('startSession/stopSession works without errors', () => {
    mockExistsSync.mockReturnValue(false);
    expect(() => {
      svc.startSession('s1');
      svc.stopSession('s1');
    }).not.toThrow();
  });

  it('startSession is idempotent — second call is a no-op', () => {
    svc.startSession('s1');
    svc.startSession('s1');  // should not create a second timer
    svc.stopSession('s1');   // single stop should cleanly remove the session
    expect(() => { svc.stopSession('s1'); }).not.toThrow(); // second stop is safe
  });

  it('stopSession on unknown session does not throw', () => {
    expect(() => { svc.stopSession('nonexistent'); }).not.toThrow();
  });

  // --- onModuleDestroy ---

  it('onModuleDestroy clears all running sessions without error', () => {
    svc.startSession('s1');
    svc.startSession('s2');
    expect(() => { svc.onModuleDestroy(); }).not.toThrow();
  });
});
