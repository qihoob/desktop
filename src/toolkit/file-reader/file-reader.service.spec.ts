import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockReadFileSync, mockExistsSync, mockStatSync } = vi.hoisted(() => ({
  mockReadFileSync: vi.fn(),
  mockExistsSync: vi.fn(),
  mockStatSync: vi.fn(),
}));

vi.mock('fs', () => ({
  readFileSync: mockReadFileSync,
  existsSync: mockExistsSync,
  statSync: mockStatSync,
}));

import { FileReaderService } from './file-reader.service';

describe('FileReaderService', () => {
  let svc: FileReaderService;

  beforeEach(() => {
    svc = new FileReaderService();
    vi.clearAllMocks();
  });

  describe('mimeType', () => {
    it.each([
      ['.png',  'image/png'],
      ['.jpg',  'image/jpeg'],
      ['.jpeg', 'image/jpeg'],
      ['.gif',  'image/gif'],
      ['.mp4',  'video/mp4'],
      ['.mp3',  'audio/mpeg'],
      ['.wav',  'audio/wav'],
      ['.pdf',  'application/pdf'],
    ])('maps %s → %s', (ext, mime) => {
      expect(svc.mimeType(`file${ext}`)).toBe(mime);
    });

    it('falls back to application/octet-stream for unknown extensions', () => {
      expect(svc.mimeType('file.xyz')).toBe('application/octet-stream');
    });
  });

  describe('readBuffer', () => {
    it('returns buffer from readFileSync', () => {
      const buf = Buffer.from('data');
      mockReadFileSync.mockReturnValue(buf);
      expect(svc.readBuffer('/some/file')).toBe(buf);
      expect(mockReadFileSync).toHaveBeenCalledWith('/some/file');
    });
  });

  describe('readBase64', () => {
    it('returns base64 string', () => {
      mockReadFileSync.mockReturnValue(Buffer.from('hello'));
      expect(svc.readBase64('/file')).toBe(Buffer.from('hello').toString('base64'));
    });
  });

  describe('exists', () => {
    it('returns true when file exists', () => {
      mockExistsSync.mockReturnValue(true);
      expect(svc.exists('/file')).toBe(true);
    });

    it('returns false when file does not exist', () => {
      mockExistsSync.mockReturnValue(false);
      expect(svc.exists('/file')).toBe(false);
    });
  });

  describe('sizeBytes', () => {
    it('returns file size', () => {
      mockStatSync.mockReturnValue({ size: 1234 });
      expect(svc.sizeBytes('/file')).toBe(1234);
    });
  });
});
