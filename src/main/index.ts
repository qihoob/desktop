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
import { DrawFrameController } from './draw-frame.controller';
import { VisualEngineService } from '../toolkit/visual-engine/visual-engine.service';
import { LockService } from './window-bind/lock.service';
import { PackRunnerService } from './pack-runtime/pack-runner.service';
import { CheckpointService } from './pack-runtime/checkpoint.service';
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
import { CopyWechatContactsService } from './code-packs/copy-wechat-contacts.service';
import { CopyWechatChatHistoryService } from './code-packs/copy-wechat-chat-history.service';


interface AppSettings {
  backendWsUrl: string;
  backendToken: string;
  backendHttpUrl: string;
  backendAccessToken: string;
}

const isDev = process.env.NODE_ENV === 'development';

// Dev defaults pre-fill localhost so developers can start without manual config.
// Production defaults are intentionally empty — users must configure via Settings.
const DEV_DEFAULTS: AppSettings = {
  backendWsUrl: 'ws://localhost:8000/ws/desktop',
  backendToken: '',
  backendHttpUrl: 'http://localhost:8000',
  backendAccessToken: '',
};

const PROD_DEFAULTS: AppSettings = {
  backendWsUrl: '',
  backendToken: '',
  backendHttpUrl: '',
  backendAccessToken: '',
};

function loadSettings(userDataDir: string): AppSettings {
  return readJsonFile(join(userDataDir, 'settings.json'), isDev ? DEV_DEFAULTS : PROD_DEFAULTS);
}

function saveSettings(userDataDir: string, s: AppSettings): void {
  writeJsonFile(join(userDataDir, 'settings.json'), s);
}

// Dev-only auto-login: requires SIYU_DEV_AUTO_LOGIN=1 and explicit credentials in env.
// Never runs in production builds.
async function performDevAutoLogin(settings: AppSettings, userDataDir: string): Promise<void> {
  const devEmail = process.env['SIYU_DEV_EMAIL'] ?? '';
  const devPassword = process.env['SIYU_DEV_PASSWORD'] ?? '';
  if (!devEmail || !devPassword) {
    // eslint-disable-next-line no-console
    console.warn('[main] auto-login skipped: SIYU_DEV_EMAIL/SIYU_DEV_PASSWORD not set');
    return;
  }
  try {
    const baseUrl = settings.backendHttpUrl;
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: devEmail, password: devPassword }),
      signal: AbortSignal.timeout(5000),
    });
    if (!loginRes.ok) {
      // eslint-disable-next-line no-console
      console.warn('[main] auto-login failed:', loginRes.status);
      return;
    }
    const { access_token } = await loginRes.json() as { access_token: string };
    const handshakeRes = await fetch(`${baseUrl}/api/v1/desktop/handshake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access_token}` },
      body: JSON.stringify({ device_fingerprint: hostname(), version: APP_VERSION }),
      signal: AbortSignal.timeout(5000),
    });
    if (!handshakeRes.ok) {
      // eslint-disable-next-line no-console
      console.warn('[main] auto-login handshake failed:', handshakeRes.status);
      return;
    }
    const { desktop_token, wss_url } = await handshakeRes.json() as { desktop_token: string; wss_url: string };
    const proto = baseUrl.startsWith('https') ? 'wss' : 'ws';
    const wsBase = baseUrl.replace(/^https?/, proto);
    const wsUrl = wss_url.startsWith('ws') ? wss_url : `${wsBase}${wss_url}`;
    const updated: AppSettings = { ...settings, backendAccessToken: access_token, backendToken: desktop_token, backendWsUrl: wsUrl };
    saveSettings(userDataDir, updated);
    Object.assign(settings, updated); // mutates caller's object so subsequent configure() calls see new tokens
    // eslint-disable-next-line no-console
    console.log('[main] dev auto-login succeeded');
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[main] auto-login error (backend may not be running):', e);
  }
}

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
    // eslint-disable-next-line no-console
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
      sandbox: true,
    },
  });

  // @PROTECTED — DO NOT MODIFY without the user's explicit permission.
  // Window size: fills primary display work area (excludes taskbar). Confirmed by user on 2026-05-03.
  // Do NOT change setBounds target, add fullscreen logic, or alter this sizing in any way.
  const fitToWorkArea = (): void => {
    win.setBounds(screen.getPrimaryDisplay().workArea);
  };

  fitToWorkArea();
  win.on('unmaximize', () => { if (!win.isMinimized()) fitToWorkArea(); });
  // @END PROTECTED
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

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function formatSessions(svc: WindowBindService) {
  return svc.sessions.getAll().map((s) => ({
    ...s,
    hwnd: s.hwnd?.toString(16).padStart(16, '0') ?? null,
  }));
}

