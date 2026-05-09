import { Injectable } from '@nestjs/common';
import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { resolve } from 'path';

@Injectable()
export class CheckpointService {
  private userDataDir = '';
  private db: Database.Database | null = null;

  setUserDataDir(dir: string): void {
    this.userDataDir = dir;
    this.initDb();
  }

  private initDb(): void {
    const dbDir = resolve(this.userDataDir, 'runtime');
    mkdirSync(dbDir, { recursive: true });
    const dbPath = resolve(dbDir, 'runtime.db');
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS completed_items (
        pack_id    TEXT NOT NULL,
        segment_id TEXT NOT NULL DEFAULT '',
        item_key   TEXT NOT NULL,
        completed_at DATETIME DEFAULT (datetime('now')),
        PRIMARY KEY (pack_id, segment_id, item_key)
      );
      CREATE TABLE IF NOT EXISTS execution_logs (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        pack_id        TEXT,
        step_id        TEXT,
        status         TEXT,
        error_msg      TEXT,
        screenshot_path TEXT,
        ts             DATETIME DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS wechat_contacts (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id   TEXT NOT NULL,
        wechat_name  TEXT NOT NULL,
        wechat_id    TEXT,
        phone        TEXT,
        remark_name  TEXT,
        region       TEXT,
        signature    TEXT,
        scroll_index INTEGER NOT NULL DEFAULT 0,
        captured_at  DATETIME DEFAULT (datetime('now')),
        UNIQUE(session_id, wechat_name)
      );
      CREATE TABLE IF NOT EXISTS wechat_chat_history (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id   TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        screen_index INTEGER NOT NULL,
        content      TEXT NOT NULL,
        captured_at  DATETIME DEFAULT (datetime('now'))
      );
    `);
  }

  private get database(): Database.Database {
    if (!this.db) throw new Error('CheckpointService: database not initialised — setUserDataDir() not called');
    return this.db;
  }

  /** Mark an item as done. Idempotent — INSERT OR IGNORE means duplicate keys are silently skipped. */
  markDone(runId: string, itemKey: string, segmentId = ''): void {
    if (!runId || !itemKey) return;
    this.database.prepare(
      'INSERT OR IGNORE INTO completed_items (pack_id, segment_id, item_key) VALUES (?, ?, ?)',
    ).run(runId, segmentId, itemKey);
  }

  isDone(runId: string, itemKey: string, segmentId = ''): boolean {
    if (!runId || !itemKey) return false;
    const row = this.database.prepare(
      'SELECT 1 FROM completed_items WHERE pack_id = ? AND segment_id = ? AND item_key = ?',
    ).get(runId, segmentId, itemKey);
    return row !== undefined;
  }

  doneCount(runId: string): number {
    const row = this.database.prepare(
      'SELECT COUNT(*) AS cnt FROM completed_items WHERE pack_id = ?',
    ).get(runId) as { cnt: number };
    return row.cnt;
  }

  hasAnyProgress(runId: string): boolean {
    return this.doneCount(runId) > 0;
  }

  /** Reset all progress for this run (start fresh). */
  clearRun(runId: string): void {
    if (!runId) return;
    this.database.prepare('DELETE FROM completed_items WHERE pack_id = ?').run(runId);
  }

  /** Append an execution log entry for a step. */
  logStep(packId: string, stepId: string, status: 'success' | 'failed' | 'skipped', errorMsg?: string, screenshotPath?: string): void {
    this.database.prepare(
      'INSERT INTO execution_logs (pack_id, step_id, status, error_msg, screenshot_path) VALUES (?, ?, ?, ?, ?)',
    ).run(packId, stepId, status, errorMsg ?? null, screenshotPath ?? null);
  }

  // ── wechat_contacts ─────────────────────────────────────────────────────────

  upsertContact(sessionId: string, data: {
    wechat_name: string;
    wechat_id?: string;
    phone?: string;
    remark_name?: string;
    region?: string;
    signature?: string;
    scroll_index: number;
  }): void {
    this.database.prepare(`
      INSERT INTO wechat_contacts (session_id, wechat_name, wechat_id, phone, remark_name, region, signature, scroll_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id, wechat_name) DO UPDATE SET
        wechat_id    = excluded.wechat_id,
        phone        = excluded.phone,
        remark_name  = excluded.remark_name,
        region       = excluded.region,
        signature    = excluded.signature,
        scroll_index = excluded.scroll_index,
        captured_at  = datetime('now')
    `).run(
      sessionId,
      data.wechat_name,
      data.wechat_id ?? null,
      data.phone ?? null,
      data.remark_name ?? null,
      data.region ?? null,
      data.signature ?? null,
      data.scroll_index,
    );
  }

  /** Returns the highest scroll_index among saved contacts for resume positioning. */
  getContactScrollIndex(sessionId: string): number {
    const row = this.database.prepare(
      'SELECT COALESCE(MAX(scroll_index), 0) AS idx FROM wechat_contacts WHERE session_id = ?',
    ).get(sessionId) as { idx: number };
    return row.idx;
  }

  getContactCount(sessionId: string): number {
    const row = this.database.prepare(
      'SELECT COUNT(*) AS cnt FROM wechat_contacts WHERE session_id = ?',
    ).get(sessionId) as { cnt: number };
    return row.cnt;
  }

  clearContacts(sessionId: string): void {
    this.database.prepare('DELETE FROM wechat_contacts WHERE session_id = ?').run(sessionId);
  }

  // ── wechat_chat_history ──────────────────────────────────────────────────────

  insertChatScreen(sessionId: string, contactName: string, screenIndex: number, content: string): void {
    this.database.prepare(`
      INSERT INTO wechat_chat_history (session_id, contact_name, screen_index, content)
      VALUES (?, ?, ?, ?)
    `).run(sessionId, contactName, screenIndex, content);
  }

  clearChatHistory(sessionId: string, contactName: string): void {
    this.database.prepare(
      'DELETE FROM wechat_chat_history WHERE session_id = ? AND contact_name = ?',
    ).run(sessionId, contactName);
  }
}
