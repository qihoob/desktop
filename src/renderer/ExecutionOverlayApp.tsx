import React, { useEffect, useState } from 'react';

interface StepMeta {
  id: string;
  type: string;
  label: string;
}

interface TraceEvent {
  type: string;
  stepId?: string;
  stepType?: string;
  stepLabel?: string;
  detail?: string;
  error?: string;
  screenshotPath?: string;
  totalSteps?: number;
  elapsedMs?: number;
}

type StepState = 'pending' | 'running' | 'done' | 'error' | 'skipped';

interface StepInfo { state: StepState; detail?: string; error?: string; screenshotPath?: string }

type ExecState = 'running' | 'paused' | 'done' | 'error';

const TYPE_CN: Record<string, string> = {
  click: '点击', input: '输入', scroll: '滚动', pressKey: '按键',
  delay: '等待', waitForState: '等待状态', callAtom: '多状态', ocrSearch: 'OCR搜索',
};

const STATE_COLOR: Record<StepState, string> = {
  pending: 'rgba(255,255,255,0.15)',
  running: 'rgba(251,191,36,0.3)',
  done: 'rgba(34,197,94,0.25)',
  error: 'rgba(239,68,68,0.25)',
  skipped: 'rgba(148,163,184,0.2)',
};

const STATE_BORDER: Record<StepState, string> = {
  pending: 'rgba(255,255,255,0.1)',
  running: '#fbbf24',
  done: '#22c55e',
  error: '#ef4444',
  skipped: '#94a3b8',
};

const STATE_ICON: Record<StepState, string> = {
  pending: '⬜',
  running: '🔄',
  done: '✅',
  error: '❌',
  skipped: '⏭️',
};

