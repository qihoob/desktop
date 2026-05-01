import { describe, it, expect, beforeEach } from 'vitest';

// Import the actual store
import { useStudioStore } from './store';

function resetStore() {
  useStudioStore.setState({
    groups: [],
    activeGroupId: null,
    states: { main: { name: 'main', display: '主界面' } },
    activeState: 'main',
    anchors: { main: {} },
    screenshotB64: null,
    screenshotSize: null,
    canvasMode: 'idle',
    placingType: null,
    selectedAnchorId: null,
    activeStudioTab: 'recording-workbench',
    packs: [],
    activePackId: null,
  });
}

describe('useStudioStore — pack actions', () => {
  beforeEach(resetStore);

  it('addPack inserts pack and sets it active', () => {
    const { addPack } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    const s = useStudioStore.getState();
    expect(s.packs).toHaveLength(1);
    expect(s.activePackId).toBe('p1');
  });

  it('removePack removes and selects next', () => {
    const { addPack, removePack } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    addPack({ id: 'p2', name: 'Pack 2', steps: [] });
    removePack('p1');
    const s = useStudioStore.getState();
    expect(s.packs).toHaveLength(1);
    expect(s.packs[0].id).toBe('p2');
    expect(s.activePackId).toBe('p2');
  });

  it('removePack sets activePackId to null when last pack removed', () => {
    const { addPack, removePack } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    removePack('p1');
    expect(useStudioStore.getState().activePackId).toBeNull();
  });

  it('updatePack patches name and description', () => {
    const { addPack, updatePack } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Old', steps: [] });
    updatePack('p1', { name: 'New', description: 'Desc' });
    const pack = useStudioStore.getState().packs[0];
    expect(pack.name).toBe('New');
    expect(pack.description).toBe('Desc');
  });

  it('addStep appends step to pack', () => {
    const { addPack, addStep } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    addStep('p1', { id: 's1', type: 'click' });
    const pack = useStudioStore.getState().packs[0];
    expect(pack.steps).toHaveLength(1);
    expect(pack.steps[0].id).toBe('s1');
  });

  it('updateStep patches step fields', () => {
    const { addPack, addStep, updateStep } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    addStep('p1', { id: 's1', type: 'click' });
    updateStep('p1', 's1', { anchorId: 'btn_submit', label: 'Submit' });
    const step = useStudioStore.getState().packs[0].steps[0];
    expect(step.anchorId).toBe('btn_submit');
    expect(step.label).toBe('Submit');
  });

  it('removeStep removes from pack', () => {
    const { addPack, addStep, removeStep } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    addStep('p1', { id: 's1', type: 'click' });
    addStep('p1', { id: 's2', type: 'delay' });
    removeStep('p1', 's1');
    const pack = useStudioStore.getState().packs[0];
    expect(pack.steps).toHaveLength(1);
    expect(pack.steps[0].id).toBe('s2');
  });

  it('reorderStep moves step from index to target', () => {
    const { addPack, addStep, reorderStep } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    addStep('p1', { id: 's1', type: 'click' });
    addStep('p1', { id: 's2', type: 'delay' });
    addStep('p1', { id: 's3', type: 'input' });
    reorderStep('p1', 0, 2);
    const ids = useStudioStore.getState().packs[0].steps.map((s) => s.id);
    expect(ids).toEqual(['s2', 's3', 's1']);
  });

  it('setPacks replaces entire pack list', () => {
    const { addPack, setPacks } = useStudioStore.getState();
    addPack({ id: 'p1', name: 'Pack 1', steps: [] });
    setPacks([{ id: 'p2', name: 'Pack 2', steps: [] }]);
    expect(useStudioStore.getState().packs).toHaveLength(1);
    expect(useStudioStore.getState().packs[0].id).toBe('p2');
  });
});

describe('useStudioStore — anchor actions', () => {
  beforeEach(resetStore);

  it('addAnchor adds to active state', () => {
    const { addAnchor } = useStudioStore.getState();
    addAnchor({ id: 'a1', type: 'Point', x: 10, y: 20 });
    const s = useStudioStore.getState();
    expect(s.anchors['main']['a1']).toBeDefined();
    expect(s.anchors['main']['a1'].x).toBe(10);
  });

  it('removeAnchor removes from active state', () => {
    const { addAnchor, removeAnchor } = useStudioStore.getState();
    addAnchor({ id: 'a1', type: 'Point', x: 0, y: 0 });
    removeAnchor('a1');
    expect(useStudioStore.getState().anchors['main']['a1']).toBeUndefined();
  });

  it('addState creates new state and anchor map', () => {
    const { addState } = useStudioStore.getState();
    addState('chat', { name: 'chat' });
    const s = useStudioStore.getState();
    expect(s.states['chat']).toBeDefined();
    expect(s.anchors['chat']).toBeDefined();
  });

  it('removeState removes state and anchors, falls back to main', () => {
    const { addState, removeState } = useStudioStore.getState();
    addState('chat', { name: 'chat' });
    useStudioStore.setState({ activeState: 'chat' });
    removeState('chat');
    const s = useStudioStore.getState();
    expect(s.states['chat']).toBeUndefined();
    expect(s.activeState).toBe('main');
  });

  it('getExportData returns coordMap and statesDoc', () => {
    useStudioStore.setState({ activeGroupId: 'wechat' });
    const { getExportData } = useStudioStore.getState();
    const { coordMap, statesDoc } = getExportData();
    expect(coordMap.platform).toBe('wechat');
    expect(statesDoc.platform).toBe('wechat');
    expect(statesDoc.states['main']).toBeDefined();
  });

  it('jumpToLegacyAnnotate switches tab and selects anchor in matching state', () => {
    useStudioStore.setState({
      states: { main: { name: 'main' }, chat: { name: 'chat' } },
      anchors: {
        main: {},
        chat: { a1: { id: 'a1', type: 'Point', x: 10, y: 20 } },
      },
      activeState: 'main',
    });
    const { jumpToLegacyAnnotate } = useStudioStore.getState();
    jumpToLegacyAnnotate('a1');
    const s = useStudioStore.getState();
    expect(s.activeStudioTab).toBe('legacy-annotate');
    expect(s.activeState).toBe('chat');
    expect(s.selectedAnchorId).toBe('a1');
  });
});
