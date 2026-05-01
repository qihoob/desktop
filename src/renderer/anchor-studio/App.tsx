import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, Form, Input, Select, Space, Tabs, message } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import { AnnotateTab } from './tab-annotate/AnnotateTab';
import { PackTab } from './tab-pack/PackTab';
import { RecorderWorkbench } from './RecorderWorkbench';
import { InstalledPacksTab } from './InstalledPacksTab';
import { AtomLibraryTab } from './AtomLibraryTab';
import { useStudioStore } from './store';
import { ID_VALIDATION_RULE } from './constants';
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
          Anchor Studio
        </span>

        <Select
          placeholder="选择 Group"
          value={activeGroupId}
          onChange={(id: string) => { void syncActiveGroup(id); }}
          options={groups.map((g) => ({ value: g.id, label: `${g.displayName} (${g.type})` }))}
          style={{ width: 240 }}
          size="small"
        />

        <Button size="small" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          新建 Group
        </Button>

        {activeGroup && (
          <span style={{ marginLeft: 8, fontSize: 12, color: COLOR.textTertiary }}>
            {activeGroup.type === 'native_app' ? '🖥️ 桌面应用' : '🌐 内嵌网页'}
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
          onChange={(key) => setActiveStudioTab(key as StudioTabKey)}
          tabBarStyle={{ background: COLOR.bgSurface, marginBottom: 0, paddingLeft: 16 }}
          items={[
            {
              key: 'installed-packs',
              label: '📦 已安装包',
              children: <InstalledPacksTab />,
            },
            {
              key: 'recording-workbench',
              label: '🎬 录制工作台',
              children: (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <Alert
                    type="info"
                    showIcon
                    message="批次 1 正在接入录制工作台"
                    description="当前已接入 recorder worker 的开始/停止和事件流，下面继续复用 legacy Pack 编辑能力作为工作台骨架，下一步把捕获事件落成线性 Pack 步骤。"
                    style={{ margin: 12, marginBottom: 0, flexShrink: 0 }}
                  />
                  <div style={{ flex: 0, minHeight: 320, paddingTop: 12, borderBottom: `1px solid ${COLOR.borderDefault}` }}>
                    <RecorderWorkbench onRecordingStart={onRecordingStart} />
                  </div>
                  <div style={{ flex: 1, minHeight: 0, paddingTop: 12 }}>
                    <PackTab />
                  </div>
                </div>
              ),
            },
            {
              key: 'atom-library',
              label: '🧱 原子库',
              children: <AtomLibraryTab />,
            },
            {
              key: 'legacy-annotate',
              label: '📐 手动标注(legacy)',
              children: (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <Alert
                    type="warning"
                    showIcon
                    message="Legacy 手动标注"
                    description="保留现有 coord-map / states 标注链路，后续从录制步骤单向跳转到这里做精调。"
                    style={{ margin: 12, marginBottom: 0, flexShrink: 0 }}
                  />
                  <div style={{ flex: 1, minHeight: 0, paddingTop: 12 }}>
                    <AnnotateTab />
                  </div>
                </div>
              ),
            },
          ]}
        />
      ) : (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLOR.textTertiary }}>
          <Space direction="vertical" align="center">
            <span>请先选择或创建一个 Group</span>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建 Group</Button>
          </Space>
        </div>
      )}

      <CreateGroupModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={syncActiveGroup} />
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
    void message.success(`Group "${meta.displayName}" 已创建`);
    form.resetFields();
    onClose();
  };

  return (
    <Modal open={open} onCancel={onClose} onOk={handleOk} title="新建 Group" okText="创建">
      <Form form={form} layout="vertical" size="small" style={{ marginTop: 12 }}>
        <Form.Item name="id" label="分组标识" rules={[{ required: true, ...ID_VALIDATION_RULE }]}>
          <Input placeholder="wechat / xhs-web" />
        </Form.Item>
        <Form.Item name="displayName" label="显示名称" rules={[{ required: true }]}>
          <Input placeholder="微信 / 小红书" />
        </Form.Item>
        <Form.Item name="type" label="类型" initialValue="native_app" rules={[{ required: true }]}>
          <Select options={[
            { value: 'native_app', label: '🖥️ native_app — 桌面应用（Win32 + OCR）' },
            { value: 'embedded_web', label: '🌐 embedded_web — 内嵌网页（BrowserView）' },
          ]} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
