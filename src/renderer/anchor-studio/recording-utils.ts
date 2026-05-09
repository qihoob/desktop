import type { RecorderStep } from '@shared/anchor-studio-recorder';
import type { AnchorDef, PackStep } from './types';

function normalizeRecordedKey(key: string | undefined): string | null {
  if (!key) return null;
  // recorder_worker.py already normalises before emitting, so we receive "Enter"
  // not "Key.enter". Accept both forms for backward compat with saved packs.
  const alreadyNormal = new Set([
    'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', ' ',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F10', 'F11', 'F12',
  ]);
  if (alreadyNormal.has(key)) return key;
  // Legacy pynput key strings (saved packs recorded before normalisation was added).
  const legacy: Record<string, string> = {
    'Key.enter': 'Enter', 'Key.tab': 'Tab',
    'Key.esc': 'Escape', 'Key.escape': 'Escape',
    'Key.backspace': 'Backspace', 'Key.delete': 'Delete',
  };
  if (legacy[key]) return legacy[key];
  // Ctrl+X combos pass through as-is — keyboard.service.ts handles them.
  if (/^Ctrl\+\w+$/i.test(key)) return key;
  return null;
}

/**
 * Convert an `if` RecorderStep to a PackStep.
 *
 * For simple if-click (then = single click with the same template as the
 * condition), emit `findTemplate` + `clickAt` in the `then`. The plain `click`
 * step's matching is constrained to a 160×100 region around the recorded
 * coordinate, while the `if` condition's `template_found` does a full-window
 * search. They can disagree when the UI has shifted, producing a "condition
 * passed but click failed" paradox. Using `findTemplate` + `clickAt` makes the
 * click reuse the exact match position from the same full-window search.
 */
function buildIfStep(
  step: RecorderStep,
  packId: string,
  sharedAnchors: AnchorDef[],
): PackStep {
  const conditionTpl = step.conditionImageTemplate;
  const thenRaw = step.then ?? [];
  const elseRaw = step.else ?? [];

  const thenIsSimpleClick =
    thenRaw.length === 1 &&
    thenRaw[0].type === 'click' &&
    !!conditionTpl &&
    thenRaw[0].imageTemplate === conditionTpl;

  let thenSteps: PackStep[];
  if (thenIsSimpleClick) {
    const varName = `_iftpl_${String(step.seq)}`;
    thenSteps = [
      { id: `${packId}_if${step.seq}_find`, type: 'findTemplate', templateB64: conditionTpl, variable: varName, label: '定位目标' },
      { id: `${packId}_if${step.seq}_click`, type: 'clickAt', fromVar: varName, label: '点击目标' },
    ];
  } else {
    thenSteps = buildBranchPackSteps(thenRaw, `${packId}_t${step.seq}`, sharedAnchors);
  }
  const elseSteps = buildBranchPackSteps(elseRaw, `${packId}_e${step.seq}`, sharedAnchors);

  return {
    id: `step_${String(step.seq)}`,
    type: 'if',
    label: '如果图像匹配',
    condition: {
      expect: 'template_found',
      templateB64: conditionTpl,
      ...(step.searchText ? { ocrText: step.searchText } : {}),
    },
    then: thenSteps,
    else: elseSteps,
  };
}

