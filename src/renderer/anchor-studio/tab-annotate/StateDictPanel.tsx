import React, { useState } from 'react';
import { Button, List, Input, Modal, Form, Select, Space, Tag, Popconfirm } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { useStudioStore } from '../store';
import type { OcrRule, StateDefinition } from '../types';
import { COLOR } from '../../styles/theme';

export function StateDictPanel(): React.ReactElement {
  const { states, activeState, setActiveState, addState, removeState, updateState } = useStudioStore();
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDisplay, setNewDisplay] = useState('');

  const stateList = Object.entries(states);

  const handleAdd = () => {
    if (!newName.trim()) return;
    addState(newName.trim(), { name: newName.trim(), display: newDisplay.trim() || newName.trim() });
    setAddOpen(false);
    setNewName('');
    setNewDisplay('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '8px 12px', borderBottom: `1px solid ${COLOR.borderDefault}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: COLOR.textSecondary, fontSize: 12 }}>状态 ({stateList.length})</span>
        <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { setAddOpen(true); }}>
          新增状态
        </Button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        <List
          size="small"
          dataSource={stateList}
          renderItem={([name, def]) => (
            <List.Item
              style={{
                padding: '6px 12px',
                background: name === activeState ? COLOR.bgHover : 'transparent',
                cursor: 'pointer',
              }}
              onClick={() => { setActiveState(name); }}
              actions={[
                name !== 'main' && (
                  <Popconfirm
                    key="del"
                    title="删除此状态及其全部锚点？"
                    onConfirm={() => { removeState(name); }}
                    okText="删除" cancelText="取消"
                  >
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); }} />
                  </Popconfirm>
                ),
              ].filter(Boolean)}
            >
              <Space orientation="vertical" size={0}>
                <span style={{ fontSize: 12, color: COLOR.textPrimary, fontWeight: name === activeState ? 600 : 400 }}>
                  {name}
                </span>
                {def.display && def.display !== name && (
                  <span style={{ fontSize: 11, color: COLOR.textTertiary }}>{def.display}</span>
                )}
                <OcrRulesSummary def={def} onUpdate={(patch) => { updateState(name, patch); }} />
              </Space>
            </List.Item>
          )}
        />
      </div>

      <Modal open={addOpen} onCancel={() => { setAddOpen(false); }} title="新增状态" onOk={handleAdd} okText="创建">
        <Form layout="vertical" size="small" style={{ marginTop: 12 }}>
          <Form.Item label="状态 ID" required>
            <Input value={newName} onChange={(e) => { setNewName(e.target.value); }} placeholder="例如 聊天标签页" />
          </Form.Item>
          <Form.Item label="显示名称">
            <Input value={newDisplay} onChange={(e) => { setNewDisplay(e.target.value); }} placeholder="聊天标签页" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

function OcrRulesSummary({ def, onUpdate }: { def: StateDefinition; onUpdate: (p: Partial<StateDefinition>) => void }) {
  const [editing, setEditing] = useState(false);
  const rules = def.ocrRules ?? [];

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
        {rules.slice(0, 2).map((r, i) => (
          <Tag key={`rule-preview-${String(i)}`} style={{ fontSize: 10 }}>{r.keywords.join(' | ')}</Tag>
        ))}
        {rules.length > 2 && <Tag style={{ fontSize: 10 }}>+{rules.length - 2}</Tag>}
        <Button type="link" size="small" style={{ padding: 0, fontSize: 11, height: 'auto' }} onClick={(e) => { e.stopPropagation(); setEditing(true); }}>
          {rules.length ? '编辑规则' : '+ OCR 规则'}
        </Button>
      </div>

      <Modal
        open={editing}
        onCancel={() => { setEditing(false); }}
        title={`OCR 识别规则 — ${def.name}`}
        footer={null}
        width={480}
        onClick={(e: React.MouseEvent) => { e.stopPropagation(); }}
      >
        <OcrRulesEditor rules={rules} onSave={(r) => { onUpdate({ ocrRules: r }); setEditing(false); }} />
      </Modal>
    </>
  );
}

function OcrRulesEditor({ rules, onSave }: { rules: OcrRule[]; onSave: (r: OcrRule[]) => void }) {
  const [local, setLocal] = useState<OcrRule[]>(rules.length ? rules : [{ keywords: [] }]);

  const setKeywords = (i: number, kws: string[]) =>
    { setLocal((r) => r.map((rule, idx) => idx === i ? { ...rule, keywords: kws } : rule)); };
  const addRule = () => { setLocal((r) => [...r, { keywords: [] }]); };
  const removeRule = (i: number) => { setLocal((r) => r.filter((_, idx) => idx !== i)); };

  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      {local.map((rule, i) => (
        <Space key={`rule-edit-${String(i)}`} style={{ width: '100%' }}>
          <Select
            mode="tags" value={rule.keywords} style={{ minWidth: 300 }}
            onChange={(v) => { setKeywords(i, v); }}
            tokenSeparators={[',']} placeholder="关键词（任一出现即识别）"
          />
          <Button danger icon={<DeleteOutlined />} onClick={() => { removeRule(i); }} disabled={local.length === 1} />
        </Space>
      ))}
      <Space>
        <Button icon={<PlusOutlined />} onClick={addRule}>添加规则行</Button>
        <Button type="primary" onClick={() => { onSave(local.filter((r) => r.keywords.length > 0)); }}>保存</Button>
      </Space>
    </Space>
  );
}
