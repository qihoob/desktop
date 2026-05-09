import React, { useEffect, useState } from 'react';
import { Button, Input } from 'antd';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

const IDLE_STATUS: RecorderStatus = {
  state: 'idle',
  sessionId: null,
  groupId: null,
  label: null,
  stepCount: 0,
  bounds: null,
};

type PendingAction = 'input' | 'find-text' | 'scroll' | 'ocr-read' | 'key' | 'wait' | null;

function stepLabel(step: RecorderStep): string {
  if (step.searchText) return `🔍 找"${step.searchText}"`;
  if (step.type === 'click' && step.templateFile) return `🎯 点击（有截图）`;
  if (step.type === 'click') return `点击 (${step.x ?? 0},${step.y ?? 0})`;
  if (step.type === 'input') return `✏️ 输入"${step.text ?? ''}"`;
  if (step.type === 'scroll') return `📜 滚动 ${step.direction ?? 'down'} ×${step.amount ?? 3}`;
  if (step.type === 'captureScreenshot') return `📖 读取→${step.variable ?? ''}`;
  if (step.type === 'if') return `🔀 分支（是:${step.then?.length ?? 0}步 否:${step.else?.length ?? 0}步）`;
  if (step.type === 'key') {
    const k = step.key ?? '';
    if (k.startsWith('wait:')) return `⏱️ 等待 ${parseInt(k.slice(5))}ms`;
    return `⌨️ ${k}`;
  }
  return `步骤 #${step.seq}`;
}

const KEY_OPTIONS = [
  { value: 'Enter',     label: '回车 (Enter)' },
  { value: 'Escape',    label: '退出 (Escape)' },
  { value: 'Tab',       label: 'Tab' },
  { value: 'Backspace', label: '退格 (Backspace)' },
  { value: 'Ctrl+A',   label: '全选 (Ctrl+A)' },
  { value: 'Ctrl+C',   label: '复制 (Ctrl+C)' },
  { value: 'Ctrl+V',   label: '粘贴 (Ctrl+V)' },
];

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute',
  top: 4, left: 4, right: 4, bottom: 4,
  background: '#22252C',
  border: '1px solid #2F3542',
  borderRadius: 8,
  padding: 10,
  zIndex: 100,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
};

const LABEL_STYLE: React.CSSProperties = { fontSize: 11, color: '#9AA1B4' };

