import { join } from 'path';

// In dev, resourcesPath contains 'node_modules' (Electron's own resources dir); absent in packaged builds.
// process.resourcesPath is undefined in Node.js / vitest — treat as dev in that case.
const _isPackaged = Boolean(process.resourcesPath) && !process.resourcesPath.includes('node_modules');
const _resourcesBase = _isPackaged ? process.resourcesPath : join(process.cwd(), 'resources');

export const GROUPS_DIR = _isPackaged
  ? join(_resourcesBase, 'groups')
  : join(process.cwd(), 'src', 'groups');

export const PYTHON_DIR = _isPackaged
  ? join(_resourcesBase, 'python')
  : join(process.cwd(), 'python');
export const EMBEDDED_PYTHON_EXE = join(PYTHON_DIR, 'python.exe');

export const LOGS_DIR = join(process.cwd(), 'session-logs');
