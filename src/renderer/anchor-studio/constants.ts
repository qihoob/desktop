export const ID_VALIDATION_RULE = {
  pattern: /^[a-z][a-z0-9_-]*$/,
  message: '小写字母开头，只含字母/数字/下划线/连字符',
} as const;
