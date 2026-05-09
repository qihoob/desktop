import { Injectable } from '@nestjs/common';
import { FileReaderService } from '../file-reader/file-reader.service';

export interface UploadResult {
  url: string;
  mediaId: string;
}

@Injectable()
export class MediaUploaderService {
  private apiBase = '';
  private token = '';

  configure(apiBase: string, token: string): void {
    this.apiBase = apiBase;
    this.token = token;
  }

  constructor(private readonly fileReader: FileReaderService) {}

  async upload(filePath: string, sessionId: string): Promise<UploadResult> {
    const mimeType = this.fileReader.mimeType(filePath);
    const body = new FormData();
    const buf = this.fileReader.readBuffer(filePath);
    const filename = filePath.split(/[\\/]/).pop() ?? 'file';
    body.append('file', new Blob([buf], { type: mimeType }), filename);
    body.append('session_id', sessionId);

    const res = await fetch(`${this.apiBase}/api/v1/media/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body,
    });
    if (!res.ok) throw new Error(`Media upload failed: ${String(res.status)}`);
    return res.json() as Promise<UploadResult>;
  }
}
