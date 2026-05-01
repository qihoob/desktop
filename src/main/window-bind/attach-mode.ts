import type { BrowserWindow } from 'electron';
import type { WindowBounds } from '../../toolkit/window-finder/types';

const CONTROL_WIDTH = 380;

export function calcAttachPosition(targetBounds: WindowBounds): WindowBounds {
  return {
    x: targetBounds.x + targetBounds.width,
    y: targetBounds.y,
    width: CONTROL_WIDTH,
    height: targetBounds.height,
  };
}

export function applyAttachPosition(win: BrowserWindow, pos: WindowBounds): void {
  win.setBounds(pos);
}
