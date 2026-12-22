// Optional: fills the database with made-up numbers and 7 days of history
const { pool, one, init } = require('./db');
const lib = require('./lib');

async function main() {
await init();
if ((await one('SELECT COUNT(*) n FROM checks')).n || (await one('SELECT COUNT(*) n FROM bad_numbers')).n) {
  console.log('Database already has data, demo data not added.');
  return;
}

const bad = [
  ['0770000001', 5, 'Repeated payment default'],
  ['0710000002', 4, 'Fraud complaint'],
  ['0750000003', 3, 'Fake orders'],
  ['0760000004', 2, 'Late payment'],
  ['0780000005', 1, 'Order refused at door'],
  ['0720000006', 1, 'Late payment']
];
for (const [n, times, reason] of bad)
  for (let i = 0; i < times; i++) await lib.addBad(lib.normalize(n), reason);

const totals = [22, 31, 27, 40, 35, 46, 29]; // oldest to today
for (const [d, total] of totals.entries()) {
  const date = new Date(Date.now() - (6 - d) * 864e5);
  for (let i = 0; i < total; i++) {
    const n = i % 4 === 1 ? bad[(i + d) % bad.length][0] : '077' + String(1000000 + d * 100 + i);
    await lib.checkNumber(lib.normalize(n), i % 3 === 0 ? 'api' : 'web', date);
  }
}
console.log('Demo data added. Try 0770000001 (very bad), 0780000005 (bad), 0771234567 (good).');
}

main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end());
