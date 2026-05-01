import { Injectable } from '@nestjs/common';
import { screen } from 'electron';
import { bezierPath } from './bezier';
import {
  SetCursorPos, mouse_event,
  MOUSEEVENTF_MOVE, MOUSEEVENTF_ABSOLUTE,
  MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
  MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
} from '../window-finder/win32-bindings';

const SCREEN_W = 65535;
const SCREEN_H = 65535;

function toAbsolute(x: number, y: number, sw: number, sh: number): [number, number] {
  return [Math.round((x / sw) * SCREEN_W), Math.round((y / sh) * SCREEN_H)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

@Injectable()
export class MouseService {
  async moveTo(x: number, y: number, steps = 20): Promise<void> {
    if (!SetCursorPos || !mouse_event) return;
    const { width: sw, height: sh } = screen.getPrimaryDisplay().bounds;
    const path = bezierPath({ x: 0, y: 0 }, { x, y }, steps);
    for (const pt of path) {
      const [ax, ay] = toAbsolute(pt.x, pt.y, sw, sh);
      mouse_event(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
      await sleep(Math.random() * 8 + 2);
    }
    SetCursorPos(x, y);
  }

  async click(x: number, y: number): Promise<void> {
    if (!mouse_event) return;
    await this.moveTo(x, y);
    await sleep(Math.random() * 80 + 40);
    const { width: sw, height: sh } = screen.getPrimaryDisplay().bounds;
    const [ax, ay] = toAbsolute(x, y, sw, sh);
    mouse_event(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(Math.random() * 60 + 30);
    mouse_event(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
  }

  async rightClick(x: number, y: number): Promise<void> {
    if (!mouse_event) return;
    await this.moveTo(x, y);
    await sleep(Math.random() * 80 + 40);
    const { width: sw, height: sh } = screen.getPrimaryDisplay().bounds;
    const [ax, ay] = toAbsolute(x, y, sw, sh);
    mouse_event(MOUSEEVENTF_RIGHTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(Math.random() * 60 + 30);
    mouse_event(MOUSEEVENTF_RIGHTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
  }
}
