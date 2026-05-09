import React, { useEffect, useMemo, useState } from 'react';
import {
  Button, Input, InputNumber, Radio, Select, Tag, message,
} from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import {
  exportStudioDocs, saveStudioPack, type StudioSession,
} from './api';
import { buildPackFromRecording } from './recording-utils';
import { useStudioStore } from './store';
import { STEP_TYPE_CN, stepDisplayLabel } from './segment-utils';
import type { PackDef, PackSegment, PackStep } from './types';
import { COLOR } from '../styles/theme';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

// PRD 14 v2 §五.3 — 循环采集环节录制向导
// Steps: configure → record-body → done

interface Props {
  pack: PackDef;
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onDone: () => void;
  onCancel: () => void;
}

type Stage = 'configure' | 'recording' | 'done';

type LoopUntil = 'scroll_unchanged' | 'manual' | 'max_iterations';
type ExtractType = 'contact_card' | 'ocr' | 'none';

function makeid(): string {
  return `${String(Date.now())}_${Math.random().toString(36).slice(2, 7)}`;
}

export function LoopSegmentRecorder({
  pack, sessions, selectedSessionId, onSessionChange, onDone, onCancel,
}: Props): React.ReactElement {
  const addAnchors = useStudioStore((s) => s.addAnchors);
  const updatePack = useStudioStore((s) => s.updatePack);
  const packs = useStudioStore((s) => s.packs);
  const getExportData = useStudioStore((s) => s.getExportData);
  const status = useStudioStore((s) => s.recorderStatus);
  const rawSteps = useStudioStore((s) => s.recordedSteps);
  const setRecorderStatus = useStudioStore((s) => s.setRecorderStatus);
  const addRecordedStep = useStudioStore((s) => s.addRecordedStep);
  const clearRecordedSteps = useStudioStore((s) => s.clearRecordedSteps);

  const segmentId = useMemo(() => `seg_loop_${makeid()}`, []);
  const loopStepId = useMemo(() => `loop_${makeid()}`, []);
  const stepIdPrefix = useMemo(() => `${pack.id}_${segmentId}`, [pack.id, segmentId]);

  const [stage, setStage] = useState<Stage>('configure');
  const [segmentName, setSegmentName] = useState('');
  const [loopUntil, setLoopUntil] = useState<LoopUntil>('scroll_unchanged');
  const [maxIter, setMaxIter] = useState(500);
  const [extractType, setExtractType] = useState<ExtractType>('none');
  const [resultVar, setResultVar] = useState('contacts');
  const [busy, setBusy] = useState(false);

  const isRecording = status.state === 'recording';
  const selectedSession = sessions.find((s) => s.sessionId === selectedSessionId);

  const recordingPreview = useMemo(
    () => buildPackFromRecording(rawSteps, stepIdPrefix),
    [rawSteps, stepIdPrefix],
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
      await window.electronAPI.invoke('as:recorder-set-context', {
        targetName: pack.name,
        segmentName: segmentName.trim(),
        branchLabel: '循环体（录一次）',
      });
      await window.electronAPI.invoke('session:set-active', selectedSessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      const next = await window.electronAPI.invoke('as:recorder-start', selectedSessionId) as RecorderStatus;
      setRecorderStatus(next);
      setStage('recording');
      void message.success('录制已开始，请完成一次完整循环操作');
    } catch (err) {
      void message.error(String(err));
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
    } catch (err) {
      void message.error(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (recordingPreview.steps.length === 0) {
      void message.warning('还没有录到步骤');
      return;
    }
    setBusy(true);
    try {
      addAnchors(recordingPreview.anchors);
      const currentPack = packs.find((p) => p.id === pack.id);
      if (!currentPack) return;

      // Build loop body steps — optionally inject extractContactCard
      let bodySteps: PackStep[] = [...recordingPreview.steps];
      if (extractType === 'contact_card') {
        const extractStep: PackStep = {
          id: `extract_card_${makeid()}`,
          type: 'extractContactCard',
          label: '提取名片信息',
          resultVar: resultVar || 'contacts',
        };
        // Insert after the first click step (usually opens the card)
        const firstClickIdx = bodySteps.findIndex((s) => s.type === 'click');
        const insertAt = firstClickIdx >= 0 ? firstClickIdx + 1 : bodySteps.length;
        bodySteps = [
          ...bodySteps.slice(0, insertAt),
          extractStep,
          ...bodySteps.slice(insertAt),
        ];
      }

      // Synthetic loop step
      const loopStep: PackStep = {
        id: loopStepId,
        type: 'loop',
        label: segmentName.trim(),
        steps: bodySteps,
        until: loopUntil === 'scroll_unchanged' ? 'scroll_unchanged' : undefined,
        maxIterations: loopUntil !== 'scroll_unchanged' ? maxIter : undefined,
        times: loopUntil === 'max_iterations' ? maxIter : undefined,
        resultVar: extractType !== 'none' ? (resultVar || 'contacts') : undefined,
      };

      const newSegment: PackSegment = {
        id: segmentId,
        name: segmentName.trim(),
        type: 'loop',
        stepIds: [loopStepId],
        loopUntil,
        loopMaxIterations: maxIter,
        loopResultVar: extractType !== 'none' ? (resultVar || 'contacts') : undefined,
        loopExtractType: extractType,
      };

      const updatedSteps = [...currentPack.steps, loopStep];
      const updatedSegments = [...(currentPack.segments ?? []), newSegment];
      updatePack(pack.id, { steps: updatedSteps, segments: updatedSegments });
      await saveStudioPack({ ...currentPack, steps: updatedSteps, segments: updatedSegments });
      try { await exportStudioDocs(getExportData()); } catch { /* non-fatal */ }
      clearRecordedSteps();
      void message.success(`循环采集环节「${segmentName}」已保存（${String(bodySteps.length)} 步循环体）`);
      onDone();
    } catch (err) {
      void message.error(`保存失败：${String(err)}`);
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
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
        background: 'rgba(34,197,94,0.10)',
      }}>
        <Tag color="green">🔁 循环采集</Tag>
        <span style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
          录制循环采集环节 → {pack.name}
        </span>
        <div style={{ flex: 1 }} />
        <Select
          placeholder="选择已锁定会话"
          value={selectedSessionId}
          onChange={onSessionChange}
          options={sessions.map((s) => ({ value: s.sessionId, label: `${s.label} (${s.groupId})` }))}
          style={{ width: 200 }} size="small"
          disabled={isRecording}
        />
        <Button size="small" onClick={() => { void handleCancel(); }} disabled={busy}>取消</Button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        {stage === 'configure' && (
          <ConfigureStage
            segmentName={segmentName}
            onSegmentNameChange={setSegmentName}
            loopUntil={loopUntil}
            onLoopUntilChange={setLoopUntil}
            maxIter={maxIter}
            onMaxIterChange={setMaxIter}
            extractType={extractType}
            onExtractTypeChange={setExtractType}
            resultVar={resultVar}
            onResultVarChange={setResultVar}
            canStart={Boolean(selectedSession)}
            onStart={() => { void handleStart(); }}
            busy={busy}
          />
        )}

        {(stage === 'recording' || stage === 'done') && (
          <RecordingStage
            segmentName={segmentName}
            isRecording={isRecording}
            stepCount={status.stepCount}
            previewSteps={recordingPreview.steps}
            busy={busy}
            onStop={() => { void handleStop(); }}
            onSave={() => { void handleSave(); }}
            onRestart={() => { clearRecordedSteps(); setStage('configure'); }}
          />
        )}
      </div>
    </div>
  );
}

function ConfigureStage({
  segmentName, onSegmentNameChange,
  loopUntil, onLoopUntilChange,
  maxIter, onMaxIterChange,
  extractType, onExtractTypeChange,
  resultVar, onResultVarChange,
  canStart, onStart, busy,
}: {
  segmentName: string; onSegmentNameChange: (v: string) => void;
  loopUntil: LoopUntil; onLoopUntilChange: (v: LoopUntil) => void;
  maxIter: number; onMaxIterChange: (v: number) => void;
  extractType: ExtractType; onExtractTypeChange: (v: ExtractType) => void;
  resultVar: string; onResultVarChange: (v: string) => void;
  canStart: boolean; onStart: () => void; busy: boolean;
}) {
  return (
    <div style={{ maxWidth: 600 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        设置循环采集环节
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 24, lineHeight: 1.6 }}>
        循环采集会重复执行一组操作，直到满足结束条件。录一次完整的"一次循环"，系统自动重复。
      </div>

      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 6 }}>
          环节名称
        </div>
        <Input
          placeholder="例：拷贝通讯录"
          value={segmentName}
          onChange={(e) => { onSegmentNameChange(e.target.value); }}
          maxLength={80} showCount autoFocus
        />
      </div>

      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
          循环结束条件
        </div>
        <Radio.Group
          value={loopUntil}
          onChange={(e) => { onLoopUntilChange(e.target.value as LoopUntil); }}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <Radio value="scroll_unchanged">
            <span style={{ fontSize: 13 }}>列表已经滚到底</span>
            <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
              两次滚动前后屏幕内容没有变化时自动停止（推荐）
            </div>
          </Radio>
          <Radio value="manual">
            <span style={{ fontSize: 13 }}>手动停止</span>
            <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
              一直执行直到你点「停止」按钮
            </div>
          </Radio>
          <Radio value="max_iterations">
            <span style={{ fontSize: 13 }}>最多执行</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 8 }}>
              <InputNumber
                size="small" value={maxIter} min={1} max={10000}
                onChange={(v) => { onMaxIterChange(v ?? 100); }}
                style={{ width: 90 }}
              />
              <span style={{ fontSize: 13 }}>次</span>
            </div>
          </Radio>
        </Radio.Group>
      </div>

      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
          是否提取数据？
        </div>
        <Radio.Group
          value={extractType}
          onChange={(e) => { onExtractTypeChange(e.target.value as ExtractType); }}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
        >
          <Radio value="none">不提取，只做动作</Radio>
          <Radio value="contact_card">
            提取名片信息
            <span style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 8 }}>
              （微信名称 / 微信号 / 电话 / 备注名称）
            </span>
          </Radio>
          <Radio value="ocr">OCR 提取文字</Radio>
        </Radio.Group>
        {extractType !== 'none' && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: COLOR.textSecondary }}>结果变量名：</span>
            <Input
              size="small" value={resultVar}
              onChange={(e) => { onResultVarChange(e.target.value); }}
              placeholder="contacts"
              style={{ width: 160 }}
            />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          type="primary" size="large" danger
          disabled={!segmentName.trim() || !canStart}
          onClick={onStart} loading={busy}
        >
          🔴 开始录制一次循环
        </Button>
      </div>
    </div>
  );
}

