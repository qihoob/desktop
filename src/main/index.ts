import 'reflect-metadata';
import { hostname } from 'os';

const APP_VERSION = '0.2.0';
import { app, BrowserWindow, ipcMain, shell, screen } from 'electron';
import { join } from 'path';
import { bootstrap, teardown, getNestApp } from './bootstrap/app.bootstrap';
import { readJsonFile, writeJsonFile } from './utils/json-file';
import { WindowBindService } from './window-bind/window-bind.service';
import { AnchorStudioService } from './local-api/anchor-studio.service';
import { RecorderWorkerService } from './local-api/recorder-worker.service';
import { RecorderOverlayController } from './recorder-overlay.controller';
import { PackRunnerService } from './pack-runtime/pack-runner.service';
import { PackResolverService } from './resolver/pack-resolver.service';
import { WssClientService } from './bridge/wss-client';
import { IntentReceiverService } from './bridge/intent-receiver';
import { ResultReporterService } from './bridge/result-reporter';
import { PythonBootstrapService } from './bootstrap/python-bootstrap.service';
import { AiSuggestionService } from './bridge/ai-suggestion.service';
import { BackendHttpService } from './bridge/backend-http.service';
import { MessageMonitorService } from './message-monitor/message-monitor.service';
import { ContactBookService } from './contact-book/contact-book.service';
import { WindowFinderService } from '../toolkit/window-finder/window-finder.service';


interface AppSettings {
  backendWsUrl: string;
  backendToken: string;
  backendHttpUrl: string;
  backendAccessToken: string;
}

const DEFAULT_SETTINGS: AppSettings = { backendWsUrl: '', backendToken: '', backendHttpUrl: '', backendAccessToken: '' };

function loadSettings(userDataDir: string): AppSettings {
  return readJsonFile(join(userDataDir, 'settings.json'), DEFAULT_SETTINGS);
}

function saveSettings(userDataDir: string, s: AppSettings): void {
  writeJsonFile(join(userDataDir, 'settings.json'), s);
}

const isDev = process.env.NODE_ENV === 'development';
let isQuitting = false;
let forceExitTimer: ReturnType<typeof setTimeout> | null = null;

async function quitApplication(): Promise<void> {
  if (isQuitting) return;
  isQuitting = true;
  forceExitTimer = setTimeout(() => {
    app.exit(0);
  }, 1000);
  try {
    await teardown();
  } catch (err) {
    console.error('[app] teardown failed during quit:', err);
  }
  app.quit();
}

// QA-1: Global uncaught exception handlers — prevent silent crashes in main process
process.on('uncaughtException', (err) => {
  // eslint-disable-next-line no-console
  console.error('[main] uncaughtException', err);
});
process.on('unhandledRejection', (reason) => {
  // eslint-disable-next-line no-console
  console.error('[main] unhandledRejection', reason);
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (!forceExitTimer) return;
  clearTimeout(forceExitTimer);
  forceExitTimer = null;
});

