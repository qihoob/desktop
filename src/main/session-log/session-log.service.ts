import { Injectable, OnModuleInit } from '@nestjs/common';
import { mkdirSync, readFileSync, readdirSync } from 'fs';
import { appendFile, unlink } from 'fs/promises';
import { join } from 'path';
import { LOGS_DIR } from '../config/paths';

export type LogEvent =
  | { ts: number; type: 'pack_started'; packId: string; packName: string; sessionLabel: string; groupId: string }
  | { ts: number; type: 'atom_started'; atomId: string; atomName: string; sessionLabel: string; groupId: string }
  | { ts: number; type: 'atom_selected'; atomId: string; scenarioId: string; scenarioName: string; score: number }
  | { ts: number; type: 'step_started'; stepId?: string; stepType?: string; stepLabel?: string; detail?: string }
  | { ts: number; type: 'step_done'; stepId?: string; stepType?: string; stepLabel?: string; detail?: string }
  | { ts: number; type: 'step_error'; stepId?: string; stepType?: string; stepLabel?: string; detail?: string; error?: string }
  | { ts: number; type: 'pack_done'; packId: string }
  | { ts: number; type: 'atom_done'; atomId: string; scenarioId: string; scenarioName: string }
  | { ts: number; type: 'pack_error'; packId: string; error: string }
  | { ts: number; type: 'atom_error'; atomId: string; error: string }
  | { ts: number; type: 'pack_aborted'; packId: string }
  | { ts: number; type: 'atom_aborted'; atomId: string };

export interface SessionLogMeta {
  sessionId: string;
  label: string;
  groupId: string;
  firstTs: number;
  lastTs: number;
  eventCount: number;
}

export interface SessionLog extends SessionLogMeta {
  events: LogEvent[];
}

@Injectable()
export class SessionLogService implements OnModuleInit {
  onModuleInit(): void {
    mkdirSync(LOGS_DIR, { recursive: true });
  }

  private logPath(sessionId: string): string {
    return join(LOGS_DIR, `${sessionId}.jsonl`);
  }

  append(sessionId: string, event: LogEvent): void {
    void appendFile(this.logPath(sessionId), JSON.stringify(event) + '\n', 'utf8');
  }

  getSession(sessionId: string): SessionLog | null {
    let raw: string;
    try { raw = readFileSync(this.logPath(sessionId), 'utf8'); } catch { return null; }

    const events: LogEvent[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { events.push(JSON.parse(line) as LogEvent); } catch { /* skip malformed */ }
    }
    if (events.length === 0) return null;

    return { ...this.metaFromEvents(sessionId, events), events };
  }

  listSessions(): SessionLogMeta[] {
    const results: SessionLogMeta[] = [];
    let entries;
    try { entries = readdirSync(LOGS_DIR, { withFileTypes: true }); } catch { return []; }

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      const sessionId = entry.name.slice(0, -6);
      const meta = this.readSessionMeta(sessionId);
      if (meta) results.push(meta);
    }
    return results.sort((a, b) => b.lastTs - a.lastTs);
  }

  clearSession(sessionId: string): void {
    void unlink(this.logPath(sessionId));
  }

  private readSessionMeta(sessionId: string): SessionLogMeta | null {
    let raw: string;
    try { raw = readFileSync(this.logPath(sessionId), 'utf8'); } catch { return null; }

    const lines = raw.split('\n').filter((l) => l.trim());
    if (lines.length === 0) return null;

    try {
      const first = JSON.parse(lines[0]) as LogEvent;
      const last = JSON.parse(lines[lines.length - 1]) as LogEvent;
      return {
        sessionId,
        label: first.type === 'pack_started' || first.type === 'atom_started' ? first.sessionLabel : sessionId,
        groupId: first.type === 'pack_started' || first.type === 'atom_started' ? first.groupId : '',
        firstTs: first.ts,
        lastTs: last.ts,
        eventCount: lines.length,
      };
    } catch { return null; }
  }

  private metaFromEvents(sessionId: string, events: LogEvent[]): SessionLogMeta {
    const first = events[0];
    return {
      sessionId,
      label: first.type === 'pack_started' || first.type === 'atom_started' ? first.sessionLabel : sessionId,
      groupId: first.type === 'pack_started' || first.type === 'atom_started' ? first.groupId : '',
      firstTs: first.ts,
      lastTs: events[events.length - 1].ts,
      eventCount: events.length,
    };
  }
}
