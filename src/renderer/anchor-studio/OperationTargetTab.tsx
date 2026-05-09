import React, { useEffect, useState } from 'react';
import { Button, Drawer, Form, Input, Modal, Segmented, Select, Space, Tag, Tooltip, message } from 'antd';
import {
  BranchesOutlined, CaretRightOutlined, DeleteOutlined, EditOutlined, PauseOutlined,
  PlusOutlined, ReloadOutlined, StopOutlined, UnorderedListOutlined, VideoCameraAddOutlined,
} from '@ant-design/icons';
import {
  deleteStudioPack, deleteStudioAtom, getNextSelectedSessionId,
  listStudioSessions, loadStudioAtoms, loadStudioGroupDocs, loadStudioPacks,
  runStudioPack, saveStudioPack, setStudioActiveGroup, stopStudioPack,
  toggleStudioPackPause, type StudioSession,
} from './api';
import { AddSegmentModal } from './AddSegmentModal';
import { RunPackModal } from './RunPackModal';
import { extractPackVariables } from './pack-utils';
import { LinearSegmentRecorder } from './LinearSegmentRecorder';
import { LoopSegmentRecorder } from './LoopSegmentRecorder';
import { MonitorSegmentRecorder } from './MonitorSegmentRecorder';
import { MultiBranchSegmentRecorder } from './MultiBranchSegmentRecorder';
import {
  computeConfidenceScore, confidenceStars, getEffectiveSegments, getLoopBodySteps,
  getSegmentSteps, isAutoAtomId, starString, STEP_TYPE_CN, stepDisplayLabel,
} from './segment-utils';
import { useStudioStore } from './store';
import type {
  AtomDef, AtomScenarioDef, PackDef, PackSegment, PackSegmentType, PackStep,
} from './types';
import { COLOR } from '../styles/theme';

type RightPanelView =
  | { mode: 'canvas' }
  | { mode: 'record-linear'; existingSegment?: PackSegment }
  | { mode: 'record-multi' }
  | { mode: 'record-multi-edit'; existingSegment: PackSegment }
  | { mode: 'record-loop' }
  | { mode: 'record-monitor' };

// ─── Main component ───────────────────────────────────────────────────────────