function createShellWindow(): BrowserWindow {
  const win = new BrowserWindow({
    frame: false,
    backgroundColor: '#181A1F',
    resizable: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const fitToWorkArea = () => {
    const display = screen.getDisplayMatching(win.getBounds());
    win.setBounds(display.workArea);
  };

  fitToWorkArea();
  win.on('unmaximize', () => { if (!win.isMinimized()) fitToWorkArea(); });
  win.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    void quitApplication();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

async function loadShellWindow(win: BrowserWindow): Promise<void> {
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    await win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    await win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  win.show();
}

function formatSessions(svc: WindowBindService) {
  return svc.sessions.getAll().map((s) => ({
    ...s,
    hwnd: s.hwnd?.toString(16).padStart(16, '0') ?? null,
  }));
}

function registerIpcHandlers(shellWin: BrowserWindow, userDataDir: string, contactBook: ContactBookService, overlay: RecorderOverlayController): void {
  // Window controls
  ipcMain.handle('window:minimize', () => shellWin.minimize());
  ipcMain.handle('window:close', async () => {
    await quitApplication();
    return { ok: true };
  });

  // Overlay visibility: hide/show the active locked window so modal UIs appear on top.
  ipcMain.handle('session:hide-for-overlay', () => {
    getNestApp().get(WindowBindService).hideActiveForOverlay();
    overlay.hideForOverlay();
    return { ok: true };
  });
  ipcMain.handle('session:restore-after-overlay', () => {
    getNestApp().get(WindowBindService).restoreAfterOverlay();
    overlay.restoreAfterOverlay();
    return { ok: true };
  });

  const bindSvc = getNestApp().get(WindowBindService);
  const wss = getNestApp().get(WssClientService);
  const monitor = getNestApp().get(MessageMonitorService);

  // Session CRUD
  ipcMain.handle('sessions:get-all', () => formatSessions(bindSvc));

  ipcMain.handle('session:lock-wechat', () => {
    const sessionId = bindSvc.findAndBindWechat();
    if (sessionId) {
      const session = bindSvc.sessions.get(sessionId);
      wss.send({
        type: 'session.bound',
        payload: {
          session_id: sessionId,
          platform: session?.groupId ?? 'wechat',
          platform_account_raw_id: session ? `${session.groupId}:${session.hwnd.toString(16)}` : 'unknown',
          platform_account_nickname: session?.label ?? '微信',
          device_fingerprint: hostname(),
        },
      });
      monitor.startSession(sessionId);
      return { ok: true, sessionId };
    }
    return { ok: false };
  });

  ipcMain.handle('session:list-windows', () => bindSvc.listWindows());

  ipcMain.handle('session:lock-hwnd', (_evt, hwndHex: string, label?: string, groupId?: string) => {
    // eslint-disable-next-line no-console
    console.log('[lock-hwnd] hex=%s', hwndHex);
    const hwnd = BigInt('0x' + hwndHex);
    const canonicalHwnd = getNestApp().get(WindowFinderService).canonicalizeHwnd(hwnd);
    // eslint-disable-next-line no-console
    console.log('[lock-hwnd] bigint=%s canonical=%s', hwnd, canonicalHwnd);
    try {
      const sessionId = bindSvc.lockWindow(canonicalHwnd, label, groupId);
      const session = bindSvc.sessions.get(sessionId);
      wss.send({
        type: 'session.bound',
        payload: {
          session_id: sessionId,
          platform: session?.groupId ?? groupId ?? 'unknown',
          platform_account_raw_id: session ? `${session.groupId}:${session.hwnd.toString(16)}` : (groupId ?? 'unknown'),
          platform_account_nickname: session?.label ?? 'unknown',
          bound_hwnd: canonicalHwnd.toString(16).padStart(16, '0'),
          device_fingerprint: hostname(),
        },
      });
      monitor.startSession(sessionId);
      return { ok: true, sessionId };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[lock-hwnd] error:', err);
      throw err;
    }
  });

  ipcMain.handle('session:set-active', (_evt, sessionId: string) => {
    bindSvc.setActiveSession(sessionId);
    return { ok: true };
  });

  ipcMain.handle('session:destroy', async (_evt, sessionId: string) => {
    monitor.stopSession(sessionId);
    await bindSvc.destroySession(sessionId);
    wss.send({ type: 'session.detached', payload: { session_id: sessionId } });
    return { ok: true };
  });

  ipcMain.handle('shell:get-drop-zone', () => bindSvc.getDropZoneBounds());

  // Anchor Studio
  const studioSvc = getNestApp().get(AnchorStudioService);
  studioSvc.registerIpc();
  const recorderSvc = getNestApp().get(RecorderWorkerService);
  recorderSvc.registerIpc();

  // Pack runner
  const packRunner = getNestApp().get(PackRunnerService);
  packRunner.registerIpc();

  // Pack resolver
  const resolverSvc = getNestApp().get(PackResolverService);
  ipcMain.handle('pack:list', (_evt, groupId: string) => resolverSvc.listAll(groupId));

  // Settings
  const httpSvc = getNestApp().get(BackendHttpService);
  ipcMain.handle('settings:get', () => loadSettings(userDataDir));
  ipcMain.handle('settings:save', (_evt, s: AppSettings) => {
    saveSettings(userDataDir, s);
    if (s.backendHttpUrl && s.backendAccessToken) {
      httpSvc.configure(s.backendHttpUrl, s.backendAccessToken);
    }
    return { ok: true };
  });

  // Contacts
  ipcMain.handle('contacts:list', (_evt, search?: string) => contactBook.list(search));
  ipcMain.handle('contacts:upsert', (_evt, contact) => contactBook.upsert(contact as Parameters<ContactBookService['upsert']>[0]));
  ipcMain.handle('contacts:delete', (_evt, id: string) => { contactBook.remove(id); return { ok: true }; });

  // Backend REST API proxies
  ipcMain.handle('backend:workbench-stats', async () => {
    if (!httpSvc.isConfigured) return null;
    try {
      return await httpSvc.get('/workbench/stats');
    } catch {
      return null;
    }
  });
  ipcMain.handle('backend:customers-list', async (_evt, search?: string) => {
    if (!httpSvc.isConfigured) return [];
    try {
      const res = await httpSvc.get('/customers?page_size=100') as { items: unknown[]; total: number };
      if (!res?.items) return [];
      if (search) {
        const q = search.toLowerCase();
        return res.items.filter((c: { name?: string; wechat_name?: string }) =>
          c.name?.toLowerCase().includes(q) || c.wechat_name?.toLowerCase().includes(q),
        );
      }
      return res.items;
    } catch {
      return [];
    }
  });

  // AI suggestion refresh — currently no backend support, log warning
  ipcMain.handle('ai:refresh-suggestion', (_evt, sessionId: string) => {
    console.warn(`[ai:refresh-suggestion] No backend support yet for session=${sessionId}`);
    return { ok: false, error: 'backend does not support suggestion refresh yet' };
  });

}

function watchSessions(shellWin: BrowserWindow): void {
  const bindSvc = getNestApp().get(WindowBindService);

  bindSvc.onSessionLost((sessionId) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('session:lost', sessionId);
  });

  let lastJson = '';
  function pushSessions(): void {
    if (shellWin.isDestroyed()) return;
    const sessions = formatSessions(bindSvc);
    const json = JSON.stringify(sessions);
    if (json === lastJson) return;
    lastJson = json;
    shellWin.webContents.send('sessions:update', sessions);
  }

  const poll = setInterval(pushSessions, 500);
  shellWin.on('closed', () => clearInterval(poll));

  // Minimize: hide the locked window before the shell animates away so they
  // minimize together. Restore: show shell first, then bring the locked window
  // back 80ms later so shell is always visually ahead.
  shellWin.on('minimize', () => { bindSvc.hideActiveForOverlay(); });
  shellWin.on('restore', () => {
    setTimeout(() => { bindSvc.restoreAfterOverlay(); }, 80);
  });
}

function watchAiSuggestions(shellWin: BrowserWindow): void {
  const aiSvc = getNestApp().get(AiSuggestionService);
  ipcMain.handle('ai:get-suggestion', (_evt, sessionId: string) => aiSvc.getSuggestion(sessionId));
  ipcMain.handle('ai:clear-suggestion', (_evt, sessionId: string) => aiSvc.clearSuggestion(sessionId));

  const unsub = aiSvc.onSuggestion((suggestion) => {
    if (shellWin.isDestroyed()) return;
    shellWin.webContents.send('ai:suggestion', {
      sessionId: suggestion.session_id,
      customerName: '未知客户',
      messagePreview: suggestion.context ?? '',
      suggestions: [suggestion.content],
      confidence: Math.round((suggestion.confidence ?? 0) * 100),
      receivedAt: Date.parse(suggestion.created_at),
    });
  });
  shellWin.on('closed', unsub);
}

function watchPythonBootstrap(shellWin: BrowserWindow): void {
  const pythonBootstrap = getNestApp().get(PythonBootstrapService);

  const onStatus = (status: unknown): void => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('python:status', status);
  };
  pythonBootstrap.on('status', onStatus);
  shellWin.on('closed', () => pythonBootstrap.off('status', onStatus));
}

function watchRecorder(shellWin: BrowserWindow, overlay: RecorderOverlayController): void {
  const recorder = getNestApp().get(RecorderWorkerService);
  const unsubStatus = recorder.onStatus((status) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('as:recorder-status', status);
    try {
      overlay.updateStatus(status);
    } catch (error) {
      console.error('[recorder-overlay] update failed:', error);
    }
  });
  const unsubStep = recorder.onStep((step) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('as:recorder-step', step);
  });
  shellWin.on('closed', () => {
    unsubStatus();
    unsubStep();
  });
}