function RecordingStage({
  segmentName, isRecording, stepCount, previewSteps, busy,
  onStop, onSave, onRestart,
}: {
  segmentName: string;
  isRecording: boolean;
  stepCount: number;
  previewSteps: PackStep[];
  busy: boolean;
  onStop: () => void;
  onSave: () => void;
  onRestart: () => void;
}) {
  return (
    <div style={{ maxWidth: 600 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        {isRecording ? '🔴 正在录制循环体' : '✓ 循环体录制结束'}：{segmentName}
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 16 }}>
        {isRecording
          ? `已录 ${String(stepCount)} 步 · 完成一次完整循环后点「完成此环节」`
          : `共录到 ${String(previewSteps.length)} 步 · 这一组步骤会被循环重复执行`}
      </div>

      <div style={{ marginBottom: 20 }}>
        {previewSteps.length === 0 ? (
          <div style={{
            border: `1px dashed ${COLOR.borderDefault}`, borderRadius: 6,
            padding: 24, textAlign: 'center', color: COLOR.textTertiary, fontSize: 13,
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
                  borderLeft: `3px solid ${COLOR.success}`, borderRadius: 4,
                  padding: '4px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6,
                }}
              >
                <span style={{ color: COLOR.textTertiary, minWidth: 20 }}>{idx + 1}.</span>
                <Tag color="green" style={{ margin: 0 }}>{STEP_TYPE_CN[step.type] ?? step.type}</Tag>
                <span style={{ flex: 1, color: COLOR.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {stepDisplayLabel(step)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {isRecording ? (
          <Button danger onClick={onStop} loading={busy}>完成此环节</Button>
        ) : (
          <>
            <Button onClick={onRestart} disabled={busy}>重录</Button>
            <Button
              type="primary" icon={<CheckOutlined />}
              onClick={onSave} loading={busy}
              disabled={previewSteps.length === 0}
            >
              保存循环采集环节
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
