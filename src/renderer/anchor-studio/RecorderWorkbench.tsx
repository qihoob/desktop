import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, List, Select, Space, Tag, message } from 'antd';
import { EditOutlined, CaretRightOutlined } from '@ant-design/icons';
import { captureStudioFingerprint, exportStudioDocs, getNextSelectedSessionId, listStudioSessions, runStudioPack, saveStudioPack } from './api';
import { useStudioStore } from './store';
import type { RecorderStep } from '@shared/anchor-studio-recorder';
import type { AnchorDef, PackDef, PackStep } from './types';
import { COLOR } from '../styles/theme';

interface SessionOption {
  sessionId: string;
  label: string;
  groupId: string;
}

function normalizeRecordedKey(key: string | undefined): string | null {
  if (!key) return null;
  if (key === 'Key.enter') return 'Enter';
  if (key === 'Key.tab') return 'Tab';
  if (key === 'Key.esc' || key === 'Key.escape') return 'Escape';
  if (key === 'Key.backspace') return 'Backspace';
  if (key === 'Key.delete') return 'Delete';
  return null;
}

function buildPackFromRecording(recordedSteps: RecorderStep[], packId: string): {
  anchors: AnchorDef[];
  steps: PackStep[];
  skipped: number;
  previewAnchors: Array<AnchorDef | null>;
} {
  const anchors: AnchorDef[] = [];
  const steps: PackStep[] = [];
  const previewAnchors: Array<AnchorDef | null> = [];
  let lastAnchor: AnchorDef | null = null;
  let skipped = 0;

  for (const step of recordedSteps) {
    if (step.type === 'click' && typeof step.x === 'number' && typeof step.y === 'number') {
      const anchor = { id: `${packId}_click_${String(step.seq).padStart(3, '0')}`, type: 'Point', x: step.x, y: step.y } satisfies AnchorDef;
      anchors.push(anchor);
      previewAnchors.push(anchor);
      steps.push({ id: `step_${step.seq}`, type: 'click', anchorId: anchor.id, label: `点击 ${step.seq}` });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'scroll' && typeof step.x === 'number' && typeof step.y === 'number') {
      const anchor = { id: `${packId}_scroll_${String(step.seq).padStart(3, '0')}`, type: 'Point', x: step.x, y: step.y } satisfies AnchorDef;
      anchors.push(anchor);
      previewAnchors.push(anchor);
      steps.push({
        id: `step_${step.seq}`,
        type: 'scroll',
        anchorId: anchor.id,
        label: `滚动 ${step.seq}`,
        direction: step.direction ?? 'down',
        amount: step.amount ?? 1,
      });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'input') {
      if (!lastAnchor || !step.text) {
        previewAnchors.push(null);
        skipped += 1;
        continue;
      }
      previewAnchors.push(lastAnchor);
      const previous = steps[steps.length - 1];
      if (previous?.type === 'input' && previous.anchorId === lastAnchor.id) {
        previous.text = `${previous.text ?? ''}${step.text}`;
      } else {
        steps.push({
          id: `step_${step.seq}`,
          type: 'input',
          anchorId: lastAnchor.id,
          label: `输入 ${step.seq}`,
          text: step.text,
          clearFirst: false,
        });
      }
      continue;
    }

    if (step.type === 'key') {
      previewAnchors.push(null);
      const key = normalizeRecordedKey(step.key);
      if (!key) {
        skipped += 1;
        continue;
      }
      steps.push({ id: `step_${step.seq}`, type: 'pressKey', key, label: `按键 ${key}` });
      continue;
    }

    previewAnchors.push(null);
    skipped += 1;
  }

  return { anchors, steps, skipped, previewAnchors };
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

  const recordingPreview = useMemo(() => buildPackFromRecording(steps, 'recording_preview'), [steps]);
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
    let restoredTargetWindow = false;
    try {
      clearRecordedSteps();
      await window.electronAPI.invoke('session:set-active', selectedSessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      restoredTargetWindow = true;
      const next = await window.electronAPI.invoke('as:recorder-start', selectedSessionId) as RecorderStatus;
      setRecorderStatus(next);
      void message.success('录制已开始，请在微信窗口操作');
      onRecordingStart?.();
    } catch (error) {
      if (restoredTargetWindow) {
        void window.electronAPI.invoke('session:hide-for-overlay');
      }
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

  const handleImportAsPack = async () => {
    if (steps.length === 0) {
      void message.warning('还没有可导入的录制事件');
      return;
    }
    setImporting(true);
    try {
      const packId = `recorded_${Date.now()}`;
      const packName = `录制流程 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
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
        void message.warning('录制事件暂时还不足以生成流程包');
        return;
      }
      addAnchors(packAnchors);
      let startFingerprint: PackDef['startFingerprint'];
      try {
        startFingerprint = selectedSessionId
          ? (await captureStudioFingerprint(selectedSessionId)) ?? undefined
          : undefined;
      } catch (e) {
        console.warn('[RecorderWorkbench] captureFingerprint failed, continuing without start fingerprint:', e);
      }
      const pack: PackDef = {
        id: packId,
        name: packName,
        startFingerprint,
        steps: packSteps,
      };
      addPack(pack);
      await saveStudioPack(pack);
      void message.success(skipped > 0 ? `已生成 Pack，忽略 ${skipped} 个暂不支持事件` : '已生成线性 Pack');
      // Non-fatal: export group docs after pack is safely persisted
      try {
        await exportStudioDocs(getExportData());
      } catch (e) {
        console.warn('[RecorderWorkbench] exportStudioDocs failed, pack saved but coord-map/states not exported:', e);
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
      void message.warning('请先生成或选择一个 Pack');
      return;
    }
    setRunningPackId(activePackId);
    try {
      await runStudioPack(selectedSessionId, activePackId, {});
      void message.success('当前 Pack 测试通过');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setRunningPackId(null);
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
          onChange={(value) => setSelectedSessionId(value)}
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
        <Button size="small" onClick={() => void handleImportAsPack()} loading={importing} disabled={status.state === 'recording' || steps.length === 0}>
          生成 Pack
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
          测试当前 Pack
        </Button>
        <Tag color={status.state === 'recording' ? 'green' : 'default'} style={{ marginInlineStart: 8 }}>
          {status.state === 'recording' ? '录制中' : '空闲'}
        </Tag>
        <span style={{ fontSize: 12, color: COLOR.textTertiary }}>步骤数：{status.stepCount}</span>
      </div>

      <div style={{ padding: 16, flexShrink: 0 }}>
        <Alert
          type={status.lastError ? 'error' : 'info'}
          showIcon
          message={status.lastError ? 'Recorder Worker 出错' : 'Recorder Worker 骨架已接入'}
          description={status.lastError ?? (status.bounds
            ? `当前绑定区域：left=${status.bounds.left}, top=${status.bounds.top}, width=${status.bounds.width}, height=${status.bounds.height}；停止后可直接生成线性 Pack。`
            : '当前阶段已支持开始/停止、事件导入、起点 fingerprint 捕获，以及对当前 Pack 的最小测试运行闭环。')}
        />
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
                    legacy 精调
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
    </div>
  );
}
