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
    if (!this.isConfigured) {
      console.warn('[BackendHttpService] Not configured, skipping POST:', path);
      return null;
    }
    try {
      const res = await fetch(`${this.baseUrl}/api/v1${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
      }
      return res.json();
    } catch (err) {
      console.error('[BackendHttpService] POST error:', err);
      throw err;
    }
  }

  async get(path: string): Promise<unknown> {
    if (!this.isConfigured) {
      console.warn('[BackendHttpService] Not configured, skipping GET:', path);
      return null;
    }
    try {
      const res = await fetch(`${this.baseUrl}/api/v1${path}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
      }
      return res.json();
    } catch (err) {
      console.error('[BackendHttpService] GET error:', err);
      throw err;
    }
  }
}
