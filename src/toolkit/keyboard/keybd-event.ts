import koffi from 'koffi';

export const KEYEVENTF_KEYUP = 0x0002;

const user32 = ((): ReturnType<typeof koffi.load> | null => {
  try {
    if (process.platform !== 'win32') return null;
    return koffi.load('user32.dll');
  } catch {
    return null;
  }
})();

const kernel32 = ((): ReturnType<typeof koffi.load> | null => {
  try {
    if (process.platform !== 'win32') return null;
    return koffi.load('kernel32.dll');
  } catch {
    return null;
  }
})();

// Hardware-level keyboard injection — sends to the currently focused window.
// More reliable than PostMessageW for apps that use GetAsyncKeyState / raw input.
export const keybdEvent: ((vk: number, scan: number, flags: number, extra: number) => void) | null = user32
  ? (user32.func('void keybd_event(uint8_t bVk, uint8_t bScan, uint dwFlags, uintptr_t dwExtraInfo)') as (vk: number, scan: number, flags: number, extra: number) => void)
  : null;

// Focus-management primitives. The locked WeChat is a child of the Electron
// shell; physical mouse_event clicks do NOT make WeChat the foreground window,
// so subsequent hardware Ctrl+V goes to whatever Electron control owns focus.
// AttachThreadInput temporarily merges the input queues so SetFocus(hwnd) takes
// effect across processes without needing SetForegroundWindow (which would
// flash z-order changes and violate the "lock window stays still" invariant).
export const SetFocus: ((hwnd: bigint) => bigint) | null = user32
  ? (user32.func('void* SetFocus(void* hWnd)') as unknown as (hwnd: bigint) => bigint)
  : null;

export const AttachThreadInput: ((idAttach: number, idAttachTo: number, fAttach: boolean) => boolean) | null = user32
  ? (user32.func('bool AttachThreadInput(uint32 idAttach, uint32 idAttachTo, bool fAttach)') as (idAttach: number, idAttachTo: number, fAttach: boolean) => boolean)
  : null;

export const GetCurrentThreadId: (() => number) | null = kernel32
  ? (kernel32.func('uint32 GetCurrentThreadId()') as () => number)
  : null;
