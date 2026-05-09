// Cross-platform pre-dev cleanup: kill stale electron process and free port 5173.
import { execSync } from 'child_process';

try {
  if (process.platform === 'win32') {
    execSync('taskkill /F /IM electron.exe /T', { stdio: 'ignore' });
  } else {
    execSync('pkill -f electron || true', { stdio: 'ignore', shell: true });
  }
} catch { /* process may not exist */ }

try {
  execSync('npx kill-port 5173', { stdio: 'ignore' });
} catch { /* port may not be in use */ }
