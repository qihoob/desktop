// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Window platform detection: identifies Chrome/Edge/WeChat/etc. by EXE path.
import {
  GetWindowThreadProcessId,
  OpenProcess,
  CloseHandle,
  QueryFullProcessImageNameW,
  PROCESS_QUERY_LIMITED_INFORMATION,
} from '../../toolkit/window-finder/win32-bindings';

// Maps executable filename (lowercase, no extension) to groupId
const EXE_TO_GROUP: Record<string, string> = {
  wechat:        'wechat',
  weixin:        'wechat',
  xhs:           'xhs',
  douyin:        'douyin',
  qianniu:       'taobao',
  taobao:        'taobao',
  chrome:        'browser',
  msedge:        'browser',
  firefox:       'browser',
  brave:         'browser',
  '360chrome':   'browser',
  qqbrowser:     'browser',
  qqcrystal:     'browser',
  ldplayer:      'emulator',
  noxplayer:     'emulator',
  memu:          'emulator',
  bluestacks5:   'emulator',
};

export function detectGroupFromHwnd(hwnd: bigint): string {
  if (!GetWindowThreadProcessId || !OpenProcess || !CloseHandle || !QueryFullProcessImageNameW) {
    return 'unknown';
  }

  const pidBuf = [0];
  GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf[0];
  if (!pid) return 'unknown';

  const hProcess = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!hProcess) return 'unknown';

  try {
    const exeBuf = Buffer.alloc(520); // MAX_PATH * 2
    const sizeBuf = [260];
    const ok = QueryFullProcessImageNameW(hProcess, 0, exeBuf, sizeBuf) as boolean;
    if (!ok) return 'unknown';

    const fullPath = exeBuf.toString('utf16le').replace(/\0/g, '');
    const exeName = fullPath.split('\\').pop()?.replace(/\.exe$/i, '').toLowerCase() ?? '';
    return EXE_TO_GROUP[exeName] ?? 'unknown';
  } finally {
    CloseHandle(hProcess);
  }
}

export function groupIcon(groupId: string): string {
  const icons: Record<string, string> = {
    wechat:   '💬',
    xhs:      '📕',
    douyin:   '🎵',
    taobao:   '🛒',
    browser:  '🌐',
    emulator: '📱',
    unknown:  '🖥️',
  };
  return icons[groupId] ?? '🖥️';
}
