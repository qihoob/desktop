import React from 'react';
import { Modal, Button, Space } from 'antd';
import { WarningOutlined } from '@ant-design/icons';
import type { RendererSession } from '../App';

interface Props {
  session: RendererSession | null;
  onDismiss: () => void;
  onDestroy: (sessionId: string) => void;
  onRelock: () => void;
}

export function SessionLostModal({ session, onDismiss, onDestroy, onRelock }: Props): React.ReactElement {
  return (
    <Modal
      open={session !== null}
      title={
        <span>
          <WarningOutlined style={{ color: '#EF4444', marginRight: 8 }} />
          会话窗口已断开
        </span>
      }
      onCancel={onDismiss}
      footer={
        <Space>
          <Button danger onClick={() => { if (session) onDestroy(session.sessionId); }}>
            关闭会话
          </Button>
          <Button onClick={onDismiss}>稍后处理</Button>
          <Button type="primary" onClick={() => { onDismiss(); onRelock(); }}>
            重新添加窗口
          </Button>
        </Space>
      }
    >
      <p>
        会话 <strong>{session?.label ?? ''}</strong> 对应的窗口已关闭或无法访问。
      </p>
      <p style={{ color: '#5C6478', fontSize: 13 }}>
        可重新打开目标软件并添加新会话，或关闭此会话。
      </p>
    </Modal>
  );
}
