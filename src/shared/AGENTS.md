<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Shared Types & Schemas

Shared TypeScript type definitions used by both main and renderer processes.

## Key Files

| File | Purpose |
|------|---------|
| `anchor-studio-schema.ts` | **Atom/Pack/Scenario/Branch/Step Schemas** — Core type definitions for the Anchor Studio recording format. Defines Shape, Atom, Branch, Condition, Step, Scenario, Pack, Group structures. Used by recorder, pack-runtime, and UI. |
| `anchor-studio-recorder.ts` | **Recorder Event/State Types** — Recording session metadata, segment types (Linear, Loop, MultiBranch, Monitor), step actions, and segment state. |

## Type Hierarchy

### anchor-studio-schema.ts

```typescript
// Visualization & anchoring
Shape               # Screen region with coordinates
Atom                # Reusable action (click, input, wait, scroll, OCR)
  - props: Map<string, any>

// Control flow
Condition           # Branch condition (template match, state check, var compare)
Branch              # Conditional path (if/else)
Step                # Single execution unit (invoke atom, set variable, etc.)
Scenario            # Ordered steps with branches (DAG)

// Aggregation
Pack                # One or more scenarios (templates/packs)
Group               # Metadata for a group of packs (platform)
```

### anchor-studio-recorder.ts

```typescript
RecorderMode        # linear | loop | multi-branch | monitor
RecordingSession    # Recording context (sessionId, mode, segments, stepTrace)
Segment             # Recorded sequence of steps for one branch
SegmentStep         # Individual action (click, input, wait, screenshot, etc.)
```

## Usage Patterns

### Main Process
- `main/pack-runtime/step-executor.service.ts` — Uses Step, Atom schemas to execute steps
- `main/resolver/pack-resolver.service.ts` — Loads Pack/Group/Atom definitions from disk
- `main/local-api/anchor-studio.service.ts` — Validates Pack/Scenario against schemas

### Renderer Process
- `renderer/anchor-studio/store.ts` — State management for recording sessions using Scenario/Pack types
- `renderer/anchor-studio/recording-utils.ts` — Converts RecordingSession to Pack format
- `renderer/anchor-studio/tab-pack/PackTab.tsx` — Edit Pack/Step UI using schema types

### Type Guards & Validation
- All types are exported as interfaces; runtime validation via `instanceof` checks
- Optional: add Zod schemas if stricter validation needed (not currently used)

## Cross-Module Dependencies

- **No circular imports**: shared/ imports only TypeScript stdlib
- **Consumer imports**: main/, renderer/, toolkit/ all import from shared/
- **Runtime schema validation**: `src/tools/anchor-studio/shared/` contains Anchor Studio UI-specific extensions

## For AI Agents

### When to Update Types
1. Adding a new atom action type → update Atom, SegmentStep
2. Adding a new condition → update Condition enum
3. Adding metadata to Pack/Group → update Pack, Group interfaces
4. Adding recorder mode → update RecorderMode type

### Common Patterns
- Use union types for discriminated variants: `type Condition = TemplateCondition | StateCondition | ...`
- Keep interfaces minimal; use optional fields sparingly
- Export named types only; avoid `any`
- Synchronize types across schema and recorder files

<!-- MANUAL: -->
