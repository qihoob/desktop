import { Injectable } from '@nestjs/common';
import { readFileSync, existsSync, statSync } from 'fs';
import { extname } from 'path';

@Injectable()
export class FileReaderService {
  readBuffer(filePath: string): Buffer {
    return readFileSync(filePath);
  }

  readBase64(filePath: string): string {
    return this.readBuffer(filePath).toString('base64');
  }

  readText(filePath: string, encoding: BufferEncoding = 'utf8'): string {
    return readFileSync(filePath, encoding);
  }

  exists(filePath: string): boolean {
    return existsSync(filePath);
  }

  mimeType(filePath: string): string {
    const ext = extname(filePath).toLowerCase();
    const map: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.mp4': 'video/mp4',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.pdf': 'application/pdf',
    };
    return map[ext] ?? 'application/octet-stream';
  }

  sizeBytes(filePath: string): number {
    return statSync(filePath).size;
  }
}
