import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_INVOKE_CHANNELS = new Set([
  // Window controls
  'window:minimize', 'window:close',
  // Session management
  'session:hide-for-overlay', 'session:restore-after-overlay',
  'sessions:get-all', 'session:lock-wechat', 'session:list-windows',
  'session:lock-hwnd', 'session:set-active', 'session:destroy',
  // UI
  'shell:get-drop-zone',
  // Pack runtime
  'pack:list', 'pack:run', 'pack:execute', 'pack:stop', 'pack:pause', 'pack:resume',
  'shell:open-path',
  // Settings
  'settings:get', 'settings:save',
  // Contacts
  'contacts:list', 'contacts:upsert', 'contacts:delete',
  // Backend REST proxies
  'backend:workbench-stats', 'backend:customers-list',
  // AI
  'ai:refresh-suggestion', 'ai:get-suggestion', 'ai:clear-suggestion',
  // Intent
  'intent:user_response',
  // Python bootstrap
  'python:get-status',
  // Anchor Studio
  'as:list-groups', 'as:create-group', 'as:set-active-group',
  'as:take-screenshot', 'as:auto-detect', 'as:capture-fingerprint',
  'as:load-group-docs', 'as:load-packs', 'as:save-pack', 'as:delete-pack',
  'as:load-atoms', 'as:save-atom', 'as:delete-atom',
  'as:match-atom', 'as:run-atom', 'as:run-branch-trace', 'as:exec-get-init',
  'as:run-pack', 'as:stop-pack',
  'as:export-group-docs', 'as:push-review', 'as:sync-all',
  'as:recorder-status', 'as:recorder-start', 'as:recorder-stop',
  'as:recorder-start-multi', 'as:recorder-next-branch', 'as:recorder-set-context',
  'as:recorder-pause', 'as:recorder-resume',
  'as:overlay-open-studio', 'as:open-studio', 'as:recorder-draw-frame', 'as:overlay-restore',
  'as:draw-frame', 'as:draw-frame-confirm', 'as:draw-frame-cancel', 'as:draw-frame-recorder',
  'as:validate-scenario', 'as:get-last-atom-failure',
  // Explicit recorder action buttons (P1 semi-auto recording)
  'as:recorder-action-click', 'as:recorder-action-input', 'as:recorder-action-find-text',
  'as:recorder-action-scroll', 'as:recorder-action-ocr-read', 'as:recorder-action-state-image',
  'as:recorder-action-key', 'as:recorder-action-wait', 'as:recorder-undo-step',
  'as:recorder-delete-step', 'as:recorder-get-steps',
  // Conditional branch recording
  'as:recorder-action-if-click', 'as:recorder-action-if-begin',
  'as:recorder-if-switch-else', 'as:recorder-if-end',
  // P3: checkpoint — long-task resume support
  'checkpoint:has-progress', 'checkpoint:count', 'checkpoint:clear',
]);

const ALLOWED_ON_CHANNELS = new Set([
  'sessions:update',
  'ai:suggestion',
  'session:lost',
  'python:status',
  'backend:status',
  'intent:confirm_needed',
  'as:recorder-status',
  'as:recorder-step',
  'as:branch-steps-ready',
  'as:branch-fingerprint',
  'as:branch-trace-event',
  'as:open-studio',
  'pack:dpi-mismatch',
]);

export type ElectronAPI = {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  on: (channel: string, callback: (...args: unknown[]) => void) => () => void;
  send: (channel: string, ...args: unknown[]) => void;
  platform: NodeJS.Platform;
};

contextBridge.exposeInMainWorld('electronAPI', {
  invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
    if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
      throw new Error(`IPC channel not allowed: ${channel}`);
    }
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (channel: string, callback: (...args: unknown[]) => void): () => void => {
    if (!ALLOWED_ON_CHANNELS.has(channel)) {
      throw new Error(`IPC channel not allowed: ${channel}`);
    }
    const listener = (_: Electron.IpcRendererEvent, ...args: unknown[]): void => { callback(...args); };
    ipcRenderer.on(channel, listener);
    return (): void => ipcRenderer.removeListener(channel, listener);
  },
  send: (channel: string, ...args: unknown[]): void => {
    if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
      throw new Error(`IPC channel not allowed: ${channel}`);
    }
    ipcRenderer.send(channel, ...args);
  },
  platform: process.platform,
} satisfies ElectronAPI);

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
