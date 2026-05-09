import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'events';

const mockSpawn = vi.hoisted(() => vi.fn());

vi.mock('child_process', () => ({
  spawn: mockSpawn,
}));

vi.mock('fs', () => ({
  existsSync: vi.fn((p: string) => p.endsWith('window_sync_worker.py') || p.endsWith('window_guard_worker.py') || p.includes('python.exe')),
}));

vi.mock('../../main/config/paths', () => ({
  PYTHON_DIR: 'D:/私域客户经营/desktop/python',
  EMBEDDED_PYTHON_EXE: 'D:/私域客户经营/desktop/python/python.exe',
}));

import { WindowSyncService } from './window-sync.service';

class FakeChild extends EventEmitter {
  stdin = { write: vi.fn() };
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  pid = 1234;
  kill = vi.fn();
}

describe('WindowSyncService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('starts sync worker from script directory with utf8 env', () => {
    const syncWorker = new FakeChild();
    const guardWorker = new FakeChild();
    mockSpawn.mockReturnValueOnce(syncWorker).mockReturnValueOnce(guardWorker);
    const svc = new WindowSyncService();

    svc.lock(0xaabbn, 0x1122n, 10, 20, 1000, 700, 380, 40, 28, 12, 30, 12, 18);

    expect(mockSpawn).toHaveBeenNthCalledWith(1, 'D:/私域客户经营/desktop/python/python.exe', ['-u', 'window_sync_worker.py'], expect.objectContaining({
      cwd: expect.stringContaining('desktop'), // eslint-disable-line @typescript-eslint/no-unsafe-assignment
      stdio: ['pipe', 'pipe', 'pipe'],
      env: expect.objectContaining({ PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }), // eslint-disable-line @typescript-eslint/no-unsafe-assignment
      windowsHide: true,
    }));
    expect(mockSpawn).toHaveBeenNthCalledWith(2, 'D:/私域客户经营/desktop/python/python.exe', ['-u', 'window_guard_worker.py'], expect.objectContaining({
      cwd: expect.stringContaining('desktop'), // eslint-disable-line @typescript-eslint/no-unsafe-assignment
      stdio: ['pipe', 'pipe', 'pipe'],
      env: expect.objectContaining({ PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }), // eslint-disable-line @typescript-eslint/no-unsafe-assignment
      windowsHide: true,
    }));
  });

  it('notifies start failure before owner ack', () => {
    const syncWorker = new FakeChild();
    const guardWorker = new FakeChild();
    mockSpawn.mockReturnValueOnce(syncWorker).mockReturnValueOnce(guardWorker);
    const svc = new WindowSyncService();
    const onStartFailed = vi.fn();

    svc.lock(0xaabbn, 0x1122n, 10, 20, 1000, 700, 380, 40, 28, 12, 30, 12, 18, true, undefined, onStartFailed);
    syncWorker.emit('exit', 1);

    expect(onStartFailed).toHaveBeenCalledOnce();
  });

  it('does not notify start failure after owner ack', () => {
    const syncWorker = new FakeChild();
    const guardWorker = new FakeChild();
    mockSpawn.mockReturnValueOnce(syncWorker).mockReturnValueOnce(guardWorker);
    const svc = new WindowSyncService();
    const onStartFailed = vi.fn();

    svc.lock(0xaabbn, 0x1122n, 10, 20, 1000, 700, 380, 40, 28, 12, 30, 12, 18, true, undefined, onStartFailed);
    syncWorker.stdout.emit('data', Buffer.from('OK'));
    syncWorker.emit('exit', 1);

    expect(onStartFailed).not.toHaveBeenCalled();
  });

  it('skips owner binding when disabled', () => {
    const syncWorker = new FakeChild();
    const guardWorker = new FakeChild();
    mockSpawn.mockReturnValueOnce(syncWorker).mockReturnValueOnce(guardWorker);
    const svc = new WindowSyncService();

    svc.lock(0xaabbn, 0x1122n, 10, 20, 1000, 700, 380, 40, 28, 12, 30, 12, 18, false);
    syncWorker.emit('spawn');

    expect(syncWorker.stdin.write).not.toHaveBeenCalledWith(expect.stringContaining('owner '));
  });

  it('waits briefly for workers to exit', async () => {
    const syncWorker = new FakeChild();
    const guardWorker = new FakeChild();
    mockSpawn.mockReturnValueOnce(syncWorker).mockReturnValueOnce(guardWorker);
    const svc = new WindowSyncService();

    svc.lock(0xaabbn, 0x1122n, 10, 20, 1000, 700, 380, 40, 28, 12, 30, 12, 18, false);
    const pending = svc.waitForStop(1000);
    syncWorker.emit('exit', 0);
    guardWorker.emit('exit', 0);
    await pending;

    expect(syncWorker.stdin.write).toHaveBeenCalledWith('quit\n');
    expect(guardWorker.stdin.write).toHaveBeenCalledWith('quit\n');
  });
});
