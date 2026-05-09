import React, { useState, useEffect, useRef } from 'react';
import { Button, Tooltip, message as antdMessage } from 'antd';
import { CopyOutlined, SendOutlined, EditOutlined, SyncOutlined } from '@ant-design/icons';
import type { RendererSession, AiRecommendation, AiMode } from '../App';

interface Props {
  session: RendererSession | null;
  recommendation: AiRecommendation | null;
  aiMode: AiMode;
  onClearRec: (sessionId: string) => void;
}

function friendlyPackError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('AnchorNotFound')) return '发送失败：坐标未对准，请在「系统设置 → Anchor Studio」中重新标注锚点';
  if (msg.includes('StateNotMatch') || msg.includes('triggerState')) return '发送失败：当前不在聊天界面，请手动切换后重试';
  if (/timeout/i.test(msg)) return '发送失败：操作超时，请检查微信窗口是否正常响应';
  return '发送失败，请稍后重试';
}

export function PendingMessages({ session, recommendation, aiMode, onClearRec }: Props): React.ReactElement {
  if (!session) {
    return (
      <div className="cp-empty-hint">选择一个会话查看待回复消息</div>
    );
  }

  if (!recommendation) {
    return (
      <div className="cp-empty-hint">
        <span style={{ opacity: 0.4, fontSize: 24 }}>💬</span>
        <div>暂无待回复消息</div>
      </div>
    );
  }

  return (
    <RecommendCard
      rec={recommendation}
      session={session}
      aiMode={aiMode}
      onSent={() => { onClearRec(recommendation.sessionId); }}
    />
  );
}

function RecommendCard({
  rec, session, aiMode, onSent,
}: {
  rec: AiRecommendation;
  session: RendererSession;
  aiMode: AiMode;
  onSent: () => void;
}): React.ReactElement {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handleSendRef = useRef(handleSend);

  const suggestion = rec.suggestions[selectedIdx] ?? '';

  // Keep ref in sync so the countdown timer always calls the latest handleSend.
  useEffect(() => { handleSendRef.current = handleSend; });

  // Full-auto mode: start 3-second countdown on mount
  useEffect(() => {
    if (aiMode !== 'full') return;
    setCountdown(3);
    const timer = setInterval(() => {
      setCountdown((c) => {
        if (c === null || c <= 1) {
          clearInterval(timer);
          void handleSendRef.current();
          return null;
        }
        return c - 1;
      });
    }, 1000);
    timerRef.current = timer;
    return () => { clearInterval(timer); };
  }, [rec.sessionId, aiMode]);

  function cancelCountdown(): void {
    if (timerRef.current) clearInterval(timerRef.current);
    setCountdown(null);
  }

  async function handleSend(): Promise<void> {
    if (sending) return;
    setSending(true);
    try {
      await window.electronAPI.invoke('pack:run', rec.sessionId, session.groupId, 'send-message', {
        message: suggestion,
      });
      onSent();
    } catch (err) {
      void antdMessage.error(friendlyPackError(err));
    } finally {
      setSending(false);
    }
  }

  async function handleCopy(): Promise<void> {
    await navigator.clipboard.writeText(suggestion);
    void antdMessage.success('已复制到剪贴板');
  }

  async function handleEdit(): Promise<void> {
    await navigator.clipboard.writeText(suggestion);
    void antdMessage.info('话术已复制，请粘贴到微信后手动发送');
  }

  const total = rec.suggestions.length;

  return (
    <div className="rec-card">
      {/* Customer header */}
      <div className="rec-customer">
        <span className="rec-avatar">{rec.customerName.slice(0, 1)}</span>
        <div className="rec-customer-info">
          <span className="rec-name">{rec.customerName}</span>
          <span className="rec-time">{formatTime(rec.receivedAt)}</span>
        </div>
        <span className="rec-confidence">{rec.confidence}%</span>
      </div>

      {/* Message preview */}
      <div className="rec-message">{rec.messagePreview}</div>

      {/* AI suggestion */}
      <div className="rec-suggestion-header">
        <span className="rec-suggestion-label">AI 推荐回复</span>
        <div className="rec-nav">
          <button
            className="rec-nav-btn"
            disabled={selectedIdx === 0}
            onClick={() => { setSelectedIdx((i) => Math.max(0, i - 1)); }}
          >‹</button>
          <span className="rec-nav-count">{selectedIdx + 1}/{total}</span>
          <button
            className="rec-nav-btn"
            disabled={selectedIdx >= total - 1}
            onClick={() => { setSelectedIdx((i) => Math.min(total - 1, i + 1)); }}
          >›</button>
          <Tooltip title="重新生成">
            <SyncOutlined
              className="rec-refresh"
              onClick={() => void window.electronAPI.invoke('ai:refresh-suggestion', rec.sessionId)}
            />
          </Tooltip>
        </div>
      </div>
      <div className="rec-suggestion-text">{suggestion}</div>

      {/* Actions */}
      <div className="rec-actions">
        <Tooltip title="复制到剪贴板">
          <Button size="small" icon={<CopyOutlined />} onClick={() => void handleCopy()}>
            复制
          </Button>
        </Tooltip>
        {aiMode !== 'off' && (
          countdown !== null ? (
            <Button size="small" danger onClick={cancelCountdown}>
              取消 ({countdown}s)
            </Button>
          ) : (
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              loading={sending}
              disabled={sending}
              onClick={() => void handleSend()}
            >
              发送
            </Button>
          )
        )}
        <Tooltip title="复制后手动编辑">
          <Button size="small" icon={<EditOutlined />} onClick={() => void handleEdit()}>
            编辑
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}
