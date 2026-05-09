import React from 'react';
import { Button, Tooltip } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import type { RendererSession, AiRecommendation, AiMode } from '../App';
import { AiModeSwitch } from './AiModeSwitch';
import { PendingMessages } from './PendingMessages';
import { CustomerRanking } from './CustomerRanking';
import { TodayStats } from './TodayStats';

interface Props {
  session: RendererSession | null;
  aiMode: AiMode;
  recommendation: AiRecommendation | null;
  sessions: RendererSession[];
  onAiModeChange: (mode: AiMode) => void;
  onClearRec: (sessionId: string) => void;
  onDestroySession: (sessionId: string) => void;
  onSelectSession: (sessionId: string) => void;
}

export function ControlPanel({
  session, aiMode, recommendation, sessions,
  onAiModeChange, onClearRec, onDestroySession, onSelectSession,
}: Props): React.ReactElement {
  return (
    <div className="control-panel">
      {/* A区: Session info + AI mode switch */}
      <div className="cp-section-a">
        <div className="cp-session-info">
          <span className="cp-session-label">
            {session ? session.label : (sessions.length > 0 ? sessions[0].label : '无活跃会话')}
          </span>
          {(session ?? (sessions.length > 0 ? sessions[0] : null)) && (
            <span className={`cp-session-state state-${(session ?? sessions[0]).state}`}>
              {stateLabel((session ?? sessions[0]).state)}
            </span>
          )}
        </div>
        <AiModeSwitch mode={aiMode} onChange={onAiModeChange} />
      </div>

      <div className="cp-divider" />

      {/* B区: Pending messages + AI recommendations */}
      <div className="cp-section-b">
        <div className="cp-section-title">待回复 & AI 推荐</div>
        <PendingMessages
          session={session}
          recommendation={recommendation}
          aiMode={aiMode}
          onClearRec={onClearRec}
        />
      </div>

      <div className="cp-divider" />

      {/* C区: Customer rankings */}
      <div className="cp-section-c">
        <div className="cp-section-title">重点客户</div>
        <CustomerRanking sessions={sessions} onSelectSession={onSelectSession} />
      </div>

      <div className="cp-divider" />

      {/* D区: Today stats */}
      <div className="cp-section-d">
        <TodayStats sessions={sessions} />
      </div>

      <div className="cp-divider" />

      {/* E区: Session actions — show for active or first parked session */}
      {(session ?? sessions.find((s) => s.state === 'parked')) && (() => {
        const target = session ?? sessions.find((s) => s.state === 'parked') as RendererSession;
        return (
          <div className="cp-section-e">
            <Tooltip title="解除锁定，释放目标窗口">
              <Button
                size="small"
                danger
                icon={<LockOutlined />}
                onClick={() => { onDestroySession(target.sessionId); }}
              >
                解锁
              </Button>
            </Tooltip>
          </div>
        );
      })()}
    </div>
  );
}

function stateLabel(state: string): string {
  const labels: Record<string, string> = {
    active:    '活跃',
    parked:    '后台',
    lost:      '已断开',
    locking:   '锁定中',
    unlocking: '解锁中',
  };
  return labels[state] ?? state;
}
