import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, Tag, Tooltip, message } from 'antd';
import {
  BranchesOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, PlusOutlined,
} from '@ant-design/icons';
import {
  exportStudioDocs, runBranchTrace, runStudioAtom, saveStudioAtom, saveStudioPack, type StudioSession,
} from './api';
import { StepListEditor } from './tab-pack/StepListEditor';
import type { StepOption } from './tab-pack/StepListEditor';
import { buildPackFromRecording } from './recording-utils';
import { useStudioStore } from './store';
import {
  autoAtomIdFor, buildMultiScenarioAtom, computeConfidenceScore, confidenceStars,
  starString, STEP_TYPE_CN, stepDisplayLabel,
} from './segment-utils';
import type {
  AtomDef, PackDef, PackSegment, PackStep, RegionSignal,
} from './types';
import { COLOR } from '../styles/theme';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

// 循环分支 (loop-branch) segment recording. Each branch records one
// screen-state variation: 框选→操作→框选→操作→...→最终框选.
// Branches are recorded sequentially without leaving this page.
//
// Stage flow (new recording): configure → per-branch wizard → finalize (auto)
// Stage flow (edit mode):    edit-select → per-branch wizard → back to edit-select
// Per-branch wizard sub-stages:
//   prepare → record (框选特征 + 操作, via floating console)
type Stage = 'configure' | 'edit-select' | 'per-branch' | 'saving';
type BranchSubstage = 'prepare' | 'record';

interface BranchEntry {
  id: string;
  name: string;
  fingerprintRegions: RegionSignal[];
  steps: PackStep[];
  isNormalization: boolean;
}

interface Props {
  pack: PackDef;
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onDone: () => void;
  onCancel: () => void;
  /** Edit mode: existing segment being edited */
  existingSegment?: PackSegment;
  /** Edit mode: atom whose scenarios are pre-loaded for editing */
  existingAtom?: AtomDef;
}

function makeBranchId(seq: number): string {
  return `branch_${String(seq)}_${Math.random().toString(36).slice(2, 5)}`;
}

// ─── Draft persistence (sessionStorage) ──────────────────────────────────────
// Saves in-progress recording state so users can resume after accidental
// navigation or a deliberate "save & exit". Clears on finalize or cancel.

interface SegmentDraft {
  packId: string;
  segmentId: string;
  segmentName: string;
  branches: BranchEntry[];
  currentBranchIdx: number;
  savedAt: number;
}

const draftKey = (packId: string) => `mbr_draft_${packId}`;

function saveBranchDraft(packId: string, segId: string, segName: string, brs: BranchEntry[], branchIdx: number): void {
  try {
    const d: SegmentDraft = { packId, segmentId: segId, segmentName: segName, branches: brs, currentBranchIdx: branchIdx, savedAt: Date.now() };
    localStorage.setItem(draftKey(packId), JSON.stringify(d));
  } catch { /* storage full — ignore */ }
}

function loadBranchDraft(packId: string): SegmentDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(packId));
    return raw ? (JSON.parse(raw) as SegmentDraft) : null;
  } catch { return null; }
}

function clearBranchDraft(packId: string): void {
  localStorage.removeItem(draftKey(packId));
}

