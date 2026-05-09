/* eslint-disable @typescript-eslint/no-deprecated, @typescript-eslint/no-unsafe-call */
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { BrowserView, BrowserWindow } from 'electron';

@Injectable()
export class WebContentsAdapterService implements OnModuleDestroy {
  private views = new Map<string, BrowserView>();

  create(sessionId: string, parentWin: BrowserWindow, url: string, preloadPath?: string): BrowserView {
    const existing = this.views.get(sessionId);
    if (existing) {
      existing.webContents.destroy();
      this.views.delete(sessionId);
    }

    const view = new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: preloadPath,
        sandbox: true,
      },
    });

    parentWin.addBrowserView(view);
    void view.webContents.loadURL(url);
    this.views.set(sessionId, view);
    return view;
  }

  setViewBounds(sessionId: string, x: number, y: number, w: number, h: number): void {
    this.views.get(sessionId)?.setBounds({ x, y, width: w, height: h });
  }

  async evalJs<T>(sessionId: string, js: string): Promise<T> {
    const view = this.views.get(sessionId);
    if (!view) throw new Error(`No BrowserView for session ${sessionId}`);
    return view.webContents.executeJavaScript(js) as Promise<T>;
  }

  async injectCss(sessionId: string, css: string): Promise<void> {
    const view = this.views.get(sessionId);
    if (!view) throw new Error(`No BrowserView for session ${sessionId}`);
    await view.webContents.insertCSS(css);
  }

  async domClick(sessionId: string, selector: string): Promise<void> {
    await this.evalJs(sessionId, `document.querySelector(${JSON.stringify(selector)})?.click()`);
  }

  async domGetText(sessionId: string, selector: string): Promise<string | null> {
    return this.evalJs<string | null>(
      sessionId,
      `document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`,
    );
  }

  async domInput(sessionId: string, selector: string, text: string, clearFirst?: boolean): Promise<void> {
    const sel = JSON.stringify(selector);
    const clearJs = clearFirst
      ? `el.focus(); document.execCommand('selectAll'); document.execCommand('delete');`
      : '';
    // Use native value setter so React synthetic events fire correctly
    await this.evalJs(sessionId, `
      const el = document.querySelector(${sel});
      if (el) {
        ${clearJs}
        const setter = Object.getOwnPropertyDescriptor(el.__proto__, 'value')?.set;
        if (setter) setter.call(el, ${JSON.stringify(text)});
        else el.value = ${JSON.stringify(text)};
        el.focus();
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    `);
  }

  destroy(sessionId: string): void {
    const view = this.views.get(sessionId);
    if (view) {
      view.webContents.destroy();
      this.views.delete(sessionId);
    }
  }

  onModuleDestroy(): void {
    for (const view of this.views.values()) view.webContents.destroy();
    this.views.clear();
  }
}