function registerIpcHandlers(shellWin: BrowserWindow, userDataDir: string, contactBook: ContactBookService, overlay: RecorderOverlayController): void {
  // Window controls
  ipcMain.handle('window:minimize', () => { shellWin.minimize(); });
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
  studioSvc.setTraceOverlay({
    open: (branchName, steps) => { overlay.openExecution(branchName, steps); },
    send: (evt) => { overlay.sendExecutionEvent(evt); },
    close: () => { overlay.closeExecution(); },
  });
  const recorderSvc = getNestApp().get(RecorderWorkerService);
  recorderSvc.registerIpc();

  // Pack runner
  const packRunner = getNestApp().get(PackRunnerService);
  packRunner.registerIpc();
  packRunner.setTraceOverlay({
    open: (name, steps, sessionId) => { overlay.openExecution(name, steps, sessionId); },
    send: (evt) => { overlay.sendExecutionEvent(evt); },
    close: () => { overlay.closeExecution(); },
  });
  // Hide exec-trace overlay before visual-engine captures so the always-on-top
  // window doesn't contaminate template/OCR screenshots during pack execution.
  packRunner.setExecOverlayHooks(
    () => overlay.hideExecWindowOnly(),
    () => overlay.restoreExecWindowOnly(),
  );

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
      const res = await httpSvc.get('/customers?page_size=100') as { items?: unknown[] };
      if (!res.items) return [];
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
    // eslint-disable-next-line no-console
    console.warn(`[ai:refresh-suggestion] No backend support yet for session=${sessionId}`);
    return { ok: false, error: 'backend does not support suggestion refresh yet' };
  });

}

function watchSessions(shellWin: BrowserWindow, overlay: RecorderOverlayController): void {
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
  shellWin.on('closed', () => { clearInterval(poll); });

  // Shell + locked WeChat are fully bound: minimize/restore together.
  shellWin.on('minimize', () => { bindSvc.hideLockedForShellMinimize(); });
  shellWin.on('restore', () => {
    if (bindSvc.overlayActive) return;
    bindSvc.showLockedForShellRestore();
    setTimeout(() => { bindSvc.restoreAfterOverlay(); }, 80);
  });

  // WeChat is an owned window (GWLP_HWNDPARENT → shell), so Windows normally
  // keeps it above the shell. We toggle the owner relationship to switch which
  // window is on top, without hiding or making either window top-most.
  // Recording is excluded entirely: the overlay drives all window operations
  // and the locked WeChat window must stay untouched (PRD §3 原则1).
  shellWin.on('focus', () => {
    if (overlay.isRecording) return;
    if (bindSvc.overlayActive) bindSvc.hideActiveForOverlay();
  });
  shellWin.on('blur', () => {
    // No-op during recording. Outside recording, owner state is managed by
    // the explicit hide/restore IPC calls — no implicit blur-driven changes.
  });
}

