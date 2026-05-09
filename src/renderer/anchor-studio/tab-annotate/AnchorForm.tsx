import React from 'react';
import { Form, Input, InputNumber, Select, Switch, Button, Space, Divider, Tag } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { useStudioStore } from '../store';
import type { AnchorDef } from '../types';
import { ANCHOR_TAG_COLOR } from '../types';
import { COLOR } from '../../styles/theme';

const ANCHOR_TYPE_OPTIONS = [
  { value: 'Point', label: '单点按钮' },
  { value: 'Area', label: '固定区域' },
  { value: 'List', label: '列表' },
  { value: 'Input', label: '输入框' },
  { value: 'DynamicText', label: '动态文字' },
  { value: 'Popup', label: '弹层' },
  { value: 'Modal', label: '模态框' },
  { value: 'Stateful', label: '状态控件' },
  { value: 'DomElement', label: 'DOM 元素' },
];

export function AnchorForm(): React.ReactElement {
  const { anchors, activeState, selectedAnchorId, updateAnchor, removeAnchor, setSelectedAnchor } = useStudioStore();
  const anchor = selectedAnchorId ? (anchors[activeState] as Record<string, AnchorDef> | undefined)?.[selectedAnchorId] : null;

  if (!anchor) {
    return (
      <div style={{ padding: 16, color: COLOR.textTertiary, textAlign: 'center', paddingTop: 40 }}>
        点击截图上的锚点或列表中的条目进行编辑
      </div>
    );
  }

  const update = (patch: Partial<AnchorDef>) => { updateAnchor(anchor.id, patch); };

  return (
    <div style={{ padding: '12px 16px', overflowY: 'auto', flex: 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontWeight: 600, color: COLOR.textPrimary }}>{anchor.id}</span>
        <Button
          size="small" danger icon={<DeleteOutlined />}
          onClick={() => { removeAnchor(anchor.id); setSelectedAnchor(null); }}
        >删除</Button>
      </div>

      <Form layout="vertical" size="small">
        <Form.Item label="ID">
          <Input value={anchor.id} onChange={(e) => { update({ id: e.target.value }); }} />
        </Form.Item>

        <Form.Item label="类型">
          <Select value={anchor.type} options={ANCHOR_TYPE_OPTIONS} onChange={(v) => { update({ type: v }); }} />
        </Form.Item>

        {anchor.type === 'Point' && <PointFields anchor={anchor} update={update} />}
        {['Area', 'DynamicText'].includes(anchor.type) && <RectFields anchor={anchor} update={update} />}
        {anchor.type === 'Input' && <InputFields anchor={anchor} update={update} />}
        {anchor.type === 'List' && <ListFields anchor={anchor} update={update} />}
        {anchor.type === 'Popup' && <PopupFields anchor={anchor} update={update} />}
        {anchor.type === 'Modal' && <ModalFields anchor={anchor} update={update} />}
        {anchor.type === 'Stateful' && <StatefulFields anchor={anchor} update={update} />}
        {anchor.type === 'DomElement' && <DomElementFields anchor={anchor} update={update} />}
      </Form>
    </div>
  );
}

function PointFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  return (
    <>
      <Space>
        <Form.Item label="X">
          <InputNumber value={anchor.x} onChange={(v) => { update({ x: v ?? 0 }); }} style={{ width: 80 }} />
        </Form.Item>
        <Form.Item label="Y">
          <InputNumber value={anchor.y} onChange={(v) => { update({ y: v ?? 0 }); }} style={{ width: 80 }} />
        </Form.Item>
      </Space>
      <Form.Item label="校验文字">
        <Input value={anchor.verifyText ?? ''} onChange={(e) => { update({ verifyText: e.target.value || undefined }); }} placeholder="可选" />
      </Form.Item>
    </>
  );
}

function RectFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  const r = anchor.rect ?? { x: 0, y: 0, w: 0, h: 0 };
  const setRect = (k: keyof typeof r, v: number) => { update({ rect: { ...r, [k]: v } }); };
  return (
    <Space wrap>
      {(['x','y','w','h'] as const).map((k) => (
        <Form.Item key={k} label={k.toUpperCase()}>
          <InputNumber value={r[k]} onChange={(v) => { setRect(k, v ?? 0); }} style={{ width: 72 }} />
        </Form.Item>
      ))}
    </Space>
  );
}

function InputFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  return (
    <>
      <RectFields anchor={anchor} update={update} />
      <Form.Item label="预期占位文本">
        <Input value={anchor.expectedPlaceholder ?? ''} onChange={(e) => { update({ expectedPlaceholder: e.target.value || undefined }); }} placeholder="可选" />
      </Form.Item>
    </>
  );
}

function ListFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  return (
    <>
      <RectFields anchor={anchor} update={update} />
      <Space>
        <Form.Item label="行高 (px)">
          <InputNumber value={anchor.itemHeight ?? 40} onChange={(v) => { update({ itemHeight: v ?? 40 }); }} style={{ width: 80 }} />
        </Form.Item>
        <Form.Item label="滚动方向">
          <Select
            value={anchor.scrollDirection ?? 'vertical'}
            onChange={(v) => { update({ scrollDirection: v }); }}
            options={[{ value: 'vertical', label: '纵向' }, { value: 'horizontal', label: '横向' }]}
            style={{ width: 90 }}
          />
        </Form.Item>
      </Space>
    </>
  );
}

function PopupFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  const keywords = anchor.appearCheck?.ocrKeywords ?? [];
  return (
    <>
      <Form.Item label="触发锚点 ID">
        <Input value={anchor.triggerAnchor ?? ''} onChange={(e) => { update({ triggerAnchor: e.target.value || undefined }); }} />
      </Form.Item>
      <Form.Item label="出现检测关键词">
        <Select
          mode="tags" value={keywords} style={{ width: '100%' }}
          onChange={(v) => { update({ appearCheck: { ocrKeywords: v } }); }}
          tokenSeparators={[',']}
          placeholder="输入关键词后按回车"
        />
      </Form.Item>
    </>
  );
}

function ModalFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  const conf = anchor.confirmAnchor ?? { relX: 0, relY: 0, w: 60, h: 28 };
  const canc = anchor.cancelAnchor ?? { relX: 0, relY: 0, w: 60, h: 28 };
  return (
    <>
      <RectFields anchor={anchor} update={update} />
      <Divider plain style={{ fontSize: 12 }}>确认按钮 (相对坐标)</Divider>
      <Space>
        {(['relX','relY','w','h'] as const).map((k) => (
          <Form.Item key={k} label={k}>
            <InputNumber value={conf[k]} onChange={(v) => { update({ confirmAnchor: { ...conf, [k]: v ?? 0 } }); }} style={{ width: 64 }} />
          </Form.Item>
        ))}
      </Space>
      <Divider plain style={{ fontSize: 12 }}>取消按钮 (相对坐标)</Divider>
      <Space>
        {(['relX','relY','w','h'] as const).map((k) => (
          <Form.Item key={k} label={k}>
            <InputNumber value={canc[k]} onChange={(v) => { update({ cancelAnchor: { ...canc, [k]: v ?? 0 } }); }} style={{ width: 64 }} />
          </Form.Item>
        ))}
      </Space>
      <Form.Item label="系统对话框">
        <Switch checked={anchor.isSystemDialog ?? false} onChange={(v) => { update({ isSystemDialog: v }); }} />
      </Form.Item>
    </>
  );
}

function StatefulFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  return (
    <>
      <RectFields anchor={anchor} update={update} />
      <Form.Item label="开启状态主色">
        <Input
          value={anchor.onPattern?.colorDominant ?? ''}
          onChange={(e) => { update({ onPattern: { ...anchor.onPattern, colorDominant: e.target.value || undefined } }); }}
          placeholder="#1AAD19"
        />
      </Form.Item>
      <Form.Item label="关闭状态主色">
        <Input
          value={anchor.offPattern?.colorDominant ?? ''}
          onChange={(e) => { update({ offPattern: { ...anchor.offPattern, colorDominant: e.target.value || undefined } }); }}
          placeholder="#999999"
        />
      </Form.Item>
    </>
  );
}

function DomElementFields({ anchor, update }: { anchor: AnchorDef; update: (p: Partial<AnchorDef>) => void }) {
  return (
    <>
      <Form.Item label="主选择器" required>
        <Input
          value={anchor.primarySelector ?? ''}
          onChange={(e) => { update({ primarySelector: e.target.value }); }}
          placeholder="button[data-test-id='publish']"
        />
      </Form.Item>
      <Form.Item label="备用选择器">
        <Select
          mode="tags" value={anchor.fallbackSelectors ?? []} style={{ width: '100%' }}
          onChange={(v) => { update({ fallbackSelectors: v.length ? v : undefined }); }}
          placeholder="输入选择器后按回车"
        />
      </Form.Item>
      <Form.Item label="预期角色">
        <Input
          value={anchor.expectedRole ?? ''}
          onChange={(e) => { update({ expectedRole: e.target.value || undefined }); }}
          placeholder="button / input / link ..."
        />
      </Form.Item>
      <Form.Item label="校验文字">
        <Input value={anchor.verifyText ?? ''} onChange={(e) => { update({ verifyText: e.target.value || undefined }); }} />
      </Form.Item>
    </>
  );
}

export function AnchorBadge({ type }: { type: string }): React.ReactElement {
  return <Tag color={(ANCHOR_TAG_COLOR as Record<string, string | undefined>)[type] ?? 'default'} style={{ fontSize: 11 }}>{type}</Tag>;
}
