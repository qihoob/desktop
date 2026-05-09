import React, { useEffect, useState } from 'react';
import { Modal, Progress, Typography, Space, Alert } from 'antd';
import { LoadingOutlined, WarningOutlined } from '@ant-design/icons';
import type { BootstrapStatus } from '../../main/bootstrap/python-bootstrap.service';
import { useIpcOn } from '../shared/use-ipc-on';

const { Text } = Typography;

const PHASE_LABELS: Record<string, string> = {
  checking:    '检测 Python 环境…',
  downloading: '下载 Python 运行时…',
  extracting:  '解压中…',
  ready:       'Python 就绪',
  error:       '初始化失败',
};

export function PythonSetupModal(): React.ReactElement | null {
  const [status, setStatus] = useState<BootstrapStatus | null>(null);

  // Register push-listener first, then fetch snapshot — avoids missing an event
  // that fires between render and the async invoke resolving.
  useIpcOn('python:status', (data) => { setStatus(data as BootstrapStatus); });

  useEffect(() => {
    void window.electronAPI.invoke('python:get-status').then((s) => {
      if (s) setStatus((prev) => prev ?? (s as BootstrapStatus));
    });
  }, []);

  if (!status || status.phase === 'ready') return null;

  const isError = status.phase === 'error';

  return (
    <Modal
      open
      closable={isError}
      mask={{ closable: false }}
      footer={null}
      title={
        <Space>
          {isError ? <WarningOutlined style={{ color: '#ff4d4f' }} /> : <LoadingOutlined />}
          <span>Python 运行时初始化</span>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size="medium">
        <Text>{PHASE_LABELS[status.phase] ?? status.phase}</Text>

        {!isError && (
          <Progress
            percent={status.progress}
            status="active"
            strokeColor={{ from: '#108ee9', to: '#87d068' }}
          />
        )}

        {isError && (
          <Alert
            type="warning"
            title="Python 未就绪"
            description={
              <div>
                {status.error && <p style={{ margin: '0 0 8px' }}>{status.error}</p>}
                <p style={{ margin: 0 }}>
                  请手动安装 Python 3.12 并确保 <code>python</code> 命令可用，然后重启应用。
                  OCR / 截图功能依赖 Python，未安装时这些功能不可用。
                </p>
              </div>
            }
            showIcon
          />
        )}
      </Space>
    </Modal>
  );
}
