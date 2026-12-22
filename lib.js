const { query, one } = require('./db');

// 3 or more complaints = VERY_BAD ("more bad")
const VERY_BAD_AT = Number(process.env.VERY_BAD_AT) || 3;
const TZ = 'Asia/Colombo';

const OPERATORS = { '70': 'Mobitel', '71': 'Mobitel', '72': 'Hutch', '74': 'Dialog',
  '75': 'Airtel', '76': 'Dialog', '77': 'Dialog', '78': 'Hutch' };

// Accepts 0771234567, 771234567, 94771234567, +94 77 123 4567, 0094...
// Returns 94XXXXXXXXX or null
function normalize(input) {
  const text = String(input ?? '').trim();
  if (!/^\+?[\d\s()-]+$/.test(text)) return null;
  const m = text.replace(/\D/g, '').match(/^(?:0094|94|0)?(7[0-24-8]\d{7})$/);
  return m ? '94' + m[1] : null;
}

const operator = (msisdn) => OPERATORS[msisdn.slice(2, 4)];
const today = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: TZ });
const clock = (date = new Date()) => date.toLocaleTimeString('en-GB', { timeZone: TZ });

function statusFor(complaints) {
  if (!complaints) return 'GOOD';
  return complaints >= VERY_BAD_AT ? 'VERY_BAD' : 'BAD';
}

async function checkNumber(msisdn, source, date = new Date()) {
  const row = await one('SELECT * FROM bad_numbers WHERE msisdn=?', [msisdn]);
  const status = statusFor(row?.complaints);
  await query('INSERT INTO checks (msisdn,status,source,day,time) VALUES (?,?,?,?,?)',
    [msisdn, status, source, today(date), clock(date)]);
  return {
    msisdn, operator: operator(msisdn), status,
    message: status === 'GOOD' ? 'Customer is good' : 'Customer is not good',
    complaints: row?.complaints || 0,
    reason: row?.reason || ''
  };
}

// Adding a number that is already listed adds one more complaint
async function addBad(msisdn, reason = '') {
  const text = String(reason).trim().slice(0, 120);
  await query(`INSERT INTO bad_numbers (msisdn,reason,updated_at) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE complaints = complaints + 1,
      reason = IF(? = '', reason, ?), updated_at = ?`,
    [msisdn, text, today(), text, text, today()]);
  const row = await one('SELECT * FROM bad_numbers WHERE msisdn=?', [msisdn]);
  return { ...row, status: statusFor(row.complaints) };
}

const COUNTS = `COUNT(*) total,
  COALESCE(SUM(status='GOOD'),0) good,
  COALESCE(SUM(status='BAD'),0) bad,
  COALESCE(SUM(status='VERY_BAD'),0) very_bad,
  COALESCE(SUM(source='api'),0) api`;

const todayStats = () => one(`SELECT ${COUNTS} FROM checks WHERE day=?`, [today()]);
const dailyStats = (limit = 30) =>
  query(`SELECT day, ${COUNTS} FROM checks GROUP BY day ORDER BY day DESC LIMIT ?`, [limit]);
const rangeStats = async (from, to) => ({
  total: await one(`SELECT ${COUNTS} FROM checks WHERE day BETWEEN ? AND ?`, [from, to]),
  days: await query(`SELECT day, ${COUNTS} FROM checks WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day DESC`, [from, to])
});

module.exports = { VERY_BAD_AT, normalize, operator, today, statusFor, checkNumber, addBad, todayStats, dailyStats, rangeStats };
