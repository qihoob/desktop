// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Win32 API koffi FFI bindings: GetWindowRect, SetWindowPos, ShowWindow,
// IsIconic, IsWindowVisible, SetWindowLongW, DWM attributes, and related constants.
import koffi from 'koffi';

function loadUser32() {
  if (process.platform !== 'win32') return null;
  return koffi.load('user32.dll');
}

function loadKernel32() {
  if (process.platform !== 'win32') return null;
  return koffi.load('kernel32.dll');
}

function loadDwmapi() {
  if (process.platform !== 'win32') return null;
  return koffi.load('dwmapi.dll');
}

const user32 = loadUser32();
const kernel32 = loadKernel32();
const dwmapi = loadDwmapi();

// koffi.struct / koffi.proto are pure type descriptors — safe on all platforms
export const RECT = koffi.struct('RECT', {
  left:   'int32',
  top:    'int32',
  right:  'int32',
  bottom: 'int32',
});

export const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' });

export const WINDOWPLACEMENT = koffi.struct('WINDOWPLACEMENT', {
  length: 'uint32',
  flags: 'uint32',
  showCmd: 'uint32',
  ptMinPosition: POINT,
  ptMaxPosition: POINT,
  rcNormalPosition: RECT,
});

// EnumWindowsProc is a type descriptor, not a DLL binding — never null
export const EnumWindowsCb = koffi.proto('bool __stdcall EnumWindowsCb(void* hwnd, intptr_t lParam)');

// Mouse/keyboard virtual key
export const VK_LBUTTON = 0x01;

// GetWindow commands
export const GW_HWNDNEXT = 2;

// GetAncestor flags
export const GA_ROOT = 2;
export const GA_ROOTOWNER = 3;

// Window style constants
export const GWL_STYLE       = -16;
export const WS_THICKFRAME   = 0x00040000;
export const WS_MAXIMIZEBOX  = 0x00010000;
export const WS_CAPTION      = 0x00C00000;
export const SWP_NOSIZE      = 0x0001;
export const SWP_NOMOVE      = 0x0002;
export const SWP_NOZORDER    = 0x0004;
export const SWP_NOACTIVATE  = 0x0010;
export const SWP_FRAMECHANGED = 0x0020;
export const SWP_SHOWWINDOW  = 0x0040;
export const SWP_HIDEWINDOW  = 0x0080;
export const SWP_NOSENDCHANGING = 0x0400;

// ShowWindow commands
export const SW_HIDE            = 0;
export const SW_SHOW            = 5;
export const SW_SHOWNOACTIVATE  = 4;
// SW_RESTORE clears WS_MINIMIZE so subsequent GetClientRect returns real
// dimensions (minimized windows always report a 0×0 client rect).
export const SW_RESTORE         = 9;

// Process access rights
export const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

// DWM attributes
export const DWMWA_EXTENDED_FRAME_BOUNDS = 9;

function bind<T>(fn: () => T): T | null {
  if (!user32) return null;
  return fn();
}

export const GetWindowRect = bind(() =>
  user32!.func('bool GetWindowRect(void* hWnd, _Out_ RECT *lpRect)')
);

export const GetClientRect = bind(() =>
  user32!.func('bool GetClientRect(void* hWnd, _Out_ RECT *lpRect)')
);

export const ClientToScreen = bind(() =>
  user32!.func('bool ClientToScreen(void* hWnd, _Inout_ POINT *lpPoint)')
);

export const ScreenToClient = bind(() =>
  user32!.func('bool ScreenToClient(void* hWnd, _Inout_ POINT *lpPoint)')
);

export const IsWindowVisible = bind(() =>
  user32!.func('bool IsWindowVisible(void* hWnd)')
);

export const GetWindowTextLengthW = bind(() =>
  user32!.func('int GetWindowTextLengthW(void* hWnd)')
);

export const GetWindowTextW = bind(() =>
  user32!.func('int GetWindowTextW(void* hWnd, _Out_ char16_t *lpString, int nMaxCount)')
);

export const GetClassNameW = bind(() =>
  user32!.func('int GetClassNameW(void* hWnd, _Out_ char16_t *lpClassName, int nMaxCount)')
);

export const GetWindowThreadProcessId = bind(() =>
  user32!.func('uint32 GetWindowThreadProcessId(void* hWnd, _Out_ uint32 *lpdwProcessId)')
);

export const EnumWindows = bind(() =>
  user32!.func('bool EnumWindows(EnumWindowsCb* lpEnumFunc, intptr_t lParam)')
);

export const GetWindowLongW = bind(() =>
  user32!.func('long GetWindowLongW(void* hWnd, int nIndex)')
);