export function OperationTargetTab(): React.ReactElement {
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const packs = useStudioStore((state) => state.packs);
  const atoms = useStudioStore((state) => state.atoms);
  const setPacks = useStudioStore((state) => state.setPacks);
  const setAtoms = useStudioStore((state) => state.setAtoms);
  const updatePack = useStudioStore((state) => state.updatePack);
  const removePack = useStudioStore((state) => state.removePack);
  const removeAtom = useStudioStore((state) => state.removeAtom);
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [view, setView] = useState<RightPanelView>({ mode: 'canvas' });
  const [running, setRunning] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [addSegmentOpen, setAddSegmentOpen] = useState(false);
  const [renameSegment, setRenameSegment] = useState<PackSegment | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PackDef | null>(null);
  const [deleteSegment, setDeleteSegment] = useState<PackSegment | null>(null);
  const [stepDetailSegment, setStepDetailSegment] = useState<PackSegment | null>(null);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [resumeModal, setResumeModal] = useState<{ packId: string; vars: Record<string, string> } | null>(null);

  useEffect(() => {
    if (!activeGroupId) return;
    void Promise.all([loadStudioPacks(), loadStudioAtoms()]).then(([packs, atoms]) => {
      setPacks(packs);
      setAtoms(atoms);
    }).catch(() => { void message.error('加载操作目标失败'); });
  }, [activeGroupId, setPacks, setAtoms]);

  useEffect(() => {
    if (!activeGroupId) { setSessions([]); setSelectedSessionId(null); return; }
    void listStudioSessions().then((all) => {
      setSessions(all);
      setSelectedSessionId((prev) => getNextSelectedSessionId(all, prev));
    }).catch(() => { void message.error('加载会话列表失败'); });
  }, [activeGroupId]);

  useEffect(() => {
    const unsub = window.electronAPI.on('sessions:update', (updated) => {
      const all = updated as StudioSession[];
      setSessions(all);
      setSelectedSessionId((prev) => getNextSelectedSessionId(all, prev));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!selectedPackId && packs.length > 0) setSelectedPackId(packs[0].id);
  }, [packs, selectedPackId]);

  const selectedPack = packs.find((p) => p.id === selectedPackId) ?? null;
  const selectedSession = sessions.find((s) => s.sessionId === selectedSessionId) ?? null;
  const packStatus = selectedSession?.packStatus ?? 'idle';

  // PRD §8.3: DPI mismatch warning
  useEffect(() => {
    return window.electronAPI.on('pack:dpi-mismatch', (info: unknown) => {
      const { recorded, current, packName } = info as { recorded: number; current: number; packName: string };
      void message.warning(
        `当前 DPI (${Math.round(current * 100)}%) 与录制时 (${Math.round(recorded * 100)}%) 不同，可能影响图像匹配。操作目标：${packName}`,
        6,
      );
    });
  }, []);

  // ─── Pack actions ──────────────────────────────────────────────────────────

  const handleRun = () => {
    if (!selectedSessionId || !selectedPackId) return;
    setRunModalOpen(true);
  };

  const handleRunConfirm = async (vars: Record<string, string>) => {
    if (!selectedSessionId || !selectedPackId) return;
    setRunModalOpen(false);
    // PRD §7.3: check for prior checkpoint progress before running
    const check = await window.electronAPI.invoke('checkpoint:has-progress', selectedPackId) as { ok: boolean; hasProgress: boolean };
    if (check.ok && check.hasProgress) {
      setResumeModal({ packId: selectedPackId, vars });
      return;
    }
    await doRunPack(selectedSessionId, selectedPackId, vars);
  };

  const doRunPack = async (sessionId: string, packId: string, vars: Record<string, string>) => {
    setRunning(true);
    try {
      await window.electronAPI.invoke('session:set-active', sessionId);
      await window.electronAPI.invoke('session:restore-after-overlay');
      await runStudioPack(sessionId, packId, vars);
      void message.success('运行完成');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setRunning(false);
      void window.electronAPI.invoke('as:overlay-open-studio');
    }
  };

  const handleStop = async () => {
    if (!selectedSessionId) return;
    await stopStudioPack(selectedSessionId);
  };

  const handlePauseToggle = async () => {
    if (!selectedSessionId || !selectedSession) return;
    await toggleStudioPackPause(selectedSessionId, selectedSession.packStatus !== 'paused');
  };

  // ─── Segment actions ───────────────────────────────────────────────────────

  const handlePickSegmentType = (type: PackSegmentType) => {
    setAddSegmentOpen(false);
    if (type === 'linear') setView({ mode: 'record-linear' });
    else if (type === 'multi') setView({ mode: 'record-multi' });
    else if (type === 'loop') setView({ mode: 'record-loop' });
    else setView({ mode: 'record-monitor' });
  };

  const handleRenameSegmentSubmit = async () => {
    if (!selectedPack || !renameSegment) return;
    const name = renameInput.trim();
    if (!name) return;
    const updatedSegments = (selectedPack.segments ?? []).map((s) => (
      s.id === renameSegment.id ? { ...s, name } : s
    ));
    updatePack(selectedPack.id, { segments: updatedSegments });
    await saveStudioPack({ ...selectedPack, segments: updatedSegments });
    setRenameSegment(null);
    void message.success('已改名');
  };

  const handleDeleteStepFromSegment = async (seg: PackSegment, stepId: string) => {
    if (!selectedPack) return;
    const newStepIds = (seg.stepIds ?? []).filter((id) => id !== stepId);
    const updatedSteps = selectedPack.steps.filter((s) => s.id !== stepId);
    const updatedSegments = (selectedPack.segments ?? []).map((s) =>
      s.id === seg.id ? { ...s, stepIds: newStepIds } : s,
    );
    updatePack(selectedPack.id, { steps: updatedSteps, segments: updatedSegments });
    await saveStudioPack({ ...selectedPack, steps: updatedSteps, segments: updatedSegments });
    setStepDetailSegment((prev) => prev ? { ...prev, stepIds: newStepIds } : null);
    void message.success('已删除该步骤');
  };

  const handleEditStepText = async (stepId: string, text: string) => {
    if (!selectedPack) return;
    const updatedSteps = selectedPack.steps.map((s) =>
      s.id === stepId ? { ...s, text } : s,
    );
    updatePack(selectedPack.id, { steps: updatedSteps });
    await saveStudioPack({ ...selectedPack, steps: updatedSteps });
  };

  // Insert an input step right after the given click step, reusing its anchor.
  // The user can then fill in the text (literal or {变量名}) inline.
  const handleInsertInputAfter = async (seg: PackSegment, afterStepId: string) => {
    if (!selectedPack) return;
    const afterStep = selectedPack.steps.find((s) => s.id === afterStepId);
    if (!afterStep) return;
    const newId = `step_input_${String(Date.now())}_${Math.random().toString(36).slice(2, 6)}`;
    const newStep: PackStep = {
      id: newId,
      type: 'input',
      anchorId: afterStep.anchorId,
      label: '输入文字',
      text: '',
      clearFirst: false,
    };
    // Insert into pack.steps right after the click step (preserve overall order).
    const idx = selectedPack.steps.findIndex((s) => s.id === afterStepId);
    const updatedSteps = [
      ...selectedPack.steps.slice(0, idx + 1),
      newStep,
      ...selectedPack.steps.slice(idx + 1),
    ];
    // Insert into segment.stepIds at the corresponding position.
    const segStepIds = seg.stepIds ?? [];
    const segIdx = segStepIds.indexOf(afterStepId);
    const newSegStepIds = segIdx === -1
      ? [...segStepIds, newId]
      : [...segStepIds.slice(0, segIdx + 1), newId, ...segStepIds.slice(segIdx + 1)];
    const updatedSegments = (selectedPack.segments ?? []).map((s) =>
      s.id === seg.id ? { ...s, stepIds: newSegStepIds } : s,
    );
    updatePack(selectedPack.id, { steps: updatedSteps, segments: updatedSegments });
    await saveStudioPack({ ...selectedPack, steps: updatedSteps, segments: updatedSegments });
    setStepDetailSegment((prev) => prev ? { ...prev, stepIds: newSegStepIds } : null);
    void message.success('已插入输入步骤，请填写文字或 {变量名}');
  };

  const handleDeleteSegmentConfirm = async () => {
    if (!selectedPack || !deleteSegment) return;
    const seg = deleteSegment;
    let updatedSteps = selectedPack.steps;
    if (seg.type === 'linear' && seg.stepIds) {
      const removeSet = new Set(seg.stepIds);
      updatedSteps = selectedPack.steps.filter((s) => !removeSet.has(s.id));
    } else if (seg.type === 'multi') {
      // Remove the callAtom step (its ID equals segment.id by convention)
      updatedSteps = selectedPack.steps.filter((s) => s.id !== seg.id);
      // Also remove normalization loop step if present
      if (seg.normalizationConfig) {
        updatedSteps = updatedSteps.filter((s) => s.id !== `${seg.id}_norm`);
      }
      // Delete the auto-generated multi_scenario atom
      if (seg.atomId && isAutoAtomId(seg.atomId)) {
        try { await deleteStudioAtom(seg.atomId); removeAtom(seg.atomId); }
        catch { /* non-fatal */ }
      }
    } else if (seg.type === 'loop' && seg.stepIds) {
      // Remove the synthetic loop PackStep(s) listed in stepIds
      const removeSet = new Set(seg.stepIds);
      updatedSteps = selectedPack.steps.filter((s) => !removeSet.has(s.id));
    } else if (seg.type === 'monitor' && seg.stepIds) {
      const removeSet = new Set(seg.stepIds);
      updatedSteps = selectedPack.steps.filter((s) => !removeSet.has(s.id));
    }
    const updatedSegments = (selectedPack.segments ?? []).filter((s) => s.id !== seg.id);
    updatePack(selectedPack.id, { steps: updatedSteps, segments: updatedSegments });
    await saveStudioPack({ ...selectedPack, steps: updatedSteps, segments: updatedSegments });
    setDeleteSegment(null);
    void message.success(`环节「${seg.name}」已删除`);
  };

  const handleDeletePack = async () => {
    if (!deleteTarget) return;
    // Also delete any auto-generated multi_scenario atoms owned by this pack.
    for (const seg of deleteTarget.segments ?? []) {
      if (seg.type === 'multi' && seg.atomId && isAutoAtomId(seg.atomId)) {
        try { await deleteStudioAtom(seg.atomId); removeAtom(seg.atomId); }
        catch { /* ignore */ }
      }
    }
    removePack(deleteTarget.id);
    await deleteStudioPack(deleteTarget.id);
    if (selectedPackId === deleteTarget.id) {
      const next = packs.find((p) => p.id !== deleteTarget.id);
      setSelectedPackId(next?.id ?? null);
    }
    setDeleteTarget(null);
    void message.success('操作目标已删除');
  };

  return (
    <div style={{ height: '100%', display: 'flex', minHeight: 0 }}>
      {/* Left panel */}
      <div style={{
        width: 220, flexShrink: 0, borderRight: `1px solid ${COLOR.borderDefault}`,
        display: 'flex', flexDirection: 'column', minHeight: 0, background: COLOR.bgSurface,
      }}>
        <div style={{
          padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 8,
          borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
        }}>
          <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
            操作目标
          </span>
          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { setCreateOpen(true); }}>
            新建
          </Button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {packs.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: COLOR.textTertiary, fontSize: 12 }}>
              还没有操作目标<br />点击「新建」创建第一个
            </div>
          ) : (
            packs.map((pack) => {
              const isSelected = selectedPackId === pack.id;
              const segCount = (pack.segments ?? []).length || (pack.steps.length > 0 ? 1 : 0);
              return (
                <div
                  key={pack.id}
                  onClick={() => { setSelectedPackId(pack.id); setView({ mode: 'canvas' }); }}
                  style={{
                    padding: '9px 12px', cursor: 'pointer',
                    background: isSelected ? COLOR.primaryBg : 'transparent',
                    borderBottom: `1px solid ${COLOR.borderSubtle}`,
                    borderLeft: `3px solid ${isSelected ? COLOR.primary : 'transparent'}`,
                    transition: 'background 0.12s',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{
                      flex: 1, fontSize: 13, fontWeight: isSelected ? 600 : 400,
                      color: COLOR.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {pack.name}
                    </span>
                    <Button
                      type="text" danger size="small" icon={<DeleteOutlined />}
                      style={{ flexShrink: 0, opacity: 0.6 }}
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(pack); }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: COLOR.textTertiary, marginTop: 2 }}>
                    {segCount} 个环节{pack.description ? ` · ${pack.description}` : ''}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right panel */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: COLOR.bgBase }}>
        {selectedPack ? (
          view.mode === 'canvas' ? (
            <TargetCanvas
              pack={selectedPack}
              atoms={atoms}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onAddSegment={() => { setAddSegmentOpen(true); }}
              onRenameSegment={(seg) => { setRenameSegment(seg); setRenameInput(seg.name); }}
              onDeleteSegment={setDeleteSegment}
              onReRecordSegment={(seg) => { setView({ mode: 'record-linear', existingSegment: seg }); }}
              onEditMultiBranchSegment={(seg) => { setView({ mode: 'record-multi-edit', existingSegment: seg }); }}
              onViewSegmentSteps={setStepDetailSegment}
              onRun={handleRun}
              onStop={() => { void handleStop(); }}
              onPauseToggle={() => { void handlePauseToggle(); }}
              packStatus={packStatus}
              running={running}
            />
          ) : view.mode === 'record-linear' ? (
            <LinearSegmentRecorder
              pack={selectedPack}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onDone={() => { setView({ mode: 'canvas' }); }}
              onCancel={() => { setView({ mode: 'canvas' }); }}
              existingSegment={view.existingSegment}
            />
          ) : view.mode === 'record-multi' ? (
            <MultiBranchSegmentRecorder
              pack={selectedPack}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onDone={() => { setView({ mode: 'canvas' }); }}
              onCancel={() => { setView({ mode: 'canvas' }); }}
            />
          ) : view.mode === 'record-multi-edit' ? (
            <MultiBranchSegmentRecorder
              pack={selectedPack}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onDone={() => { setView({ mode: 'canvas' }); }}
              onCancel={() => { setView({ mode: 'canvas' }); }}
              existingSegment={view.existingSegment}
              existingAtom={atoms.find((a) => a.id === view.existingSegment.atomId) ?? undefined}
            />
          ) : view.mode === 'record-loop' ? (
            <LoopSegmentRecorder
              pack={selectedPack}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onDone={() => { setView({ mode: 'canvas' }); }}
              onCancel={() => { setView({ mode: 'canvas' }); }}
            />
          ) : (
            <MonitorSegmentRecorder
              pack={selectedPack}
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSessionChange={setSelectedSessionId}
              onDone={() => { setView({ mode: 'canvas' }); }}
              onCancel={() => { setView({ mode: 'canvas' }); }}
            />
          )
        ) : (
          <EmptyState
            packsExist={packs.length > 0}
            onCreate={() => { setCreateOpen(true); }}
          />
        )}
      </div>

      <CreateTargetModal
        open={createOpen}
        onClose={() => { setCreateOpen(false); }}
        onCreated={(pack) => { setSelectedPackId(pack.id); setView({ mode: 'canvas' }); }}
      />

      <AddSegmentModal
        open={addSegmentOpen}
        onPick={handlePickSegmentType}
        onCancel={() => { setAddSegmentOpen(false); }}
      />

      <Modal
        title="改环节名"
        open={renameSegment !== null}
        onOk={() => { void handleRenameSegmentSubmit(); }}
        onCancel={() => { setRenameSegment(null); }}
        okText="保存" destroyOnHidden
      >
        <Input
          value={renameInput}
          onChange={(e) => { setRenameInput(e.target.value); }}
          maxLength={80}
          autoFocus
        />
      </Modal>

      <Modal
        title="删除环节"
        open={deleteSegment !== null}
        onOk={() => { void handleDeleteSegmentConfirm(); }}
        onCancel={() => { setDeleteSegment(null); }}
        okText="删除" okButtonProps={{ danger: true }}
        destroyOnHidden
      >
        <span>
          确认删除环节「<b>{deleteSegment?.name}</b>」？
          {deleteSegment?.type === 'linear' && deleteSegment.stepIds
            ? `（共 ${String(deleteSegment.stepIds.length)} 步）`
            : deleteSegment?.type === 'multi'
              ? '（循环分支环节及其所有分支）'
              : deleteSegment?.type === 'loop'
                ? '（循环采集环节及其所有步骤）'
                : '（监控触发环节）'}
          <br />此操作不可恢复。
        </span>
      </Modal>

      <Modal
        title="确认删除操作目标"
        open={deleteTarget !== null}
        onOk={() => { void handleDeletePack(); }}
        onCancel={() => { setDeleteTarget(null); }}
        okText="删除" okButtonProps={{ danger: true }}
        destroyOnHidden
      >
        <span>
          确认删除操作目标「<b>{deleteTarget?.name}</b>」？包含
          {(deleteTarget?.segments ?? []).length} 个环节。此操作不可恢复。
        </span>
      </Modal>

      <RunPackModal
        open={runModalOpen}
        packName={selectedPack?.name ?? ''}
        variables={selectedPack ? extractPackVariables(selectedPack) : []}
        onRun={(vars) => { void handleRunConfirm(vars); }}
        onCancel={() => { setRunModalOpen(false); }}
      />

      {/* PRD §7.3: Resume dialog — shown when prior checkpoint progress exists */}
      <Modal
        open={resumeModal !== null}
        title="检测到未完成进度"
        onCancel={() => setResumeModal(null)}
        footer={null}
        destroyOnHidden
      >
        <p style={{ marginBottom: 16 }}>上次任务未完成，是否从断点继续？</p>
        <Space>
          <Button type="primary" onClick={() => {
            const m = resumeModal;
            setResumeModal(null);
            if (m && selectedSessionId) void doRunPack(selectedSessionId, m.packId, m.vars);
          }}>继续上次进度</Button>
          <Button danger onClick={async () => {
            const m = resumeModal;
            setResumeModal(null);
            if (!m || !selectedSessionId) return;
            await window.electronAPI.invoke('checkpoint:clear', m.packId);
            void doRunPack(selectedSessionId, m.packId, m.vars);
          }}>重新开始</Button>
          <Button onClick={() => setResumeModal(null)}>取消</Button>
        </Space>
      </Modal>

      {/* Step-detail drawer — view and delete individual steps */}
      <StepDetailDrawer
        pack={selectedPack}
        segment={stepDetailSegment}
        onClose={() => { setStepDetailSegment(null); }}
        onDeleteStep={(stepId) => {
          if (stepDetailSegment) void handleDeleteStepFromSegment(stepDetailSegment, stepId);
        }}
        onEditStepText={(stepId, text) => { void handleEditStepText(stepId, text); }}
        onInsertInputAfter={(stepId) => {
          if (stepDetailSegment) void handleInsertInputAfter(stepDetailSegment, stepId);
        }}
        onReRecord={() => {
          if (stepDetailSegment) {
            setStepDetailSegment(null);
            setView({ mode: 'record-linear', existingSegment: stepDetailSegment });
          }
        }}
      />
    </div>
  );
}

