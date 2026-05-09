import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Modal, Form, Input, Select, Space, Tabs, message } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import { AnnotateTab } from './tab-annotate/AnnotateTab';
import { PackTab } from './tab-pack/PackTab';
import { RecorderWorkbench } from './RecorderWorkbench';
import { OperationTargetTab } from './OperationTargetTab';
import { useStudioStore } from './store';
import { GROUP_TYPE_OPTIONS, ID_VALIDATION_RULE, groupTypeLabel } from './constants';
import { createStudioGroup, listStudioGroups, loadStudioAtoms, loadStudioGroupDocs, loadStudioPacks, setStudioActiveGroup } from './api';
import type { GroupMeta, StudioTabKey } from './types';
import { COLOR } from '../styles/theme';

interface Props {
  onClose?: () => void;
  onRecordingStart?: () => void;
}

export function App({ onClose, onRecordingStart }: Props): React.ReactElement {
  const groups = useStudioStore((state) => state.groups);
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const activeStudioTab = useStudioStore((state) => state.activeStudioTab);
  const setGroups = useStudioStore((state) => state.setGroups);
  const setActiveGroup = useStudioStore((state) => state.setActiveGroup);
  const setActiveStudioTab = useStudioStore((state) => state.setActiveStudioTab);
  const loadFromDisk = useStudioStore((state) => state.loadFromDisk);
  const setPacksStore = useStudioStore((state) => state.setPacks);
  const setAtomsStore = useStudioStore((state) => state.setAtoms);
  const [createOpen, setCreateOpen] = useState(false);
  const initialActiveGroupIdRef = useRef(activeGroupId);

  const syncActiveGroup = useCallback(async (groupId: string | null) => {
    if (groupId === useStudioStore.getState().activeGroupId) return;
    setActiveGroup(groupId);
    await setStudioActiveGroup(groupId);
    if (groupId) {
      const [docs, packs, atoms] = await Promise.all([
        loadStudioGroupDocs(),
        loadStudioPacks(),
        loadStudioAtoms(),
      ]);
      if (docs) loadFromDisk(docs.coordMap as never, docs.statesDoc as never);
      setPacksStore(packs);
      setAtomsStore(atoms);
    }
  }, [setActiveGroup, loadFromDisk, setPacksStore, setAtomsStore]);

  useEffect(() => {
    void (async () => {
      const nextGroups = await listStudioGroups();
      setGroups(nextGroups);
      const initialActiveGroupId = initialActiveGroupIdRef.current;
      const nextActiveGroupId = nextGroups.some((group) => group.id === initialActiveGroupId)
        ? initialActiveGroupId
        : nextGroups[0]?.id ?? null;
      await syncActiveGroup(nextActiveGroupId);
    })();
  }, [setGroups, syncActiveGroup]);

  const activeGroup = groups.find((g) => g.id === activeGroupId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: COLOR.bgBase, overflow: 'hidden' }}>
      <div style={{
        display: 'flex', alignItems: 'center', padding: '0 16px', height: 48,
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
        background: COLOR.bgSurface, gap: 8,
      }}>
        <span style={{ fontWeight: 700, fontSize: 15, color: COLOR.textPrimary, marginRight: 16 }}>
          操作目标工作室
        </span>

        <Select
          placeholder="选择应用"
          value={activeGroupId}
          onChange={(id: string) => { void syncActiveGroup(id); }}
          options={groups.map((g) => ({ value: g.id, label: `${g.displayName} (${groupTypeLabel(g.type)})` }))}
          style={{ width: 240 }}
          size="small"
        />

        <Button size="small" icon={<PlusOutlined />} onClick={() => { setCreateOpen(true); }}>
          新建应用
        </Button>

        {activeGroup && (
          <span style={{ marginLeft: 8, fontSize: 12, color: COLOR.textTertiary }}>
            {GROUP_TYPE_OPTIONS.find((o) => o.value === activeGroup.type)?.description ?? activeGroup.type}
          </span>
        )}

        <div style={{ flex: 1 }} />

        {onClose && (
          <Button size="small" icon={<CloseOutlined />} onClick={onClose}>
            返回主界面
          </Button>
        )}
      </div>

      {activeGroupId ? (
        <Tabs
          className="studio-tabs"
          activeKey={activeStudioTab}
          onChange={(key) => { setActiveStudioTab(key as StudioTabKey); }}
          tabBarStyle={{ background: COLOR.bgSurface, marginBottom: 0, paddingLeft: 16 }}
          items={[
            {
              key: 'installed-packs',
              label: '🎯 操作目标',
              children: <OperationTargetTab />,
            },
            {
              key: 'recording-workbench',
              label: '🎬 录制',
              children: (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <div style={{ fontSize: 12, color: COLOR.textTertiary, padding: '4px 16px', flexShrink: 0, borderBottom: `1px solid ${COLOR.borderDefault}` }}>
                    独立录制工具 · 录完可生成独立操作目标，或直接在「操作目标」标签页内录制。
                  </div>
                  <div style={{ flex: 1, minHeight: 0, borderBottom: `1px solid ${COLOR.borderDefault}` }}>
                    <RecorderWorkbench onRecordingStart={onRecordingStart} />
                  </div>
                  <div style={{ flex: 1, minHeight: 0 }}>
                    <PackTab />
                  </div>
                </div>
              ),
            },
            {
              key: 'legacy-annotate',
              label: '📐 坐标校准',
              children: (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <div style={{ fontSize: 12, color: COLOR.textTertiary, padding: '4px 16px', flexShrink: 0, borderBottom: `1px solid ${COLOR.borderDefault}` }}>
                    从录制步骤跳转至此可精调锚点坐标，修改后自动保存。
                  </div>
                  <div style={{ flex: 1, minHeight: 0 }}>
                    <AnnotateTab />
                  </div>
                </div>
              ),
            },
          ]}
        />
      ) : (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLOR.textTertiary }}>
          <Space orientation="vertical" align="center">
            <span>请先选择或创建一个应用</span>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setCreateOpen(true); }}>新建应用</Button>
          </Space>
        </div>
      )}

      <CreateGroupModal open={createOpen} onClose={() => { setCreateOpen(false); }} onCreated={syncActiveGroup} />
    </div>
  );
}

function CreateGroupModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (groupId: string) => Promise<void> }) {
  const setGroups = useStudioStore((state) => state.setGroups);
  const [form] = Form.useForm();

  const handleOk = async () => {
    const values = await form.validateFields() as { id: string; displayName: string; type: string };
    const meta: GroupMeta = { id: values.id, displayName: values.displayName, type: values.type as GroupMeta['type'] };
    await createStudioGroup(meta);
    const updated = await listStudioGroups();
    setGroups(updated);
    await onCreated(meta.id);
    void message.success(`分组 "${meta.displayName}" 已创建`);
    form.resetFields();
    onClose();
  };

  return (
    <Modal open={open} onCancel={onClose} onOk={() => { void handleOk(); }} title="新建应用" okText="创建">
      <Form form={form} layout="vertical" size="small" style={{ marginTop: 12 }}>
        <Form.Item name="id" label="应用标识" rules={[{ required: true, ...ID_VALIDATION_RULE }]}>
          <Input placeholder="wechat / xhs-web" />
        </Form.Item>
        <Form.Item name="displayName" label="显示名称" rules={[{ required: true }]}>
          <Input placeholder="微信 / 小红书" />
        </Form.Item>
        <Form.Item name="type" label="类型" initialValue="native_app" rules={[{ required: true }]}>
          <Select options={GROUP_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.description }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
