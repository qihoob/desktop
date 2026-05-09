import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, List, Modal, Select, Space, Tag, message } from 'antd';
import { EditOutlined, CaretRightOutlined } from '@ant-design/icons';
import { captureStudioFingerprint, exportStudioDocs, getNextSelectedSessionId, listStudioSessions, runStudioPack, saveStudioPack } from './api';
import { useStudioStore } from './store';
import { buildPackFromRecording } from './recording-utils';
import type { RecorderStatus } from '@shared/anchor-studio-recorder';
import type { AnchorDef, PackDef } from './types';
import { COLOR } from '../styles/theme';

interface SessionOption {
  sessionId: string;
  label: string;
  groupId: string;
}

interface Props {
  onRecordingStart?: () => void;
}

export function RecorderWorkbench({ onRecordingStart }: Props): React.ReactElement {
  const addAnchor = useStudioStore((state) => state.addAnchor);
  const addAnchors = useStudioStore((state) => state.addAnchors);
  const addPack = useStudioStore((state) => state.addPack);
  const getExportData = useStudioStore((state) => state.getExportData);
  const jumpToLegacyAnnotate = useStudioStore((state) => state.jumpToLegacyAnnotate);
  const activePackId = useStudioStore((state) => state.activePackId);
  const anchors = useStudioStore((state) => state.anchors);
  const status = useStudioStore((state) => state.recorderStatus);
  const steps = useStudioStore((state) => state.recordedSteps);
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const setRecorderStatus = useStudioStore((state) => state.setRecorderStatus);
  const addRecordedStep = useStudioStore((state) => state.addRecordedStep);
  const clearRecordedSteps = useStudioStore((state) => state.clearRecordedSteps);
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [runningPackId, setRunningPackId] = useState<string | null>(null);
  const [namingOpen, setNamingOpen] = useState(false);
  const [pendingPackName, setPendingPackName] = useState('');

  useEffect(() => {
    void (async () => {
      const all = await listStudioSessions();
      const active = all.filter((session) => session.state === 'active' || session.state === 'parked');
      setSessions(active.map(({ sessionId, label, groupId }) => ({ sessionId, label, groupId })));
      setSelectedSessionId((prev) => getNextSelectedSessionId(active, prev));
    })();
  }, [activeGroupId]);

  // Listen to real-time recorder status updates from the Python worker
  useEffect(() => {
    return window.electronAPI.on('as:recorder-status', (next: unknown) => {
      setRecorderStatus(next as RecorderStatus);
    });
  }, [setRecorderStatus]);

  // Listen to captured steps from the Python worker
  useEffect(() => {
    return window.electronAPI.on('as:recorder-step', (step: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      addRecordedStep(step as RecorderStep);
    });
  }, [addRecordedStep]);

  // Keep session list in sync
  useEffect(() => {
    return window.electronAPI.on('sessions:update', (updated: unknown) => {
      const all = updated as Array<{ sessionId: string; label: string; groupId: string; state: string }>;
      const active = all.filter((s) => s.state === 'active' || s.state === 'parked');
      setSessions(active.map(({ sessionId, label, groupId }) => ({ sessionId, label, groupId })));
      setSelectedSessionId((prev) => getNextSelectedSessionId(active, prev));
    });
  }, []);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.sessionId === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const recordingPreview = useMemo(() => buildPackFromRecording(steps, 'recording_preview', status?.dpiScale), [steps, status?.dpiScale]);
  const storedAnchorsById = useMemo(() => {
    const map = new Map<string, AnchorDef>();
    for (const stateAnchors of Object.values(anchors)) {
      for (const anchor of Object.values(stateAnchors)) map.set(anchor.id, anchor);
    }
    return map;
  }, [anchors]);

  const handleStart = async () => {
    if (!selectedSessionId) {
      void message.warning('请先选择一个已锁定会话');
      return;
    }
    setBusy(true);
    try {
      clearRecordedSteps();
      const next = await window.electronAPI.invoke('as:recorder-start', selectedSessionId) as RecorderStatus;
      setRecorderStatus(next);
      // App.tsx closes the studio modal automatically when recorderState turns
      // 'recording' — that ordering ensures the needsOverlay useEffect already
      // sees state='recording' and skips its restore-after-overlay call.
      onRecordingStart?.();
    } catch (error) {
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      const next = await window.electronAPI.invoke('as:recorder-stop') as RecorderStatus;
      setRecorderStatus(next);
      void message.success('录制已停止');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleImportAsPack = async (customName?: string) => {
    if (steps.length === 0) {
      void message.warning('还没有可导入的录制事件');
      return;
    }
    setImporting(true);
    try {
      const packId = `recorded_${String(Date.now())}`;
      const packName = (customName ?? '').trim() || `录制流程 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
      const skipped = recordingPreview.skipped;
      const previewAnchors = recordingPreview.anchors.map((anchor) => storedAnchorsById.get(anchor.id) ?? anchor);
      const anchorIdMap = new Map<string, string>();
      const packAnchors = previewAnchors.map((anchor, index) => {
        const nextId = `${packId}_anchor_${String(index + 1).padStart(3, '0')}`;
        anchorIdMap.set(anchor.id, nextId);
        return { ...anchor, id: nextId };
      });
      const packSteps = recordingPreview.steps.map((step) => ({
        ...step,
        anchorId: step.anchorId ? anchorIdMap.get(step.anchorId) ?? step.anchorId : undefined,
      }));
      if (packSteps.length === 0) {
        void message.warning('录制事件暂时还不足以生成操作目标');
        return;
      }
      addAnchors(packAnchors);
      let startFingerprint: PackDef['startFingerprint'];
      try {
        startFingerprint = selectedSessionId
          ? (await captureStudioFingerprint(selectedSessionId)) ?? undefined
          : undefined;
      } catch (e) {
        console.warn('[RecorderWorkbench] captureFingerprint failed, continuing without start fingerprint:', e); /* eslint-disable-line no-console */
      }
      const pack: PackDef = {
        id: packId,
        name: packName,
        startFingerprint,
        ...(recordingPreview.recordedDpiScale !== undefined ? { recordedDpiScale: recordingPreview.recordedDpiScale } : {}),
        steps: packSteps,
      };
      addPack(pack);
      await saveStudioPack(pack);
      void message.success(skipped > 0 ? `已生成操作目标，忽略 ${String(skipped)} 个暂不支持事件` : '已生成操作目标');
      // Non-fatal: export group docs after pack is safely persisted
      try {
        await exportStudioDocs(getExportData());
      } catch (e) {
        console.warn('[RecorderWorkbench] exportStudioDocs failed, pack saved but coord-map/states not exported:', e); /* eslint-disable-line no-console */
      }
    } catch (error) {
      void message.error(String(error));
    } finally {
      setImporting(false);
    }
  };

  const handleRunCurrentPack = async () => {
    if (!selectedSessionId) {
      void message.warning('请先选择一个已锁定会话');
      return;
    }
    if (!activePackId) {
      void message.warning('请先生成或选择一个操作目标');
      return;
    }
    setRunningPackId(activePackId);
    try {
      // Hide studio so WeChat can receive focus and hardware input during the run.
      await window.electronAPI.invoke('session:set-active', selectedSessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      onRecordingStart?.();
      await runStudioPack(selectedSessionId, activePackId, {});
      void message.success('当前操作目标测试通过');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setRunningPackId(null);
      // Return to studio after pack finishes (success or error).
      void window.electronAPI.invoke('as:overlay-open-studio');
    }
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '12px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`,
        flexShrink: 0,
      }}>
        <Select
          placeholder="选择已锁定会话"
          value={selectedSessionId}
          onChange={(value) => { setSelectedSessionId(value); }}
          options={sessions.map((session) => ({ value: session.sessionId, label: `${session.label} (${session.groupId})` }))}
          style={{ width: 280 }}
          size="small"
        />
        <Button type="primary" size="small" onClick={() => void handleStart()} loading={busy} disabled={!selectedSession || status.state === 'recording'}>
          开始录制
        </Button>
        <Button size="small" onClick={() => void handleStop()} loading={busy} disabled={status.state !== 'recording'}>
          停止录制
        </Button>
        <Button size="small" onClick={() => { setPendingPackName(`录制操作 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`); setNamingOpen(true); }} loading={importing} disabled={status.state === 'recording' || steps.length === 0}>
          生成操作目标
        </Button>
        <Button
          size="small"
          type="primary"
          ghost
          icon={<CaretRightOutlined />}
          onClick={() => void handleRunCurrentPack()}
          loading={runningPackId !== null}
          disabled={status.state === 'recording' || !activePackId || !selectedSession}
        >
          测试当前操作目标
        </Button>
        <Tag color={status.state === 'recording' ? 'green' : 'default'} style={{ marginInlineStart: 8 }}>
          {status.state === 'recording' ? '录制中' : '空闲'}
        </Tag>
        <span style={{ fontSize: 12, color: COLOR.textTertiary }}>步骤数：{status.stepCount}</span>
      </div>

      <div style={{ padding: '4px 16px', flexShrink: 0 }}>
        {status.lastError ? (
          <span style={{ fontSize: 12, color: '#ff4d4f' }}>⚠ 录制异常：{status.lastError}</span>
        ) : status.bounds ? (
          <span style={{ fontSize: 12, color: COLOR.textTertiary }}>
            绑定区域 {status.bounds.left},{status.bounds.top} {status.bounds.width}x{status.bounds.height} · 步骤 {status.stepCount}
          </span>
        ) : (
          <span style={{ fontSize: 12, color: COLOR.textTertiary }}>点击「开始录制」后在目标窗口操作，停止后可生成操作目标并测试。<span style={{ color: '#faad14' }}>⚠ 录制文字输入请使用 Ctrl+V 粘贴，直接打字无法被正确捕获。</span></span>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '0 16px 16px' }}>
        <List
          size="small"
          locale={{ emptyText: '开始录制后，这里会实时显示捕获到的事件。' }}
          dataSource={steps}
          renderItem={(step, index) => {
            const anchor = recordingPreview.previewAnchors[index];
            return (
              <List.Item
                actions={anchor ? [
                  <Button
                    key="legacy"
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      if (!storedAnchorsById.has(anchor.id)) addAnchor(anchor);
                      jumpToLegacyAnnotate(anchor.id);
                    }}
                  >
                    精调
                  </Button>,
                ] : undefined}
              >
                <Space size={12} wrap>
                  <Tag color="blue">{step.seq}</Tag>
                  <Tag>{step.type}</Tag>
                  {typeof step.x === 'number' && typeof step.y === 'number' && <span>x={step.x}, y={step.y}</span>}
                  {step.text && <span>text={JSON.stringify(step.text)}</span>}
                  {step.key && <span>key={step.key}</span>}
                  {step.direction && <span>{step.direction} × {step.amount ?? 1}</span>}
                  {anchor && <Tag color="purple">{anchor.id}</Tag>}
                </Space>
              </List.Item>
            );
          }}
        />
      </div>

      <Modal
        title="命名操作目标"
        open={namingOpen}
        onOk={() => { setNamingOpen(false); void handleImportAsPack(pendingPackName); }}
        onCancel={() => { setNamingOpen(false); }}
        okText="确认生成"
        cancelText="取消"
        destroyOnHidden
      >
        <div style={{ marginBottom: 8 }}>
          <span style={{ fontSize: 12, color: COLOR.textTertiary }}>请输入操作目标名称，支持汉字，便于后续识别和管理。</span>
        </div>
        <Input
          placeholder="例如：客户搜索与发消息流程"
          value={pendingPackName}
          onChange={(e) => { setPendingPackName(e.target.value); }}
          onPressEnter={() => { setNamingOpen(false); void handleImportAsPack(pendingPackName); }}
          maxLength={100}
          showCount
        />
      </Modal>
    </div>
  );
}
