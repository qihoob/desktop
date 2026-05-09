import React, { useEffect, useRef, useState } from 'react';

interface Rect { x: number; y: number; w: number; h: number }

const MIN_SIZE = 12;

export function DrawFrameApp(): React.ReactElement {
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null);
  const [currentPos, setCurrentPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const dragging = startPos !== null;
  const rootRef = useRef<HTMLDivElement>(null);

  const rect: Rect | null = startPos
    ? {
        x: Math.min(startPos.x, currentPos.x),
        y: Math.min(startPos.y, currentPos.y),
        w: Math.abs(currentPos.x - startPos.x),
        h: Math.abs(currentPos.y - startPos.y),
      }
    : null;

  const handleCancel = async () => {
    if (busy) return;
    setBusy(true);
    await window.electronAPI.invoke('as:draw-frame-cancel');
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void handleCancel();
    };
    window.addEventListener('keydown', handler);
    return (): void => { window.removeEventListener('keydown', handler); };
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMouseDown = (e: React.MouseEvent) => {
    if (busy || e.button !== 0) return;
    setStartPos({ x: e.clientX, y: e.clientY });
    setCurrentPos({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    setCurrentPos({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = async () => {
    if (!dragging || busy) return;
    if (!rect || rect.w < MIN_SIZE || rect.h < MIN_SIZE) {
      setStartPos(null);
      return;
    }
    setBusy(true);
    setStartPos(null);
    await window.electronAPI.invoke('as:draw-frame-confirm', rect);
  };

  return (
    <div
      ref={rootRef}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.18)',
        cursor: busy ? 'wait' : 'crosshair',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={() => void handleMouseUp()}
    >
      {/* Instruction banner */}
      <div style={{
        position: 'absolute',
        top: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        background: 'rgba(0, 0, 0, 0.75)',
        color: '#fff',
        padding: '6px 16px',
        borderRadius: 6,
        fontSize: 13,
        letterSpacing: 0.5,
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}>
        {busy ? '学习中…' : '拖动画框，圈出让系统认识这个状态的特征区域 · Esc 取消'}
      </div>

      {/* Drawn rect */}
      {dragging && rect && rect.w >= 4 && rect.h >= 4 && (
        <>
          {/* Vignette: 4 dark panels surrounding the clear selection area */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: rect.y, background: 'rgba(0,0,0,0.35)', pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', top: rect.y + rect.h, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.35)', pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', top: rect.y, left: 0, width: rect.x, height: rect.h, background: 'rgba(0,0,0,0.35)', pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', top: rect.y, left: rect.x + rect.w, right: 0, height: rect.h, background: 'rgba(0,0,0,0.35)', pointerEvents: 'none' }} />
          {/* Green selection border */}
          <div style={{
            position: 'absolute',
            left: rect.x,
            top: rect.y,
            width: rect.w,
            height: rect.h,
            border: '2px solid #52c41a',
            boxSizing: 'border-box',
            pointerEvents: 'none',
          }} />
          {/* Size label */}
          <div style={{
            position: 'absolute',
            left: rect.x + rect.w + 4,
            top: rect.y,
            background: 'rgba(0,0,0,0.7)',
            color: '#52c41a',
            fontSize: 11,
            padding: '1px 4px',
            borderRadius: 3,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}>
            {rect.w} × {rect.h}
          </div>
        </>
      )}
    </div>
  );
}
