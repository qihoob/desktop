<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Electron Preload Script

Security-hardened IPC bridge between renderer and main process. Exposes sanitized electronAPI via contextBridge with strict whitelist validation.

## Key File

| File | Purpose |
|------|---------|
| `index.ts` | **Preload Script Entry** — Uses contextBridge to expose electronAPI. Defines ALLOWED_INVOKE_CHANNELS and ALLOWED_ON_CHANNELS whitelists. Validates all IPC calls before forwarding to ipcMain. Exports ElectronAPI type used throughout renderer. |

## Architecture

### Channel Whitelists

**ALLOWED_INVOKE_CHANNELS** — Bidirectional request/response (ipcRenderer.invoke)
- Window controls: `window:minimize`, `window:close`
- Session management: `session:lock-wechat`, `session:destroy`, `sessions:get-all`
- Pack runtime: `pack:run`, `pack:stop`, `pack:pause`, `pack:resume`
- Settings: `settings:get`, `settings:save`
- Contacts: `contacts:list`, `contacts:upsert`, `contacts:delete`
- AI: `ai:refresh-suggestion`, `ai:get-suggestion`
- Anchor Studio: `as:take-screenshot`, `as:save-pack`, `as:run-pack`, etc. (~45 channels)

**ALLOWED_ON_CHANNELS** — One-way events (ipcRenderer.on)
- Status updates: `pack:status`, `pack:done`, `pack:error`
- Session events: `session:lost`, `session:state-changed`
- Recorder events: `recorder:status`, `recorder:trace`

### Context Bridge Flow

```
Renderer                 Preload (index.ts)              Main Process
  |                          |                               |
  | electronAPI.invoke()  →  validate channel whitelist   → ipcMain.handle()
  |                          → forward ipcRenderer.invoke() → 
  |                                                           → response
  |  ← Promise resolves  ← receive response  ←
  |
  | electronAPI.on()      →  validate channel whitelist   → ipcMain.on()
  |                          → attach ipcRenderer.on()    →
  |                                                        → emit events
  |  ← event handler fires ← receive event ←
```

## Type Safety

### ElectronAPI Type

Exported from `index.ts` and used in `renderer/shared/bridge-types.ts`:

```typescript
interface ElectronAPI {
  invoke<T>(channel: string, ...args: any[]): Promise<T>;
  on(channel: string, listener: (...args: any[]) => void): void;
  once(channel: string, listener: (...args: any[]) => void): void;
  removeListener(channel: string, listener: (...args: any[]) => void): void;
}

// Declared globally in renderer:
declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
```

## Integration Points

### Adding a New IPC Channel

1. **Main process**: Add handler in `main/bridge/` or appropriate service
   ```typescript
   ipcMain.handle('my:new-channel', async (event, ...args) => {
     // implementation
   });
   ```

2. **Preload script**: Add channel to whitelist in `index.ts`
   ```typescript
   const ALLOWED_INVOKE_CHANNELS = new Set([
     ...existing,
     'my:new-channel'  // ← ADD HERE
   ]);
   ```

3. **Renderer**: Call via electronAPI
   ```typescript
   const result = await window.electronAPI.invoke('my:new-channel', arg1, arg2);
   ```

## Security Considerations

- **No direct ipcRenderer exposure**: Renderer cannot access raw ipcRenderer; must use whitelist
- **Channel validation**: Each invoke/on call checks whitelist before forwarding
- **Serializable args**: Only JSON-serializable types pass through IPC
- **No nodeIntegration**: preload script isolated from renderer script context
- **contextBridge isolation**: Exposes only ElectronAPI surface; no access to Node.js modules

## Dependencies

- `electron` — contextBridge, ipcRenderer APIs
- Consumer: `src/main/` (ipcMain handlers)
- Consumer: `src/renderer/` (window.electronAPI usage)

## For AI Agents

### When Modifying Preload
- **Channel additions**: Always add to appropriate whitelist (invoke/on)
- **Type updates**: Keep ElectronAPI type in sync with actual exposed methods
- **Testing**: Verify whitelist matches all actual IPC calls from renderer and main
- **Security audit**: Never expose raw ipcRenderer; always validate before forwarding

<!-- MANUAL: -->
