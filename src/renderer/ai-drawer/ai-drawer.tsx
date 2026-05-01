import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Drawer, Empty, Typography, Button, Space, Tag, Spin, message } from 'antd';
import { CopyOutlined, CheckOutlined, ReloadOutlined } from '@ant-design/icons';
import { COLOR } from '../styles/theme';
import type { RendererSession, AiRecommendation } from '../App';
import { useIpcOn } from '../shared/use-ipc-on';

const { Text, Paragraph } = Typography;

interface Props {
  open: boolean;
  session: RendererSession | null;
  onClose: () => void;
}

export function AiDrawer({ open, session, onClose }: Props): React.ReactElement {
  const [rec, setRec] = useState<AiRecommendation | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const currentIdRef = useRef<string | null>(null);

  const fetchSuggestion = useCallback(async (sessionId: string) => {
    setLoading(true);
    try {
      const result = await window.electronAPI.invoke('ai:get-suggestion', sessionId);
      if (currentIdRef.current === sessionId) {
        // ai:get-suggestion returns raw AiSuggestion, wrap as AiRecommendation for display
        const raw = result as { content?: string; context?: string; confidence?: number; session_id?: string; created_at?: string } | null;
        if (raw && raw.content) {
          setRec({
            sessionId: raw.session_id ?? sessionId,
            customerName: '',
            messagePreview: raw.context ?? '',
            suggestions: [raw.content],
            confidence: Math.round((raw.confidence ?? 0) * 100),
            receivedAt: Date.parse(raw.created_at ?? '') || Date.now(),
          });
        } else {
          setRec(null);
        }
      }
    } finally {
      if (currentIdRef.current === sessionId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && session) {
      currentIdRef.current = session.sessionId;
      void fetchSuggestion(session.sessionId);
    } else {
      currentIdRef.current = null;
      setRec(null);
      setCopied(false);
    }
  }, [open, session, fetchSuggestion]);

  const handleIncoming = useCallback((incoming: AiRecommendation) => {
    if (session && incoming.sessionId === session.sessionId) setRec(incoming);
  }, [session]);

  useIpcOn<AiRecommendation>('ai:suggestion', handleIncoming);

  const handleCopy = async () => {
    if (!rec || rec.suggestions.length === 0) return;
    await navigator.clipboard.writeText(rec.suggestions[0]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClear = async () => {
    if (!session) return;
    await window.electronAPI.invoke('ai:clear-suggestion', session.sessionId);
    setRec(null);
    void message.success('建议已清除');
  };

  const content = rec?.suggestions[0] ?? '';
  const contextText = rec?.messagePreview ?? '';
  const confidence = rec?.confidence;

  return (
    <Drawer
      title={session ? `AI 建议 · ${session.label}` : 'AI 建议'}
      placement="bottom"
      height={380}
      open={open}
      onClose={onClose}
      styles={{ body: { background: COLOR.bgSurface, padding: 16 } }}
      extra={
        session && (
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={() => void fetchSuggestion(session.sessionId)}
            loading={loading}
          >
            刷新
          </Button>
        )
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin />
        </div>
      ) : rec ? (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          {contextText && (
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>客户消息</Text>
              <Paragraph
                style={{
                  background: COLOR.bgElevate,
                  padding: '8px 12px',
                  borderRadius: 6,
                  margin: '4px 0 0',
                  fontSize: 13,
                }}
              >
                {contextText}
              </Paragraph>
            </div>
          )}

          <div>
            <Space style={{ marginBottom: 6 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>建议回复</Text>
              {confidence !== undefined && (
                <Tag color={confidence >= 80 ? 'green' : 'orange'} style={{ fontSize: 11 }}>
                  置信度 {confidence}%
                </Tag>
              )}
            </Space>
            <Paragraph
              style={{
                background: COLOR.bgElevate,
                padding: '10px 14px',
                borderRadius: 6,
                margin: '0 0 8px',
                fontSize: 14,
                lineHeight: 1.7,
                borderLeft: `3px solid ${COLOR.primary}`,
              }}
            >
              {content}
            </Paragraph>
            <Space>
              <Button
                icon={copied ? <CheckOutlined /> : <CopyOutlined />}
                onClick={() => void handleCopy()}
                size="small"
                type={copied ? 'primary' : 'default'}
              >
                {copied ? '已复制' : '复制'}
              </Button>
              <Button size="small" danger onClick={() => void handleClear()}>
                清除
              </Button>
            </Space>
          </div>
        </Space>
      ) : (
        <Empty
          description={session ? '暂无 AI 建议' : '请先选择一个会话'}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      )}
    </Drawer>
  );
}