export function MultiBranchSegmentRecorder({
  pack, sessions, selectedSessionId, onSessionChange, onDone, onCancel,
  existingSegment, existingAtom,
}: Props): React.ReactElement {
  const addAnchors = useStudioStore((state) => state.addAnchors);
  const addAtom = useStudioStore((state) => state.addAtom);
  const updatePack = useStudioStore((state) => state.updatePack);
  const packs = useStudioStore((state) => state.packs);
  const getExportData = useStudioStore((state) => state.getExportData);
  const storeAnchors = useStudioStore((state) => state.anchors);
  const storeStates = useStudioStore((state) => state.states);
  const status = useStudioStore((state) => state.recorderStatus);
  const setRecorderStatus = useStudioStore((state) => state.setRecorderStatus);
  const addRecordedStep = useStudioStore((state) => state.addRecordedStep);
  const clearRecordedSteps = useStudioStore((state) => state.clearRecordedSteps);
  const removeRecordedStep = useStudioStore((state) => state.removeRecordedStep);
  const recordedSteps = useStudioStore((state) => state.recordedSteps);

  // Load any existing draft once on mount (ref so all state inits can use it).
  const draftRef = React.useRef(loadBranchDraft(pack.id));
  const existingDraft = draftRef.current;

  // Edit mode: convert existing atom's scenarios back to BranchEntry format.
  const atomBranches: BranchEntry[] | null = existingAtom
    ? existingAtom.scenarios.map((s) => ({
        id: s.id,
        name: s.name,
        fingerprintRegions: s.fingerprint?.imageRegions ?? [],
        steps: s.steps,
        isNormalization: s.isNormalization ?? false,
      }))
    : null;

  const [segmentId] = useState(() =>
    existingSegment?.id ?? existingDraft?.segmentId ?? `seg_${String(Date.now())}_${Math.random().toString(36).slice(2, 7)}`,
  );
  const [hasDraft, setHasDraft] = useState(existingDraft !== null && !existingAtom);

  const [stage, setStage] = useState<Stage>(() => (existingAtom ? 'edit-select' : 'configure'));
  const [segmentName, setSegmentName] = useState(existingAtom?.name ?? '');
  const [branches, setBranches] = useState<BranchEntry[]>(
    atomBranches ?? [
      { id: makeBranchId(1), name: '', fingerprintRegions: [], steps: [], isNormalization: false },
    ],
  );
  const [currentBranchIdx, setCurrentBranchIdx] = useState(0);
  const [substage, setSubstage] = useState<BranchSubstage>('prepare');
  const [busy, setBusy] = useState(false);
  const [editingStepsForBranchIdx, setEditingStepsForBranchIdx] = useState<number | null>(null);
  const [testRunBusyIdx, setTestRunBusyIdx] = useState<number | null>(null);
  // Prevents stopBranchRecording from running twice (Studio UI button + floating console both call as:recorder-stop).
  const isSavingBranchRef = React.useRef(false);

  const selectedSession = sessions.find((s) => s.sessionId === selectedSessionId);
  const isRecording = status.state === 'recording' || status.state === 'paused';
  const isPaused = status.state === 'paused';

  // Flatten all anchors across all states for StepListEditor options (deduped by id).
  const anchorOptions = useMemo<StepOption[]>(() => {
    const seen = new Set<string>();
    return Object.values(storeAnchors).flatMap((stateAnchors) =>
      Object.values(stateAnchors)
        .filter((a) => { if (seen.has(a.id)) return false; seen.add(a.id); return true; })
        .map((a) => ({ value: a.id, label: a.id })),
    );
  }, [storeAnchors]);

  const stateOptions = useMemo<StepOption[]>(
    () => Object.values(storeStates).map((s) => ({ value: s.name, label: s.display ?? s.name })),
    [storeStates],
  );

  // Stable batchId prefix for anchor IDs in the current branch's recording.
  const recordingPrefix = useMemo(() => {
    const branch = branches[currentBranchIdx];
    return `${pack.id}_${segmentId}_${branch.id}`;
  }, [pack.id, segmentId, branches, currentBranchIdx]);

  const recordingPreview = useMemo(
    () => buildPackFromRecording(recordedSteps, recordingPrefix),
    [recordedSteps, recordingPrefix],
  );

  // Subscribe to recorder events.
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

  // Receive fingerprint regions drawn via the floating console's "📐 框选特征" button.
  useEffect(() => {
    return window.electronAPI.on('as:branch-fingerprint', (result: unknown) => {
      if (!result) return;
      const region = result as RegionSignal;
      setBranches((prev) => prev.map((b, i) =>
        i === currentBranchIdx
          ? { ...b, fingerprintRegions: [...b.fingerprintRegions, region] }
          : b,
      ));
      void message.success('✓ 已学会识别这个区域');
    });
  }, [currentBranchIdx]);

  // Restore floating console visibility when this component is active during recording
  // (e.g. user navigated away and came back, or "查看步骤" was clicked).
  useEffect(() => {
    if (isRecording) {
      void window.electronAPI.invoke('as:overlay-restore');
    }
  }, [isRecording]);

  // Detect when the floating console's "完成此分支" stops recording externally.
  // Only fire on truly stopped (idle), not on pause.
  useEffect(() => {
    if (stage !== 'per-branch' || substage !== 'record') return;
    if (status.state !== 'idle') return;
    // Recording stopped (not just paused) while we were in the record substage.
    void stopBranchRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.state]);

  // ─── Configure stage handlers ──────────────────────────────────────────────

  const updateBranchName = (id: string, name: string) => {
    setBranches((prev) => prev.map((b) => (b.id === id ? { ...b, name } : b)));
  };

  const addBranch = () => {
    setBranches((prev) => [
      ...prev,
      { id: makeBranchId(prev.length + 1), name: '', fingerprintRegions: [], steps: [], isNormalization: false },
    ]);
  };

  const updateBranchIsNorm = (id: string, isNormalization: boolean) => {
    setBranches((prev) => prev.map((b) => (b.id === id ? { ...b, isNormalization } : b)));
  };

  const removeBranch = (id: string) => {
    setBranches((prev) => (prev.length <= 1 ? prev : prev.filter((b) => b.id !== id)));
  };

  // Edit mode: start re-recording a specific branch.
  const startEditBranch = (branchIdx: number) => {
    if (!selectedSession) { void message.warning('请先选择一个已锁定会话'); return; }
    setCurrentBranchIdx(branchIdx);
    setSubstage('prepare');
    setStage('per-branch');
  };

  const startContinuousRecording = () => {
    if (!segmentName.trim()) { void message.warning('请先给这个环节起个名字'); return; }
    if (branches.some((b) => !b.name.trim())) {
      void message.warning('每个分支都要起个名字'); return;
    }
    if (!branches.some((b) => !b.isNormalization)) {
      void message.warning('至少需要一个"终点"分支（执行后继续下一步）'); return;
    }
    if (!selectedSession) { void message.warning('请先选择一个已锁定会话'); return; }
    clearBranchDraft(pack.id);
    setHasDraft(false);
    setStage('per-branch');
    setCurrentBranchIdx(0);
    setSubstage('prepare');
  };

  const restoreDraft = () => {
    const d = draftRef.current;
    if (!d) return;
    setSegmentName(d.segmentName);
    setBranches(d.branches);
    setCurrentBranchIdx(d.currentBranchIdx);
    setHasDraft(false);
    setStage('per-branch');
    setSubstage('prepare');
    void message.success('已恢复上次进度');
  };

  const discardDraft = () => {
    clearBranchDraft(pack.id);
    draftRef.current = null;
    setHasDraft(false);
  };

  const saveAndExit = async () => {
    // Stop recording if active, save current progress, then return to Studio.
    if (status.state === 'recording' || status.state === 'paused') {
      try { await window.electronAPI.invoke('as:recorder-stop'); } catch { /* ignore */ }
    }
    saveBranchDraft(pack.id, segmentId, segmentName, branches, currentBranchIdx);
    clearRecordedSteps();
    void message.success('进度已保存，重新进入此录制界面时可恢复');
    onCancel();
  };

  // ─── Per-branch handlers ───────────────────────────────────────────────────

  const removeRegion = (branchIdx: number, regionIdx: number) => {
    setBranches((prev) => prev.map((b, i) => (
      i === branchIdx
        ? { ...b, fingerprintRegions: b.fingerprintRegions.filter((_, j) => j !== regionIdx) }
        : b
    )));
  };

  const startBranchRecording = async () => {
    if (!selectedSessionId) return;
    setBusy(true);
    try {
      clearRecordedSteps();
      const branch = branches[currentBranchIdx];
      // Surface segment + branch context to the floating console.
      await window.electronAPI.invoke('as:recorder-set-context', {
        targetName: pack.name,
        segmentName: segmentName.trim(),
        branchLabel: branch.name,
      });
      await window.electronAPI.invoke('session:set-active', selectedSessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      const next = await window.electronAPI.invoke('as:recorder-start', selectedSessionId) as RecorderStatus;
      setRecorderStatus(next);
      setSubstage('record');
      void message.success('录制已开始，请在目标窗口操作此分支');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const stopBranchRecording = async () => {
    if (isSavingBranchRef.current) return;
    isSavingBranchRef.current = true;
    setBusy(true);
    try {
      // Only call as:recorder-stop if still active (may already be idle if
      // the floating console's "完成此分支" triggered this via status change).
      if (status.state === 'recording' || status.state === 'paused') {
        const next = await window.electronAPI.invoke('as:recorder-stop') as RecorderStatus;
        setRecorderStatus(next);
      }
      const branchIdx = currentBranchIdx;
      const branchId = branches[branchIdx].id;
      const steps = recordingPreview.steps;
      const updatedBranches = branches.map((b) => (b.id === branchId ? { ...b, steps } : b));
      setBranches(updatedBranches);
      addAnchors(recordingPreview.anchors);
      isSavingBranchRef.current = false;
      clearRecordedSteps();
      if (editModeRef.current) {
        saveBranchDraft(pack.id, segmentId, segmentName, updatedBranches, branchIdx);
        setStage('edit-select');
      } else {
        saveBranchDraft(pack.id, segmentId, segmentName, updatedBranches, branchIdx + 1);
        if (branchIdx + 1 < updatedBranches.length) {
          setCurrentBranchIdx(branchIdx + 1);
          setSubstage('prepare');
        } else {
          void finalizeAndSave(updatedBranches);
        }
      }
    } catch (error) {
      isSavingBranchRef.current = false;
      void message.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  // Whether we entered per-branch from edit-select mode.
  const editModeRef = React.useRef(existingAtom !== undefined);

  // ─── Finalize & save ───────────────────────────────────────────────────────

  const finalizeAndSave = async (branchesArg: BranchEntry[] = branches) => {
    setStage('saving');
    try {
      const atomId = autoAtomIdFor(pack.id, segmentId);
      const atom = buildMultiScenarioAtom({
        atomId,
        segmentName: segmentName.trim(),
        branches: branchesArg,
      });
      addAtom(atom);
      await saveStudioAtom(atom);

      const callStep: PackStep = {
        id: segmentId,
        type: 'callAtom',
        atomId,
        label: `${segmentName.trim()}（循环分支）`,
      };

      const hasNorm = branchesArg.some((b) => b.isNormalization);
      const newSegment: PackSegment = {
        id: segmentId,
        name: segmentName.trim(),
        type: 'multi',
        atomId,
        stepIds: [segmentId],
      };
      const currentPack = packs.find((p) => p.id === pack.id);
      if (currentPack) {
        let updatedSteps: PackStep[];
        let updatedSegments: PackSegment[];
        if (existingSegment) {
          // Edit mode: replace existing step and segment in-place.
          updatedSteps = currentPack.steps.map((s) => (s.id === segmentId ? callStep : s));
          updatedSegments = (currentPack.segments ?? []).map((s) => (s.id === segmentId ? newSegment : s));
        } else {
          updatedSteps = [...currentPack.steps, callStep];
          updatedSegments = [...(currentPack.segments ?? []), newSegment];
        }
        updatePack(pack.id, { steps: updatedSteps, segments: updatedSegments });
        await saveStudioPack({ ...currentPack, steps: updatedSteps, segments: updatedSegments });
      }
      try { await exportStudioDocs(getExportData()); } catch { /* non-fatal */ }
      clearBranchDraft(pack.id);
      const normLabel = hasNorm ? `（含 ${String(branchesArg.filter((b) => b.isNormalization).length)} 个循环识别分支）` : '';
      void message.success(`循环分支环节「${segmentName}」已更新（${String(branchesArg.length)} 个分支${normLabel}）`);
      onDone();
    } catch (error) {
      void message.error(`保存失败：${String(error)}`);
      setStage(existingSegment ? 'edit-select' : 'per-branch');
      if (!existingSegment) setSubstage('record');
    }
  };

  const handleTestRunBranch = async (branchIdx: number) => {
    if (!selectedSession) { void message.warning('请先选择一个已锁定会话'); return; }
    setTestRunBusyIdx(branchIdx);
    try {
      const atomId = autoAtomIdFor(pack.id, segmentId);
      const atom = buildMultiScenarioAtom({ atomId, segmentName: segmentName.trim() || '临时', branches });
      addAtom(atom);
      await saveStudioAtom(atom);
      await exportStudioDocs(getExportData());
      const branch = branches[branchIdx];
      const result = await runStudioAtom(selectedSession.sessionId, atomId, branch.id, {}, false, true);
      void message.success(`✓ 分支「${branch.name}」试运行成功（识别到「${result.scenarioName}」${String(Math.round(result.score * 100))}%）`);
    } catch (error) {
      void message.error(`试运行失败：${String(error)}`);
    } finally {
      setTestRunBusyIdx(null);
    }
  };

  const handleSaveEditedSteps = (steps: PackStep[]) => {
    if (editingStepsForBranchIdx === null) return;
    const idx = editingStepsForBranchIdx;
    setBranches((prev) => prev.map((b, i) => (i === idx ? { ...b, steps } : b)));
    setEditingStepsForBranchIdx(null);
    void message.success('步骤已保存');
  };

  const handleSaveAtomForTrace = useCallback(async () => {
    const atomId = autoAtomIdFor(pack.id, segmentId);
    const atom = buildMultiScenarioAtom({ atomId, segmentName: segmentName.trim() || '临时', branches });
    await saveStudioAtom(atom);
    await exportStudioDocs(getExportData());
  }, [pack.id, segmentId, segmentName, branches, getExportData]);

  const handleCancel = async () => {
    if (isRecording) {
      try { await window.electronAPI.invoke('as:recorder-stop'); } catch { /* ignore */ }
    }
    clearBranchDraft(pack.id);
    clearRecordedSteps();
    onCancel();
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Header
        packName={pack.name}
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={onSessionChange}
        onCancel={() => { void handleCancel(); }}
        onSaveAndExit={stage === 'per-branch' ? () => { void saveAndExit(); } : undefined}
        disabled={isRecording || busy || stage === 'saving'}
      />

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        {stage === 'edit-select' && (
          editingStepsForBranchIdx !== null ? (
            <BranchStepEditor
              branchName={branches[editingStepsForBranchIdx]?.name ?? ''}
              steps={branches[editingStepsForBranchIdx]?.steps ?? []}
              anchorOptions={anchorOptions}
              stateOptions={stateOptions}
              sessionId={selectedSessionId}
              atomId={autoAtomIdFor(pack.id, segmentId)}
              scenarioId={branches[editingStepsForBranchIdx]?.id ?? ''}
              onSaveAtom={handleSaveAtomForTrace}
              onSave={handleSaveEditedSteps}
              onCancel={() => { setEditingStepsForBranchIdx(null); }}
            />
          ) : (
            <EditSelectStage
              segmentName={segmentName}
              branches={branches}
              selectedSession={selectedSession ?? null}
              onEditBranch={startEditBranch}
              onEditSteps={(idx) => { setEditingStepsForBranchIdx(idx); }}
              onTestRun={(idx) => { void handleTestRunBranch(idx); }}
              testRunBusyIdx={testRunBusyIdx}
              onSave={() => { void finalizeAndSave(branches); }}
            />
          )
        )}

        {stage === 'configure' && (
          <ConfigureStage
            segmentName={segmentName}
            onSegmentNameChange={setSegmentName}
            branches={branches}
            onBranchNameChange={updateBranchName}
            onBranchIsNormChange={updateBranchIsNorm}
            onAddBranch={addBranch}
            onRemoveBranch={removeBranch}
            onStart={startContinuousRecording}
            canStart={Boolean(selectedSession)}
            hasDraft={hasDraft}
            draftBranchCount={existingDraft?.branches.length ?? 0}
            draftSegmentName={existingDraft?.segmentName ?? ''}
            draftSavedAt={existingDraft?.savedAt ?? 0}
            onRestoreDraft={restoreDraft}
            onDiscardDraft={discardDraft}
          />
        )}

        {stage === 'per-branch' && branches[currentBranchIdx] && (
          <PerBranchWizard
            branch={branches[currentBranchIdx]}
            branchIdx={currentBranchIdx}
            branchTotal={branches.length}
            substage={substage}
            isRecording={isRecording}
            isPaused={isPaused}
            stepCount={status.stepCount}
            previewSteps={recordingPreview.steps}
            busy={busy}
            onStartRecording={() => { void startBranchRecording(); }}
            onStopRecording={() => { void stopBranchRecording(); }}
            onPause={() => { void window.electronAPI.invoke('as:recorder-pause'); }}
            onResume={() => { void window.electronAPI.invoke('as:recorder-resume'); }}
            onRemoveRegion={(regionIdx) => { removeRegion(currentBranchIdx, regionIdx); }}
            onRemoveStep={(stepId) => { removeRecordedStep(stepId); }}
          />
        )}

        {stage === 'saving' && (
          <div style={{ textAlign: 'center', padding: 48, color: COLOR.textSecondary }}>
            正在保存循环分支环节…
          </div>
        )}
      </div>
    </div>
  );
}

function Header({
  packName, sessions, selectedSessionId, onSessionChange, onCancel, onSaveAndExit, disabled,
}: {
  packName: string;
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onCancel: () => void;
  onSaveAndExit?: () => void;
  disabled: boolean;
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
      borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
      background: 'rgba(139,92,246,0.12)',
    }}>
      <Tag color="purple" icon={<BranchesOutlined />}>🔀 循环分支</Tag>
      <span style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
        录制循环分支环节 → {packName}
      </span>
      <div style={{ flex: 1 }} />
      <Select
        placeholder="选择已锁定会话"
        value={selectedSessionId}
        onChange={onSessionChange}
        options={sessions.map((s) => ({ value: s.sessionId, label: `${s.label} (${s.groupId})` }))}
        style={{ width: 200, flexShrink: 0 }}
        size="small"
        disabled={disabled}
      />
      {onSaveAndExit && (
        <Button size="small" onClick={onSaveAndExit} title="保存当前进度，稍后继续录制">
          💾 保存草稿
        </Button>
      )}
      <Button size="small" onClick={onCancel} disabled={disabled} icon={<CloseOutlined />}>取消</Button>
    </div>
  );
}

// ─── Stage A: configure ──────────────────────────────────────────────────────

function ConfigureStage({
  segmentName, onSegmentNameChange, branches, onBranchNameChange,
  onBranchIsNormChange, onAddBranch, onRemoveBranch, onStart, canStart,
  hasDraft, draftBranchCount, draftSegmentName, draftSavedAt, onRestoreDraft, onDiscardDraft,
}: {
  segmentName: string;
  onSegmentNameChange: (v: string) => void;
  branches: BranchEntry[];
  onBranchNameChange: (id: string, name: string) => void;
  onBranchIsNormChange: (id: string, isNorm: boolean) => void;
  onAddBranch: () => void;
  onRemoveBranch: (id: string) => void;
  onStart: () => void;
  canStart: boolean;
  hasDraft: boolean;
  draftBranchCount: number;
  draftSegmentName: string;
  draftSavedAt: number;
  onRestoreDraft: () => void;
  onDiscardDraft: () => void;
}) {
  const allNamed = segmentName.trim() && branches.every((b) => b.name.trim());
  const draftTime = draftSavedAt ? new Date(draftSavedAt).toLocaleString() : '';
  return (
    <div style={{ maxWidth: 640 }}>
      {hasDraft && (
        <div style={{
          background: 'rgba(139,92,246,0.1)', border: `1px solid rgba(139,92,246,0.4)`,
          borderRadius: 8, padding: '12px 16px', marginBottom: 20,
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <span style={{ fontSize: 18 }}>💾</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
              发现上次未完成的录制进度
            </div>
            <div style={{ fontSize: 12, color: COLOR.textSecondary }}>
              「{draftSegmentName}」共 {draftBranchCount} 个分支 · 保存于 {draftTime}
            </div>
          </div>
          <Button type="primary" size="small" onClick={onRestoreDraft}>恢复录制</Button>
          <Button size="small" danger onClick={onDiscardDraft}>丢弃</Button>
        </div>
      )}
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
        设置循环分支环节
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 20, lineHeight: 1.6 }}>
        循环分支环节按"框选→操作→框选→...→最终框选"的模式录制，每个界面变化叫一个分支。
      </div>

      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 6 }}>
          环节名称
        </div>
        <Input
          placeholder="例：进入联系人列表"
          value={segmentName}
          onChange={(e) => { onSegmentNameChange(e.target.value); }}
          maxLength={80}
          showCount
        />
      </div>

      <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 4 }}>
        要分几个分支？({branches.length} 个)
      </div>
      <div style={{ fontSize: 12, color: COLOR.textTertiary, marginBottom: 10, lineHeight: 1.6 }}>
        给每个分支起个名字。标记为<Tag color="orange" style={{ margin: '0 4px' }}>🔄 循环识别</Tag>的分支，
        执行后会重新识别下一个分支，直到识别到<Tag color="green" style={{ margin: '0 4px' }}>→ 终点</Tag>分支才往下走。
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
        {branches.map((b, idx) => (
          <div
            key={b.id}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: b.isNormalization ? 'rgba(245,158,11,0.06)' : COLOR.bgElevate,
              border: `1px solid ${b.isNormalization ? 'rgba(245,158,11,0.4)' : COLOR.borderDefault}`,
              borderRadius: 6, padding: '8px 12px',
            }}
          >
            <Tag style={{ flexShrink: 0, margin: 0 }}>分支 {idx + 1}</Tag>
            <Input
              placeholder={idx === 0 ? '例：联系人展开中' : '描述这个分支'}
              value={b.name}
              onChange={(e) => { onBranchNameChange(b.id, e.target.value); }}
              maxLength={60}
              style={{ flex: 1 }}
            />
            <Tooltip title={b.isNormalization ? '执行后循环重新识别（点击切换为终点）' : '执行后继续下一步（点击切换为循环识别）'}>
              <Tag
                color={b.isNormalization ? 'orange' : 'green'}
                style={{ cursor: 'pointer', flexShrink: 0, margin: 0, userSelect: 'none' }}
                onClick={() => { onBranchIsNormChange(b.id, !b.isNormalization); }}
              >
                {b.isNormalization ? '🔄 循环识别' : '→ 终点'}
              </Tag>
            </Tooltip>
            <Button
              type="text" danger icon={<DeleteOutlined />} size="small"
              disabled={branches.length <= 1}
              onClick={() => { onRemoveBranch(b.id); }}
            />
          </div>
        ))}
      </div>

      <Button icon={<PlusOutlined />} onClick={onAddBranch} style={{ marginBottom: 24 }}>
        添加分支
      </Button>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Tooltip title={!canStart ? '先在右上角选一个已锁定会话' : !allNamed ? '请先填全所有名字' : !branches.some((b) => !b.isNormalization) ? '至少要有一个终点分支' : ''}>
          <Button
            type="primary" size="large"
            disabled={!allNamed || !canStart || !branches.some((b) => !b.isNormalization)}
            onClick={onStart}
          >
            开始连续录制 →
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

