/** records の再試行後も元の出現数と FTS の一致件数を保つことを確認する。 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { buildRecordInserts, esc } from '../pkg/cloudflare/scripts/migrate-common.mjs';

const schema = readFileSync(new URL('../pkg/cloudflare/schema/d1-init.sql', import.meta.url), 'utf8');

it.each([1, 6])('投入済み %i 行のバッチ再実行で records と FTS が増えない', (committed) => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    const row = (index, name) =>
      `('Work', 'Primary', 'Num', ${esc(index)}, 0, 'marker', ${esc(JSON.stringify({ name }))})`;
    const values = [
      row("7", "A"),
      row("7", "B"),
      row(null, "C"),
      row("7", "A"),
      row(null, "C"),
      row("", "C"),
    ];
    const statements = buildRecordInserts(values);
    const batch = statements.join('\n');
    db.exec(statements.slice(0, committed).join('\n'));
    db.exec(batch);

    const query = db.prepare('SELECT id, idx_value, data_json FROM records ORDER BY id');
    const rows = query.all();
    expect(rows.map(({ idx_value, data_json }) => [idx_value, JSON.parse(data_json).name])).toEqual([
      ['7', 'A'], ['7', 'B'], [null, 'C'], ['7', 'A'], [null, 'C'], ['', 'C'],
    ]);

    db.exec(batch);
    expect(query.all()).toEqual(rows);
    const matches = db.prepare("SELECT rowid FROM records_fts WHERE records_fts MATCH 'marker' ORDER BY rowid");
    expect(matches.all().map(({ rowid }) => rowid)).toEqual(rows.map(({ id }) => id));
    db.exec("INSERT INTO records_fts(records_fts, rank) VALUES ('integrity-check', 1)");
  } finally {
    db.close();
  }
});
