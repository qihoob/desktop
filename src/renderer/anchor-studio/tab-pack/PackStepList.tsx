import React, { useMemo } from 'react';
import { saveStudioPack } from '../api';
import { useDebouncedPersist, useStudioAnchorOptions, useStudioStateOptions } from '../hooks';
import { useStudioStore } from '../store';
import type { PackDef, PackStep } from '../types';
import { COLOR } from '../../styles/theme';
import { StepListEditor } from './StepListEditor';

function usePackData() {
  const packs = useStudioStore((state) => state.packs);
  const activePackId = useStudioStore((state) => state.activePackId);
  const pack = useMemo(() => packs.find((candidate) => candidate.id === activePackId) ?? null, [packs, activePackId]);
  const anchorOptions = useStudioAnchorOptions();
  const stateOptions = useStudioStateOptions();
  return { pack, anchorOptions, stateOptions };
}

export function PackStepList(): React.ReactElement {
  const activePackId = useStudioStore((state) => state.activePackId);
  const updatePack = useStudioStore((state) => state.updatePack);
  const jumpToLegacyAnnotate = useStudioStore((state) => state.jumpToLegacyAnnotate);
  const { pack, anchorOptions, stateOptions } = usePackData();
  const persistPackChange = useDebouncedPersist((nextPack: PackDef) => {
    void saveStudioPack(nextPack);
  });

  if (!activePackId || !pack) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLOR.textTertiary }}>
        选择左侧 Pack 开始编辑步骤
      </div>
    );
  }

  const handleStepsChange = (steps: PackStep[], options?: { debounce?: boolean }) => {
    const nextPack: PackDef = { ...pack, steps };
    updatePack(activePackId, { steps });
    persistPackChange(nextPack, options);
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ padding: '8px 16px', borderBottom: `1px solid ${COLOR.borderDefault}`, flexShrink: 0 }}>
        <span style={{ fontWeight: 600, color: COLOR.textPrimary }}>{pack.name}</span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
        <StepListEditor
          steps={pack.steps}
          anchorOptions={anchorOptions}
          stateOptions={stateOptions}
          addButtonText="添加步骤"
          emptyText="暂无步骤 — 点击「添加步骤」开始"
          onChange={handleStepsChange}
          onOpenLegacy={(step) => {
            if (!step.anchorId) return;
            jumpToLegacyAnnotate(step.anchorId, pack.triggerState);
          }}
        />
      </div>
    </div>
  );
}