// ─── Canvas with segment rendering ────────────────────────────────────────────

interface TargetCanvasProps {
  pack: PackDef;
  atoms: AtomDef[];
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onAddSegment: () => void;
  onRenameSegment: (seg: PackSegment) => void;
  onDeleteSegment: (seg: PackSegment) => void;
  onReRecordSegment: (seg: PackSegment) => void;
  onEditMultiBranchSegment: (seg: PackSegment) => void;
  onViewSegmentSteps: (seg: PackSegment) => void;
  onRun: () => void;
  onStop: () => void;
  onPauseToggle: () => void;
  packStatus: string;
  running: boolean;
}

function TargetCanvas({
  pack, atoms, sessions, selectedSessionId, onSessionChange, onAddSegment,
  onRenameSegment, onDeleteSegment, onReRecordSegment, onEditMultiBranchSegment, onViewSegmentSteps,
  onRun, onStop, onPauseToggle, packStatus, running,
}: TargetCanvasProps) {
  const selectedSession = sessions.find((s) => s.sessionId === selectedSessionId);
  const isRunning = packStatus === 'running';
  const isPaused = packStatus === 'paused';
  const segments = getEffectiveSegments(pack);

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
      }}>
        <span style={{ fontWeight: 600, color: COLOR.textPrimary, fontSize: 14, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {pack.name}
        </span>
        {pack.description && (
          <span style={{ fontSize: 12, color: COLOR.textTertiary, flexShrink: 0 }}>{pack.description}</span>
        )}
        <Select
          placeholder="选择会话" value={selectedSessionId} onChange={onSessionChange}
          options={sessions.map((s) => ({ value: s.sessionId, label: `${s.label} (${s.groupId})` }))}
          style={{ width: 200, flexShrink: 0 }} size="small"
        />
        <Tag color={isRunning ? 'green' : isPaused ? 'gold' : 'default'} style={{ flexShrink: 0 }}>
          {isRunning ? '执行中' : isPaused ? '已暂停' : '空闲'}
        </Tag>
        <Button
          size="small" icon={<PauseOutlined />}
          disabled={!selectedSession || (!isRunning && !isPaused)} onClick={onPauseToggle}
        >
          {isPaused ? '恢复' : '暂停'}
        </Button>
        <Button
          size="small" danger icon={<StopOutlined />}
          disabled={!selectedSession || (!isRunning && !isPaused)} onClick={onStop}
        >
          停止
        </Button>
        <Button
          type="primary" size="small" icon={<CaretRightOutlined />}
          loading={running}
          disabled={!selectedSession || isRunning || segments.length === 0}
          onClick={onRun}
        >
          运行
        </Button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '16px 24px' }}>
        <TerminalNode label="起点" color={COLOR.success} />
        <FlowArrow />

        {segments.length === 0 ? (
          <div style={{
            border: `2px dashed ${COLOR.borderDefault}`, borderRadius: 8,
            padding: '24px 16px', textAlign: 'center', color: COLOR.textTertiary,
            margin: '4px 0', fontSize: 13,
          }}>
            还没有环节 · 点下方「+ 添加第一个环节」开始
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {segments.map((seg, idx) => (
              <React.Fragment key={seg.id}>
                {idx > 0 && <FlowArrow />}
                {seg.type === 'linear' ? (
                  <LinearSegmentCard
                    pack={pack}
                    segment={seg}
                    onRename={() => { onRenameSegment(seg); }}
                    onDelete={() => { onDeleteSegment(seg); }}
                    onReRecord={() => { onReRecordSegment(seg); }}
                    onViewSteps={() => { onViewSegmentSteps(seg); }}
                  />
                ) : seg.type === 'multi' ? (
                  <MultiSegmentCard
                    segment={seg}
                    atoms={atoms}
                    onRename={() => { onRenameSegment(seg); }}
                    onDelete={() => { onDeleteSegment(seg); }}
                    onEditBranches={() => { onEditMultiBranchSegment(seg); }}
                  />
                ) : seg.type === 'loop' ? (
                  <LoopSegmentCard
                    pack={pack}
                    segment={seg}
                    onRename={() => { onRenameSegment(seg); }}
                    onDelete={() => { onDeleteSegment(seg); }}
                  />
                ) : (
                  <MonitorSegmentCard
                    segment={seg}
                    onRename={() => { onRenameSegment(seg); }}
                    onDelete={() => { onDeleteSegment(seg); }}
                  />
                )}
              </React.Fragment>
            ))}
          </div>
        )}

        <FlowArrow />
        <TerminalNode label="完成" color={COLOR.error} />

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Button
            type="dashed" icon={<VideoCameraAddOutlined />}
            onClick={onAddSegment} size="small"
          >
            {segments.length === 0 ? '+ 添加第一个环节' : '+ 在底下加一个新环节'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Segment cards ────────────────────────────────────────────────────────────

function LinearSegmentCard({
  pack, segment, onRename, onDelete, onReRecord, onViewSteps,
}: {
  pack: PackDef; segment: PackSegment;
  onRename: () => void; onDelete: () => void;
  onReRecord: () => void; onViewSteps: () => void;
}) {
  const steps = getSegmentSteps(pack, segment);
  return (
    <div style={{
      border: `1px solid ${COLOR.borderDefault}`,
      borderLeft: `4px solid ${COLOR.info}`,
      borderRadius: 8, background: COLOR.bgSurface, padding: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Tag color="blue" style={{ margin: 0 }}>都一样</Tag>
        <span style={{ fontSize: 14, fontWeight: 600, color: COLOR.textPrimary, flex: 1 }}>
          {segment.name}
        </span>
        <span style={{ fontSize: 12, color: COLOR.textTertiary, flexShrink: 0 }}>
          {steps.length} 步
        </span>
        <Tooltip title="查看 / 删除步骤">
          <Button type="text" size="small" icon={<UnorderedListOutlined />} onClick={onViewSteps} />
        </Tooltip>
        <Tooltip title="重新录制此环节">
          <Button type="text" size="small" icon={<ReloadOutlined />} onClick={onReRecord} />
        </Tooltip>
        <SegmentActionMenu onRename={onRename} onDelete={onDelete} />
      </div>
      {steps.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {steps.slice(0, 8).map((s, i) => (
            <Tooltip key={s.id} title={stepDisplayLabel(s)}>
              <Tag color="default" style={{ margin: 0, fontSize: 11 }}>
                {i + 1}. {STEP_TYPE_CN[s.type] ?? s.type}
              </Tag>
            </Tooltip>
          ))}
          {steps.length > 8 && (
            <Tag style={{ margin: 0, fontSize: 11 }}>+{steps.length - 8}</Tag>
          )}
        </div>
      )}
    </div>
  );
}

function MultiSegmentCard({
  segment, atoms, onRename, onDelete, onEditBranches,
}: { segment: PackSegment; atoms: AtomDef[]; onRename: () => void; onDelete: () => void; onEditBranches: () => void }) {
  const atom = segment.atomId ? atoms.find((a) => a.id === segment.atomId) ?? null : null;
  const scenarios: AtomScenarioDef[] = atom?.scenarios ?? [];
  return (
    <div style={{
      border: `1px solid ${COLOR.borderDefault}`,
      borderLeft: `4px solid #8B5CF6`,
      borderRadius: 8, background: COLOR.bgSurface, padding: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Tag color="purple" icon={<BranchesOutlined />} style={{ margin: 0 }}>不一样</Tag>
        <span style={{ fontSize: 14, fontWeight: 600, color: COLOR.textPrimary, flex: 1 }}>
          {segment.name}
        </span>
        <span style={{ fontSize: 12, color: COLOR.textTertiary, flexShrink: 0 }}>
          {scenarios.length} 种情况
        </span>
        <Tooltip title="编辑/重录某个分支">
          <Button type="text" size="small" icon={<EditOutlined />} onClick={onEditBranches} />
        </Tooltip>
        <SegmentActionMenu onRename={onRename} onDelete={onDelete} />
      </div>

      {scenarios.length === 0 ? (
        <div style={{ fontSize: 12, color: COLOR.textTertiary, fontStyle: 'italic' }}>
          {atom ? '此循环分支环节没有分支' : '关联的环节数据已丢失'}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {scenarios.map((scenario) => {
            const stars = confidenceStars(computeConfidenceScore(scenario.fingerprint));
            return (
              <div
                key={scenario.id}
                style={{
                  flex: '1 1 200px', minWidth: 200,
                  background: COLOR.bgElevate, border: `1px solid ${COLOR.borderDefault}`,
                  borderRadius: 6, padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 4 }}>
                  {scenario.name}
                </div>
                <div style={{ fontSize: 11, color: COLOR.textTertiary }}>
                  共 {scenario.steps.length} 步
                </div>
                <div style={{
                  fontSize: 12, marginTop: 4,
                  color: stars >= 4 ? COLOR.success : stars >= 2 ? COLOR.warning : COLOR.error,
                }}>
                  {starString(stars)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LoopSegmentCard({
  pack, segment, onRename, onDelete,
}: { pack: PackDef; segment: PackSegment; onRename: () => void; onDelete: () => void }) {
  const bodySteps = getLoopBodySteps(pack, segment);
  const extractLabel = segment.loopExtractType === 'contact_card'
    ? '提取名片'
    : segment.loopExtractType === 'ocr'
      ? 'OCR采集'
      : '仅操作';
  const untilLabel = segment.loopUntil === 'scroll_unchanged'
    ? '滚到底'
    : segment.loopUntil === 'max_iterations'
      ? `最多 ${String(segment.loopMaxIterations ?? '?')} 次`
      : '手动';
  return (
    <div style={{
      border: `1px solid ${COLOR.borderDefault}`,
      borderLeft: `4px solid #F59E0B`,
      borderRadius: 8, background: COLOR.bgSurface, padding: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Tag color="gold" style={{ margin: 0 }}>🔁 循环</Tag>
        <span style={{ fontSize: 14, fontWeight: 600, color: COLOR.textPrimary, flex: 1 }}>
          {segment.name}
        </span>
        <span style={{ fontSize: 12, color: COLOR.textTertiary, flexShrink: 0 }}>
          {untilLabel} · {extractLabel} · {bodySteps.length} 步/轮
        </span>
        <SegmentActionMenu onRename={onRename} onDelete={onDelete} />
      </div>
      {segment.loopResultVar && (
        <div style={{ fontSize: 11, color: COLOR.textTertiary }}>
          结果 → <code>{segment.loopResultVar}</code>
        </div>
      )}
    </div>
  );
}

function MonitorSegmentCard({
  segment, onRename, onDelete,
}: { segment: PackSegment; onRename: () => void; onDelete: () => void }) {
  const MONITOR_LABEL: Record<string, string> = {
    new_friend: '新好友申请',
    bubble: '消息气泡',
    text: '屏幕文字',
    image: '屏幕图案',
  };
  const typeLabel = MONITOR_LABEL[segment.monitorConfig?.type ?? ''] ?? segment.monitorConfig?.type ?? '未知';
  const interval = segment.monitorConfig?.intervalMs
    ? `每 ${String(segment.monitorConfig.intervalMs / 1000)} 秒`
    : '';
  return (
    <div style={{
      border: `1px solid ${COLOR.borderDefault}`,
      borderLeft: `4px solid #FBB724`,
      borderRadius: 8, background: COLOR.bgSurface, padding: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Tag color="gold" style={{ margin: 0 }}>👁️ 监控</Tag>
        <span style={{ fontSize: 14, fontWeight: 600, color: COLOR.textPrimary, flex: 1 }}>
          {segment.name}
        </span>
        <span style={{ fontSize: 12, color: COLOR.textTertiary, flexShrink: 0 }}>
          {typeLabel}{interval ? ` · ${interval}` : ''}
        </span>
        <SegmentActionMenu onRename={onRename} onDelete={onDelete} />
      </div>
    </div>
  );
}

function SegmentActionMenu({ onRename, onDelete }: { onRename: () => void; onDelete: () => void }) {
  return (
    <Space size={2} style={{ flexShrink: 0 }}>
      <Tooltip title="改名">
        <Button type="text" size="small" icon={<EditOutlined />} onClick={onRename} />
      </Tooltip>
      <Tooltip title="删除整个环节">
        <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={onDelete} />
      </Tooltip>
    </Space>
  );
}

// ─── Bits ─────────────────────────────────────────────────────────────────────

function TerminalNode({ label, color }: { label: string; color: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '6px 0' }}>
      <div style={{
        background: color, color: '#fff', borderRadius: 24, padding: '4px 24px',
        fontSize: 13, fontWeight: 700, letterSpacing: 0.5,
      }}>
        {label}
      </div>
    </div>
  );
}

function FlowArrow() {
  return (
    <div style={{ textAlign: 'center', color: COLOR.textTertiary, lineHeight: '20px', fontSize: 16, userSelect: 'none' }}>↓</div>
  );
}

function EmptyState({ packsExist, onCreate }: { packsExist: boolean; onCreate: () => void }) {
  return (
    <div style={{
      flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: COLOR.textTertiary, flexDirection: 'column', gap: 12,
    }}>
      <span style={{ fontSize: 36, lineHeight: 1 }}>🎯</span>
      <span style={{ fontSize: 14 }}>
        {packsExist ? '从左侧选择一个操作目标' : '点击左侧「新建」创建第一个操作目标'}
      </span>
      {!packsExist && (
        <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
          新建操作目标
        </Button>
      )}
    </div>
  );
}

// ─── Step detail drawer ───────────────────────────────────────────────────────

interface StepDetailDrawerProps {
  pack: PackDef | null;
  segment: PackSegment | null;
  onClose: () => void;
  onDeleteStep: (stepId: string) => void;
  onEditStepText: (stepId: string, text: string) => void;
  onInsertInputAfter: (stepId: string) => void;
  onReRecord: () => void;
}

function StepDetailDrawer({ pack, segment, onClose, onDeleteStep, onEditStepText, onInsertInputAfter, onReRecord }: StepDetailDrawerProps) {
  const steps = pack && segment ? getSegmentSteps(pack, segment) : [];
  return (
    <Drawer
      title={
        <span>
          环节步骤：<b>{segment?.name ?? ''}</b>
          <span style={{ fontSize: 12, fontWeight: 400, color: '#888', marginLeft: 8 }}>
            共 {steps.length} 步
          </span>
        </span>
      }
      open={segment !== null}
      onClose={onClose}
      size="default"
      extra={
        <Button size="small" icon={<ReloadOutlined />} onClick={onReRecord}>
          重新录制
        </Button>
      }
      destroyOnHidden
    >
      {steps.length === 0 ? (
        <div style={{ textAlign: 'center', color: '#aaa', padding: 40 }}>
          没有步骤 · 点右上角重新录制
        </div>
      ) : (
        <>
          <div style={{
            fontSize: 12, color: COLOR.textTertiary, background: COLOR.bgElevate,
            border: `1px solid ${COLOR.borderSubtle}`, borderRadius: 6,
            padding: '8px 10px', marginBottom: 12, lineHeight: 1.7,
          }}>
            ① <b>点击</b>步骤右侧有 <b style={{ color: COLOR.primary }}>「+ 加输入」</b>，点一下会插入一个输入步骤，复用前一次点击的位置（如点搜索框 → + 加输入 = "在搜索框里输入"）。<br />
            ② 输入步骤分两种：<b style={{ color: COLOR.primary }}>变量</b>（运行时弹窗让你填，比如 <b>联系人</b>）、<b>固定文字</b>（每次都打一样的内容）。直接选模式 + 输入即可，<b>不用打大括号</b>。
          </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {steps.map((step, idx) => (
            <div
              key={step.id}
              style={{
                border: `1px solid ${COLOR.borderDefault}`, borderRadius: 6,
                background: COLOR.bgSurface, padding: '6px 10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ minWidth: 24, color: COLOR.textTertiary, fontSize: 12 }}>{idx + 1}.</span>
                <Tag color={step.type === 'input' ? 'orange' : 'blue'} style={{ margin: 0, flexShrink: 0 }}>{STEP_TYPE_CN[step.type] ?? step.type}</Tag>
                <span style={{
                  flex: 1, fontSize: 12, color: COLOR.textPrimary,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {stepDisplayLabel(step)}
                </span>
                {step.type === 'click' && (
                  <Tooltip title="在此点击步骤后插入一个输入步骤（复用此处的位置/anchor）">
                    <Button
                      type="link" size="small"
                      onClick={() => { onInsertInputAfter(step.id); }}
                      style={{ fontSize: 12, padding: '0 4px' }}
                    >
                      + 加输入
                    </Button>
                  </Tooltip>
                )}
                <Tooltip title="删除此步骤">
                  <Button
                    type="text" danger size="small" icon={<DeleteOutlined />}
                    onClick={() => { onDeleteStep(step.id); }}
                  />
                </Tooltip>
              </div>
              {step.type === 'input' && (
                <div style={{ marginTop: 6, paddingLeft: 32 }}>
                  <StepTextEditor
                    text={step.text ?? ''}
                    onSave={(text) => { onEditStepText(step.id, text); }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
        </>
      )}
    </Drawer>
  );
}

// ─── Inline text editor for input steps ──────────────────────────────────────
// Two modes — "变量" (variable) and "固定文字" (literal).
// In variable mode, the user types just the variable name (e.g. "联系人"); the
// editor stores it as `{联系人}` in step.text. In literal mode the value is
// stored verbatim. Existing text matching `^\{(.+)\}$` is loaded as variable
// mode with the inner name displayed; anything else loads as literal mode.

interface StepTextEditorProps {
  text: string;
  onSave: (text: string) => void;
}

function parseStepText(text: string): { mode: 'var' | 'literal'; value: string } {
  const m = /^\{([\w.一-龥]+)\}$/.exec(text);
  if (m) return { mode: 'var', value: m[1] };
  return { mode: 'literal', value: text };
}

function StepTextEditor({ text, onSave }: StepTextEditorProps): React.ReactElement {
  const initial = parseStepText(text);
  const [mode, setMode] = useState<'var' | 'literal'>(initial.mode);
  const [value, setValue] = useState<string>(initial.value);

  const persist = (nextMode: 'var' | 'literal', nextValue: string) => {
    const trimmed = nextValue.trim();
    const stored = trimmed === ''
      ? ''
      : nextMode === 'var' ? `{${trimmed}}` : trimmed;
    if (stored !== text) onSave(stored);
  };

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <Segmented
        size="small"
        value={mode}
        onChange={(v) => {
          const next = v as 'var' | 'literal';
          setMode(next);
          persist(next, value);
        }}
        options={[
          { label: '变量', value: 'var' },
          { label: '固定文字', value: 'literal' },
        ]}
      />
      <Input
        size="small"
        value={value}
        onChange={(e) => { setValue(e.target.value); }}
        onBlur={() => { persist(mode, value); }}
        onPressEnter={(e) => { (e.target as HTMLInputElement).blur(); }}
        placeholder={mode === 'var' ? '变量名，如：联系人 / 消息内容' : '要打的固定文字'}
        style={{ flex: 1, fontSize: 12 }}
      />
    </div>
  );
}

// ─── Create-target modal ──────────────────────────────────────────────────────

interface CreateTargetModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (pack: PackDef) => void;
}

function CreateTargetModal({ open, onClose, onCreated }: CreateTargetModalProps) {
  const groups = useStudioStore((state) => state.groups);
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const setActiveGroup = useStudioStore((state) => state.setActiveGroup);
  const addPack = useStudioStore((state) => state.addPack);
  const setPacksStore = useStudioStore((state) => state.setPacks);
  const setAtomsStore = useStudioStore((state) => state.setAtoms);
  const loadFromDisk = useStudioStore((state) => state.loadFromDisk);
  const [form] = Form.useForm<{ name: string; description?: string; targetApp: string }>();

  // PRD §6.1 — let the user pick the target app right inside the create
  // dialog. If they pick a different group than the current active one,
  // switch the studio context (load that group's packs/atoms/docs) before
  // saving so the new pack lands in the right place.
  const handleOk = async () => {
    const values = await form.validateFields();
    const targetApp = values.targetApp;
    if (targetApp !== activeGroupId) {
      setActiveGroup(targetApp);
      await setStudioActiveGroup(targetApp);
      const [docs, packs, atoms] = await Promise.all([
        loadStudioGroupDocs(),
        loadStudioPacks(),
        loadStudioAtoms(),
      ]);
      if (docs) loadFromDisk(docs.coordMap as never, docs.statesDoc as never);
      setPacksStore(packs);
      setAtomsStore(atoms);
    }
    const pack: PackDef = {
      id: `target_${String(Date.now())}`,
      name: values.name.trim(),
      description: values.description?.trim() || undefined,
      steps: [],
      segments: [],
    };
    addPack(pack);
    await saveStudioPack(pack);
    void message.success(`操作目标「${pack.name}」已创建`);
    form.resetFields();
    onClose();
    onCreated(pack);
  };

  return (
    <Modal open={open} onCancel={onClose} onOk={() => { void handleOk(); }} title="新建操作目标" okText="下一步" destroyOnHidden>
      <Form
        form={form} layout="vertical" size="small" style={{ marginTop: 12 }}
        initialValues={{ targetApp: activeGroupId ?? undefined }}
      >
        <Form.Item name="name" label="目标名字" rules={[{ required: true, message: '起个名字' }]}>
          <Input placeholder="例：拷贝通讯录、群发消息..." maxLength={50} autoFocus />
        </Form.Item>
        <Form.Item name="description" label="说明（可选）">
          <Input placeholder="这个目标做什么" maxLength={200} />
        </Form.Item>
        <Form.Item name="targetApp" label="要操作哪个软件" rules={[{ required: true, message: '请选一个应用' }]}>
          <Select
            options={groups.map((g) => ({ value: g.id, label: g.displayName }))}
            placeholder={groups.length === 0 ? '还没有应用，请先在顶部新建应用' : '选一个应用'}
            disabled={groups.length === 0}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