export function ExecutionOverlayApp(): React.ReactElement {
  const [sessionId, setSessionId] = useState('');
  const [branchName, setBranchName] = useState('');
  const [steps, setSteps] = useState<StepMeta[]>([]);
  const [traceMap, setTraceMap] = useState<Map<string, StepInfo>>(new Map());
  const [execState, setExecState] = useState<ExecState>('running');
  const [completionStats, setCompletionStats] = useState<{ totalSteps: number; elapsedMs: number } | null>(null);

  useEffect(() => {
    void window.electronAPI.invoke('as:exec-get-init').then((init) => {
      const data = init as { branchName: string; steps: StepMeta[]; sessionId?: string };
      setBranchName(data.branchName ?? '');
      setSteps(data.steps ?? []);
      setSessionId(data.sessionId ?? '');
    });
  }, []);

  useEffect(() => {
    return window.electronAPI.on('as:branch-trace-event', (evt: unknown) => {
      const e = evt as TraceEvent;

      // Completion event
      if (e.type === 'pack_done') {
        setExecState('done');
        if (e.totalSteps !== undefined && e.elapsedMs !== undefined) {
          setCompletionStats({ totalSteps: e.totalSteps, elapsedMs: e.elapsedMs });
        }
        return;
      }

      const sid = e.stepId;
      if (!sid) return;

      setTraceMap((prev) => {
        const next = new Map(prev);
        const cur = next.get(sid) ?? { state: 'pending' as StepState };
        if (e.type === 'step_started') {
          next.set(sid, { ...cur, state: 'running', ...(e.detail ? { detail: e.detail } : {}) });
          setTimeout(() => {
            document.getElementById(`exec-step-${sid}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }, 50);
        } else if (e.type === 'step_done') {
          next.set(sid, { ...cur, state: 'done' });
        } else if (e.type === 'step_error') {
          next.set(sid, { ...cur, state: 'error', ...(e.error ? { error: e.error } : {}), screenshotPath: e.screenshotPath });
          setExecState('error');
        }
        return next;
      });
    });
  }, []);

  const handlePause = async () => {
    if (!sessionId) return;
    await window.electronAPI.invoke('pack:pause', sessionId);
    setExecState('paused');
  };

  const handleResume = async () => {
    if (!sessionId) return;
    await window.electronAPI.invoke('pack:resume', sessionId);
    setExecState('running');
  };

  const handleStop = async () => {
    if (!sessionId) return;
    await window.electronAPI.invoke('pack:stop', sessionId);
    setExecState('done');
  };

  const runningIdx = steps.findIndex((s) => traceMap.get(s.id)?.state === 'running');
  const progress = steps.length > 0
    ? Math.round(([...traceMap.values()].filter((v) => v.state === 'done' || v.state === 'error' || v.state === 'skipped').length / steps.length) * 100)
    : 0;

  const elapsedStr = completionStats
    ? completionStats.elapsedMs < 60000
      ? `${Math.round(completionStats.elapsedMs / 1000)} 秒`
      : `${Math.floor(completionStats.elapsedMs / 60000)} 分 ${Math.round((completionStats.elapsedMs % 60000) / 1000)} 秒`
    : '';

  const headerBg = execState === 'error' ? 'rgba(239,68,68,0.2)'
    : execState === 'paused' ? 'rgba(251,191,36,0.15)'
    : execState === 'done' ? 'rgba(34,197,94,0.15)'
    : 'transparent';

  return (
    <div style={{
      width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
      background: 'transparent',
      WebkitAppRegion: 'drag' as React.CSSProperties['WebkitAppRegion'],
    }}>
      <div style={{
        margin: 8, borderRadius: 12, overflow: 'hidden',
        background: 'rgba(15,15,25,0.92)',
        border: '1px solid rgba(255,255,255,0.12)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
        display: 'flex', flexDirection: 'column',
        WebkitAppRegion: 'drag' as React.CSSProperties['WebkitAppRegion'],
        maxHeight: 'calc(100vh - 16px)',
      }}>
        {/* Header */}
        <div style={{
          padding: '8px 12px 6px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          flexShrink: 0, background: headerBg, transition: 'background 0.3s',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13 }}>
              {execState === 'done' ? '✅' : execState === 'error' ? '⚠️' : execState === 'paused' ? '⏸' : '🔄'}
            </span>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {execState === 'done' ? '执行完成' : execState === 'error' ? '执行出错' : execState === 'paused' ? '已暂停' : '正在执行'} · {branchName}
            </span>
          </div>
          {/* Progress bar */}
          {steps.length > 0 && (
            <div style={{
              marginTop: 6, height: 3, borderRadius: 2,
              background: 'rgba(255,255,255,0.1)',
              overflow: 'hidden',
            }}>
              <div style={{
                width: `${String(progress)}%`, height: '100%',
                background: execState === 'done' ? '#22c55e' : execState === 'error' ? '#ef4444' : '#fbbf24',
                borderRadius: 2, transition: 'width 0.3s',
              }} />
            </div>
          )}
        </div>

        {/* Step list */}
        <div style={{
          flex: 1, overflowY: 'auto', padding: '6px 8px',
          WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'],
        }}>
          {steps.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.3)', fontSize: 11, padding: 12 }}>
              加载中…
            </div>
          ) : steps.map((step, idx) => {
            const info = traceMap.get(step.id);
            const state: StepState = info?.state ?? 'pending';
            const isRunning = state === 'running';
            return (
              <div
                key={step.id}
                id={`exec-step-${step.id}`}
                style={{
                  marginBottom: 3, borderRadius: 6, padding: '5px 8px',
                  background: STATE_COLOR[state],
                  border: `1px solid ${STATE_BORDER[state]}`,
                  transition: 'background 0.2s, border-color 0.2s',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', minWidth: 16, flexShrink: 0 }}>
                    {idx + 1}.
                  </span>
                  <span style={{ fontSize: 10, flexShrink: 0 }}>{STATE_ICON[state]}</span>
                  <span style={{
                    fontSize: 10, background: 'rgba(251,191,36,0.2)', color: '#fbbf24',
                    borderRadius: 3, padding: '1px 4px', flexShrink: 0,
                  }}>
                    {TYPE_CN[step.type] ?? step.type}
                  </span>
                  <span style={{
                    fontSize: 11, color: isRunning ? '#fde68a' : '#cbd5e1',
                    fontWeight: isRunning ? 600 : 400,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
                  }}>
                    {step.label}
                  </span>
                </div>
                {info?.detail && (
                  <div style={{
                    fontSize: 10, color: '#94a3b8',
                    marginTop: 2, paddingLeft: 36,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {info.detail}
                  </div>
                )}
                {info?.error && (
                  <div style={{ fontSize: 10, color: '#fca5a5', marginTop: 2, paddingLeft: 36 }}>
                    ❌ {info.error}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Running step callout */}
        {runningIdx >= 0 && steps[runningIdx] && execState === 'running' && (
          <div style={{
            padding: '5px 12px',
            borderTop: '1px solid rgba(255,255,255,0.08)',
            fontSize: 11, color: '#fde68a', flexShrink: 0,
            WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'],
          }}>
            {traceMap.get(steps[runningIdx].id)?.detail ?? steps[runningIdx].label}
          </div>
        )}

        {/* Completion stats (PRD §7.4) */}
        {execState === 'done' && completionStats && (
          <div style={{
            padding: '8px 12px',
            borderTop: '1px solid rgba(34,197,94,0.3)',
            flexShrink: 0,
            WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'],
            background: 'rgba(34,197,94,0.08)',
          }}>
            <div style={{ fontSize: 11, color: '#86efac', marginBottom: 4 }}>
              ✅ 任务完成 · 共 {completionStats.totalSteps} 步 · 耗时 {elapsedStr}
            </div>
          </div>
        )}

        {/* Control bar */}
        {execState !== 'done' && (
          <div style={{
            padding: '6px 8px',
            borderTop: '1px solid rgba(255,255,255,0.08)',
            display: 'flex', gap: 4, flexShrink: 0,
            WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'],
          }}>
            {execState === 'paused' ? (
              <button onClick={() => void handleResume()} style={{ ...btnStyle('#1a3a1a', '#86efac'), flex: 1 }}>
                ▶ 继续
              </button>
            ) : (
              <button onClick={() => void handlePause()} style={{ ...btnStyle('#2a2a00', '#fde68a'), flex: 1 }}>
                ⏸ 暂停
              </button>
            )}
            <button onClick={() => void handleStop()} style={{ ...btnStyle('#3a1a1a', '#fca5a5'), flex: 1 }}>
              ■ 停止
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function btnStyle(bg: string, color: string): React.CSSProperties {
  return {
    background: bg,
    color,
    border: `1px solid ${color}33`,
    borderRadius: 6,
    padding: '5px 8px',
    fontSize: 11,
    cursor: 'pointer',
    fontFamily: 'inherit',
    transition: 'opacity 0.15s',
  };
}
