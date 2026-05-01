export const GROUP_ICON: Record<string, string> = {
  wechat:   '💬',
  xhs:      '📕',
  douyin:   '🎵',
  taobao:   '🛒',
  browser:  '🌐',
  emulator: '📱',
  unknown:  '🖥️',
};

export const GROUP_COLOR: Record<string, string> = {
  wechat:  'green',
  xhs:     'red',
  douyin:  'purple',
  taobao:  'orange',
  browser: 'blue',
  unknown: 'default',
};

export const GROUP_LABEL: Record<string, string> = {
  wechat:  '微信',
  xhs:     '小红书',
  douyin:  '抖音',
  taobao:  '千牛/淘宝',
  browser: '浏览器',
  unknown: '未知',
};

export const GROUP_KEYWORDS: Record<string, string[]> = {
  wechat:  ['微信', 'WeChat', 'wechat'],
  xhs:     ['小红书', 'Xiaohongshu', 'xhs'],
  douyin:  ['抖音', 'Douyin'],
  taobao:  ['千牛', 'Qianniu', '淘宝'],
  browser: ['Chrome', 'Edge', 'Firefox', '浏览器', 'Browser'],
};

export function guessGroupFromTitle(title: string): string {
  for (const [group, kws] of Object.entries(GROUP_KEYWORDS)) {
    if (kws.some((kw) => title.toLowerCase().includes(kw.toLowerCase()))) return group;
  }
  return 'unknown';
}

export const AI_MODE_ICON = { off: '⚪', semi: '🔘', full: '⚫' } as const;
export const AI_MODE_LABEL = { off: '关闭', semi: '半自动', full: '全自动' } as const;
