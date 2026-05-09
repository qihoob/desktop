import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, Tag, message } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import {
  exportStudioDocs, saveStudioPack, type StudioSession,
} from './api';
import { buildPackFromRecording } from './recording-utils';
import { useStudioStore } from './store';
import type { PackDef, PackSegment } from './types';
import { STEP_TYPE_CN, stepDisplayLabel } from './segment-utils';
import { COLOR } from '../styles/theme';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

interface Props {
  pack: PackDef;
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onDone: () => void;
  onCancel: () => void;
  /** When provided, re-records this existing segment (overwrites its steps). */
  existingSegment?: PackSegment;
}

// PRD 14 §6.3-6.4 — single-state ("都一样") segment recording. The user:
//   1) names the segment (e.g. "点击通讯录按钮")
//   2) prepares the target window state, clicks "我准备好了"
//   3) clicks 开始录制 → does the action in the target app
//   4) clicks 完成此环节 → steps written to pack + new linear segment created.
type Stage = 'name' | 'prepare' | 'recording' | 'done';

export function LinearSegmentRecorder({
  pack, sessions, selectedSessionId, onSessionChange, onDone, onCancel, existingSegment,
}: Props): React.ReactElement {
  const addAnchors = useStudioStore((state) => state.addAnchors);
  const updatePack = useStudioStore((state) => state.updatePack);
  const packs = useStudioStore((state) => state.packs);
  const getExportData = useStudioStore((state) => state.getExportData);
  const status = useStudioStore((state) => state.recorderStatus);
  const steps = useStudioStore((state) => state.recordedSteps);
  const setRecorderStatus = useStudioStore((state) => state.setRecorderStatus);
  const addRecordedStep = useStudioStore((state) => state.addRecordedStep);
  const clearRecordedSteps = useStudioStore((state) => state.clearRecordedSteps);

  const isReRecord = Boolean(existingSegment);
  const [stage, setStage] = useState<Stage>(isReRecord ? 'prepare' : 'name');
  const [segmentName, setSegmentName] = useState(existingSegment?.name ?? '');
  const [busy, setBusy] = useState(false);

  const selectedSession = sessions.find((s) => s.sessionId === selectedSessionId);
  const isRecording = status.state === 'recording';

  const segmentId = useMemo(
    () => `seg_${String(Date.now())}_${Math.random().toString(36).slice(2, 7)}`,
    [],
  );
  const stepIdPrefix = useMemo(() => `${pack.id}_${segmentId}`, [pack.id, segmentId]);
  const recordingPreview = useMemo(
    () => buildPackFromRecording(steps, stepIdPrefix),
    [steps, stepIdPrefix],
  );

  useEffect(() => {
    return window.electronAPI.on('as:recorder-status', (next: unknown) => {
      setRecorderStatus(next as RecorderStatus);
    });
  }, [setRecorderStatus]);

  useEffect(() => {
    return window.electronAPI.on('as:recorder-step', (step: unknown) => {
      addRecordedStep(step as RecorderStep);
    });
  }, [addRecordedStep]);

  const handleStart = async () => {
    if (!selectedSessionId) { void message.warning('请先选择一个已锁定会话'); return; }
    if (!segmentName.trim()) { void message.warning('请先给这个环节起个名字'); return; }
    setBusy(true);
    try {
      clearRecordedSteps();
      // Surface segment context to the floating console (PRD 14 §6.4).
      await window.electronAPI.invoke('as:recorder-set-context', {
        targetName: pack.name,
        segmentName: segmentName.trim(),
      });
      await window.electronAPI.invoke('session:set-active', selectedSessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      const next = await window.electronAPI.invoke('as:recorder-start', selectedSessionId) as RecorderStatus;
      setRecorderStatus(next);
      setStage('recording');
      void message.success('录制已开始，请在目标窗口操作');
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
      setStage('done');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSegment = async () => {
    if (recordingPreview.steps.length === 0) {
      void message.warning('还没有可保存的步骤');
      return;
    }
    setBusy(true);
    try {
      addAnchors(recordingPreview.anchors);
      const currentPack = packs.find((p) => p.id === pack.id);
      if (!currentPack) return;

      let updatedSteps = currentPack.steps;
      let updatedSegments = currentPack.segments ?? [];

      if (existingSegment) {
        // Re-record mode — remove old steps and replace the existing segment in-place.
        const oldStepIds = new Set(existingSegment.stepIds ?? []);
        updatedSteps = [
          ...currentPack.steps.filter((s) => !oldStepIds.has(s.id)),
          ...recordingPreview.steps,
        ];
        const updatedSeg: PackSegment = {
          ...existingSegment,
          name: segmentName.trim(),
          stepIds: recordingPreview.steps.map((s) => s.id),
        };
        updatedSegments = updatedSegments.map((s) => (s.id === existingSegment.id ? updatedSeg : s));
      } else {
        // New segment mode.
        const newSegment: PackSegment = {
          id: segmentId,
          name: segmentName.trim(),
          type: 'linear',
          stepIds: recordingPreview.steps.map((s) => s.id),
        };
        updatedSteps = [...currentPack.steps, ...recordingPreview.steps];
        updatedSegments = [...updatedSegments, newSegment];
      }

      updatePack(pack.id, { steps: updatedSteps, segments: updatedSegments });
      await saveStudioPack({ ...currentPack, steps: updatedSteps, segments: updatedSegments });
      try { await exportStudioDocs(getExportData()); } catch { /* non-fatal */ }
      clearRecordedSteps();
      void message.success(`环节「${segmentName.trim()}」已保存（${String(recordingPreview.steps.length)} 步）`);
      onDone();
    } catch (error) {
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (isRecording) {
      try { await window.electronAPI.invoke('as:recorder-stop'); } catch { /* ignore */ }
    }
    clearRecordedSteps();
    onCancel();
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
        background: COLOR.primaryBg,
      }}>
        <Tag color="processing">⚪ 都一样</Tag>
        <span style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
          {isReRecord ? `重录环节「${existingSegment?.name ?? ''}」→ ` : '录制单状态环节 → '}{pack.name}
        </span>
        <div style={{ flex: 1 }} />
        <Select
          placeholder="选择已锁定会话"
          value={selectedSessionId}
          onChange={onSessionChange}
          options={sessions.map((s) => ({ value: s.sessionId, label: `${s.label} (${s.groupId})` }))}
          style={{ width: 200, flexShrink: 0 }}
          size="small"
          disabled={isRecording}
        />
        <Button size="small" onClick={() => { void handleCancel(); }} disabled={busy}>取消</Button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        {stage === 'name' && (
          <Stage1Name
            value={segmentName}
            onChange={setSegmentName}
            onNext={() => { setStage('prepare'); }}
          />
        )}

        {stage === 'prepare' && (
          <Stage2Prepare
            segmentName={segmentName}
            sessionLabel={selectedSession?.label ?? null}
            onBack={() => { setStage('name'); }}
            onStart={() => { void handleStart(); }}
            busy={busy}
            canStart={Boolean(selectedSession)}
          />
        )}

        {(stage === 'recording' || stage === 'done') && (
          <Stage3Recording
            segmentName={segmentName}
            isRecording={isRecording}
            stepCount={status.stepCount}
            previewSteps={recordingPreview.steps.map((s) => ({
              id: s.id,
              type: s.type,
              label: stepDisplayLabel(s),
            }))}
            busy={busy}
            onStop={() => { void handleStop(); }}
            onSave={() => { void handleSaveSegment(); }}
            onRestart={() => {
              clearRecordedSteps();
              setStage('prepare');
            }}
          />
        )}
      </div>
    </div>
  );
}

function Stage1Name({ value, onChange, onNext }: {
  value: string;
  onChange: (v: string) => void;
  onNext: () => void;
}) {
  return (
    <div style={{ maxWidth: 520 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        ① 给这个环节起个名字
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 16, lineHeight: 1.6 }}>
        这一步要做什么？用一句话写出来，方便后面识别。
      </div>
      <Input
        size="large"
        placeholder="例：点击通讯录按钮 / 复制全部联系人"
        value={value}
        onChange={(e) => { onChange(e.target.value); }}
        onPressEnter={() => { if (value.trim()) onNext(); }}
        maxLength={80}
        showCount
        autoFocus
      />
      <div style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end' }}>
        <Button type="primary" disabled={!value.trim()} onClick={onNext}>
          下一步
        </Button>
      </div>
    </div>
  );
}

function Stage2Prepare({
  segmentName, sessionLabel, onBack, onStart, busy, canStart,
}: {
  segmentName: string;
  sessionLabel: string | null;
  onBack: () => void;
  onStart: () => void;
  busy: boolean;
  canStart: boolean;
}) {
  return (
    <div style={{ maxWidth: 520 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        ② 准备好开始录制
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 16, lineHeight: 1.6 }}>
        正在录：<b style={{ color: COLOR.textPrimary }}>{segmentName}</b>
      </div>

      <div style={{
        background: COLOR.bgElevate, border: `1px solid ${COLOR.borderDefault}`,
        borderRadius: 8, padding: 16, marginBottom: 20,
      }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
          ① 把目标应用 ({sessionLabel ?? '未选会话'}) 调到要开始操作的状态
        </div>
        <div style={{ fontSize: 12, color: COLOR.textTertiary, lineHeight: 1.6 }}>
          比如：打开微信、滚到列表顶部、点开某个会话…<br />
          调好后点下一步。
        </div>
      </div>

      <div style={{
        background: COLOR.bgElevate, border: `1px solid ${COLOR.borderDefault}`,
        borderRadius: 8, padding: 16, marginBottom: 20,
      }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
          ② 点 [开始录制]，然后在目标窗口完成这一步操作
        </div>
        <div style={{ fontSize: 12, color: COLOR.textTertiary, lineHeight: 1.6 }}>
          完成后点屏幕角落浮窗的 [完成录制]，或回来点 [完成此环节]。<br />
          <span style={{ color: COLOR.warning }}>⚠ 文字输入请用 Ctrl+V 粘贴，直接打字会被拼音输入法拆散。</span>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <Button onClick={onBack} disabled={busy}>← 改名字</Button>
        <Button type="primary" danger onClick={onStart} loading={busy} disabled={!canStart}>
          🔴 开始录制
        </Button>
      </div>
    </div>
  );
}

interface PreviewStepLite { id: string; type: string; label: string }

function Stage3Recording({
  segmentName, isRecording, stepCount, previewSteps, busy, onStop, onSave, onRestart,
}: {
  segmentName: string;
  isRecording: boolean;
  stepCount: number;
  previewSteps: PreviewStepLite[];
  busy: boolean;
  onStop: () => void;
  onSave: () => void;
  onRestart: () => void;
}) {
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        {isRecording ? '🔴 正在录制' : '✓ 录制结束'}：{segmentName}
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 16 }}>
        {isRecording
          ? `已录 ${String(stepCount)} 步 · 在目标窗口继续操作，或点屏幕角落浮窗的 [完成录制]`
          : `共录到 ${String(previewSteps.length)} 步`}
      </div>

      <div style={{ marginBottom: 20 }}>
        {previewSteps.length === 0 ? (
          <div style={{
            border: `1px dashed ${COLOR.borderDefault}`, borderRadius: 6, padding: 24,
            textAlign: 'center', color: COLOR.textTertiary, fontSize: 13,
          }}>
            等待录制事件…
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {previewSteps.map((step, idx) => (
              <div
                key={step.id}
                style={{
                  background: COLOR.bgSurface, border: `1px solid ${COLOR.borderDefault}`,
                  borderLeft: `3px solid ${COLOR.warning}`, borderRadius: 4, padding: '4px 10px',
                  fontSize: 12, display: 'flex', alignItems: 'center', gap: 6,
                }}
              >
                <span style={{ color: COLOR.textTertiary, minWidth: 20 }}>{idx + 1}.</span>
                <Tag color="orange" style={{ margin: 0 }}>{STEP_TYPE_CN[step.type] ?? step.type}</Tag>
                <span style={{ flex: 1, color: COLOR.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {isRecording ? (
          <Button danger onClick={onStop} loading={busy}>停止录制</Button>
        ) : (
          <>
            <Button onClick={onRestart} disabled={busy}>重录</Button>
            <Button
              type="primary" icon={<CheckOutlined />}
              onClick={onSave} loading={busy} disabled={previewSteps.length === 0}
            >
              完成此环节
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