function startBridge(shellWin: BrowserWindow, settings: AppSettings): void {
  const url = process.env['BACKEND_WS_URL'] ?? settings.backendWsUrl;
  if (!url) return;

  const token = process.env['BACKEND_TOKEN'] ?? settings.backendToken;
  const wss = getNestApp().get(WssClientService);
  const packRunner = getNestApp().get(PackRunnerService);
  const receiver = getNestApp().get(IntentReceiverService);
  const reporter = getNestApp().get(ResultReporterService);
  const resolver = getNestApp().get(PackResolverService);
  const bindSvc = getNestApp().get(WindowBindService);

  wss.connect(url, token);

  wss.onConnect(() => {
    const groups = resolver.listGroups();
    const packsAvailable = groups.flatMap((g) => resolver.listAll(g).map((p) => `${g}/${p.id}`));
    const activeSessions = bindSvc.sessions.getAll().map((s) => s.groupId);
    const toolkitHealth: Record<string, boolean> = Object.fromEntries(groups.map((g) => [g, activeSessions.includes(g)]));
    wss.send({
      type: 'handshake',
      payload: {
        device_id: hostname(),
        packs_available: packsAvailable,
        toolkit_health: toolkitHealth,
        version: APP_VERSION,
      },
    });
  });

  async function runIntent(intentId: string, sessionId: string, group: string, pkg: string, raw: Record<string, unknown>): Promise<void> {
    try {
      const payload: Record<string, string> = Object.fromEntries(
        Object.entries(raw).map(([k, v]) => [k, String(v)]),
      );
      await packRunner.run(sessionId, group, pkg, payload);
      reporter.reportSuccess(intentId, sessionId, pkg);
    } catch (err) {
      reporter.reportFailure(intentId, sessionId, pkg, String(err));
    }
  }

  type Pending = { intentId: string; sessionId: string; group: string; pkg: string; raw: Record<string, unknown>; timeout: ReturnType<typeof setTimeout> };
  const pendingConfirm = new Map<string, Pending>();
  const CONFIRM_TTL_MS = 5 * 60 * 1000;

  function removePending(intentId: string): Pending | undefined {
    const p = pendingConfirm.get(intentId);
    if (!p) return undefined;
    clearTimeout(p.timeout);
    pendingConfirm.delete(intentId);
    return p;
  }

  ipcMain.handle('intent:user_response', async (_evt, intentId: string, accepted: boolean) => {
    try {
      const p = removePending(intentId);
      if (!p) return;
      if (accepted) { await runIntent(p.intentId, p.sessionId, p.group, p.pkg, p.raw); }
      else { reporter.reportFailure(p.intentId, p.sessionId, p.pkg, 'user_rejected', 'user_rejected'); }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[intent:user_response] unhandled error:', err);
    }
  });

  receiver.onIntent(async (intent) => {
    try {
      if (intent.ai_mode === 'manual_confirm') {
        const timeout = setTimeout(() => {
          if (pendingConfirm.delete(intent.intent_id)) {
            reporter.reportFailure(intent.intent_id, intent.session_id, intent.package, 'timed_out', 'confirmation_timeout');
          }
        }, CONFIRM_TTL_MS);
        pendingConfirm.set(intent.intent_id, { intentId: intent.intent_id, sessionId: intent.session_id, group: intent.group, pkg: intent.package, raw: intent.payload, timeout });
        if (!shellWin.isDestroyed()) shellWin.webContents.send('intent:confirm_needed', intent);
        return;
      }
      await runIntent(intent.intent_id, intent.session_id, intent.group, intent.package, intent.payload);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[receiver.onIntent] unhandled error:', err);
      reporter.reportFailure(intent.intent_id, intent.session_id, intent.package, String(err), 'unexpected_error');
    }
  });

  shellWin.on('closed', () => {
    for (const p of pendingConfirm.values()) clearTimeout(p.timeout);
    pendingConfirm.clear();
    ipcMain.removeHandler('intent:user_response');
  });
}

