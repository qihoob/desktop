<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Toolkit Module

Shared NestJS services providing low-level system automation capabilities for the desktop application. Each subdirectory encapsulates a specific automation domain (ASR, OCR, input simulation, screenshot capture, etc.) and exposes a NestJS service module.

## Directory Structure

### Core Infrastructure

- **python-bridge/** — Manages Python subprocess lifecycle and JSON stdio IPC. Handles spawn, message routing, error propagation. Foundation for ASR and OCR services.

- **screenshot/** — Screenshot capture service. Raw pixel acquisition from Windows display.

- **web-contents-adapter/** — Electron WebContents adapter. Bridges Electron IPC to service layer.

### Visual & Recognition

- **ocr/** — OCR service wrapping Python OCR workers. Types.ts defines `OcrBox` schema for detected text regions.

- **visual-engine/** — Wraps visual_engine.py for template matching and locate operations. Service: visual-engine.service.ts.

- **asr/** — ASR (speech recognition) service wrapping Python whisper worker. Audio-to-text conversion.

### Input Automation

- **mouse/** — Mouse movement and click simulation via Win32 APIs.

- **keyboard/** — Keyboard input service. Key press simulation.

- **ui-automation/** — High-level UI automation combining mouse, keyboard, and OCR. Orchestrates lower-level input services.

### Window & State Management

- **window-finder/** — Find WeChat window by class name or title.

- **window-tracker/** — Track window position changes over time.

- **window-sync/** — Sync WeChat child window position with main window.

### Data & Utilities

- **coordinate-map/** — AnchorDef coordinate storage and lookup. Types.ts defines `AnchorDef` schema for stored visual regions.

- **clipboard/** — Clipboard read/write service.

- **file-reader/** — File reading utilities.

- **media-uploader/** — Media file upload service.

- **evidence-recorder/** — Records visual evidence (screenshots) for debugging and audit trails.

## Module Export

- **toolkit.module.ts** — NestJS module definition. Exports all services.
- **toolkit-registry.ts** — Service registry for dependency injection.

## Key Patterns

1. **Python Bridge Pattern**: ASR, OCR, and visual-engine all use python-bridge for subprocess management.
2. **Service Encapsulation**: Each domain has its own service class with clearly defined public interface.
3. **Type Definitions**: Schema types (AnchorDef, OcrBox, etc.) are defined in types.ts within each service directory.
4. **Win32 Integration**: Mouse and keyboard services use native Windows APIs via appropriate bindings.
