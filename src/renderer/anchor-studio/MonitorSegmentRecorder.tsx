import React, { useState } from 'react';
import {
  Button, InputNumber, Radio, Select, Tag, message,
} from 'antd';
import {
  exportStudioDocs, saveStudioPack, type StudioSession,
} from './api';
import { useStudioStore } from './store';
import type { MonitorConfig, PackDef, PackSegment, PackStep } from './types';
import { COLOR } from '../styles/theme';

// PRD 14 v2 §五.4 — 监控触发环节录制向导
// 监控触发环节不需要录制操作步骤：它等待某个触发信号出现，
// 信号出现后后续环节的步骤开始执行。

interface Props {
  pack: PackDef;
  sessions: StudioSession[];
  selectedSessionId: string | null;
  onSessionChange: (id: string) => void;
  onDone: () => void;
  onCancel: () => void;
}

type MonitorType = MonitorConfig['type'];

function makeid(): string {
  return `${String(Date.now())}_${Math.random().toString(36).slice(2, 7)}`;
}

export function MonitorSegmentRecorder({
  pack, sessions, selectedSessionId, onSessionChange, onDone, onCancel,
}: Props): React.ReactElement {
  const updatePack = useStudioStore((s) => s.updatePack);
  const packs = useStudioStore((s) => s.packs);
  const getExportData = useStudioStore((s) => s.getExportData);

  const [monitorType, setMonitorType] = useState<MonitorType>('new_friend');
  const [intervalMs, setIntervalMs] = useState(3000);
  const [templateB64, setTemplateB64] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);

  const segmentId = React.useMemo(() => `seg_monitor_${makeid()}`, []);
  const waitStepId = React.useMemo(() => `monitor_wait_${makeid()}`, []);

  const handleDrawFrame = async () => {
    if (!selectedSessionId) return;
    setDrawing(true);
    try {
      const result = await window.electronAPI.invoke('as:draw-frame', selectedSessionId) as { imageTemplateB64?: string } | null;
      if (result?.imageTemplateB64) {
        setTemplateB64(result.imageTemplateB64);
        void message.success('✓ 已保存触发图案');
      }
    } catch (err) {
      void message.error(String(err));
    } finally {
      setDrawing(false);
    }
  };

  const canSave = monitorType === 'new_friend' || Boolean(templateB64);

  const handleSave = async () => {
    if (!canSave) { void message.warning('请先框选触发图案'); return; }
    setBusy(true);
    try {
      const currentPack = packs.find((p) => p.id === pack.id);
      if (!currentPack) return;

      const monitorConfig: MonitorConfig = {
        type: monitorType,
        intervalMs,
        templateB64: templateB64 ?? undefined,
      };

      // Synthetic wait step — polls for trigger condition
      const waitStep: PackStep = {
        id: waitStepId,
        type: 'wait',
        label: '等待监控触发',
        timeoutMs: 24 * 60 * 60 * 1000,
        pollMs: intervalMs,
        condition: monitorType === 'new_friend' || monitorType === 'bubble' || monitorType === 'image'
          ? (templateB64
              ? { expect: 'template_found', templateB64 }
              : { expect: 'template_found', value: '' })
          : undefined,
      };

      const newSegment: PackSegment = {
        id: segmentId,
        name: `监控触发（${MONITOR_TYPE_LABEL[monitorType]}）`,
        type: 'monitor',
        stepIds: [waitStepId],
        monitorConfig,
      };

      const updatedSteps = [...currentPack.steps, waitStep];
      const updatedSegments = [...(currentPack.segments ?? []), newSegment];
      updatePack(pack.id, { steps: updatedSteps, segments: updatedSegments });
      await saveStudioPack({ ...currentPack, steps: updatedSteps, segments: updatedSegments });
      try { await exportStudioDocs(getExportData()); } catch { /* non-fatal */ }
      void message.success(`监控触发环节已保存（每 ${String(intervalMs / 1000)} 秒检测一次）`);
      onDone();
    } catch (err) {
      void message.error(`保存失败：${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
        background: 'rgba(251,191,36,0.12)',
      }}>
        <Tag color="gold">👁️ 监控触发</Tag>
        <span style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary }}>
          配置监控触发环节 → {pack.name}
        </span>
        <div style={{ flex: 1 }} />
        <Select
          placeholder="选择已锁定会话"
          value={selectedSessionId}
          onChange={onSessionChange}
          options={sessions.map((s) => ({ value: s.sessionId, label: `${s.label} (${s.groupId})` }))}
          style={{ width: 200 }} size="small"
        />
        <Button size="small" onClick={onCancel}>取消</Button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '20px 32px' }}>
        <div style={{ maxWidth: 560 }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: COLOR.textPrimary, marginBottom: 8 }}>
            配置监控触发
          </div>
          <div style={{ fontSize: 13, color: COLOR.textSecondary, marginBottom: 24, lineHeight: 1.6 }}>
            系统会在后台持续轮询，直到检测到触发条件，然后继续执行后续环节的步骤。
          </div>

          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
              触发方式
            </div>
            <Radio.Group
              value={monitorType}
              onChange={(e) => { setMonitorType(e.target.value as MonitorType); setTemplateB64(null); }}
              style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              <Radio value="new_friend">
                <span style={{ fontSize: 13 }}>新好友申请</span>
                <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
                  微信出现新的好友申请时触发
                </div>
              </Radio>
              <Radio value="bubble">
                <span style={{ fontSize: 13 }}>消息气泡 / 红点出现</span>
                <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
                  框选气泡图案，出现时触发
                </div>
              </Radio>
              <Radio value="image">
                <span style={{ fontSize: 13 }}>屏幕出现指定图案</span>
                <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
                  框选任意图案，出现在屏幕上时触发
                </div>
              </Radio>
              <Radio value="text">
                <span style={{ fontSize: 13 }}>屏幕出现指定文字（OCR）</span>
                <div style={{ fontSize: 11, color: COLOR.textTertiary, marginLeft: 24 }}>
                  通过 OCR 检测指定文字出现时触发
                </div>
              </Radio>
            </Radio.Group>
          </div>

          {/* Template draw for image/bubble/new_friend */}
          {(monitorType === 'bubble' || monitorType === 'image') && (
            <div style={{
              marginBottom: 20, background: COLOR.bgElevate,
              border: `1px solid ${COLOR.borderDefault}`, borderRadius: 8, padding: 16,
            }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 8 }}>
                框选触发图案
              </div>
              <div style={{ fontSize: 12, color: COLOR.textSecondary, marginBottom: 12 }}>
                在屏幕上框出触发条件的特征图案（图标、按钮等）
              </div>
              <Button
                type="primary" ghost size="large"
                onClick={() => { void handleDrawFrame(); }}
                loading={drawing}
                disabled={!selectedSessionId}
                icon={<span style={{ fontSize: 16 }}>📐</span>}
                style={{ marginBottom: 10 }}
              >
                在屏幕上画框
              </Button>
              {templateB64 && (
                <div style={{ fontSize: 12, color: COLOR.success }}>
                  ✓ 已保存触发图案
                </div>
              )}
              {!templateB64 && (
                <div style={{ fontSize: 12, color: COLOR.textTertiary }}>
                  尚未框选
                </div>
              )}
            </div>
          )}

          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: COLOR.textPrimary, marginBottom: 6 }}>
              检测间隔
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: COLOR.textSecondary }}>每隔</span>
              <InputNumber
                size="small" value={intervalMs / 1000} min={2} max={60}
                onChange={(v) => { setIntervalMs((v ?? 3) * 1000); }}
                style={{ width: 80 }}
              />
              <span style={{ fontSize: 12, color: COLOR.textSecondary }}>秒检测一次（最小 2 秒）</span>
            </div>
          </div>

          <div style={{
            background: COLOR.bgElevate, border: `1px solid ${COLOR.borderDefault}`,
            borderRadius: 8, padding: 12, marginBottom: 24, fontSize: 12, color: COLOR.textSecondary, lineHeight: 1.7,
          }}>
            💡 <b>使用方法</b>：把监控触发设为操作目标的第一个环节，系统启动后会在后台等待触发条件出现，出现后自动执行后续环节（通过申请、发欢迎语等）。
          </div>

          <Button
            type="primary" size="large"
            disabled={!canSave}
            onClick={() => { void handleSave(); }}
            loading={busy}
          >
            保存监控触发配置
          </Button>
        </div>
      </div>
    </div>
  );
}

const MONITOR_TYPE_LABEL: Record<MonitorType, string> = {
  new_friend: '新好友申请',
  bubble: '消息气泡',
  text: '屏幕文字',
  image: '屏幕图案',
};
