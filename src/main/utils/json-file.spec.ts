import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readJsonFile, writeJsonFile } from './json-file';
import { readFileSync, writeFileSync, existsSync } from 'fs';

vi.mock('fs');

describe('json-file utils', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('readJsonFile', () => {
    it('returns fallback when file does not exist', () => {
      vi.mocked(existsSync).mockReturnValue(false);
      const fallback = { default: true };
      const result = readJsonFile('path/to/missing.json', fallback);
      expect(result).toBe(fallback);
    });

    it('reads and parses JSON file', () => {
      vi.mocked(existsSync).mockReturnValue(true);
      const data = { key: 'value', number: 42 };
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(data));
      const result = readJsonFile('path/to/file.json', {});
      expect(result).toEqual(data);
    });

    it('returns fallback on parse error', () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFileSync).mockReturnValue('invalid json {');
      const fallback = { error: true };
      const result = readJsonFile('path/to/bad.json', fallback);
      expect(result).toBe(fallback);
    });

    it('reads with utf8 encoding', () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFileSync).mockReturnValue('{}');
      readJsonFile('test.json', {});
      expect(readFileSync).toHaveBeenCalledWith('test.json', 'utf8');
    });
  });

  describe('writeJsonFile', () => {
    it('writes data as formatted JSON', () => {
      const data = { key: 'value', nested: { x: 1 } };
      writeJsonFile('path/to/file.json', data);
      expect(writeFileSync).toHaveBeenCalledWith('path/to/file.json', JSON.stringify(data, null, 2));
    });

    it('writes with proper indentation', () => {
      const data = { a: 1 };
      writeJsonFile('test.json', data);
      const written = vi.mocked(writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('  "a": 1');
    });

    it('handles objects and arrays', () => {
      writeJsonFile('test.json', [1, 2, 3]);
      expect(writeFileSync).toHaveBeenCalled();
    });
  });
});
