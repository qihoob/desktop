import React, { useState } from 'react';
import { Button, List, Tooltip, Select, Input, Modal, Form, Space, Tag, Popconfirm } from 'antd';
import { PlusOutlined, DeleteOutlined, AimOutlined } from '@ant-design/icons';
import { useStudioStore } from '../store';
import type { AnchorType } from '../types';
import { AnchorBadge } from './AnchorForm';
import { COLOR } from '../../styles/theme';

const ANCHOR_TYPES: AnchorType[] = [
  'Point','Area','List','Input','DynamicText','Popup','Modal','Stateful','DomElement',
];

const ANCHOR_PLACEMENT: Record<AnchorType, 'click' | 'drag' | 'form'> = {
  Point: 'click', Area: 'drag', List: 'drag', Input: 'drag',
  DynamicText: 'drag', Popup: 'form', Modal: 'drag', Stateful: 'drag', DomElement: 'form',
};

const ANCHOR_HINT: Record<string, string> = {
  click: '在截图上单击放置',
  drag: '在截图上拖拽框选区域',
  form: '直接在右侧表单填写',
};

export function AnchorSidebar(): React.ReactElement {
  const {
    anchors, activeState, selectedAnchorId, setSelectedAnchor,
    setCanvasMode, canvasMode, placingType, addAnchor,
  } = useStudioStore();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<AnchorType>('Point');

  const stateAnchors = Object.values(anchors[activeState] ?? {});

  const startPlacing = (type: AnchorType) => {
    const placement = ANCHOR_PLACEMENT[type];
    if (placement === 'form') {
      const id = `${type.toLowerCase()}_${Date.now()}`;
      addAnchor({ id, type });
      setSelectedAnchor(id);
      setAddModalOpen(false);
    } else {
      setCanvasMode(placement === 'click' ? 'placing-point' : 'drawing-rect', type);
      setAddModalOpen(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '8px 12px', borderBottom: `1px solid ${COLOR.borderDefault}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: COLOR.textSecondary, fontSize: 12 }}>
          锚点 ({stateAnchors.length})
        </span>
        <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setAddModalOpen(true)}>
          新增
        </Button>
      </div>

      {canvasMode !== 'idle' && (
        <div style={{ padding: '6px 12px', background: COLOR.primaryBg, borderBottom: `1px solid ${COLOR.borderDefault}`, fontSize: 12, color: COLOR.primary }}>
          <AimOutlined /> {placingType ? ANCHOR_HINT[ANCHOR_PLACEMENT[placingType]] : ''} — ESC 取消
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto' }}>
        <List
          size="small"
          dataSource={stateAnchors}
          renderItem={(anchor) => (
            <List.Item
              style={{
                padding: '6px 12px',
                background: anchor.id === selectedAnchorId ? COLOR.bgHover : 'transparent',
                cursor: 'pointer',
              }}
              onClick={() => setSelectedAnchor(anchor.id === selectedAnchorId ? null : anchor.id)}
              extra={null}
            >
              <Space size={6}>
                <AnchorBadge type={anchor.type} />
                <span style={{ fontSize: 12, color: COLOR.textPrimary }}>{anchor.id}</span>
                {anchor.stale && <Tag color="orange" style={{ fontSize: 10 }}>已过期</Tag>}
              </Space>
            </List.Item>
          )}
        />
      </div>

      <Modal
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        afterClose={() => setSelectedType('Point')}
        title="新增锚点"
        footer={null}
        width={380}
      >
        <Form layout="vertical" size="small">
          <Form.Item label="锚点类型">
            <Select
              value={selectedType}
              onChange={setSelectedType}
              style={{ width: '100%' }}
              options={ANCHOR_TYPES.map((t) => ({
                value: t,
                label: (
                  <Space>
                    <AnchorBadge type={t} />
                    <span style={{ fontSize: 12 }}>{ANCHOR_HINT[ANCHOR_PLACEMENT[t]]}</span>
                  </Space>
                ),
              }))}
            />
          </Form.Item>
          <Button type="primary" block onClick={() => startPlacing(selectedType)}>
            {ANCHOR_PLACEMENT[selectedType] === 'form' ? '创建' : '开始标注'}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
