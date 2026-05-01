import { test as base, expect } from '@playwright/test';

/**
 * Shared test fixture for desktop renderer E2E tests.
 *
 * Since we test the renderer in a plain browser (not inside Electron),
 * window.electronAPI is not available.  We inject a comprehensive mock
 * before each page load so components that call invoke / on / send
 * still render correctly.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const listeners = new Map<string, Array<(...args: any[]) => void>>();
      const emit = (channel: string, ...args: any[]) => {
        for (const callback of listeners.get(channel) ?? []) callback(...args);
      };
      const studioState = {
        groups: [
          { id: 'wechat', displayName: '微信', type: 'native_app' },
        ],
        packs: [
          {
            id: 'mock-pack',
            name: 'Mock Pack',
            triggerState: 'chat',
            startFingerprint: { stateId: 'chat', ocrKeywords: ['发送', '消息'] },
            expectedEndState: 'done',
            steps: [
              {
                id: 'loop_1',
                type: 'loop',
                label: '主循环',
                times: 2,
                steps: [
                  {
                    id: 'nested_1',
                    type: 'setVar',
                    label: '内部变量',
                    variable: 'reply_text',
                    value: 'hello',
                  },
                ],
              },
              {
                id: 'wait_1',
                type: 'wait',
                label: '等待发送',
                timeoutMs: 5000,
                pollMs: 300,
                condition: { expect: 'contains', value: '发送' },
              },
            ],
          },
        ],
        atoms: [
          {
            id: 'comment-reply',
            name: '评论回复',
            description: 'mock atom',
            scenarios: [
              {
                id: 'wechat-chat',
                name: '微信聊天窗',
                fingerprint: { stateId: 'chat', ocrKeywords: ['发送', '消息'] },
                expectedEndState: 'done',
                steps: [
                  {
                    id: 'return_1',
                    type: 'return',
                    label: '场景返回',
                    value: 'ok',
                  },
                ],
              },
            ],
          },
        ],
        sessions: [
          {
            sessionId: 'session-1',
            hwnd: null,
            label: '微信主窗',
            groupId: 'wechat',
            state: 'active',
            packStatus: 'idle',
            hasAiSuggestion: false,
            currentPackage: null,
            lockedAt: Date.now(),
            lastActiveAt: Date.now(),
            pendingTasks: 0,
          },
        ],
        recorderStatus: {
          state: 'idle',
          sessionId: null,
          groupId: null,
          label: null,
          stepCount: 0,
          bounds: null,
        },
      };

      const upsertById = (list: Array<{ id: string }>, nextItem: { id: string }) => {
        const index = list.findIndex((item) => item.id === nextItem.id);
        if (index >= 0) list[index] = nextItem;
        else list.push(nextItem);
      };

      (window as any).electronAPI = {
        invoke: (channel: string, ...args: any[]) => {
          switch (channel) {
            case 'sessions:get-all':
              return Promise.resolve(studioState.sessions);
            case 'settings:get':
              return Promise.resolve({
                backendWsUrl: '',
                backendToken: '',
                backendHttpUrl: '',
                backendAccessToken: '',
              });
            case 'python:get-status':
              return Promise.resolve({ status: 'not_installed', phase: 'ready' });
            case 'contacts:list':
              return Promise.resolve([]);
            case 'backend:customers-list':
              return Promise.resolve([]);
            case 'backend:workbench-stats':
              return Promise.resolve(null);
            case 'shell:get-drop-zone':
              return Promise.resolve({ x: 0, y: 0, width: 1280, height: 800 });
            case 'session:list-windows':
              return Promise.resolve([]);
            case 'session:set-active': {
              const sessionId = args[0];
              studioState.sessions = studioState.sessions.map((session) => ({
                ...session,
                state: session.sessionId === sessionId ? 'active' : 'parked',
              }));
              emit('sessions:update', studioState.sessions);
              return Promise.resolve({ ok: true });
            }
            case 'session:destroy': {
              const sessionId = args[0];
              studioState.sessions = studioState.sessions.filter((session) => session.sessionId !== sessionId);
              emit('sessions:update', studioState.sessions);
              return Promise.resolve({ ok: true });
            }
            case 'session:freeze':
            case 'session:unfreeze':
            case 'session:lock-hwnd':
            case 'window:minimize':
            case 'window:close':
            case 'as:open':
            case 'settings:save':
            case 'ai:clear-suggestion':
            case 'ai:refresh-suggestion':
            case 'intent:user_response':
            case 'session:hide-for-overlay':
            case 'session:restore-after-overlay':
            case 'as:set-active-group':
            case 'as:export-group-docs':
            case 'as:push-review':
              return Promise.resolve({ ok: true });
            case 'pack:run':
            case 'as:run-pack': {
              const [sessionId, packId] = channel === 'as:run-pack'
                ? [args[0], args[1]]
                : [args[0], args[2]];
              studioState.sessions = studioState.sessions.map((session) => session.sessionId === sessionId
                ? { ...session, packStatus: 'running', currentPackage: packId }
                : session);
              emit('sessions:update', studioState.sessions);
              return Promise.resolve({ ok: true });
            }
            case 'as:list-groups':
              return Promise.resolve(studioState.groups);
            case 'as:create-group': {
              const group = args[0];
              studioState.groups.push(group);
              return Promise.resolve({ ok: true });
            }
            case 'as:load-packs':
              return Promise.resolve(studioState.packs);
            case 'as:save-pack': {
              upsertById(studioState.packs, args[0]);
              return Promise.resolve({ ok: true });
            }
            case 'as:delete-pack': {
              const packId = args[0];
              studioState.packs = studioState.packs.filter((pack) => pack.id !== packId);
              return Promise.resolve({ ok: true });
            }
            case 'as:load-atoms':
              return Promise.resolve(studioState.atoms);
            case 'as:save-atom': {
              upsertById(studioState.atoms, args[0]);
              return Promise.resolve({ ok: true });
            }
            case 'as:delete-atom': {
              const atomId = args[0];
              studioState.atoms = studioState.atoms.filter((atom) => atom.id !== atomId);
              return Promise.resolve({ ok: true });
            }
            case 'as:match-atom': {
              return Promise.resolve([
                { scenarioId: 'wechat-chat', scenarioName: '微信聊天窗', score: 5, selected: true },
              ]);
            }
            case 'as:run-atom': {
              const [sessionId, atomId] = args;
              studioState.sessions = studioState.sessions.map((session) => session.sessionId === sessionId
                ? { ...session, packStatus: 'running', currentPackage: atomId as string }
                : session);
              emit('sessions:update', studioState.sessions);
              return Promise.resolve({ scenarioId: 'wechat-chat', scenarioName: '微信聊天窗', score: 5, selected: true });
            }
            case 'as:recorder-status':
              return Promise.resolve(studioState.recorderStatus);
            case 'as:recorder-start': {
              const sessionId = args[0] ?? null;
              studioState.recorderStatus = {
                state: 'recording',
                sessionId,
                groupId: 'wechat',
                label: '微信主窗',
                stepCount: 0,
                bounds: null,
              };
              emit('as:recorder-status', studioState.recorderStatus);
              return Promise.resolve(studioState.recorderStatus);
            }
            case 'as:recorder-stop': {
              studioState.recorderStatus = {
                state: 'idle',
                sessionId: null,
                groupId: null,
                label: null,
                stepCount: 0,
                bounds: null,
              };
              emit('as:recorder-status', studioState.recorderStatus);
              return Promise.resolve(studioState.recorderStatus);
            }
            case 'as:take-screenshot':
              return Promise.resolve('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8McAAAAASUVORK5CYII=');
            case 'as:capture-fingerprint':
              return Promise.resolve({ stateId: 'chat', ocrKeywords: ['发送', '消息'] });
            case 'as:auto-detect':
              return Promise.resolve([]);
            default:
              return Promise.resolve({ ok: true });
          }
        },
        on: (channel: string, callback: (...args: any[]) => void) => {
          const callbacks = listeners.get(channel) ?? [];
          listeners.set(channel, [...callbacks, callback]);
          return () => {
            const next = (listeners.get(channel) ?? []).filter((item) => item !== callback);
            listeners.set(channel, next);
          };
        },
        send: (_channel: string, ..._args: any[]) => {},
      };
    });
    await page.goto('http://127.0.0.1:4175/');
    await use(page);
  },
});

export { expect };
