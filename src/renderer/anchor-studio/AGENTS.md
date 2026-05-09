<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Anchor Studio

Visual automation recording tool for creating automation packs through screen interaction capture. Users record conditional branches by capturing screen states, annotating visual regions (anchors), and recording the operations (mouse clicks, keyboard input) that follow each state.

## Application Structure

### Entry Points

- **main.tsx** — Renderer process entry point for Anchor Studio.
- **index.html** — HTML template.
- **App.tsx** — Root React component for the Anchor Studio application.

### Recording Workbench

- **RecorderWorkbench.tsx** — Main workbench UI. Orchestrates tab navigation and recording flow.

### Segment Recorders

Each segment type handles a distinct automation pattern:

- **MultiBranchSegmentRecorder.tsx** — Records conditional branch segments (most-modified file). User records multiple screen-state variations, each with its own anchor definitions and operation sequence. Handles workflow: configure → per-branch wizard → finalize.

- **LinearSegmentRecorder.tsx** — Records linear (non-branching) operation sequences. Single screen state → operations → completion.

- **LoopSegmentRecorder.tsx** — Records loop segments. Screen state detection → operation → loop back to state check.

- **MonitorSegmentRecorder.tsx** — Records monitor segments for long-running background tasks.

### Tab Interfaces

Two main tabs for different recording contexts:

- **tab-annotate/** — Screenshot annotation UI for marking visual regions (anchors).
  - ScreenshotCanvas.tsx — Canvas component for interactive anchor annotation.
  - AnchorForm.tsx — Form for anchor configuration and properties.
  - AnchorSidebar.tsx — Sidebar for anchor list and state dictionary.
  - AnnotateTab.tsx — Tab container.
  - StateDictPanel.tsx — State variable definition panel.

- **tab-pack/** — Pack editor UI for composing segments into automation packs.
  - StepListEditor.tsx — Editor for pack step list. Large file handling complex step manipulation.
  - PackSidebar.tsx — Sidebar for pack navigation and structure.
  - PackStepList.tsx — Visual pack step list display.
  - PackTab.tsx — Tab container.

### Supporting Components

- **AddSegmentModal.tsx** — Modal for selecting segment type when adding new segments.
- **InstalledPacksTab.tsx** — Tab for viewing and managing installed automation packs.
- **OperationTargetTab.tsx** — Tab for configuring operation targets (mouse, keyboard, etc.).
- **RunPackModal.tsx** — Modal for launching pack execution.

### Data & Logic

- **store.ts** — Zustand state store for Anchor Studio application state (recording progress, segments, anchors, etc.).
- **store.spec.ts** — Store unit tests.
- **api.ts** — API calls to main process. Endpoints: exportStudioDocs, runBranchTrace, runStudioAtom, saveStudioAtom, saveStudioPack.

- **recording-utils.ts** — Utilities for converting raw recording data into PackDef structures.
- **segment-utils.ts** — Segment construction utilities. Functions: autoAtomIdFor, buildMultiScenarioAtom, computeConfidenceScore, confidenceStars, starString, STEP_TYPE_CN, stepDisplayLabel.
- **pack-utils.ts** — Pack file handling utilities.
- **validation-failure.spec.ts** — Validation failure test cases.
- **use-recorder-sync.ts** — React hook for synchronizing recorder state.

### Constants & Types

- **constants.ts** — Shared constants (segment types, step names, etc.).
- **types.ts** — TypeScript type definitions. Key types: AtomDef, PackDef, PackSegment, PackStep, RegionSignal, StudioSession, RecorderStatus, RecorderStep.
- **hooks.ts** — Custom React hooks for recording logic.

## Recording Flow

1. **Configure Stage**: User selects segment type and initial parameters.
2. **Per-Branch Wizard**: For multi-branch segments:
   - Prepare substage: Set up branch-specific configuration.
   - Record substage: Capture screen state (框选特征) and operations via floating console.
3. **Finalize**: Auto-generate AtomDef and PackSegment from recorded data.
4. **Pack Editing**: Compose segments into complete automation packs using StepListEditor.

## Key Patterns

1. **Segment Polymorphism**: Different segment types (MultiBranch, Linear, Loop) share common recording patterns but differ in state representation and finalization logic.
2. **State Store**: Zustand store centralizes recording state, reducing prop drilling.
3. **Floating Console**: Recording happens via RecorderOverlayApp floating window; ScreenshotCanvas provides visual markup in the main window.
4. **Type Safety**: Strong TypeScript types (AtomDef, PackDef, PackStep) ensure consistency across recording, storage, and execution.
