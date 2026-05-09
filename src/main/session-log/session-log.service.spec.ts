import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockMkdirSync, mockReadFileSync, mockReaddirSync, mockAppendFile, mockUnlink } = vi.hoisted(() => ({
  mockMkdirSync: vi.fn(),
  mockReadFileSync: vi.fn(),
  mockReaddirSync: vi.fn(),
  mockAppendFile: vi.fn().mockResolvedValue(undefined),
  mockUnlink: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('fs', () => ({
  mkdirSync: mockMkdirSync,
  readFileSync: mockReadFileSync,
  readdirSync: mockReaddirSync,
}));
vi.mock('fs/promises', () => ({
  appendFile: mockAppendFile,
  unlink: mockUnlink,
}));
vi.mock('../config/paths', () => ({ LOGS_DIR: '/fake-logs' }));

import { SessionLogService } from './session-log.service';
import type { LogEvent } from './session-log.service';

function makePackStarted(overrides: Partial<LogEvent> = {}): LogEvent {
  return { ts: 1000, type: 'pack_started', packId: 'p1', packName: 'Pack One', sessionLabel: 'WeChat', groupId: 'wechat', ...overrides } as LogEvent;
}

describe('SessionLogService', () => {
  let svc: SessionLogService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new SessionLogService();
    svc.onModuleInit();
  });

  it('onModuleInit creates LOGS_DIR with recursive flag', () => {
    expect(mockMkdirSync).toHaveBeenCalledWith('/fake-logs', { recursive: true });
  });

  it('append writes JSON-serialized event followed by newline', () => {
    const event = makePackStarted();
    svc.append('s1', event);
    expect(mockAppendFile).toHaveBeenCalledWith(
      expect.stringContaining('s1.jsonl'),
      expect.stringMatching(/^\{.*\}\n$/s),
      'utf8',
    );
    const written = mockAppendFile.mock.calls[0][1] as string;
    expect(JSON.parse(written.trim())).toMatchObject({ type: 'pack_started', packId: 'p1' });
  });

  it('append uses session-specific path (sessionId in filename)', () => {
    svc.append('session-abc', makePackStarted());
    expect(mockAppendFile).toHaveBeenCalledWith(
      expect.stringContaining('session-abc.jsonl'),
      expect.any(String),
      'utf8',
    );
  });

  it('getSession returns null when file does not exist', () => {
    mockReadFileSync.mockImplementation(() => { throw new Error('ENOENT'); });
    expect(svc.getSession('s1')).toBeNull();
  });

  it('getSession parses events and returns correct metadata', () => {
    const event = makePackStarted({ ts: 5000 });
    mockReadFileSync.mockReturnValue(JSON.stringify(event) + '\n');
    const result = svc.getSession('s1');
    expect(result).not.toBeNull();
    const r = result as NonNullable<typeof result>;
    expect(r.sessionId).toBe('s1');
    expect(r.label).toBe('WeChat');
    expect(r.groupId).toBe('wechat');
    expect(r.firstTs).toBe(5000);
    expect(r.eventCount).toBe(1);
    expect(r.events).toHaveLength(1);
  });

  it('uses atom_started metadata when atom logs are first', () => {
    const event = { ts: 6000, type: 'atom_started', atomId: 'a1', atomName: 'Atom One', sessionLabel: 'WeChat', groupId: 'wechat' } as LogEvent;
    mockReadFileSync.mockReturnValue(JSON.stringify(event) + '\n');
    const result = svc.getSession('s1');
    expect(result).not.toBeNull();
    const r = result as NonNullable<typeof result>;
    expect(r.label).toBe('WeChat');
    expect(r.groupId).toBe('wechat');
  });

  it('getSession skips malformed JSON lines', () => {
    const event = makePackStarted();
    mockReadFileSync.mockReturnValue('not-json\n' + JSON.stringify(event) + '\n');
    const result = svc.getSession('s1');
    expect((result as NonNullable<typeof result>).events).toHaveLength(1);
  });

  it('getSession returns null for empty file', () => {
    mockReadFileSync.mockReturnValue('\n\n');
    expect(svc.getSession('s1')).toBeNull();
  });

  it('clearSession calls unlink with correct path', () => {
    svc.clearSession('s1');
    expect(mockUnlink).toHaveBeenCalledWith(expect.stringContaining('s1.jsonl'));
  });

  it('listSessions returns empty array when readdirSync throws', () => {
    mockReaddirSync.mockImplementation(() => { throw new Error('ENOENT'); });
    expect(svc.listSessions()).toEqual([]);
  });

  it('listSessions skips non-.jsonl files', () => {
    mockReaddirSync.mockReturnValue([
      { isFile: () => true, name: 'session-1.jsonl' },
      { isFile: () => true, name: 'README.txt' },
      { isFile: () => false, name: 'subdir' },
    ]);
    mockReadFileSync.mockReturnValue(JSON.stringify(makePackStarted()) + '\n');
    const result = svc.listSessions();
    expect(result).toHaveLength(1);
  });
});