function buildBranchPackSteps(
  branchSteps: RecorderStep[],
  subPackId: string,
  sharedAnchors: AnchorDef[],
): PackStep[] {
  const steps: PackStep[] = [];
  let lastAnchor: AnchorDef | null = null;

  const seenSeq = new Set<number>();
  const deduped = branchSteps
    .filter((s) => { if (seenSeq.has(s.seq)) return false; seenSeq.add(s.seq); return true; })
    .sort((a, b) => a.seq - b.seq);

  for (const step of deduped) {
    if (step.type === 'if') {
      steps.push(buildIfStep(step, subPackId, sharedAnchors));
      continue;
    }

    if (step.type === 'click' && typeof step.x === 'number') {
      const isRight = step.button?.toLowerCase().includes('right');
      const count = step.count;
      const anchor: AnchorDef = {
        id: `${subPackId}_click_${String(step.seq).padStart(3, '0')}`,
        type: 'Point',
        x: step.x, y: step.y ?? 0,
        ...(step.ocrAnchor ? { verifyText: step.ocrAnchor.text, ocrOffset: step.ocrAnchor.offset } : {}),
        ...(step.searchText && !step.ocrAnchor ? { verifyText: step.searchText } : {}),
        ...(step.templateFile ? { templateFile: step.templateFile } : step.imageTemplate ? { imageTemplateB64: step.imageTemplate } : {}),
      };
      sharedAnchors.push(anchor);
      const ocrText = (step.ocrAnchor?.text ?? step.searchText ?? '').trim();
      const suffix = ocrText ? ocrText : step.imageTemplate ? `图标#${steps.length + 1}` : `#${steps.length + 1}`;
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'click',
        anchorId: anchor.id,
        label: isRight ? `右键 ${suffix}` : count === 2 ? `双击 ${suffix}` : `点击 ${suffix}`,
        button: isRight ? 'right' : undefined,
        count: count && count > 1 ? count : undefined,
      });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'scroll' && typeof step.x === 'number' && typeof step.y === 'number') {
      const dir = step.direction ?? 'down';
      const prev = steps[steps.length - 1] as PackStep | undefined;
      const prevAnchor = lastAnchor;
      if (prev && prev.type === 'scroll' && prev.direction === dir &&
          prevAnchor && Math.abs((prevAnchor.x ?? 0) - step.x) < 20 && Math.abs((prevAnchor.y ?? 0) - step.y) < 20) {
        prev.amount = (prev.amount ?? 1) + (step.amount ?? 1);
        prev.label = `滚动 ${dir === 'up' ? '↑' : '↓'} ×${String(prev.amount)}`;
        continue;
      }
      const anchor = { id: `${subPackId}_scroll_${String(step.seq).padStart(3, '0')}`, type: 'Point', x: step.x, y: step.y } satisfies AnchorDef;
      sharedAnchors.push(anchor);
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'scroll', anchorId: anchor.id,
        label: `滚动 ${dir === 'up' ? '↑' : '↓'}`,
        direction: dir, amount: step.amount ?? 1,
      });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'input') {
      if (step.templateFile || step.imageTemplate) {
        const anchor: AnchorDef = {
          id: `${subPackId}_input_${String(step.seq).padStart(3, '0')}`,
          type: 'Point', x: step.x ?? 0, y: step.y ?? 0,
          ...(step.templateFile ? { templateFile: step.templateFile } : { imageTemplateB64: step.imageTemplate }),
        };
        sharedAnchors.push(anchor);
        lastAnchor = anchor;
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input', anchorId: anchor.id,
          label: `输入 #${steps.length + 1}`,
          text: step.text ?? '', clearFirst: step.clearFirst ?? false,
        });
        continue;
      }
      if (!lastAnchor) continue;
      const previous = steps[steps.length - 1] as PackStep | undefined;
      if (previous && previous.type === 'input' && previous.anchorId === lastAnchor.id && step.text) {
        previous.text = `${previous.text ?? ''}${step.text}`;
      } else {
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input', anchorId: lastAnchor.id,
          label: `输入 #${steps.length + 1}`,
          text: step.text ?? '', clearFirst: false,
        });
      }
      continue;
    }

    if (step.type === 'key') {
      if (step.key?.startsWith('wait:')) {
        const ms = Math.max(100, parseInt(step.key.slice(5)) || 1000);
        steps.push({ id: `step_${String(step.seq)}`, type: 'delay', delayMs: ms, label: `等待 ${String(ms)}ms` });
        continue;
      }
      const key = normalizeRecordedKey(step.key);
      if (!key) continue;
      if (key === 'Ctrl+V' && lastAnchor) {
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input', anchorId: lastAnchor.id,
          label: `粘贴 #${steps.length + 1}`,
          text: '', clearFirst: false,
        });
        continue;
      }
      steps.push({ id: `step_${String(step.seq)}`, type: 'pressKey', key, label: `按键 ${key}` });
      continue;
    }

    if (step.type === 'captureScreenshot') {
      const region = step.x !== undefined && step.y !== undefined && step.regionW && step.regionH
        ? { x: step.x, y: step.y, w: step.regionW, h: step.regionH } : undefined;
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'captureScreenshot',
        label: step.variable ?? `截图#${steps.length + 1}`,
        variable: step.variable, region,
      });
      continue;
    }
  }

  return steps;
}

