import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BackendHttpService } from './backend-http.service';

const mockFetch = vi.fn();

describe('BackendHttpService', () => {
  let svc: BackendHttpService;

  beforeEach(() => {
    svc = new BackendHttpService();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  // --- isConfigured ---

  it('isConfigured is false when not yet configured', () => {
    expect(svc.isConfigured).toBe(false);
  });

  it('isConfigured is false when only baseUrl is set', () => {
    svc.configure('http://localhost:3000', '');
    expect(svc.isConfigured).toBe(false);
  });

  it('isConfigured is false when only token is set', () => {
    svc.configure('', 'tok-123');
    expect(svc.isConfigured).toBe(false);
  });

  it('isConfigured is true when both baseUrl and token are set', () => {
    svc.configure('http://localhost:3000', 'tok-123');
    expect(svc.isConfigured).toBe(true);
  });

  // --- POST not configured ---

  it('POST returns null without fetching when not configured', async () => {
    const result = await svc.post('/test', {});
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  // --- POST configured ---

  it('POST sends Bearer token in Authorization header', async () => {
    svc.configure('http://localhost:3000', 'tok-abc');
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ ok: true }) });
    await svc.post('/things', { x: 1 });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/things',
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        headers: expect.objectContaining({ Authorization: 'Bearer tok-abc' }),
      }),
    );
  });

  it('POST sends Content-Type application/json', async () => {
    svc.configure('http://localhost:3000', 'tok');
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    await svc.post('/path', { a: 1 });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        method: 'POST',
      }),
    );
  });

  it('POST throws when response status is 401', async () => {
    svc.configure('http://localhost:3000', 'tok');
    mockFetch.mockResolvedValue({ ok: false, status: 401, text: () => Promise.resolve('Unauthorized') });
    await expect(svc.post('/secure', {})).rejects.toThrow('HTTP 401');
  });

  it('POST throws when response status is 500', async () => {
    svc.configure('http://localhost:3000', 'tok');
    mockFetch.mockResolvedValue({ ok: false, status: 500, text: () => Promise.resolve('Server Error') });
    await expect(svc.post('/api', {})).rejects.toThrow('HTTP 500');
  });

  it('POST re-throws network errors', async () => {
    svc.configure('http://localhost:3000', 'tok');
    mockFetch.mockRejectedValue(new Error('Network failure'));
    await expect(svc.post('/api', {})).rejects.toThrow('Network failure');
  });

  // --- GET not configured ---

  it('GET returns null without fetching when not configured', async () => {
    const result = await svc.get('/test');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  // --- GET configured ---

  it('GET sends Bearer token in Authorization header', async () => {
    svc.configure('http://localhost:3000', 'tok-xyz');
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) });
    await svc.get('/items');
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/items',
      expect.objectContaining({
        method: 'GET',
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        headers: expect.objectContaining({ Authorization: 'Bearer tok-xyz' }),
      }),
    );
  });

  it('GET throws when response is not ok', async () => {
    svc.configure('http://localhost:3000', 'tok');
    mockFetch.mockResolvedValue({ ok: false, status: 403, text: () => Promise.resolve('Forbidden') });
    await expect(svc.get('/protected')).rejects.toThrow('HTTP 403');
  });
});
