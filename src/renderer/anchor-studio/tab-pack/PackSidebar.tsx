import React, { useState } from 'react';
import { Button, List, Modal, Form, Input, Select, Popconfirm } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { deleteStudioPack, saveStudioPack } from '../api';
import { useStudioStateOptions } from '../hooks';
import { useStudioStore } from '../store';
import type { PackDef } from '../types';
import { ID_VALIDATION_RULE } from '../constants';
import { COLOR } from '../../styles/theme';

export function PackSidebar(): React.ReactElement {
  const packs = useStudioStore((state) => state.packs);
  const activePackId = useStudioStore((state) => state.activePackId);
  const setActivePack = useStudioStore((state) => state.setActivePack);
  const addPack = useStudioStore((state) => state.addPack);
  const removePack = useStudioStore((state) => state.removePack);
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm();

  const handleCreate = async () => {
    const values = await form.validateFields() as { id: string; name: string; triggerState?: string };
    const pack: PackDef = { id: values.id, name: values.name, triggerState: values.triggerState, steps: [] };
    addPack(pack);
    await saveStudioPack(pack);
    form.resetFields();
    setCreateOpen(false);
  };

  const stateOptions = useStudioStateOptions();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', borderRight: `1px solid ${COLOR.borderDefault}`, width: 200, flexShrink: 0 }}>
      <div style={{ padding: '8px 12px', borderBottom: `1px solid ${COLOR.borderDefault}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: COLOR.textSecondary, fontSize: 12 }}>操作目标 ({packs.length})</span>
        <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { setCreateOpen(true); }}>新建</Button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        <List
          size="small"
          dataSource={packs}
          renderItem={(pack) => (
            <List.Item
              style={{
                padding: '6px 12px',
                background: pack.id === activePackId ? COLOR.bgHover : 'transparent',
                cursor: 'pointer',
              }}
              onClick={() => { setActivePack(pack.id); }}
              extra={null}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: COLOR.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {pack.name}
                </div>
                <div style={{ fontSize: 11, color: COLOR.textTertiary }}>{pack.steps.length} 步骤</div>
              </div>
              <Popconfirm
                title="删除操作目标？"
                onConfirm={(e) => {
                  e?.stopPropagation();
                  void deleteStudioPack(pack.id).then(() => { removePack(pack.id); });
                }}
                onCancel={(e) => e?.stopPropagation()}
              >
                <Button
                  size="small" type="text" danger icon={<DeleteOutlined />}
                  style={{ flexShrink: 0 }}
                  onClick={(e) => { e.stopPropagation(); }}
                />
              </Popconfirm>
            </List.Item>
          )}
        />
      </div>

      <Modal open={createOpen} onCancel={() => { setCreateOpen(false); }} onOk={() => { void handleCreate(); }} title="新建操作目标" okText="创建">
        <Form form={form} layout="vertical" size="small" style={{ marginTop: 12 }}>
          <Form.Item name="id" label="标识" rules={[{ required: true, ...ID_VALIDATION_RULE }]}>
            <Input placeholder="发送消息 / 关注用户" />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input placeholder="发送消息 / 关注用户" />
          </Form.Item>
          <Form.Item name="triggerState" label="触发状态（可选）">
            <Select options={stateOptions} allowClear placeholder="在哪个状态下触发" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