// ─── Stage B: per-branch wizard ──────────────────────────────────────────────

function PerBranchWizard({
  branch, branchIdx, branchTotal, substage, isRecording, isPaused, stepCount, previewSteps,
  busy, onStartRecording, onStopRecording, onPause, onResume, onRemoveRegion, onRemoveStep,
}: {
  branch: BranchEntry;
  branchIdx: number;
  branchTotal: number;
  substage: BranchSubstage;
  isRecording: boolean;
  isPaused: boolean;
  stepCount: number;
  previewSteps: PackStep[];
  busy: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onPause: () => void;
  onResume: () => void;
  onRemoveRegion: (idx: number) => void;
  onRemoveStep: (stepId: string) => void;
}) {
  return (
    <div style={{ maxWidth: 640 }}>
      {/* Branch header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: COLOR.textTertiary }}>
          分支 {branchIdx + 1} / {branchTotal}
        </span>
        <Tag color={branch.isNormalization ? 'orange' : 'green'} style={{ margin: 0 }}>
          {branch.isNormalization ? '🔄 循环识别' : '→ 终点'}
        </Tag>
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 12 }}>
        录制分支 {branchIdx + 1}：<span style={{ color: COLOR.primary }}>{branch.name}</span>
      </div>

      {substage === 'prepare' && (
        <SubstagePrepare branchName={branch.name} onStart={onStartRecording} busy={busy} />
      )}

      {substage === 'record' && (
        <SubstageRecord
          isRecording={isRecording}
          isPaused={isPaused}
          stepCount={stepCount}
          previewSteps={previewSteps}
          fingerprintRegions={branch.fingerprintRegions}
          busy={busy}
          onStop={onStopRecording}
          onPause={onPause}
          onResume={onResume}
          onRemoveRegion={onRemoveRegion}
          onRemoveStep={onRemoveStep}
        />
      )}

    </div>
  );
}

function SubstagePrepare({
  branchName, onStart, busy,
}: {
  branchName: string;
  onStart: () => void;
  busy: boolean;
}) {
  return (
    <div>
      <div style={{ fontSize: 14, color: COLOR.textPrimary, marginBottom: 8, fontWeight: 600 }}>
        把目标应用调成「{branchName}」这个分支的样子
      </div>
      <div style={{
        background: COLOR.bgElevate, border: `1px solid ${COLOR.borderDefault}`,
        borderRadius: 8, padding: 16, marginBottom: 20, color: COLOR.textSecondary, fontSize: 13, lineHeight: 1.7,
      }}>
        调好后点「开始录制」。<br />
        先点浮窗 <strong>📐 框选特征</strong> 圈出屏幕特征，再做操作，然后再框选 → 再操作，<br />
        最后点「完成此分支」结束。录制完成后会自动弹出最终框选。<br />
        <span style={{ color: COLOR.textTertiary }}>⚠ 文字输入请用 Ctrl+V 粘贴，不要手动打字。</span>
      </div>
      <Button type="primary" size="large" onClick={onStart} loading={busy} icon={<CheckOutlined />}>
        开始录制 →
      </Button>
    </div>
  );
}

function SubstageRecord({
  isRecording, isPaused, stepCount, previewSteps, fingerprintRegions, busy,
  onStop, onPause, onResume, onRemoveRegion, onRemoveStep,
}: {
  isRecording: boolean;
  isPaused: boolean;
  stepCount: number;
  previewSteps: PackStep[];
  fingerprintRegions: RegionSignal[];
  busy: boolean;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onRemoveRegion: (idx: number) => void;
  onRemoveStep: (stepId: string) => void;
}) {
  const stars = confidenceStars(computeConfidenceScore({ imageRegions: fingerprintRegions }));

  return (
    <div>
      <div style={{
        background: isPaused ? 'rgba(250,173,20,0.08)' : COLOR.warningBg,
        border: `1px solid ${isPaused ? '#faad14' : COLOR.warning}`,
        borderRadius: 6, padding: 12, marginBottom: 16,
        display: 'flex', alignItems: 'center', gap: 12,
      }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: isPaused ? '#faad14' : COLOR.warning, marginBottom: 4 }}>
            {isPaused ? '⏸ 已暂停' : '🔴 正在录制'} · {stepCount} 步
          </div>
          <div style={{ fontSize: 12, color: COLOR.textSecondary }}>
            {isPaused
              ? '录制已暂停，点「继续」恢复，点「完成此分支」结束。'
              : '用浮窗的 📐 框选特征 框出识别区域，然后在目标窗口做操作。'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          <Button size="small" onClick={isPaused ? onResume : onPause} disabled={busy}>
            {isPaused ? '▶ 继续' : '⏸ 暂停'}
          </Button>
          <Button size="small" danger onClick={onStop} loading={busy} disabled={busy}>
            完成此分支
          </Button>
        </div>
      </div>

      {/* Fingerprint regions captured so far */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 6 }}>
          已圈识别区域 ({fingerprintRegions.length})
          {fingerprintRegions.length > 0 && (
            <> · 可信度：<span style={{ color: stars >= 4 ? COLOR.success : stars >= 2 ? COLOR.warning : COLOR.error }}>
              {starString(stars)}
            </span></>
          )}
        </div>
        {fingerprintRegions.length === 0 ? (
          <div style={{
            border: `1px dashed ${COLOR.borderDefault}`, borderRadius: 6, padding: 10,
            textAlign: 'center', color: COLOR.textTertiary, fontSize: 12,
          }}>
            还没框选任何识别区域（可先录动作，用浮窗按钮随时框选）
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {fingerprintRegions.map((r, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  background: COLOR.bgSurface, border: `1px solid ${COLOR.borderDefault}`,
                  borderRadius: 4, padding: '4px 10px', fontSize: 12,
                }}
              >
                <Tag color="cyan" style={{ margin: 0 }}>区域 {idx + 1}</Tag>
                <span style={{ flex: 1, color: COLOR.textPrimary }}>
                  {r.rect.w}×{r.rect.h}px
                  {r.ocrKeywords?.length ? ` · OCR: ${r.ocrKeywords.join(' / ')}` : ''}
                  {r.imageTemplateB64 ? ' · 模板' : ''}
                </span>
                <Button
                  type="text" danger icon={<DeleteOutlined />} size="small"
                  onClick={() => { onRemoveRegion(idx); }}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recorded steps — editable list */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 6 }}>
          已录步骤 ({previewSteps.length})
          <span style={{ color: COLOR.textTertiary, marginLeft: 6 }}>— 点 × 可删除某一步</span>
        </div>
        {previewSteps.length === 0 ? (
          <div style={{
            border: `1px dashed ${COLOR.borderDefault}`, borderRadius: 6, padding: 10,
            textAlign: 'center', color: COLOR.textTertiary, fontSize: 12,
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
                  {stepDisplayLabel(step)}
                </span>
                <Button
                  type="text" danger icon={<DeleteOutlined />} size="small"
                  onClick={() => { onRemoveStep(step.id); }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EditSelectStage({
  segmentName, branches, selectedSession, onEditBranch, onEditSteps, onTestRun, testRunBusyIdx, onSave,
}: {
  segmentName: string;
  branches: BranchEntry[];
  selectedSession: { sessionId: string } | null;
  onEditBranch: (idx: number) => void;
  onEditSteps: (idx: number) => void;
  onTestRun: (idx: number) => void;
  testRunBusyIdx: number | null;
  onSave: () => void;
}) {
  const stars = (b: BranchEntry) => confidenceStars(computeConfidenceScore({ imageRegions: b.fingerprintRegions }));
  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 4 }}>
        编辑循环分支环节：{segmentName}
      </div>
      <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 20, lineHeight: 1.6 }}>
        可对每个分支进行试运行、编辑步骤或重新录制，完成后点「保存更新」。
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 24 }}>
        {branches.map((b, idx) => (
          <div
            key={b.id}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: b.isNormalization ? 'rgba(245,158,11,0.06)' : COLOR.bgElevate,
              border: `1px solid ${b.isNormalization ? 'rgba(245,158,11,0.4)' : COLOR.borderDefault}`,
              borderRadius: 8, padding: '10px 14px',
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <Tag style={{ margin: 0 }}>分支 {idx + 1}</Tag>
                <span style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>{b.name}</span>
                <Tag color={b.isNormalization ? 'orange' : 'green'} style={{ margin: 0 }}>
                  {b.isNormalization ? '🔄 循环识别' : '→ 终点'}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: COLOR.textTertiary, display: 'flex', gap: 10 }}>
                <span>{b.steps.length} 步</span>
                <span>识别区域 {b.fingerprintRegions.length} 个</span>
                {b.fingerprintRegions.length > 0 && (
                  <span style={{ color: stars(b) >= 4 ? COLOR.success : stars(b) >= 2 ? COLOR.warning : COLOR.error }}>
                    {starString(stars(b))}
                  </span>
                )}
              </div>
            </div>
            <Tooltip title={!selectedSession ? '先选锁定会话' : ''}>
              <Button
                size="small"
                loading={testRunBusyIdx === idx}
                disabled={!selectedSession || (testRunBusyIdx !== null && testRunBusyIdx !== idx)}
                onClick={() => { onTestRun(idx); }}
              >
                试运行
              </Button>
            </Tooltip>
            <Button
              size="small"
              disabled={testRunBusyIdx !== null}
              onClick={() => { onEditSteps(idx); }}
            >
              编辑步骤
            </Button>
            <Tooltip title={!selectedSession ? '先选锁定会话' : ''}>
              <Button
                size="small"
                disabled={!selectedSession || testRunBusyIdx !== null}
                onClick={() => { onEditBranch(idx); }}
              >
                重新录制
              </Button>
            </Tooltip>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button type="primary" size="large" onClick={onSave} disabled={testRunBusyIdx !== null}>
          保存更新 →
        </Button>
      </div>
    </div>
  );
}

type TraceStepState = 'running' | 'done' | 'error';
interface TraceStepInfo { state: TraceStepState; detail?: string; error?: string }

function BranchStepEditor({
  branchName, steps, anchorOptions, stateOptions,
  sessionId, atomId, scenarioId, onSaveAtom,
  onSave, onCancel,
}: {
  branchName: string;
  steps: PackStep[];
  anchorOptions: StepOption[];
  stateOptions: StepOption[];
  sessionId: string | null;
  atomId: string;
  scenarioId: string;
  onSaveAtom: () => Promise<void>;
  onSave: (steps: PackStep[]) => void;
  onCancel: () => void;
}) {
  const [localSteps, setLocalSteps] = React.useState<PackStep[]>(steps);
  const [traceRunning, setTraceRunning] = React.useState(false);
  const [traceMap, setTraceMap] = React.useState<Map<string, TraceStepInfo>>(new Map());
  const [traceError, setTraceError] = React.useState<string | null>(null);

  // Subscribe to step-level trace events from the main process.
  React.useEffect(() => {
    return window.electronAPI.on('as:branch-trace-event', (evt: unknown) => {
      const e = evt as { type: string; stepId?: string; detail?: string; error?: string };
      const sid = e.stepId;
      if (!sid) return;
      setTraceMap((prev) => {
        const next = new Map(prev);
        const cur = next.get(sid) ?? { state: 'running' as TraceStepState };
        if (e.type === 'step_started') {
          next.set(sid, { ...cur, state: 'running', ...(e.detail ? { detail: e.detail } : {}) });
        } else if (e.type === 'step_done') {
          next.set(sid, { ...cur, state: 'done' });
        } else if (e.type === 'step_error') {
          next.set(sid, { ...cur, state: 'error', ...(e.error ? { error: e.error } : {}) });
        }
        return next;
      });
    });
  }, []);

  const handleTrace = async () => {
    if (!sessionId) { void message.warning('请先选择已锁定会话'); return; }
    setTraceMap(new Map());
    setTraceError(null);
    setTraceRunning(true);
    try {
      await onSaveAtom();
      await runBranchTrace(sessionId, atomId, scenarioId);
    } catch (err) {
      setTraceError(String(err));
    } finally {
      setTraceRunning(false);
    }
  };

  const traceBorderColor = (stepId: string): string => {
    const s = traceMap.get(stepId)?.state;
    if (s === 'running') return COLOR.warning;
    if (s === 'done') return COLOR.success;
    if (s === 'error') return COLOR.error;
    return COLOR.borderDefault;
  };

  const traceBadge = (stepId: string): React.ReactElement | null => {
    const s = traceMap.get(stepId)?.state;
    if (!s) return null;
    const map: Record<TraceStepState, string> = { running: '🔄', done: '✅', error: '❌' };
    return <span style={{ fontSize: 12, flexShrink: 0 }}>{map[s]}</span>;
  };

  return (
    <div style={{ maxWidth: 660 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Button size="small" icon={<CloseOutlined />} onClick={onCancel}>返回</Button>
        <span style={{ fontSize: 16, fontWeight: 700, color: COLOR.textPrimary, flex: 1 }}>
          编辑步骤：{branchName}
        </span>
        <Tooltip title={!sessionId ? '先选锁定会话' : '实际执行该分支，步骤高亮显示执行进度，用于定位多余的步骤'}>
          <Button
            size="small"
            loading={traceRunning}
            disabled={!sessionId}
            onClick={() => { void handleTrace(); }}
          >
            🔍 追踪运行
          </Button>
        </Tooltip>
      </div>

      {/* Trace result banner */}
      {traceError && (
        <div style={{
          background: 'rgba(239,68,68,0.08)', border: `1px solid ${COLOR.error}`,
          borderRadius: 6, padding: '8px 12px', marginBottom: 12,
          fontSize: 12, color: COLOR.error,
        }}>
          ❌ 追踪运行出错：{traceError}
        </div>
      )}
      {!traceRunning && traceMap.size > 0 && !traceError && (
        <div style={{
          background: 'rgba(34,197,94,0.08)', border: `1px solid ${COLOR.success}`,
          borderRadius: 6, padding: '8px 12px', marginBottom: 12,
          fontSize: 12, color: COLOR.success,
        }}>
          ✅ 追踪运行完成 — 绿色步骤已执行，红色步骤出错。找到多余步骤后点右侧 × 删除，再点「保存步骤」。
        </div>
      )}

      {/* Step list — with trace color highlight and delete buttons */}
      <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 6 }}>
        步骤列表（{localSteps.length} 步）
        {traceMap.size === 0 && <span style={{ color: COLOR.textTertiary, marginLeft: 6 }}>— 点「追踪运行」可实时高亮执行进度</span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 16 }}>
        {localSteps.length === 0 ? (
          <div style={{
            border: `1px dashed ${COLOR.borderDefault}`, borderRadius: 6, padding: 10,
            textAlign: 'center', color: COLOR.textTertiary, fontSize: 12,
          }}>暂无步骤</div>
        ) : localSteps.map((step, idx) => {
          const detail = traceMap.get(step.id)?.detail;
          const err = traceMap.get(step.id)?.error;
          return (
            <div
              key={step.id}
              style={{
                background: COLOR.bgSurface,
                border: `1px solid ${COLOR.borderDefault}`,
                borderLeft: `3px solid ${traceBorderColor(step.id)}`,
                borderRadius: 4, padding: '5px 10px',
                fontSize: 12, transition: 'border-left-color 0.3s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: COLOR.textTertiary, minWidth: 22, flexShrink: 0 }}>{idx + 1}.</span>
                <Tag color="orange" style={{ margin: 0, flexShrink: 0 }}>{STEP_TYPE_CN[step.type] ?? step.type}</Tag>
                <span style={{ flex: 1, color: COLOR.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {stepDisplayLabel(step)}
                </span>
                {traceBadge(step.id)}
                <Button
                  type="text" danger icon={<DeleteOutlined />} size="small" style={{ flexShrink: 0 }}
                  onClick={() => { setLocalSteps((prev) => prev.filter((s) => s.id !== step.id)); }}
                />
              </div>
              {detail && (
                <div style={{ fontSize: 11, color: COLOR.textTertiary, paddingLeft: 28, marginTop: 2 }}>
                  {detail}
                </div>
              )}
              {err && (
                <div style={{ fontSize: 11, color: COLOR.error, paddingLeft: 28, marginTop: 2 }}>
                  ❌ {err}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Full StepListEditor for detailed property editing */}
      <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 6 }}>详细编辑（修改步骤类型、锚点、文本等）</div>
      <StepListEditor
        steps={localSteps}
        anchorOptions={anchorOptions}
        stateOptions={stateOptions}
        onChange={(s) => { setLocalSteps(s); }}
        addButtonText="添加步骤"
        emptyText="暂无步骤"
        showAddButton
      />

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" onClick={() => { onSave(localSteps); }}>
          保存步骤
        </Button>
      </div>
    </div>
  );
}

