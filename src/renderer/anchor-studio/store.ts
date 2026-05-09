import { create } from 'zustand';
import type {
  GroupMeta, AnchorDef, AnchorType, StateDefinition, CoordMapDoc, StatesDoc, CanvasMode,
  PackDef, PackStep, StudioTabKey, AtomDef, AtomScenarioDef,
} from './types';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

const IDLE_RECORDER_STATUS: RecorderStatus = {
  state: 'idle', sessionId: null, groupId: null, label: null, stepCount: 0, bounds: null,
};

interface StudioState {
  groups: GroupMeta[];
  activeGroupId: string | null;
  states: Record<string, StateDefinition>;
  activeState: string;
  anchors: Record<string, Record<string, AnchorDef>>;  // state → anchorId → def
  screenshotB64: string | null;
  screenshotSize: { w: number; h: number } | null;
  canvasMode: CanvasMode;
  placingType: AnchorType | null;
  selectedAnchorId: string | null;
  activeStudioTab: StudioTabKey;

  setGroups: (g: GroupMeta[]) => void;
  setActiveGroup: (id: string | null) => void;
  setScreenshot: (b64: string, w: number, h: number) => void;
  setCanvasMode: (mode: CanvasMode, type?: AnchorType) => void;
  setSelectedAnchor: (id: string | null) => void;
  setActiveStudioTab: (tab: StudioTabKey) => void;
  jumpToLegacyAnnotate: (anchorId: string, stateName?: string) => void;

  addState: (name: string, def: StateDefinition) => void;
  removeState: (name: string) => void;
  updateState: (name: string, def: Partial<StateDefinition>) => void;
  setActiveState: (name: string) => void;

  addAnchor: (anchor: AnchorDef) => void;
  addAnchors: (anchors: AnchorDef[]) => void;
  updateAnchor: (id: string, patch: Partial<AnchorDef>) => void;
  removeAnchor: (id: string) => void;

  packs: PackDef[];
  activePackId: string | null;
  setPacks: (packs: PackDef[]) => void;
  setActivePack: (id: string | null) => void;
  addPack: (pack: PackDef) => void;
  removePack: (id: string) => void;
  updatePack: (id: string, patch: Partial<Omit<PackDef, 'id'>>) => void;
  addStep: (packId: string, step: PackStep) => void;
  updateStep: (packId: string, stepId: string, patch: Partial<PackStep>) => void;
  removeStep: (packId: string, stepId: string) => void;
  reorderStep: (packId: string, from: number, to: number) => void;

  atoms: AtomDef[];
  activeAtomId: string | null;
  setAtoms: (atoms: AtomDef[]) => void;
  setActiveAtom: (id: string | null) => void;
  addAtom: (atom: AtomDef) => void;
  removeAtom: (id: string) => void;
  updateAtom: (id: string, patch: Partial<Omit<AtomDef, 'id'>>) => void;
  addAtomScenario: (atomId: string, scenario: AtomScenarioDef) => void;
  updateAtomScenario: (atomId: string, scenarioId: string, patch: Partial<AtomScenarioDef>) => void;
  removeAtomScenario: (atomId: string, scenarioId: string) => void;

  recorderStatus: RecorderStatus;
  recordedSteps: RecorderStep[];
  setRecorderStatus: (status: RecorderStatus) => void;
  addRecordedStep: (step: RecorderStep) => void;
  removeRecordedStep: (id: string) => void;
  clearRecordedSteps: () => void;

  loadFromDisk: (coordMap: CoordMapDoc, statesDoc: StatesDoc) => void;
  getExportData: () => { coordMap: CoordMapDoc; statesDoc: StatesDoc };
}

function mutatePack(packs: PackDef[], packId: string, fn: (p: PackDef) => PackDef): PackDef[] {
  return packs.map((p) => (p.id === packId ? fn(p) : p));
}

function findAnchorState(
  anchors: Record<string, Record<string, AnchorDef>>,
  anchorId: string,
  preferredState?: string,
): string | null {
  if (preferredState && (anchors[preferredState] as Record<string, AnchorDef> | undefined)?.[anchorId]) return preferredState;
  for (const [stateName, stateAnchors] of Object.entries(anchors)) {
    if ((stateAnchors as Record<string, AnchorDef> | undefined)?.[anchorId]) return stateName;
  }
  return null;
}

