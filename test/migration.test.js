import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../src/db.js';

test('migración aditiva sobre una SQLite temporal anterior a la fase 3', (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'aulaco2-migration-'));
  const file = join(scratch, 'fixture.db');
  const legacy = new Database(file);
  legacy.exec(`
    CREATE TABLE readings (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, ts TEXT NOT NULL, t INTEGER NOT NULL,
      co2_ppm REAL NOT NULL, temp_c REAL NOT NULL, hum_pct REAL NOT NULL, mq135 REAL,
      trend REAL NOT NULL, eta_min REAL, status TEXT NOT NULL, led TEXT NOT NULL,
      buzzer INTEGER NOT NULL, fan INTEGER NOT NULL, streak INTEGER NOT NULL, source TEXT NOT NULL
    );
    INSERT INTO readings VALUES
      (1, 'aula', '2026-01-01T00:00:00Z', 1767225600000, 600, 22, 45, NULL, 0, NULL, 'Normal', 'verde', 0, 0, 0, 'simulator'),
      (2, 'aula', '2026-01-01T00:00:00Z', 1767225600000, 610, 22, 45, NULL, 0, NULL, 'Normal', 'verde', 0, 0, 0, 'simulator');
  `);
  legacy.close();
  t.after(() => {
    for (const suffix of ['-shm', '-wal', '']) rmSync(file + suffix, { force: true });
    rmdirSync(scratch);
  });
  for (let opening = 0; opening < 2; opening++) {
    const db = openDb(file);
    try {
      assert.deepEqual(db.readings({ liveOnly: true }).map((r) => r.co2_ppm), [600, 610]);
      assert.equal(db.latest('aula').received_t, null);
      assert.equal(db.latest('aula').forecast, null);
      assert.ok(db.hasReadingAt('aula', 1767225600000));
    } finally { db.close(); }
  }
});
