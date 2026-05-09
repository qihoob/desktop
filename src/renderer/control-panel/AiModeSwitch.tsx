import React from 'react';
import type { AiMode } from '../App';
import { AI_MODE_ICON, AI_MODE_LABEL } from '../shared/platform-constants';

interface Props {
  mode: AiMode;
  onChange: (mode: AiMode) => void;
}

const AI_MODE_TITLE: Record<AiMode, string> = {
  off:  'AI 关闭，纯手动回复',
  semi: 'AI 推荐，人工确认发送',
  full: 'AI 推荐 + 3秒倒计时自动发送',
};

const AI_MODES: AiMode[] = ['off', 'semi', 'full'];

export function AiModeSwitch({ mode, onChange }: Props): React.ReactElement {
  return (
    <div className="ai-mode-switch">
      {AI_MODES.map((m) => (
        <button
          key={m}
          className={`ai-mode-btn${mode === m ? ' active' : ''}`}
          onClick={() => { onChange(m); }}
          title={AI_MODE_TITLE[m]}
        >
          <span>{AI_MODE_ICON[m]}</span>
          <span className="ai-mode-label">{AI_MODE_LABEL[m]}</span>
        </button>
      ))}
    </div>
  );
}
