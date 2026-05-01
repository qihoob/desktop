import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockReadJsonFile, mockWriteJsonFile } = vi.hoisted(() => ({
  mockReadJsonFile: vi.fn(),
  mockWriteJsonFile: vi.fn(),
}));

vi.mock('../utils/json-file', () => ({
  readJsonFile: mockReadJsonFile,
  writeJsonFile: mockWriteJsonFile,
}));

import { ContactBookService } from './contact-book.service';
import type { Contact } from './contact-book.service';

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return { id: 'c1', name: '张三', platform: 'wechat', tags: [], lastMessage: '', gmv: 0, stage: '跟进中', updatedAt: Date.now(), ...overrides };
}

describe('ContactBookService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns seed contacts when no file exists (null from readJsonFile)', () => {
    mockReadJsonFile.mockReturnValue(null);
    const svc = new ContactBookService('/tmp');
    expect(svc.list()).toHaveLength(5);
    expect(mockWriteJsonFile).toHaveBeenCalledTimes(1);
  });

  it('list returns contacts loaded from file', () => {
    const stored = [makeContact()];
    mockReadJsonFile.mockReturnValue(stored);
    const svc = new ContactBookService('/tmp');
    expect(svc.list()).toHaveLength(1);
    expect(svc.list()[0].name).toBe('张三');
  });

  it('list with no search term returns all contacts', () => {
    mockReadJsonFile.mockReturnValue([makeContact({ id: 'c1' }), makeContact({ id: 'c2', name: '李四' })]);
    const svc = new ContactBookService('/tmp');
    expect(svc.list()).toHaveLength(2);
    expect(svc.list('')).toHaveLength(2);
  });

  it('list filters by name', () => {
    mockReadJsonFile.mockReturnValue([makeContact({ id: 'c1', name: '张三' }), makeContact({ id: 'c2', name: '李四' })]);
    const svc = new ContactBookService('/tmp');
    expect(svc.list('张')).toHaveLength(1);
    expect(svc.list('张')[0].name).toBe('张三');
  });

  it('list filters by stage', () => {
    mockReadJsonFile.mockReturnValue([
      makeContact({ id: 'c1', stage: '跟进中' }),
      makeContact({ id: 'c2', name: '李四', stage: '已成交' }),
    ]);
    const svc = new ContactBookService('/tmp');
    expect(svc.list('成交')).toHaveLength(1);
    expect(svc.list('成交')[0].name).toBe('李四');
  });

  it('upsert adds a new contact and persists', () => {
    mockReadJsonFile.mockReturnValue([]);
    const svc = new ContactBookService('/tmp');
    mockWriteJsonFile.mockClear();
    svc.upsert(makeContact({ id: 'c1' }));
    expect(svc.list()).toHaveLength(1);
    expect(mockWriteJsonFile).toHaveBeenCalledTimes(1);
  });

  it('upsert overwrites existing contact by id', () => {
    mockReadJsonFile.mockReturnValue([makeContact({ id: 'c1', name: '旧名字' })]);
    const svc = new ContactBookService('/tmp');
    mockWriteJsonFile.mockClear();
    svc.upsert(makeContact({ id: 'c1', name: '新名字' }));
    const contacts = svc.list();
    expect(contacts).toHaveLength(1);
    expect(contacts[0].name).toBe('新名字');
    expect(mockWriteJsonFile).toHaveBeenCalledTimes(1);
  });

  it('remove deletes contact by id and persists', () => {
    mockReadJsonFile.mockReturnValue([makeContact({ id: 'c1' }), makeContact({ id: 'c2', name: '李四' })]);
    const svc = new ContactBookService('/tmp');
    mockWriteJsonFile.mockClear();
    svc.remove('c1');
    expect(svc.list()).toHaveLength(1);
    expect(svc.list()[0].id).toBe('c2');
    expect(mockWriteJsonFile).toHaveBeenCalledTimes(1);
  });

  it('remove on unknown id persists unchanged list', () => {
    mockReadJsonFile.mockReturnValue([makeContact({ id: 'c1' })]);
    const svc = new ContactBookService('/tmp');
    mockWriteJsonFile.mockClear();
    svc.remove('nonexistent');
    expect(svc.list()).toHaveLength(1);
    expect(mockWriteJsonFile).toHaveBeenCalledTimes(1);
  });

  it('upsert returned contact has updatedAt set', () => {
    mockReadJsonFile.mockReturnValue([]);
    const svc = new ContactBookService('/tmp');
    const before = Date.now();
    const result = svc.upsert(makeContact());
    expect(result.updatedAt).toBeGreaterThanOrEqual(before);
  });
});