function watchBridgeStatus(shellWin: BrowserWindow, settings: AppSettings): void {
  const url = process.env['BACKEND_WS_URL'] ?? settings.backendWsUrl;
  if (!url) return;
  const wss = getNestApp().get(WssClientService);
  const send = (ok: boolean) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('backend:status', { ok });
  };
  const unsubConnect    = wss.onConnect(() => send(true));
  const unsubDisconnect = wss.onDisconnect(() => send(false));
  shellWin.on('closed', () => { unsubConnect(); unsubDisconnect(); });
}

async function main(): Promise<void> {
  await app.whenReady();

  await bootstrap();

  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const contactBook = new ContactBookService(userDataDir);

  // Register before window loads so renderer can query immediately on first paint
  const earlyBootstrap = getNestApp().get(PythonBootstrapService);
  ipcMain.handle('python:get-status', () => earlyBootstrap.status);

  const shellWin = createShellWindow();
  const recorderOverlay = new RecorderOverlayController(shellWin);

  const bindSvc = getNestApp().get(WindowBindService);
  bindSvc.setControlWindow(shellWin);

  if (settings.backendHttpUrl && settings.backendAccessToken) {
    getNestApp().get(BackendHttpService).configure(settings.backendHttpUrl, settings.backendAccessToken);
  }

  registerIpcHandlers(shellWin, userDataDir, contactBook, recorderOverlay);
  recorderOverlay.registerIpc();
  watchSessions(shellWin);
  const dragWss = getNestApp().get(WssClientService);
  const dragMonitor = getNestApp().get(MessageMonitorService);
  bindSvc.startDragLock(shellWin.getNativeWindowHandle(), (sessionId) => {
    const session = bindSvc.sessions.get(sessionId);
    dragWss.send({
      type: 'session.bound',
      payload: {
        session_id: sessionId,
        platform: session?.groupId ?? 'unknown',
        platform_account_raw_id: session ? `${session.groupId}:${session.hwnd.toString(16)}` : 'unknown',
        platform_account_nickname: session?.label ?? 'unknown',
        bound_hwnd: session?.hwnd?.toString(16).padStart(16, '0') ?? null,
        device_fingerprint: hostname(),
      },
    });
    dragMonitor.startSession(sessionId);
    if (!shellWin.isDestroyed()) shellWin.webContents.send('sessions:update', formatSessions(bindSvc));
  });
  startBridge(shellWin, settings);
  watchBridgeStatus(shellWin, settings);
  watchPythonBootstrap(shellWin);
  watchRecorder(shellWin, recorderOverlay);
  watchAiSuggestions(shellWin);
  await loadShellWindow(shellWin);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const win = createShellWindow();
      void loadShellWindow(win);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      void quitApplication();
    }
  });
}

main().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[main] fatal:', err);
  void quitApplication();
});
