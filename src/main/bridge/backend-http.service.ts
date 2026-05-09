import { Injectable } from '@nestjs/common';

@Injectable()
export class BackendHttpService {
  private baseUrl = '';
  private accessToken = '';

  configure(baseUrl: string, accessToken: string): void {
    this.baseUrl = baseUrl;
    this.accessToken = accessToken;
  }

  get isConfigured(): boolean {
    return !!(this.baseUrl && this.accessToken);
  }

  async post(path: string, body: unknown): Promise<unknown> {
    return this.request('POST', path, body);
  }

  async get(path: string): Promise<unknown> {
    return this.request('GET', path);
  }

  async put(path: string, body: unknown): Promise<unknown> {
    return this.request('PUT', path, body);
  }

  async delete(path: string): Promise<unknown> {
    return this.request('DELETE', path);
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    if (!this.isConfigured) {
      return null;
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${this.accessToken}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${this.baseUrl}/api/v1${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new Error(`HTTP ${String(res.status)}: ${bodyText.slice(0, 200)}`);
    }
    return res.json();
  }
}
