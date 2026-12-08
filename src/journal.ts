import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { privateDir } from './storage.ts';
import type { RunCheckpoint } from './run.ts';

export interface RunEvent {
  sequence: number;
  time: string;
  type: string;
  data: unknown;
}
interface Row { id: string; checkpoint: string }
export class Journal {
  private db: DatabaseSync;

  constructor(path: string) {
    privateDir(dirname(path));
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, checkpoint TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT NOT NULL, time TEXT NOT NULL,
        type TEXT NOT NULL, data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS run_events ON events (run, sequence);
      CREATE TABLE IF NOT EXISTS allowances (id TEXT PRIMARY KEY, spent INTEGER NOT NULL, cap INTEGER NOT NULL);
    `);
  }

  record(type: string, data: unknown, checkpoint: RunCheckpoint) {
    const id = checkpoint.state.id;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO runs VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET checkpoint=excluded.checkpoint')
        .run(id, JSON.stringify(checkpoint));
      this.db.prepare('INSERT INTO events (run,time,type,data) VALUES (?,?,?,?)')
        .run(id, new Date().toISOString(), type, JSON.stringify(data));
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  list(): RunCheckpoint[] {
    return (this.db.prepare('SELECT * FROM runs ORDER BY rowid DESC').all() as unknown as Row[])
      .map(item => JSON.parse(item.checkpoint));
  }

  get(id: string): RunCheckpoint | undefined {
    const row = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id) as unknown as Row | undefined;
    return row && JSON.parse(row.checkpoint);
  }

  events(id: string, after = 0, limit = 200): RunEvent[] {
    return this.db.prepare('SELECT sequence,time,type,data FROM events WHERE run=? AND sequence>? ORDER BY sequence LIMIT ?')
      .all(id, after, limit).map(row => ({
        sequence: Number(row.sequence), time: String(row.time), type: String(row.type), data: JSON.parse(String(row.data))
      }));
  }

  allowance(id: string, cap: number) {
    this.db.prepare('INSERT OR IGNORE INTO allowances VALUES (?,0,?)').run(id, cap);
    const row = this.db.prepare('SELECT spent,cap FROM allowances WHERE id=?').get(id);
    if (!row || Number(row.cap) !== cap) throw new Error('Dispatch cap is frozen for this trial');
    return { spent: Number(row.spent), cap: Number(row.cap) };
  }

  reserve(id: string, cap: number) {
    this.allowance(id, cap);
    const result = this.db.prepare('UPDATE allowances SET spent=spent+1 WHERE id=? AND spent<cap').run(id);
    if (!result.changes) throw new Error('Trial dispatch allowance exhausted');
  }

  close() { this.db.close(); }
}
