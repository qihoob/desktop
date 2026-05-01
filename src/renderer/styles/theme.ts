import { theme as antTheme } from 'antd';
import type { ThemeConfig } from 'antd';

// 与 web-admin/src/styles/theme.ts 保持同步（暖暗色系）
export const COLOR = {
  bgBase:    '#181A1F',
  bgSurface: '#22252C',
  bgElevate: '#2A2E38',
  bgHover:   '#303544',

  borderDefault: '#2F3542',
  borderSubtle:  '#252830',

  textPrimary:   '#E8EAED',
  textSecondary: '#9AA1B4',
  textTertiary:  '#5C6478',
  textDisabled:  '#3E4455',

  primary:       '#6366F1',
  primaryHover:  '#818CF8',
  primaryActive: '#4F46E5',

  success: '#10B981',
  warning: '#F59E0B',
  error:   '#EF4444',
  info:    '#3B82F6',

  successBg: 'rgba(16,185,129,0.12)',
  warningBg: 'rgba(245,158,11,0.12)',
  errorBg:   'rgba(239,68,68,0.12)',
  infoBg:    'rgba(59,130,246,0.12)',
  primaryBg: 'rgba(99,102,241,0.12)',
};

export const antdTheme: ThemeConfig = {
  algorithm: antTheme.darkAlgorithm,
  token: {
    colorPrimary:         COLOR.primary,
    colorSuccess:         COLOR.success,
    colorWarning:         COLOR.warning,
    colorError:           COLOR.error,
    colorInfo:            COLOR.info,
    colorBgBase:          COLOR.bgBase,
    colorBgContainer:     COLOR.bgSurface,
    colorBgElevated:      COLOR.bgElevate,
    colorBorder:          COLOR.borderDefault,
    colorBorderSecondary: COLOR.borderSubtle,
    colorText:            COLOR.textPrimary,
    colorTextSecondary:   COLOR.textSecondary,
    colorTextDisabled:    COLOR.textDisabled,
    colorTextPlaceholder: COLOR.textTertiary,

    fontFamily: "'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    fontSize:   15,
    fontSizeSM: 13,
    fontSizeLG: 17,

    borderRadius:   8,
    borderRadiusSM: 6,
    borderRadiusLG: 12,

    padding:   16,
    paddingSM: 12,
    paddingLG: 24,
    margin:    16,
    marginSM:  12,
    marginLG:  24,

    boxShadow:          '0 1px 3px rgba(0,0,0,0.4), 0 1px 2px rgba(0,0,0,0.3)',
    boxShadowSecondary: '0 4px 6px rgba(0,0,0,0.3)',

    controlHeight:   36,
    controlHeightSM: 28,
    controlHeightLG: 44,

    motionDurationMid:  '0.2s',
    motionDurationSlow: '0.3s',
  },
  components: {
    Layout: {
      siderBg:  COLOR.bgSurface,
      bodyBg:   COLOR.bgBase,
      headerBg: COLOR.bgSurface,
    },
    Card: {
      colorBgContainer: COLOR.bgSurface,
      paddingLG:        20,
    },
    Drawer: {
      colorBgElevated: COLOR.bgSurface,
    },
    Modal: {
      contentBg: COLOR.bgSurface,
      headerBg:  COLOR.bgSurface,
    },
    Input: {
      colorBgContainer:  COLOR.bgElevate,
      activeBorderColor: COLOR.primary,
    },
    Select: {
      colorBgContainer: COLOR.bgElevate,
      colorBgElevated:  COLOR.bgSurface,
    },
    Button: {
      colorPrimaryBg: COLOR.primary,
    },
    Tag: {
      colorBgContainer: 'transparent',
    },
  },
};
