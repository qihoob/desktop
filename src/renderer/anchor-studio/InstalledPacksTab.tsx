import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, List, Select, Space, Tag, Typography, message } from 'antd';
import { CaretRightOutlined, PauseOutlined, StopOutlined } from '@ant-design/icons';
import {
  getNextSelectedSessionId,
  listStudioSessions,
  loadStudioPacks,
  runStudioPack,
  stopStudioPack,
  toggleStudioPackPause,
  type StudioSession,
} from './api';
import { useStudioStore } from './store';
import { COLOR } from '../styles/theme';

export function InstalledPacksTab(): React.ReactElement {
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const packs = useStudioStore((state) => state.packs);
  const setPacks = useStudioStore((state) => state.setPacks);
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  useEffect(() => {
    if (!activeGroupId) return;
    void loadStudioPacks().then(setPacks).catch(() => {
      void message.error('加载 Pack 列表失败');
    });
  }, [activeGroupId, setPacks]);

  useEffect(() => {
    if (!activeGroupId) {
      setSessions([]);
      setSelectedSessionId(null);
      return;
    }
    void listStudioSessions().then((all) => {
      const next = all.filter((session) => session.groupId === activeGroupId);
      setSessions(next);
      setSelectedSessionId((prev) => getNextSelectedSessionId(next, prev));
    }).catch(() => {
      void message.error('加载会话列表失败');
    });
  }, [activeGroupId]);

  useEffect(() => {
    const unsubscribe = window.electronAPI.on('sessions:update', (updated) => {
      const next = (updated as StudioSession[]).filter((session) => session.groupId === activeGroupId);
      setSessions(next);
      setSelectedSessionId((prev) => getNextSelectedSessionId(next, prev));
    });
    return unsubscribe;
  }, [activeGroupId]);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.sessionId === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const handleRun = async (packId: string) => {
    if (!selectedSessionId) {
      void message.warning('请先选择一个会话');
      return;
    }
    setRunning(packId);
    try {
      await runStudioPack(selectedSessionId, packId, {});
      void message.success('Pack 执行完成');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setRunning(null);
    }
  };

  const handleStop = async () => {
    if (!selectedSessionId) return;
    await stopStudioPack(selectedSessionId);
  };

  const handleTogglePause = async () => {
    if (!selectedSessionId || !selectedSession) return;
    await toggleStudioPackPause(selectedSessionId, selectedSession.packStatus !== 'paused');
  };

  const selectedStatus = selectedSession?.packStatus ?? 'idle';

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: 16, paddingBottom: 0, flexShrink: 0 }}>
        <Alert
          type="info"
          showIcon
          message="已安装包运行入口"
          description="这里直接复用现有 Pack Runtime；可以选会话、执行 packs-v2/legacy 包，并在运行中暂停或停止。"
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', flexShrink: 0 }}>
        <Select
          placeholder="选择会话"
          value={selectedSessionId}
          onChange={(value) => setSelectedSessionId(value)}
          options={sessions.map((session) => ({ value: session.sessionId, label: `${session.label} (${session.groupId})` }))}
          style={{ width: 280 }}
          size="small"
        />
        <Tag color={selectedStatus === 'running' ? 'green' : selectedStatus === 'paused' ? 'gold' : selectedStatus === 'error' ? 'red' : 'default'}>
          {selectedStatus === 'running' ? '执行中' : selectedStatus === 'paused' ? '已暂停' : selectedStatus === 'error' ? '异常' : '空闲'}
        </Tag>
        {selectedSession?.currentPackage && <Typography.Text type="secondary">当前：{selectedSession.currentPackage}</Typography.Text>}
        <div style={{ flex: 1 }} />
        <Button size="small" icon={<PauseOutlined />} disabled={!selectedSession || (selectedStatus !== 'running' && selectedStatus !== 'paused')} onClick={() => void handleTogglePause()}>
          {selectedStatus === 'paused' ? '恢复' : '暂停'}
        </Button>
        <Button size="small" danger icon={<StopOutlined />} disabled={!selectedSession || (selectedStatus !== 'running' && selectedStatus !== 'paused')} onClick={() => void handleStop()}>
          停止
        </Button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '0 16px 16px' }}>
        <List
          locale={{ emptyText: activeGroupId ? '当前 Group 还没有可运行的 Pack。' : '请先选择 Group。' }}
          dataSource={packs}
          renderItem={(pack) => (
            <List.Item
              actions={[
                <Button
                  key="run"
                  type="primary"
                  size="small"
                  icon={<CaretRightOutlined />}
                  loading={running === pack.id}
                  disabled={!selectedSession || selectedStatus === 'running'}
                  onClick={() => void handleRun(pack.id)}
                >
                  运行
                </Button>,
              ]}
            >
              <Space direction="vertical" size={2} style={{ width: '100%' }}>
                <Space size={8} wrap>
                  <span style={{ fontWeight: 600, color: COLOR.textPrimary }}>{pack.name}</span>
                  <Tag>{pack.id}</Tag>
                  {pack.triggerState && <Tag color="purple">起点 {pack.triggerState}</Tag>}
                  {pack.expectedEndState && <Tag color="cyan">终点 {pack.expectedEndState}</Tag>}
                </Space>
                <span style={{ fontSize: 12, color: COLOR.textTertiary }}>
                  {pack.description || `${pack.steps.length} 个步骤`}
                </span>
              </Space>
            </List.Item>
          )}
        />
      </div>
    </div>
  );
}
