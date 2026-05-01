import { join } from 'path';

// resourcesPath contains 'node_modules' in dev (Electron's own resources dir); absent in packaged builds
const _isPackaged = process.resourcesPath != null && !process.resourcesPath.includes('node_modules');
const _resourcesBase = _isPackaged ? process.resourcesPath! : join(process.cwd(), 'resources');

export const GROUPS_DIR = _isPackaged
  ? join(_resourcesBase, 'groups')
  : join(process.cwd(), 'src', 'groups');

export const PYTHON_DIR = _isPackaged
  ? join(_resourcesBase, 'python')
  : join(process.cwd(), 'python');
export const EMBEDDED_PYTHON_EXE = join(PYTHON_DIR, 'python.exe');

export const LOGS_DIR = join(process.cwd(), 'session-logs');
