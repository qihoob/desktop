import { Injectable } from '@nestjs/common';
import { clipboard } from 'electron';

@Injectable()
export class ClipboardService {
  readText(): string {
    return clipboard.readText();
  }

  writeText(text: string): void {
    clipboard.writeText(text);
  }

  readImage(): Electron.NativeImage {
    return clipboard.readImage();
  }

  writeImage(img: Electron.NativeImage): void {
    clipboard.writeImage(img);
  }

  clear(): void {
    clipboard.clear();
  }
}
