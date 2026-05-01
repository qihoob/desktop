import React from 'react';
import { PlusCircleOutlined } from '@ant-design/icons';
import { Button } from 'antd';

interface Props {
  onAddSession: () => void;
}

const PLATFORMS = [
  { icon: '💬', name: '微信', hint: '手动打开微信后锁定' },
  { icon: '📕', name: '小红书', hint: '客户端或浏览器' },
  { icon: '🎵', name: '抖音', hint: 'PC客户端' },
  { icon: '🛒', name: '千牛', hint: '淘宝客服工具' },
  { icon: '🌐', name: '浏览器', hint: '任意平台网页版' },
  { icon: '📱', name: '模拟器', hint: '闲鱼等移动端' },
];

export function DropZone({ onAddSession }: Props): React.ReactElement {
  return (
    <div className="drop-zone">
      <div className="drop-zone-content">
        <div className="drop-zone-icon">📋</div>
        <h2 className="drop-zone-title">将客服窗口拖入此区域</h2>
        <p className="drop-zone-hint">
          先在电脑上手动打开微信、小红书、抖音等客服软件，<br />
          然后点击「添加会话」从列表选择窗口进行锁定
        </p>

        <Button
          type="primary"
          size="large"
          icon={<PlusCircleOutlined />}
          onClick={onAddSession}
          style={{ marginBottom: 32 }}
        >
          添加会话
        </Button>

        <div className="drop-zone-platforms">
          {PLATFORMS.map((p) => (
            <div key={p.name} className="drop-zone-platform-item">
              <span className="drop-zone-platform-icon">{p.icon}</span>
              <span className="drop-zone-platform-name">{p.name}</span>
              <span className="drop-zone-platform-hint">{p.hint}</span>
            </div>
          ))}
        </div>

        <p className="drop-zone-note">
          ⚠️ 请勿通过本工具自动拉起目标程序，手动打开可避免账号风控检测
        </p>
      </div>
    </div>
  );
}