function watchAiSuggestions(shellWin: BrowserWindow): void {
  const aiSvc = getNestApp().get(AiSuggestionService);
  const bindSvc = getNestApp().get(WindowBindService);
  ipcMain.handle('ai:get-suggestion', (_evt, sessionId: string) => aiSvc.getSuggestion(sessionId));
  ipcMain.handle('ai:clear-suggestion', (_evt, sessionId: string) => { aiSvc.clearSuggestion(sessionId); });

  const unsub = aiSvc.onSuggestion((suggestion) => {
    if (shellWin.isDestroyed()) return;
    const session = bindSvc.sessions.get(suggestion.session_id);
    shellWin.webContents.send('ai:suggestion', {
      sessionId: suggestion.session_id,
      customerName: session?.label ?? suggestion.session_id,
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
    // Forward status to the shell renderer; App.tsx tracks it to re-evaluate
    // WeChat visibility (hides WeChat again after recording stops if any
    // modal is still open).
    if (!shellWin.isDestroyed()) shellWin.webContents.send('as:recorder-status', status);
    try {
      overlay.updateStatus(status);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[recorder-overlay] update failed:', error);
    }
  });
  const unsubStep = recorder.onStep((step) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('as:recorder-step', step);
  });
  const unsubBranch = recorder.onBranchComplete((data) => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('as:branch-steps-ready', data);
  });
  shellWin.on('closed', () => {
    unsubStatus();
    unsubStep();
    unsubBranch();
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

  ipcMain.removeHandler('intent:user_response');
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
  const send = (ok: boolean): void => {
    if (!shellWin.isDestroyed()) shellWin.webContents.send('backend:status', { ok });
  };
  const unsubConnect    = wss.onConnect(() => { send(true); });
  const unsubDisconnect = wss.onDisconnect(() => { send(false); });
  shellWin.on('closed', () => { unsubConnect(); unsubDisconnect(); });
}

async function main(): Promise<void> {
  // ── Diagnostic file logger ────────────────────────────────────────────────
  // Captures every console.log/warn/error to lock-debug.log so the lock-flow
  // sequence is recoverable after-the-fact without needing the live terminal.
  // Truncates on each app start so the file always reflects the current run.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    const path = join(process.cwd(), 'lock-debug.log');
    fs.writeFileSync(path, `=== run start ${new Date().toISOString()} ===\n`);
    const append = (level: string, args: unknown[]): void => {
      try {
        const line = `[${new Date().toISOString()}] [${level}] ` +
          args.map((a) => typeof a === 'string' ? a : JSON.stringify(a, (_, v) => typeof v === 'bigint' ? v.toString() + 'n' : v)).join(' ') + '\n';
        fs.appendFileSync(path, line);
      } catch { /* ignore log failures */ }
    };
    const origLog = console.log.bind(console);
    const origWarn = console.warn.bind(console);
    const origError = console.error.bind(console);
    console.log = (...args: unknown[]): void => { append('LOG', args); origLog(...args); };
    console.warn = (...args: unknown[]): void => { append('WARN', args); origWarn(...args); };
    console.error = (...args: unknown[]): void => { append('ERROR', args); origError(...args); };
  } catch { /* ignore — fall back to plain console */ }

  await app.whenReady();

  await bootstrap();

  const userDataDir = app.getPath('userData');
  const settings = loadSettings(userDataDir);
  const contactBook = new ContactBookService(userDataDir);

  const checkpointSvc = getNestApp().get(CheckpointService);
  checkpointSvc.setUserDataDir(userDataDir);
  getNestApp().get(PackRunnerService).setUserDataDir(userDataDir);

  // Register before window loads so renderer can query immediately on first paint
  const earlyBootstrap = getNestApp().get(PythonBootstrapService);
  ipcMain.handle('python:get-status', () => earlyBootstrap.status);

  const shellWin = createShellWindow();
  getNestApp().get(PackRunnerService).setShellWin(shellWin);
  getNestApp().get(CopyWechatContactsService).setShellWin(shellWin);
  getNestApp().get(CopyWechatChatHistoryService).setShellWin(shellWin);
  const recorderOverlay = new RecorderOverlayController(shellWin);
  const bindSvc = getNestApp().get(WindowBindService);
  const drawFrameCtrl = new DrawFrameController(
    shellWin,
    getNestApp().get(LockService),
    getNestApp().get(VisualEngineService),
    bindSvc,
  );
  bindSvc.setControlWindow(shellWin);
  const recorderSvc = getNestApp().get(RecorderWorkerService);

  if (isDev && settings.backendHttpUrl && !settings.backendAccessToken &&
      process.env['SIYU_DEV_AUTO_LOGIN'] === '1') {
    await performDevAutoLogin(settings, userDataDir);
  }

  if (settings.backendHttpUrl && settings.backendAccessToken) {
    getNestApp().get(BackendHttpService).configure(settings.backendHttpUrl, settings.backendAccessToken);
  }

  recorderOverlay.setDrawFrameFn((id) => drawFrameCtrl.startDrawFrameForRecorder(id));
  recorderOverlay.setUserDataDir(userDataDir);
  recorderOverlay.setRecorderCallbacks(
    (step) => recorderSvc.injectStep(step),
    () => recorderSvc.currentStepCount,
    () => recorderSvc.getAllSteps(),
    () => recorderSvc.undoLastStep(),
    (stepId) => recorderSvc.deleteStep(stepId),
  );
  recorderOverlay.setBranchCallbacks(
    (cond) => recorderSvc.beginIfBranch(cond),
  );
  recorderOverlay.setOverlayCallbacks(
    () => { recorderSvc.pauseRecording(); recorderSvc.setOverlayHidden(true); },
    () => { recorderSvc.resumeRecording(); recorderSvc.setOverlayHidden(false); },
  );
  recorderSvc.setAugmentOverlayHooks(
    () => recorderOverlay.hideWindowOnly(),
    () => recorderOverlay.restoreWindowOnly(),
  );
  recorderOverlay.setOnCaptureScreenshot((_sessionId, signal) => {
    const seq = recorderSvc.currentStepCount + 1;
    const step: Parameters<typeof recorderSvc.injectStep>[0] = {
      id: `capture_${Date.now()}`,
      seq,
      type: 'captureScreenshot',
      ts: Date.now(),
      variable: `截图_${seq}`,
      imageTemplate: signal.imageTemplateB64,
      x: signal.windowRect?.x,
      y: signal.windowRect?.y,
      regionW: signal.windowRect?.w,
      regionH: signal.windowRect?.h,
    };
    recorderSvc.injectStep(step);
  });
  ipcMain.handle('checkpoint:has-progress', (_, runId: string) => ({ ok: true, hasProgress: checkpointSvc.hasAnyProgress(runId) }));
  ipcMain.handle('checkpoint:count', (_, runId: string) => ({ ok: true, count: checkpointSvc.doneCount(runId) }));
  ipcMain.handle('checkpoint:clear', (_, runId: string) => { checkpointSvc.clearRun(runId); return { ok: true }; });

  getNestApp().get(CopyWechatContactsService).registerIpc();
  getNestApp().get(CopyWechatChatHistoryService).registerIpc();
  registerIpcHandlers(shellWin, userDataDir, contactBook, recorderOverlay);
  recorderOverlay.registerIpc();
  drawFrameCtrl.registerIpc();
  watchSessions(shellWin, recorderOverlay);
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
