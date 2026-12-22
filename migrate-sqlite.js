// Optional: copies data from the old SQLite version (data/portal.db) into MySQL
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { pool, query, one, init } = require('./db');

async function main() {
  const file = process.argv[2] || path.join(__dirname, 'data', 'portal.db');
  if (!fs.existsSync(file)) throw new Error(`Old database not found: ${file}`);
  await init();
  if ((await one('SELECT COUNT(*) n FROM bad_numbers')).n || (await one('SELECT COUNT(*) n FROM checks')).n)
    throw new Error('MySQL already has data, nothing copied.');

  const old = new DatabaseSync(file);
  const copy = async (table, columns) => {
    const rows = old.prepare(`SELECT ${columns.join(',')} FROM ${table}`).all();
    for (let i = 0; i < rows.length; i += 500)
      await query(`INSERT INTO ${table} (${columns.join(',')}) VALUES ?`,
        [rows.slice(i, i + 500).map(r => columns.map(c => r[c]))]);
    console.log(`${table}: ${rows.length} rows copied`);
  };
  await copy('bad_numbers', ['msisdn', 'complaints', 'reason', 'updated_at']);
  await copy('checks', ['msisdn', 'status', 'source', 'day', 'time']);

  const key = old.prepare("SELECT value FROM settings WHERE key='api_key'").get();
  if (key) await query("REPLACE INTO settings (name,value) VALUES ('api_key',?)", [key.value]);
}

main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end());
