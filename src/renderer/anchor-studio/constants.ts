export const ID_VALIDATION_RULE = {
  pattern: /^[a-z][a-z0-9_-]*$/,
  message: '小写字母开头，只含字母/数字/下划线/连字符',
} as const;

export const GROUP_TYPE_OPTIONS = [
  { value: 'native_app',    label: '桌面应用',  description: '🖥️ 桌面应用（Win32 + OCR）' },
  { value: 'embedded_web', label: '内嵌网页', description: '🌐 内嵌网页（BrowserView）' },
] as const;

export function groupTypeLabel(type: string): string {
  return GROUP_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type;
}