export function RecorderOverlayApp(): React.ReactElement | null {
  const [status, setStatus] = useState<RecorderStatus>(IDLE_STATUS);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('请选择下一个动作');
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [inputText, setInputText] = useState('');
  const [clearFirst, setClearFirst] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [scrollAmount, setScrollAmount] = useState('3');
  const [ocrVar, setOcrVar] = useState('');
  const [selectedKey, setSelectedKey] = useState('Enter');
  const [waitMs, setWaitMs] = useState('1000');
  const [steps, setSteps] = useState<RecorderStep[]>([]);
  const [showSteps, setShowSteps] = useState(false);
  const [deletingStepId, setDeletingStepId] = useState<string | null>(null);

  useEffect(() => {
    void window.electronAPI.invoke('as:recorder-status').then((next) => {
      setStatus(next as RecorderStatus);
    });
    return window.electronAPI.on('as:recorder-status', (next) => {
      setStatus(next as RecorderStatus);
    });
  }, []);

  if (status.state === 'idle') return null;
  const isPaused = status.state === 'paused';

  const invoke = async (channel: string, args?: unknown): Promise<{ ok: boolean }> => {
    setBusy(true);
    try {
      return (await window.electronAPI.invoke(channel, args)) as { ok: boolean };
    } finally {
      setBusy(false);
    }
  };

  const cancelPending = (): void => {
    setPendingAction(null);
    setInputText('');
    setSearchText('');
    setOcrVar('');
  };

  // ── confirm handlers ────────────────────────────────────────────────────────

  const handleClick = async (): Promise<void> => {
    setHint('请在微信上框选目标区域...');
    const r = await invoke('as:recorder-action-click');
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '框选已取消');
  };

  const handleInputConfirm = async (): Promise<void> => {
    if (!inputText.trim()) return;
    const text = inputText;
    cancelPending();
    setHint('请在微信上框选输入框位置...');
    const r = await invoke('as:recorder-action-input', { text, clearFirst });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '框选已取消');
  };

  const handleFindTextConfirm = async (): Promise<void> => {
    if (!searchText.trim()) return;
    const text = searchText;
    cancelPending();
    setHint('请框选要搜索的列表区域...');
    const r = await invoke('as:recorder-action-find-text', { searchText: text });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '框选已取消');
  };

  const handleScrollConfirm = async (): Promise<void> => {
    cancelPending();
    setHint('请框选可滚动的区域...');
    const r = await invoke('as:recorder-action-scroll', { amount: parseInt(scrollAmount) || 3, direction: 'down' });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '框选已取消');
  };

  const handleOcrReadConfirm = async (): Promise<void> => {
    const variable = ocrVar.trim() || `文字_${status.stepCount + 1}`;
    cancelPending();
    setHint('请框选要读取文字的区域...');
    const r = await invoke('as:recorder-action-ocr-read', { variable });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '框选已取消');
  };

  const handleKeyConfirm = async (): Promise<void> => {
    cancelPending();
    const r = await invoke('as:recorder-action-key', { key: selectedKey });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '操作失败');
  };

  const handleWaitConfirm = async (): Promise<void> => {
    cancelPending();
    const r = await invoke('as:recorder-action-wait', { ms: parseInt(waitMs) || 1000 });
    setHint(r.ok ? `已录 ${status.stepCount + 1} 步，请选择下一个动作` : '操作失败');
  };

  const handleUndo = async (): Promise<void> => {
    const r = await invoke('as:recorder-undo-step');
    setHint(r.ok ? '已撤销上一步' : '没有可撤销的步骤');
  };

  const handleStop = async (): Promise<void> => {
    setBusy(true);
    try { await window.electronAPI.invoke('as:recorder-stop'); }
    finally { setBusy(false); }
  };

  const handleOpenStudio = async (): Promise<void> => {
    const allSteps = (await window.electronAPI.invoke('as:recorder-get-steps')) as RecorderStep[];
    setSteps(allSteps);
    setShowSteps(true);
  };

  const handlePauseResume = async (): Promise<void> => {
    await invoke(isPaused ? 'as:recorder-resume' : 'as:recorder-pause');
  };

  const handleIfClick = async (): Promise<void> => {
    setHint('请在微信上框选判断目标...');
    const r = await invoke('as:recorder-action-if-click');
    setHint(r.ok ? '已录判断点击，请继续' : '框选已取消');
  };

  const handleIfBegin = async (): Promise<void> => {
    setHint('请在微信上框选判断条件区域...');
    const r = await invoke('as:recorder-action-if-begin');
    setHint(r.ok ? '分支开始：正在录"是的话"步骤' : '框选已取消');
  };

  const handleIfSwitchElse = async (): Promise<void> => {
    const r = await invoke('as:recorder-if-switch-else');
    setHint(r.ok ? '已切换到"否的话"步骤' : '操作失败');
  };

  const handleIfEnd = async (): Promise<void> => {
    const r = await invoke('as:recorder-if-end');
    setHint(r.ok ? '分支录制完成' : '操作失败');
  };

  const contextLine = status.segmentName
    ? `${status.targetName ? status.targetName + ' · ' : ''}${status.segmentName}`
    : null;

  const injectionMode = status.injectionMode ?? 'root';
  const inBranch = injectionMode !== 'root';

  // ── pending-action confirm panel ────────────────────────────────────────────

  const pendingTitles: Record<NonNullable<PendingAction>, string> = {
    'input':     '在这里输入',
    'find-text': '找文字点',
    'scroll':    '滚动翻页',
    'ocr-read':  '读取文字',
    'key':       '按键盘',
    'wait':      '等一下',
  };

  const handlePendingConfirm = (): void => {
    switch (pendingAction) {
      case 'input':     void handleInputConfirm();    break;
      case 'find-text': void handleFindTextConfirm(); break;
      case 'scroll':    void handleScrollConfirm();   break;
      case 'ocr-read':  void handleOcrReadConfirm();  break;
      case 'key':       void handleKeyConfirm();      break;
      case 'wait':      void handleWaitConfirm();     break;
    }
  };

  return (
    <div className="recorder-overlay-window">
      <div className="recorder-overlay-card recorder-overlay-drag" style={{ flexDirection: 'column', gap: 0, padding: '8px 10px' }}>

        {/* 标题行 */}
        <div className="recorder-overlay-title" style={{ marginBottom: 2 }}>
          <span className="recorder-overlay-dot" style={{ background: isPaused ? '#faad14' : undefined }} />
          <span style={{ flex: 1 }}>{isPaused ? '已暂停' : '录制中'} · {status.stepCount} 步</span>
        </div>
        {contextLine && <div className="recorder-overlay-subtitle" style={{ color: '#faad14', marginBottom: 2 }}>{contextLine}</div>}

        {/* 状态提示行 */}
        <div className="recorder-overlay-subtitle" style={{ marginBottom: 4, color: '#69b1ff', fontSize: 11 }}>
          {hint}
        </div>
        {status.dpiScale !== undefined && (
          <div className="recorder-overlay-subtitle" style={{ marginBottom: 6, color: '#94a3b8', fontSize: 10 }}>
            DPI {Math.round(status.dpiScale * 100)}% — 执行时 DPI 需一致
          </div>
        )}

        {/* 分支模式提示条 */}
        {inBranch && (
          <div className="recorder-overlay-subtitle" style={{ marginBottom: 4, padding: '2px 6px', background: 'rgba(250,140,22,0.15)', borderRadius: 4, color: '#fa8c16', fontWeight: 600, fontSize: 11 }}>
            📋 分支录制中 · {injectionMode === 'if-then' ? '是的话' : '否的话'}
          </div>
        )}

        {/* 操作按钮网格（2列）*/}
        <div className="recorder-overlay-no-drag" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 4 }}>
          <Button size="small" onClick={() => void handleClick()} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            🎯 点这里
          </Button>
          <Button size="small" onClick={() => setPendingAction('input')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            ✏️ 在这里输入
          </Button>
          <Button size="small" onClick={() => setPendingAction('find-text')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            🔍 找文字点
          </Button>
          <Button size="small" onClick={() => setPendingAction('scroll')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            📜 滚动翻页
          </Button>
          <Button size="small" onClick={() => setPendingAction('ocr-read')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            📖 读取文字
          </Button>
          <Button size="small"
            onClick={() => { void (async () => { setHint('请框选状态图区域...'); await invoke('as:recorder-action-state-image'); setHint(`已录 ${status.stepCount + 1} 步`); })(); }}
            disabled={busy || isPaused} style={{ fontSize: 12 }}>
            🖼️ 判断图像
          </Button>
          <Button size="small" onClick={() => setPendingAction('key')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            ⌨️ 按键盘
          </Button>
          <Button size="small" onClick={() => setPendingAction('wait')} disabled={busy || isPaused} style={{ fontSize: 12 }}>
            ⏱️ 等一下
          </Button>
        </div>

        {/* 分支入口按钮（根模式下）*/}
        {!inBranch && (
          <div className="recorder-overlay-no-drag" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 4 }}>
            <Button size="small" onClick={() => void handleIfClick()} disabled={busy || isPaused} style={{ fontSize: 12 }}>
              🔀 判断点击
            </Button>
            <Button size="small" onClick={() => void handleIfBegin()} disabled={busy || isPaused} style={{ fontSize: 12 }}>
              📋 分支开始
            </Button>
          </div>
        )}

        {/* 分支控制按钮（分支录制中）*/}
        {inBranch && (
          <div className="recorder-overlay-no-drag" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 4 }}>
            {injectionMode === 'if-then' && (
              <Button size="small" onClick={() => void handleIfSwitchElse()} disabled={busy} style={{ fontSize: 12 }}>
                ↔️ 切到否
              </Button>
            )}
            <Button
              size="small" type="primary"
              onClick={() => void handleIfEnd()}
              disabled={busy}
              style={{ fontSize: 12, gridColumn: injectionMode === 'if-else' ? '1 / -1' : undefined }}
            >
              ✅ 结束分支
            </Button>
          </div>
        )}

        {/* 撤销按钮（全宽）*/}
        <div className="recorder-overlay-no-drag" style={{ marginBottom: 4 }}>
          <Button size="small" onClick={() => void handleUndo()} disabled={busy} style={{ width: '100%', fontSize: 12 }}>
            ↩️ 撤销上一步
          </Button>
        </div>

        {/* 底部控制栏 */}
        <div className="recorder-overlay-no-drag" style={{ display: 'flex', gap: 4 }}>
          <Button size="small" onClick={() => void handlePauseResume()} disabled={busy} style={{ flex: 1, fontSize: 12 }}>
            {isPaused ? '▶ 继续' : '⏸ 暂停'}
          </Button>
          <Button size="small" onClick={() => void handleOpenStudio()} disabled={busy} style={{ flex: 1, fontSize: 12 }}>
            查看步骤
          </Button>
          {!isPaused && (
            <Button size="small" danger onClick={() => void handleStop()} disabled={busy} style={{ flex: 1, fontSize: 12 }}>
              完成录制
            </Button>
          )}
        </div>
      </div>

      {/* ── 操作参数确认面板（替代所有 Modal — 避免 portal 冻结）─────────────── */}
      {pendingAction !== null && (
        <div className="recorder-overlay-no-drag" style={PANEL_STYLE}>
          <div style={{ fontSize: 12, color: '#E8EAED', fontWeight: 600, flexShrink: 0 }}>
            {pendingTitles[pendingAction]}
          </div>

          {/* input */}
          {pendingAction === 'input' && (
            <>
              <div style={LABEL_STYLE}>要输入的文字：</div>
              <Input
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onPressEnter={() => void handleInputConfirm()}
                placeholder="输入内容..."
                autoFocus
                size="small"
              />
              <label style={{ ...LABEL_STYLE, display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={clearFirst} onChange={(e) => setClearFirst(e.target.checked)} />
                先清空输入框（Ctrl+A → Delete）
              </label>
            </>
          )}

          {/* find-text */}
          {pendingAction === 'find-text' && (
            <>
              <div style={LABEL_STYLE}>要搜索的文字（支持部分匹配）：</div>
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                onPressEnter={() => void handleFindTextConfirm()}
                placeholder="如：皓月-金隅"
                autoFocus
                size="small"
              />
            </>
          )}

          {/* scroll */}
          {pendingAction === 'scroll' && (
            <>
              <div style={LABEL_STYLE}>向下滚动几格（默认 3）：</div>
              <Input
                value={scrollAmount}
                onChange={(e) => setScrollAmount(e.target.value)}
                type="number"
                min="1"
                max="20"
                size="small"
              />
            </>
          )}

          {/* ocr-read */}
          {pendingAction === 'ocr-read' && (
            <>
              <div style={LABEL_STYLE}>给读出来的文字取个变量名：</div>
              <Input
                value={ocrVar}
                onChange={(e) => setOcrVar(e.target.value)}
                placeholder="如：customerName"
                autoFocus
                size="small"
              />
            </>
          )}

          {/* key — native <select> to avoid antd Select dropdown portal */}
          {pendingAction === 'key' && (
            <>
              <div style={LABEL_STYLE}>选择要按的键：</div>
              <select
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value)}
                style={{
                  background: '#1C1E26',
                  color: '#E8EAED',
                  border: '1px solid #2F3542',
                  borderRadius: 4,
                  padding: '4px 6px',
                  fontSize: 12,
                  width: '100%',
                }}
              >
                {KEY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </>
          )}

          {/* wait */}
          {pendingAction === 'wait' && (
            <>
              <div style={LABEL_STYLE}>等待时长（毫秒，1000 = 1秒）：</div>
              <Input
                value={waitMs}
                onChange={(e) => setWaitMs(e.target.value)}
                type="number"
                min="100"
                size="small"
              />
            </>
          )}

          {/* 确认 / 取消 */}
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginTop: 'auto' }}>
            <Button size="small" type="primary" onClick={handlePendingConfirm} style={{ flex: 1, fontSize: 12 }}>
              确认
            </Button>
            <Button size="small" onClick={cancelPending} style={{ flex: 1, fontSize: 12 }}>
              取消
            </Button>
          </div>
        </div>
      )}

      {/* ── 已录步骤面板（同样用 inline 面板，避免 Modal portal 冻结）────────── */}
      {showSteps && (
        <div className="recorder-overlay-no-drag" style={PANEL_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <span style={{ flex: 1, fontSize: 12, color: '#E8EAED', fontWeight: 600 }}>
              已录步骤 ({steps.length})
            </span>
            <Button size="small" onClick={() => setShowSteps(false)} style={{ fontSize: 11 }}>
              关闭
            </Button>
          </div>
          {steps.length === 0 ? (
            <div style={{ color: '#9AA1B4', textAlign: 'center', padding: 16, fontSize: 12 }}>
              还没有步骤
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
              {steps.map((s, i) => (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', padding: '3px 4px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <span style={{ fontSize: 11, color: '#9AA1B4', width: 20, flexShrink: 0 }}>{i + 1}.</span>
                  <span style={{ flex: 1, fontSize: 12, color: '#F3F4F6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {stepLabel(s)}
                  </span>
                  <Button
                    size="small" danger
                    loading={deletingStepId === s.id}
                    disabled={deletingStepId !== null}
                    onClick={() => {
                      setDeletingStepId(s.id);
                      void window.electronAPI.invoke('as:recorder-delete-step', s.id)
                        .then((r) => {
                          if ((r as { ok: boolean }).ok) {
                            setSteps((prev) => prev.filter((x) => x.id !== s.id));
                            setHint(`已删除第 ${i + 1} 步`);
                          }
                        })
                        .finally(() => { setDeletingStepId(null); });
                    }}
                    style={{ fontSize: 11, marginLeft: 4, flexShrink: 0, minWidth: 24, padding: '0 6px' }}
                  >
                    ✕
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
