const crypto = require('crypto');
const mysql = require('mysql2/promise');

const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || ''
};
const database = process.env.DB_NAME || 'complain_box';
if (!/^\w+$/.test(database)) throw new Error('DB_NAME may contain only letters, numbers and _');

const pool = mysql.createPool({ ...config, database, charset: 'utf8mb4', connectionLimit: 10, decimalNumbers: true });

const query = async (sql, params = []) => (await pool.query(sql, params))[0];
const one = async (sql, params) => (await query(sql, params))[0];
const hashPassword = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    username VARCHAR(64) PRIMARY KEY, salt CHAR(32) NOT NULL, hash CHAR(128) NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'user')`,
  `CREATE TABLE IF NOT EXISTS settings (name VARCHAR(32) PRIMARY KEY, value VARCHAR(128) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bad_numbers (
    msisdn VARCHAR(15) PRIMARY KEY, complaints INT UNSIGNED NOT NULL DEFAULT 1,
    reason VARCHAR(120) NOT NULL DEFAULT '', updated_at CHAR(10) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS checks (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, msisdn VARCHAR(15) NOT NULL,
    status VARCHAR(10) NOT NULL, source VARCHAR(5) NOT NULL,
    day CHAR(10) NOT NULL, time CHAR(8) NOT NULL, INDEX idx_checks_day (day))`
];

// Creates the database, tables and the two accounts if they are missing
async function init() {
  try {
    const c = await mysql.createConnection(config);
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
    await c.end();
  } catch (err) {
    // A limited DB user may not be allowed to create databases; it must already exist then
    if (!['ER_DBACCESS_DENIED_ERROR', 'ER_SPECIFIC_ACCESS_DENIED_ERROR'].includes(err.code)) throw err;
  }
  for (const sql of TABLES) await query(sql);

  for (const [role, name, password] of [
    ['admin', process.env.ADMIN_USER || 'admin', process.env.ADMIN_PASS || 'Admin@123'],
    ['user', process.env.STAFF_USER || 'user', process.env.STAFF_PASS || 'User@123']
  ]) {
    if (await one('SELECT 1 FROM users WHERE role=?', [role])) continue;
    const salt = crypto.randomBytes(16).toString('hex');
    await query('INSERT IGNORE INTO users (username,salt,hash,role) VALUES (?,?,?,?)',
      [name, salt, hashPassword(password, salt), role]);
  }
}

// Random secrets are generated once and kept in the database
async function secret(name) {
  await query('INSERT IGNORE INTO settings (name,value) VALUES (?,?)', [name, crypto.randomBytes(24).toString('hex')]);
  return (await one('SELECT value FROM settings WHERE name=?', [name])).value;
}

module.exports = { pool, query, one, init, secret, hashPassword };
