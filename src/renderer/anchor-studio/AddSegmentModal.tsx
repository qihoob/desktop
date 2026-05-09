import React from 'react';
import { Modal } from 'antd';
import { COLOR } from '../styles/theme';
import type { PackSegmentType } from './types';

interface Props {
  open: boolean;
  onPick: (type: PackSegmentType) => void;
  onCancel: () => void;
}

// PRD 14 v2 §四 — 四种环节类型选择卡片
export function AddSegmentModal({ open, onPick, onCancel }: Props): React.ReactElement {
  return (
    <Modal
      open={open}
      onCancel={onCancel}
      title="添加一个环节"
      footer={null}
      width={680}
      destroyOnHidden
    >
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 16 }}>
        选择这个环节的类型：
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <DecisionCard
          icon="⚪"
          title="单状态"
          subtitle="每次都一样，按固定步骤做"
          example="例：点一个固定按钮、复制一段文字"
          onClick={() => { onPick('linear'); }}
        />
        <DecisionCard
          icon="🔀"
          title="循环分支"
          subtitle="看屏幕情况，有时候这样做、有时候那样做"
          example="例：从不同界面返回到同一个页面"
          onClick={() => { onPick('multi'); }}
        />
        <DecisionCard
          icon="🔁"
          title="循环采集"
          subtitle="重复做直到没有了，可以边做边采集数据"
          example="例：拷贝通讯录 / 批量处理列表"
          onClick={() => { onPick('loop'); }}
        />
        <DecisionCard
          icon="👁️"
          title="监控触发"
          subtitle="等到特定情况出现再开始，后台持续监控"
          example="例：等新好友申请 / 等消息气泡出现"
          onClick={() => { onPick('monitor'); }}
        />
      </div>
    </Modal>
  );
}

function DecisionCard({
  icon, title, subtitle, example, onClick,
}: { icon: string; title: string; subtitle: string; example: string; onClick: () => void }) {
  const [hover, setHover] = React.useState(false);
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => { setHover(true); }}
      onMouseLeave={() => { setHover(false); }}
      style={{
        padding: 16,
        borderRadius: 8,
        cursor: 'pointer',
        border: `2px solid ${hover ? COLOR.primary : COLOR.borderDefault}`,
        background: hover ? COLOR.primaryBg : COLOR.bgElevate,
        transition: 'all 0.15s',
      }}
    >
      <div style={{ fontSize: 26, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 15, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 4 }}>
        {title}
      </div>
      <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 6, lineHeight: 1.5 }}>
        {subtitle}
      </div>
      <div style={{ fontSize: 11, color: COLOR.textTertiary, lineHeight: 1.5 }}>
        {example}
      </div>
    </div>
  );
}
