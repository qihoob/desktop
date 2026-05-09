import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Tooltip, Button } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import { useStudioStore } from '../store';
import { ANCHOR_COLORS, type AnchorDef, type OcrCandidate } from '../types';

interface DragState { startX: number; startY: number; endX: number; endY: number; }

export function ScreenshotCanvas({ zoom, ocrCandidates = [], onAcceptCandidate }: {
  zoom: number;
  ocrCandidates?: OcrCandidate[];
  onAcceptCandidate?: (c: OcrCandidate) => void;
}): React.ReactElement {
  const {
    screenshotB64, screenshotSize, canvasMode, placingType,
    anchors, activeState, selectedAnchorId,
    addAnchor, setSelectedAnchor, setCanvasMode,
  } = useStudioStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const nextIdRef = useRef(1);

  const getOffset = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    return { left: rect?.left ?? 0, top: rect?.top ?? 0 };
  }, []);

  const commitAnchor = useCallback(
    (d: DragState) => {
      if (!placingType) return;
      const id = `${placingType.toLowerCase()}_${String(nextIdRef.current++)}`;
      const ix = Math.round(d.startX / zoom);
      const iy = Math.round(d.startY / zoom);
      const ex = Math.round(d.endX / zoom);
      const ey = Math.round(d.endY / zoom);

      const anchor: AnchorDef = { id, type: placingType };
      if (placingType === 'Point') {
        anchor.x = ix; anchor.y = iy;
      } else if (placingType === 'DomElement') {
        anchor.primarySelector = '';
      } else {
        anchor.rect = {
          x: Math.min(ix, ex), y: Math.min(iy, ey),
          w: Math.max(Math.abs(ex - ix), 10), h: Math.max(Math.abs(ey - iy), 10),
        };
        if (placingType === 'List') { anchor.itemHeight = 40; anchor.scrollDirection = 'vertical'; }
      }

      addAnchor(anchor);
      setSelectedAnchor(id);
      setCanvasMode('idle');
    },
    [placingType, zoom, addAnchor, setSelectedAnchor, setCanvasMode],
  );

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (canvasMode === 'idle') { setSelectedAnchor(null); return; }
    const { left, top } = getOffset();
    setDrag({ startX: e.clientX - left, startY: e.clientY - top,
               endX: e.clientX - left, endY: e.clientY - top });
    e.preventDefault();
  }, [canvasMode, setSelectedAnchor, getOffset]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!drag) return;
    const { left, top } = getOffset();
    setDrag((d) => d && { ...d, endX: e.clientX - left, endY: e.clientY - top });
  }, [drag, getOffset]);

  const onMouseUp = useCallback((e: React.MouseEvent) => {
    if (!drag) return;
    const { left, top } = getOffset();
    const d = { ...drag, endX: e.clientX - left, endY: e.clientY - top };
    setDrag(null);
    const moved = Math.abs(d.endX - d.startX) > 3 || Math.abs(d.endY - d.startY) > 3;
    commitAnchor(moved ? d : { ...d, endX: d.startX, endY: d.startY });
  }, [drag, getOffset, commitAnchor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCanvasMode('idle'); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [setCanvasMode]);

  const stateAnchors = anchors[activeState] ?? {};
  const imgW = (screenshotSize?.w ?? 800) * zoom;
  const imgH = (screenshotSize?.h ?? 600) * zoom;
  const cursorStyle = canvasMode === 'idle' ? 'default' : placingType === 'Point' ? 'crosshair' : 'cell';

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: imgW, height: imgH, cursor: cursorStyle, flexShrink: 0 }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
    >
      {screenshotB64 ? (
        <img
          src={`data:image/png;base64,${screenshotB64}`}
          style={{ width: imgW, height: imgH, display: 'block', imageRendering: 'pixelated', userSelect: 'none' }}
          draggable={false}
          alt="screenshot"
        />
      ) : (
        <div style={{ width: imgW, height: imgH, background: '#22252C', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5C6478' }}>
          无截图 — 请选择 Session 后点击「截图」
        </div>
      )}

      {Object.values(stateAnchors).map((a) => (
        <AnchorOverlay
          key={a.id} anchor={a} zoom={zoom}
          selected={a.id === selectedAnchorId}
          onClick={() => { setSelectedAnchor(a.id); }}
        />
      ))}

      {ocrCandidates.map((c, i) => (
        <Tooltip key={`ocr-${String(i)}-${String(c.box[0])}-${String(c.box[1])}`} title={
          <Button size="small" icon={<CheckOutlined />} onClick={() => onAcceptCandidate?.(c)}>
            采纳为锚点
          </Button>
        } trigger="hover">
          <div style={{
            position: 'absolute',
            left: c.box[0] * zoom, top: c.box[1] * zoom,
            width: c.box[2] * zoom, height: c.box[3] * zoom,
            border: '1px dashed #10B981', background: 'rgba(16,185,129,0.1)',
            cursor: 'pointer', zIndex: 20,
          }}>
            <span style={{ position: 'absolute', top: 0, right: 0, background: '#10B981', color: '#fff', fontSize: 9, padding: '0 3px', lineHeight: '14px' }}>
              {c.text}
            </span>
          </div>
        </Tooltip>
      ))}

      {drag && canvasMode !== 'idle' && placingType !== 'Point' && (
        <div style={{
          position: 'absolute',
          left: Math.min(drag.startX, drag.endX), top: Math.min(drag.startY, drag.endY),
          width: Math.abs(drag.endX - drag.startX), height: Math.abs(drag.endY - drag.startY),
          border: `2px dashed ${(ANCHOR_COLORS as Record<string, string | undefined>)[placingType ?? 'Area'] ?? '#6366F1'}`,
          background: 'rgba(99,102,241,0.08)', pointerEvents: 'none',
        }} />
      )}
    </div>
  );
}

function AnchorOverlay({ anchor, zoom, selected, onClick }: {
  anchor: AnchorDef; zoom: number; selected: boolean; onClick: () => void;
}): React.ReactElement {
  const color = (ANCHOR_COLORS as Record<string, string | undefined>)[anchor.type] ?? '#6366F1';
  const border = selected ? `2px solid ${color}` : `1px solid ${color}`;

  if (anchor.type === 'Point' && anchor.x !== undefined) {
    return (
      <div
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        title={`${anchor.id} (Point)`}
        style={{
          position: 'absolute', left: anchor.x * zoom - 6, top: (anchor.y as number) * zoom - 6,
          width: 12, height: 12, borderRadius: '50%', background: color, border,
          cursor: 'pointer', boxShadow: selected ? '0 0 0 2px rgba(255,255,255,0.4)' : 'none', zIndex: 10,
        }}
      />
    );
  }

  if (anchor.rect) {
    const { x, y, w, h } = anchor.rect;
    return (
      <div
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        title={`${anchor.id} (${anchor.type})`}
        style={{
          position: 'absolute', left: x * zoom, top: y * zoom, width: w * zoom, height: h * zoom,
          border, background: selected ? `${color}22` : `${color}11`, cursor: 'pointer', zIndex: 10,
        }}
      >
        <span style={{
          position: 'absolute', top: 0, left: 0, background: color, color: '#fff',
          fontSize: 10, padding: '0 3px', lineHeight: '16px', borderRadius: '0 0 4px 0', whiteSpace: 'nowrap',
        }}>
          {anchor.id}
        </span>
      </div>
    );
  }

  return <></>;
}
