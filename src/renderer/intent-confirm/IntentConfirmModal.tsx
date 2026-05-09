import React from 'react';
import { Modal, Button, Space, Descriptions } from 'antd';
import type { RendererSession } from '../App';
import type { InteractionIntent } from '../shared/bridge-types';

interface Props {
  intent: InteractionIntent | null;
  sessions: RendererSession[];
  onClose: () => void;
}

export function IntentConfirmModal({ intent, sessions, onClose }: Props): React.ReactElement | null {
  if (!intent) return null;

  const sessionLabel = sessions.find((s) => s.sessionId === intent.session_id)?.label ?? intent.session_id;

  async function respond(accepted: boolean): Promise<void> {
    await window.electronAPI.invoke('intent:user_response', (intent as InteractionIntent).intent_id, accepted);
    onClose();
  }

  return (
    <Modal
      title="后台请求确认"
      open
      onCancel={() => void respond(false)}
      footer={
        <Space>
          <Button onClick={() => void respond(false)}>跳过</Button>
          <Button type="primary" onClick={() => void respond(true)}>执行</Button>
        </Space>
      }
      width={440}
    >
      <Descriptions column={1} size="small" style={{ marginTop: 8 }}>
        <Descriptions.Item label="会话">{sessionLabel}</Descriptions.Item>
        <Descriptions.Item label="Pack">{intent.package}</Descriptions.Item>
        <Descriptions.Item label="平台">{intent.group}</Descriptions.Item>
        {Object.keys(intent.payload).length > 0 && (
          <Descriptions.Item label="参数">
            <pre style={{ margin: 0, fontSize: 11 }}>{JSON.stringify(intent.payload, null, 2)}</pre>
          </Descriptions.Item>
        )}
      </Descriptions>
    </Modal>
  );
}
