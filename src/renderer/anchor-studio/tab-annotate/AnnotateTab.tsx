import React, { useEffect, useState } from 'react';
import { Button, Select, Space, Tooltip, message, Segmented, Badge } from 'antd';
import {
  CameraOutlined, ExportOutlined, CloudUploadOutlined, ScanOutlined,
} from '@ant-design/icons';
import {
  exportStudioDocs, getNextSelectedSessionId, listStudioSessions, pushStudioReview, takeStudioScreenshot,
} from '../api';
import { useStudioStateOptions } from '../hooks';
import { useStudioStore } from '../store';
import { ScreenshotCanvas } from './ScreenshotCanvas';
import { AnchorSidebar } from './AnchorSidebar';
import { AnchorForm } from './AnchorForm';
import { StateDictPanel } from './StateDictPanel';
import { COLOR } from '../../styles/theme';

interface OcrCandidate { text: string; box: [number, number, number, number]; }

const ZOOM_OPTIONS = [
  { value: 1, label: '100%' },
  { value: 1.5, label: '150%' },
  { value: 2, label: '200%' },
];

type SideMode = 'anchors' | 'states';

export function AnnotateTab(): React.ReactElement {
  const screenshotB64 = useStudioStore((state) => state.screenshotB64);
  const screenshotSize = useStudioStore((state) => state.screenshotSize);
  const activeState = useStudioStore((state) => state.activeState);
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const setActiveState = useStudioStore((state) => state.setActiveState);
  const setScreenshot = useStudioStore((state) => state.setScreenshot);
  const getExportData = useStudioStore((state) => state.getExportData);
  const addAnchor = useStudioStore((state) => state.addAnchor);
  const [zoom, setZoom] = useState(1);
  const [sideMode, setSideMode] = useState<SideMode>('anchors');
  const [sessions, setSessions] = useState<Array<{ sessionId: string; label: string }>>([]);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [ocrCandidates, setOcrCandidates] = useState<OcrCandidate[]>([]);
  const [autoDetecting, setAutoDetecting] = useState(false);

  const loadSessions = async (): Promise<string | null> => {
    const list = await listStudioSessions();
    setSessions(list);
    const nextSelectedSessionId = getNextSelectedSessionId(list, selectedSession);
    setSelectedSession(nextSelectedSessionId);
    return nextSelectedSessionId;
  };

  const takeScreenshot = async () => {
    const sessionId = selectedSession ?? await loadSessions();
    if (!sessionId) { void message.warning('请先选择会话'); return; }
    try {
      const b64 = await takeStudioScreenshot(sessionId);
      const img = new Image();
      img.onload = () => { setScreenshot(b64, img.naturalWidth, img.naturalHeight); };
      img.onerror = () => { void message.error('图片加载失败'); };
      img.src = `data:image/png;base64,${b64}`;
    } catch (e) {
      void message.error(`截图失败: ${String(e)}`);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadSessions(); }, [activeGroupId]);

  useEffect(() => {
    const unsubscribe = window.electronAPI.on('sessions:update', (updated) => {
      const list = updated as Array<{ sessionId: string; label: string }>;
      setSessions(list);
      setSelectedSession((prev) => getNextSelectedSessionId(list, prev));
    });
    return unsubscribe;
  }, []);

  const handleAutoDetect = async () => {
    if (!screenshotB64) { void message.warning('请先截图'); return; }
    setAutoDetecting(true);
    try {
      const candidates = await window.electronAPI.invoke('as:auto-detect', screenshotB64) as OcrCandidate[];
      setOcrCandidates(candidates);
      void message.success(`检测到 ${String(candidates.length)} 个候选锚点`);
    } catch {
      void message.error('OCR 自动检测失败');
    } finally {
      setAutoDetecting(false);
    }
  };

  const acceptCandidate = (c: OcrCandidate) => {
    const id = `text_${c.text.replace(/\s+/g, '_').slice(0, 12)}_${String(Date.now())}`;
    const [x, y, w, h] = c.box;
    addAnchor({ id, type: 'Area', rect: { x, y, w, h }, verifyText: c.text });
    setOcrCandidates((prev) => prev.filter((p) => p !== c));
  };

  const handleExport = async () => {
    await exportStudioDocs(getExportData());
    void message.success('已导出 coord-map.yml + states.yml');
  };

  const handlePushReview = async () => {
    const result = await pushStudioReview();
    if (result.ok) {
      void message.success('已推送审核');
    } else {
      void message.error(`推送失败：${result.error ?? '未知错误'}`);
    }
  };

  const stateOptions = useStudioStateOptions();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: COLOR.bgBase }}>
      {/* Toolbar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px',
        borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0,
      }}>
        <Select
          placeholder="选择会话"
          value={selectedSession}
          onChange={setSelectedSession}
          options={sessions.map((s) => ({ value: s.sessionId, label: s.label }))}
          style={{ width: 160 }}
          size="small"
        />
        <Button size="small" icon={<CameraOutlined />} onClick={() => { void takeScreenshot(); }}>截图</Button>
        <Badge count={ocrCandidates.length} size="small">
          <Button size="small" icon={<ScanOutlined />} onClick={() => { void handleAutoDetect(); }} loading={autoDetecting}>
            自动检测
          </Button>
        </Badge>

        <div style={{ width: 1, height: 20, background: COLOR.borderDefault }} />

        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>状态：</span>
        <Select value={activeState} options={stateOptions} onChange={setActiveState} style={{ width: 160 }} size="small" />

        <div style={{ width: 1, height: 20, background: COLOR.borderDefault }} />

        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>缩放：</span>
        <Segmented
          size="small"
          value={zoom}
          onChange={(v) => { setZoom(v); }}
          options={ZOOM_OPTIONS}
        />

        {screenshotSize && (
          <span style={{ fontSize: 11, color: COLOR.textTertiary }}>
            {screenshotSize.w} × {screenshotSize.h}
          </span>
        )}

        <div style={{ flex: 1 }} />
        <Space>
          <Tooltip title="导出 coord-map.yml + states.yml">
            <Button size="small" icon={<ExportOutlined />} onClick={() => { void handleExport(); }}>导出</Button>
          </Tooltip>
          <Tooltip title="推送至业务后台审核">
            <Button size="small" type="primary" icon={<CloudUploadOutlined />} onClick={() => { void handlePushReview(); }}>
              推送审核
            </Button>
          </Tooltip>
        </Space>
      </div>

      {/* Main area */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Left sidebar */}
        <div style={{ width: 220, flexShrink: 0, borderRight: `1px solid ${COLOR.borderDefault}`, display: 'flex', flexDirection: 'column' }}>
          <Segmented
            value={sideMode}
            onChange={(v) => { setSideMode(v as SideMode); }}
            options={[{ value: 'anchors', label: '锚点' }, { value: 'states', label: '状态字典' }]}
            style={{ margin: 8 }}
            size="small"
            block
          />
          <div style={{ flex: 1, overflow: 'hidden' }}>
            {sideMode === 'anchors' ? <AnchorSidebar /> : <StateDictPanel />}
          </div>
        </div>

        {/* Canvas area */}
        <div style={{ flex: 1, overflow: 'auto', padding: 16, background: '#111' }}>
          <ScreenshotCanvas zoom={zoom} ocrCandidates={ocrCandidates} onAcceptCandidate={acceptCandidate} />
        </div>

        {/* Right form */}
        <div style={{ width: 280, flexShrink: 0, borderLeft: `1px solid ${COLOR.borderDefault}`, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
          <div style={{ padding: '8px 12px', borderBottom: `1px solid ${COLOR.borderDefault}`, fontSize: 12, color: COLOR.textSecondary }}>
            锚点属性
          </div>
          <AnchorForm />
        </div>
      </div>
    </div>
  );
}