export function buildPackFromRecording(recordedSteps: RecorderStep[], packId: string, dpiScale?: number): {
  anchors: AnchorDef[];
  steps: PackStep[];
  skipped: number;
  previewAnchors: Array<AnchorDef | null>;
  /** DPI scale at recording time, persisted to PackDef.recordedDpiScale (PRD §8.3). */
  recordedDpiScale: number | undefined;
} {
  const anchors: AnchorDef[] = [];
  const steps: PackStep[] = [];
  const previewAnchors: Array<AnchorDef | null> = [];
  let lastAnchor: AnchorDef | null = null;
  let skipped = 0;

  // Deduplicate by seq — pynput on Windows can double-fire hooks for one physical event.
  // Sort by seq before processing — click steps are augmented asynchronously (OCR +
  // template capture take 100–500 ms) and pushed to the buffer in completion order,
  // not capture order. Input/key steps push synchronously. Without sorting, an input
  // pressed right after a click can land in the buffer BEFORE the click, causing the
  // input to be dropped (lastAnchor still null at that point).
  const seenSeq = new Set<number>();
  const dedupedSteps = recordedSteps
    .filter((step) => {
      if (seenSeq.has(step.seq)) return false;
      seenSeq.add(step.seq);
      return true;
    })
    .sort((a, b) => a.seq - b.seq);

  for (const step of dedupedSteps) {
    if (step.type === 'if') {
      previewAnchors.push(null);
      steps.push(buildIfStep(step, packId, anchors));
      continue;
    }

    if (step.type === 'click' && typeof step.x === 'number') {
      const isRight = step.button?.toLowerCase().includes('right');
      const count = step.count;
      const anchor: AnchorDef = {
        id: `${packId}_click_${String(step.seq).padStart(3, '0')}`,
        type: 'Point',
        x: step.x,
        y: step.y ?? 0,
        ...(step.ocrAnchor ? { verifyText: step.ocrAnchor.text, ocrOffset: step.ocrAnchor.offset } : {}),
        // searchText from [🔍 找文字点]: stored as verifyText for OCR-based click at runtime.
        ...(step.searchText && !step.ocrAnchor ? { verifyText: step.searchText } : {}),
        ...(step.templateFile ? { templateFile: step.templateFile } : step.imageTemplate ? { imageTemplateB64: step.imageTemplate } : {}),
      };
      anchors.push(anchor);
      previewAnchors.push(anchor);
      const ocrText = (step.ocrAnchor?.text ?? step.searchText ?? '').trim();
      const suffix = ocrText
        ? ocrText
        : step.imageTemplate
          ? `图标#${steps.length + 1}`
          : `#${steps.length + 1}`;
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'click',
        anchorId: anchor.id,
        label: isRight ? `右键 ${suffix}` : count === 2 ? `双击 ${suffix}` : `点击 ${suffix}`,
        button: isRight ? 'right' : undefined,
        count: count && count > 1 ? count : undefined,
      });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'scroll' && typeof step.x === 'number' && typeof step.y === 'number') {
      const dir = step.direction ?? 'down';
      // Merge consecutive scroll ticks in the same direction at roughly the same position
      // into one step with accumulated amount, so one mouse-wheel gesture = one step.
      const prev = steps[steps.length - 1] as PackStep | undefined;
      const prevAnchor = lastAnchor;
      if (
        prev && prev.type === 'scroll' && prev.direction === dir &&
        prevAnchor && Math.abs((prevAnchor.x ?? 0) - step.x) < 20 && Math.abs((prevAnchor.y ?? 0) - step.y) < 20
      ) {
        prev.amount = (prev.amount ?? 1) + (step.amount ?? 1);
        prev.label = `滚动 ${dir === 'up' ? '↑' : '↓'} ×${String(prev.amount)}`;
        continue;
      }
      const anchor = { id: `${packId}_scroll_${String(step.seq).padStart(3, '0')}`, type: 'Point', x: step.x, y: step.y } satisfies AnchorDef;
      anchors.push(anchor);
      previewAnchors.push(anchor);
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'scroll',
        anchorId: anchor.id,
        label: `滚动 ${dir === 'up' ? '↑' : '↓'}`,
        direction: dir,
        amount: step.amount ?? 1,
      });
      lastAnchor = anchor;
      continue;
    }

    if (step.type === 'input') {
      if (step.templateFile || step.imageTemplate) {
        // New-style explicit recording: input step has its own template image.
        // Create a dedicated anchor so template matching finds the input field at runtime.
        const anchor: AnchorDef = {
          id: `${packId}_input_${String(step.seq).padStart(3, '0')}`,
          type: 'Point',
          x: step.x ?? 0,
          y: step.y ?? 0,
          ...(step.templateFile ? { templateFile: step.templateFile } : { imageTemplateB64: step.imageTemplate }),
        };
        anchors.push(anchor);
        previewAnchors.push(anchor);
        lastAnchor = anchor;
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input',
          anchorId: anchor.id,
          label: `输入 #${steps.length + 1}`,
          text: step.text ?? '',
          clearFirst: step.clearFirst ?? false,
        });
        continue;
      }
      // Old-style: drop if there is no prior click anchor.
      if (!lastAnchor) {
        previewAnchors.push(null);
        skipped += 1;
        continue;
      }
      previewAnchors.push(lastAnchor);
      const previous = steps[steps.length - 1] as PackStep | undefined;
      if (previous && previous.type === 'input' && previous.anchorId === lastAnchor.id && step.text) {
        previous.text = `${previous.text ?? ''}${step.text}`;
      } else {
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input',
          anchorId: lastAnchor.id,
          label: `输入 #${steps.length + 1}`,
          text: step.text ?? '',
          clearFirst: false,
        });
      }
      continue;
    }

    if (step.type === 'key') {
      previewAnchors.push(null);
      // Explicit wait step: key = 'wait:1000' → delay step.
      if (step.key?.startsWith('wait:')) {
        const ms = Math.max(100, parseInt(step.key.slice(5)) || 1000);
        steps.push({ id: `step_${String(step.seq)}`, type: 'delay', delayMs: ms, label: `等待 ${String(ms)}ms` });
        continue;
      }
      const key = normalizeRecordedKey(step.key);
      if (!key) {
        skipped += 1;
        continue;
      }
      // Ctrl+V recorded as a key step means clipboard was empty at record time.
      // Convert to an input step so the user can fill in text via StepTextEditor.
      if (key === 'Ctrl+V' && lastAnchor) {
        steps.push({
          id: `step_${String(step.seq)}`,
          type: 'input',
          anchorId: lastAnchor.id,
          label: `粘贴 #${steps.length + 1}`,
          text: '',
          clearFirst: false,
        });
        continue;
      }
      steps.push({ id: `step_${String(step.seq)}`, type: 'pressKey', key, label: `按键 ${key}` });
      continue;
    }

    if (step.type === 'captureScreenshot') {
      previewAnchors.push(null);
      const region = step.x !== undefined && step.y !== undefined && step.regionW && step.regionH
        ? { x: step.x, y: step.y, w: step.regionW, h: step.regionH }
        : undefined;
      steps.push({
        id: `step_${String(step.seq)}`,
        type: 'captureScreenshot',
        label: step.variable ?? `截图#${steps.length + 1}`,
        variable: step.variable,
        region,
      });
      continue;
    }

    previewAnchors.push(null);
    skipped += 1;
  }

  return { anchors, steps, skipped, previewAnchors, recordedDpiScale: dpiScale };
}