export const useStudioStore = create<StudioState>((set, get) => ({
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
  atoms: [],
  activeAtomId: null,
  recorderStatus: IDLE_RECORDER_STATUS,
  recordedSteps: [],

  setGroups: (groups) => { set({ groups }); },
  setActiveGroup: (id) => { set((s) => (s.activeGroupId === id ? s : { activeGroupId: id })); },
  setScreenshot: (b64, w, h) => { set((s) => (
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    s.screenshotB64 === b64 && s.screenshotSize?.w === w && s.screenshotSize?.h === h
      ? s
      : { screenshotB64: b64, screenshotSize: { w, h } }
  )); },
  setCanvasMode: (mode, type) => { set((s) => (
    s.canvasMode === mode && s.placingType === (type ?? null)
      ? s
      : { canvasMode: mode, placingType: type ?? null }
  )); },
  setSelectedAnchor: (id) => { set((s) => (s.selectedAnchorId === id ? s : { selectedAnchorId: id })); },
  setActiveStudioTab: (tab) => { set((s) => (s.activeStudioTab === tab ? s : { activeStudioTab: tab })); },
  jumpToLegacyAnnotate: (anchorId, stateName) => { set((s) => ({
    activeStudioTab: 'legacy-annotate',
    activeState: findAnchorState(s.anchors, anchorId, stateName) ?? s.activeState,
    selectedAnchorId: anchorId,
  })); },

  addState: (name, def) =>
    { set((s) => ({
      states: { ...s.states, [name]: def },
      anchors: { ...s.anchors, [name]: s.anchors[name] ?? {} },
    })); },
  removeState: (name) =>
    { set((s) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { [name]: _s, ...states } = s.states;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { [name]: _a, ...anchors } = s.anchors;
      return { states, anchors, activeState: s.activeState === name ? 'main' : s.activeState };
    }); },
  updateState: (name, patch) =>
    { set((s) => ({ states: { ...s.states, [name]: { ...s.states[name], ...patch } } })); },
  setActiveState: (name) => { set({ activeState: name, selectedAnchorId: null }); },

  addAnchor: (anchor) =>
    { set((s) => ({
      anchors: {
        ...s.anchors,
        [s.activeState]: { ...s.anchors[s.activeState], [anchor.id]: anchor },
      },
    })); },
  addAnchors: (anchorsToAdd) =>
    { set((s) => ({
      anchors: {
        ...s.anchors,
        [s.activeState]: {
          ...s.anchors[s.activeState],
          ...Object.fromEntries(anchorsToAdd.map((anchor) => [anchor.id, anchor])),
        },
      },
    })); },
  updateAnchor: (id, patch) =>
    { set((s) => ({
      anchors: {
        ...s.anchors,
        [s.activeState]: {
          ...s.anchors[s.activeState],
          [id]: { ...s.anchors[s.activeState][id], ...patch },
        },
      },
    })); },
  removeAnchor: (id) =>
    { set((s) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { [id]: _, ...rest } = s.anchors[s.activeState] ?? {};
      return { anchors: { ...s.anchors, [s.activeState]: rest } };
    }); },

  setPacks: (packs) => { set((s) => ({
    packs,
    activePackId: packs.some((pack) => pack.id === s.activePackId) ? s.activePackId : (packs[0]?.id ?? null),
  })); },
  setActivePack: (id) => { set({ activePackId: id }); },
  addPack: (pack) => { set((s) => ({ packs: [...s.packs, pack], activePackId: pack.id })); },
  removePack: (id) =>
    { set((s) => ({
      packs: s.packs.filter((p) => p.id !== id),
      activePackId: s.activePackId === id ? (s.packs.find((p) => p.id !== id)?.id ?? null) : s.activePackId,
    })); },
  updatePack: (id, patch) =>
    { set((s) => ({ packs: mutatePack(s.packs, id, (p) => ({ ...p, ...patch })) })); },
  addStep: (packId, step) =>
    { set((s) => ({ packs: mutatePack(s.packs, packId, (p) => ({ ...p, steps: [...p.steps, step] })) })); },
  updateStep: (packId, stepId, patch) =>
    { set((s) => ({
      packs: mutatePack(s.packs, packId, (p) => ({
        ...p,
        steps: p.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)),
      })),
    })); },
  removeStep: (packId, stepId) =>
    { set((s) => ({
      packs: mutatePack(s.packs, packId, (p) => ({
        ...p,
        steps: p.steps.filter((st) => st.id !== stepId),
      })),
    })); },
  reorderStep: (packId, from, to) =>
    { set((s) => ({
      packs: mutatePack(s.packs, packId, (p) => {
        const steps = [...p.steps];
        const [moved] = steps.splice(from, 1);
        steps.splice(to, 0, moved);
        return { ...p, steps };
      }),
    })); },

  setAtoms: (atoms) => { set((s) => ({
    atoms,
    activeAtomId: atoms.some((atom) => atom.id === s.activeAtomId) ? s.activeAtomId : (atoms[0]?.id ?? null),
  })); },
  setActiveAtom: (id) => { set({ activeAtomId: id }); },
  addAtom: (atom) => { set((s) => ({
    atoms: s.atoms.some((a) => a.id === atom.id) ? s.atoms.map((a) => a.id === atom.id ? atom : a) : [...s.atoms, atom],
    activeAtomId: atom.id,
  })); },
  removeAtom: (id) =>
    { set((s) => ({
      atoms: s.atoms.filter((atom) => atom.id !== id),
      activeAtomId: s.activeAtomId === id ? (s.atoms.find((atom) => atom.id !== id)?.id ?? null) : s.activeAtomId,
    })); },
  updateAtom: (id, patch) =>
    { set((s) => ({
      atoms: s.atoms.map((atom) => (atom.id === id ? { ...atom, ...patch } : atom)),
    })); },
  addAtomScenario: (atomId, scenario) =>
    { set((s) => ({
      atoms: s.atoms.map((atom) => (
        atom.id === atomId ? { ...atom, scenarios: [...atom.scenarios, scenario] } : atom
      )),
    })); },
  updateAtomScenario: (atomId, scenarioId, patch) =>
    { set((s) => ({
      atoms: s.atoms.map((atom) => (
        atom.id !== atomId ? atom : {
          ...atom,
          scenarios: atom.scenarios.map((scenario) => (
            scenario.id === scenarioId ? { ...scenario, ...patch } : scenario
          )),
        }
      )),
    })); },
  removeAtomScenario: (atomId, scenarioId) =>
    { set((s) => ({
      atoms: s.atoms.map((atom) => (
        atom.id !== atomId ? atom : {
          ...atom,
          scenarios: atom.scenarios.filter((scenario) => scenario.id !== scenarioId),
        }
      )),
    })); },

  setRecorderStatus: (status) => { set({ recorderStatus: status }); },
  addRecordedStep: (step) => { set((s) => ({
    recordedSteps: [...s.recordedSteps.slice(-99), step],
  })); },
  removeRecordedStep: (id) => { set((s) => ({ recordedSteps: s.recordedSteps.filter((r) => r.id !== id) })); },
  clearRecordedSteps: () => { set({ recordedSteps: [] }); },

  loadFromDisk: (coordMap, statesDoc) =>
    { set({
      states: Object.keys(statesDoc.states).length ? statesDoc.states : { main: { name: 'main', display: '主界面' } },
      anchors: coordMap.states,
      activeState: Object.keys(statesDoc.states)[0] ?? 'main',
    }); },

  getExportData: () => {
    const { activeGroupId, states, anchors } = get();
    const coordMap: CoordMapDoc = {
      platform: activeGroupId ?? 'unknown',
      version: '1.0.0',
      states: anchors,
    };
    const statesDoc: StatesDoc = {
      platform: activeGroupId ?? 'unknown',
      version: '1.0.0',
      states,
    };
    return { coordMap, statesDoc };
  },
}));
