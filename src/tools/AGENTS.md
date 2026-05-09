<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Anchor Studio Tool Definitions

TypeScript logic and type definitions for the Anchor Studio tool, separate from the React UI components in `src/renderer/anchor-studio/`.

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `anchor-studio/shared/` | **Shared Tool Types** — Common types and utilities for Anchor Studio tool subsystems |
| `anchor-studio/tab-annotate/anchor-types/` | **Anchor Annotation Types** — Type definitions for visual anchor/region annotation in template capture |
| `anchor-studio/tab-pack/` | **Pack Tool Logic** — Core logic for pack file operations, step execution, and pack validation (not UI) |

## File Structure

```
tools/
  anchor-studio/
    shared/                      # Shared tool utilities
    tab-annotate/
      anchor-types/              # Region/anchor type definitions
    tab-pack/                     # Pack creation/edit logic
```

## Integration

### Type Definitions
- **anchor-types/** — Used by:
  - `renderer/anchor-studio/tab-annotate/` (screenshot canvas annotation UI)
  - `main/local-api/anchor-studio.service.ts` (pack validation)
  - `main/pack-runtime/step-executor.service.ts` (step execution)

### Anchor Studio Tool vs UI
- **`tools/anchor-studio/`** — Tool logic (validation, serialization, type defs)
- **`renderer/anchor-studio/`** — React UI (components, modals, workbench)
- **Main relationship**: Renderer imports types from tools/, then renders UI

### Pack Tool Logic
- Handles Pack creation, modification, serialization
- Step validation (atom availability, coordinate bounds)
- Branch structure validation
- Integration with main process via IPC (`as:*` channels in preload)

## For AI Agents

### When Modifying Tool Definitions
1. **New atom types** → Update anchor-types/ and `src/shared/anchor-studio-schema.ts`
2. **New step validations** → Add to tab-pack/ logic
3. **Serialization changes** → Update both shared/ and main/local-api/anchor-studio.service.ts

### Type Synchronization
- Tools types must match `src/shared/anchor-studio-schema.ts`
- Renderer UI components import from both tools/ and shared/
- Main process validation uses tools/ types

### Common Patterns
- Keep tool logic separate from React (no JSX in tools/)
- Export pure functions for validation and transformation
- Use strict typing (avoid `any`); leverage discriminated unions

## Dependencies

- **Exports to**: `renderer/anchor-studio/` (UI), `main/local-api/` (validation)
- **Imports from**: `src/shared/anchor-studio-schema.ts` (core types)
- **Internal**: No external npm dependencies; pure TypeScript

<!-- MANUAL: -->
