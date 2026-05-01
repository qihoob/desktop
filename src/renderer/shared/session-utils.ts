import type { RendererSession } from '../App';

export function findSessionForPlatform(
  sessions: RendererSession[],
  platform: string,
  fallbackToWechat = false,
): RendererSession | undefined {
  return sessions.find(
    (s) => s.groupId === platform || (fallbackToWechat && s.groupId === 'wechat'),
  );
}