export const SetWindowLongW = bind(() =>
  user32!.func('long SetWindowLongW(void* hWnd, int nIndex, long dwNewLong)')
);

// GWL / GWLP index constants
export const GWLP_HWNDPARENT = -8;

export const SetWindowLongPtrW = bind(() =>
  user32!.func('intptr_t SetWindowLongPtrW(void* hWnd, int nIndex, intptr_t dwNewLong)')
);

export const SetWindowPos = bind(() =>
  user32!.func('bool SetWindowPos(void* hWnd, void* hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags)')
);

export const GetWindowPlacement = bind(() =>
  user32!.func('bool GetWindowPlacement(void* hWnd, _Inout_ WINDOWPLACEMENT *lpwndpl)')
);

export const SetWindowPlacement = bind(() =>
  user32!.func('bool SetWindowPlacement(void* hWnd, WINDOWPLACEMENT* lpwndpl)')
);

// Mouse / Keyboard constants
export const WM_KEYDOWN        = 0x0100;
export const WM_KEYUP          = 0x0101;
export const WM_CHAR           = 0x0102;
export const MOUSEEVENTF_MOVE  = 0x0001;
export const MOUSEEVENTF_LEFTDOWN  = 0x0002;
export const MOUSEEVENTF_LEFTUP    = 0x0004;
export const MOUSEEVENTF_RIGHTDOWN = 0x0008;
export const MOUSEEVENTF_RIGHTUP   = 0x0010;
export const MOUSEEVENTF_ABSOLUTE  = 0x8000;
export const MOUSEEVENTF_WHEEL     = 0x0800;

// Window messages for direct-HWND mouse posting (no global cursor / no activation).
export const WM_MOUSEMOVE   = 0x0200;
export const WM_LBUTTONDOWN = 0x0201;
export const WM_LBUTTONUP   = 0x0202;
export const WM_RBUTTONDOWN = 0x0204;
export const WM_RBUTTONUP   = 0x0205;
export const MK_LBUTTON     = 0x0001;
export const MK_RBUTTON     = 0x0002;

export const SetCursorPos = bind(() =>
  user32!.func('bool SetCursorPos(int X, int Y)')
);

export const mouse_event = bind(() =>
  user32!.func('void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, uintptr_t dwExtraInfo)')
);

export const PostMessageW = bind(() =>
  user32!.func('bool PostMessageW(void* hWnd, uint Msg, uintptr_t wParam, intptr_t lParam)')
);

export const VkKeyScanW = bind(() =>
  user32!.func('short VkKeyScanW(char16_t ch)')
);

// Screenshot: PrintWindow
export const PW_RENDERFULLCONTENT = 0x00000002;

export const PrintWindow = bind(() =>
  user32!.func('bool PrintWindow(void* hwnd, void* hdcBlt, uint nFlags)')
);

// Window show/hide and existence check
export const ShowWindow = bind(() =>
  user32!.func('bool ShowWindow(void* hWnd, int nCmdShow)')
);

export const IsWindow = bind(() =>
  user32!.func('bool IsWindow(void* hWnd)')
);

export const IsIconic = bind(() =>
  user32!.func('bool IsIconic(void* hWnd)')
);

// Drag-lock helpers
export const GetAsyncKeyState = bind(() =>
  user32!.func('short GetAsyncKeyState(int vKey)')
);

export const GetCursorPos = bind(() =>
  user32!.func('bool GetCursorPos(_Out_ POINT *lpPoint)')
);

export const GetTopWindow = bind(() =>
  user32!.func('void* GetTopWindow(void* hWnd)')
);

export const GetWindowZ = bind(() =>
  user32!.func('void* GetWindow(void* hWnd, uint uCmd)')
);

export const GetAncestor = bind(() =>
  user32!.func('void* GetAncestor(void* hwnd, uint gaFlags)')
);

function bindK<T>(fn: () => T): T | null {
  if (!kernel32) return null;
  return fn();
}

export const OpenProcess = bindK(() =>
  kernel32!.func('void* OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId)')
);

export const CloseHandle = bindK(() =>
  kernel32!.func('bool CloseHandle(void* hObject)')
);

export const QueryFullProcessImageNameW = bindK(() =>
  kernel32!.func('bool QueryFullProcessImageNameW(void* hProcess, uint dwFlags, _Out_ char16_t *lpExeName, _Inout_ uint32 *lpdwSize)')
);

function bindDwm<T>(fn: () => T): T | null {
  if (!dwmapi) return null;
  return fn();
}

export const DwmGetWindowAttribute = bindDwm(() =>
  dwmapi!.func('int DwmGetWindowAttribute(void* hwnd, uint dwAttribute, _Out_ RECT *pvAttribute, uint cbAttribute)')
);
