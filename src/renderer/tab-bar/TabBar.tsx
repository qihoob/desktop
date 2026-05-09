import React from 'react';
import { CloseOutlined, PlusOutlined, MinusOutlined, CloseCircleOutlined, ToolOutlined, SettingOutlined } from '@ant-design/icons';
import type { RendererSession, ToolTab } from '../App';
import { GROUP_ICON } from '../shared/platform-constants';

const STATE_DOT: Record<string, string> = {
  active:    '#10B981',
  parked:    '#5C6478',
  lost:      '#EF4444',
  locking:   '#F59E0B',
  unlocking: '#F59E0B',
};

interface Props {
  sessions: RendererSession[];
  activeSessionId: string | null;
  activeToolTab: ToolTab | null;
  onSelectSession: (id: string) => void;
  onCloseSession: (id: string) => void;
  onSelectTool: (tab: ToolTab) => void;
  onAddSession: () => void;
  onMinimize: () => void;
  onClose: () => void;
  onOpenAnchorStudio: () => void;
  onOpenSettings: () => void;
}

export function TabBar({
  sessions, activeSessionId, activeToolTab,
  onSelectSession, onCloseSession, onSelectTool,
  onAddSession, onMinimize, onClose, onOpenAnchorStudio, onOpenSettings,
}: Props): React.ReactElement {
  return (
    <div className="tab-bar">
      {/* Left segment: session tabs */}
      <div className="tab-bar-left">
        {sessions.map((s) => (
          <SessionTab
            key={s.sessionId}
            session={s}
            active={s.sessionId === activeSessionId}
            onSelect={() => { onSelectSession(s.sessionId); }}
            onClose={() => { onCloseSession(s.sessionId); }}
          />
        ))}
        <button className="tab-add-btn" onClick={onAddSession} title="添加会话">
          <PlusOutlined />
        </button>
      </div>

      {/* Separator */}
      <div className="tab-bar-sep" />

      {/* Right segment: fixed tool tabs */}
      <div className="tab-bar-right">
        <ToolTabItem
          label="📒 通讯录"
          active={activeToolTab === 'contacts'}
          onClick={() => { onSelectTool('contacts'); }}
        />
        <ToolTabItem
          label="📊 数据"
          active={activeToolTab === 'data'}
          onClick={() => { onSelectTool('data'); }}
        />

        <div className="tab-bar-right-actions">
          <button className="tab-icon-btn" onClick={onOpenSettings} title="系统设置">
            <SettingOutlined />
          </button>
          <button className="tab-icon-btn" onClick={onOpenAnchorStudio} title="Anchor Studio">
            <ToolOutlined />
          </button>
          <button className="tab-icon-btn" onClick={onMinimize} title="最小化">
            <MinusOutlined />
          </button>
          <button className="tab-icon-btn tab-close-btn" onClick={onClose} title="关闭">
            <CloseOutlined />
          </button>
        </div>
      </div>
    </div>
  );
}

function SessionTab({
  session, active, onSelect, onClose,
}: {
  session: RendererSession;
  active: boolean;
  onSelect: () => void;
  onClose: () => void;
}): React.ReactElement {
  const icon = GROUP_ICON[session.groupId] ?? '🖥️';
  const dotColor = STATE_DOT[session.state] ?? '#5C6478';
  const isLost = session.state === 'lost';

  return (
    <div
      className={`session-tab${active ? ' active' : ''}${isLost ? ' lost' : ''}`}
      onClick={onSelect}
      role="tab"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onSelect(); }}
    >
      <span className="session-tab-icon">{icon}</span>
      <span className="session-tab-label">{session.label}</span>
      <span className="session-tab-dot" style={{ background: dotColor }} />
      <button
        className="session-tab-close"
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        title="解锁并关闭此会话"
      >
        <CloseCircleOutlined />
      </button>
    </div>
  );
}

function ToolTabItem({
  label, active, onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}): React.ReactElement {
  return (
    <div
      className={`tool-tab${active ? ' active' : ''}`}
      onClick={onClick}
      role="tab"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); }}
    >
      {label}
    </div>
  );
}
