import sqlite3 from 'sqlite3'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'

const SQLITE_DB_PATH = process.env.SQLITE_DB_PATH || './server/data.sqlite'

export const db = new sqlite3.Database(SQLITE_DB_PATH)

export const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function onRun(err) {
    if (err) {
      reject(err)
      return
    }
    resolve({ lastID: this.lastID, changes: this.changes })
  })
})

export const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => {
    if (err) {
      reject(err)
      return
    }
    resolve(row)
  })
})

export const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => {
    if (err) {
      reject(err)
      return
    }
    resolve(rows)
  })
})

export const initializeDatabase = async () => {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      displayName TEXT,
      emailVerified INTEGER NOT NULL DEFAULT 0,
      totpEnabled INTEGER NOT NULL DEFAULT 0,
      totpSecret TEXT,
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)
  await run(`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      stage TEXT NOT NULL,
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expiresAt TEXT NOT NULL
    )
  `)
  await run(`
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      expiresAt TEXT NOT NULL
    )
  `)
  await run(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      expiresAt TEXT NOT NULL
    )
  `)
  await run(`
    CREATE TABLE IF NOT EXISTS login_attempts (
      ip TEXT PRIMARY KEY,
      failCount INTEGER NOT NULL DEFAULT 0,
      lockedUntil TEXT
    )
  `)
}

// --- Password hashing (scrypt, same approach as msp-quotation-generator) ---

export const hashPassword = (password) => {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export const verifyPassword = (password, storedHash) => {
  const [salt, hash] = String(storedHash || '').split(':')
  if (!salt || !hash) return false

  const candidate = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  if (candidate.length !== expected.length) return false

  return timingSafeEqual(candidate, expected)
}

// --- Users ---

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const isValidEmail = (email) => EMAIL_PATTERN.test(String(email || '').trim())

export const getUserByEmail = (email) => get(
  'SELECT * FROM users WHERE LOWER(email) = LOWER(?)',
  [String(email || '').trim()]
)

export const getUserById = (id) => {
  if (!id) return null
  return get('SELECT * FROM users WHERE id = ?', [id])
}

export const createUser = async ({ email, passwordHash, displayName }) => {
  const id = randomUUID()
  await run(
    'INSERT INTO users (id, email, passwordHash, displayName, emailVerified, totpEnabled) VALUES (?, ?, ?, ?, 0, 0)',
    [id, String(email).trim(), passwordHash, displayName || null]
  )
  return id
}

export const setEmailVerified = (userId) =>
  run('UPDATE users SET emailVerified = 1 WHERE id = ?', [userId])

export const updateUserPassword = (userId, passwordHash) =>
  run('UPDATE users SET passwordHash = ? WHERE id = ?', [passwordHash, userId])

export const updateUserDisplayName = (userId, displayName) =>
  run('UPDATE users SET displayName = ? WHERE id = ?', [displayName, userId])

export const setPendingTotpSecret = (userId, secret) =>
  run('UPDATE users SET totpSecret = ? WHERE id = ?', [secret, userId])

export const enableTotpForUser = (userId) =>
  run('UPDATE users SET totpEnabled = 1 WHERE id = ?', [userId])

export const disableTotpForUser = (userId) =>
  run('UPDATE users SET totpEnabled = 0, totpSecret = NULL WHERE id = ?', [userId])

// --- Email verification tokens ---

const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

export const createEmailVerificationToken = async (userId) => {
  const token = randomUUID()
  const expiresAt = new Date(Date.now() + EMAIL_TOKEN_TTL_MS).toISOString()
  await run('INSERT INTO email_verification_tokens (token, userId, expiresAt) VALUES (?, ?, ?)', [token, userId, expiresAt])
  return token
}

export const consumeEmailVerificationToken = async (token) => {
  if (!token) return null
  const row = await get('SELECT * FROM email_verification_tokens WHERE token = ?', [token])
  if (!row) return null
  await run('DELETE FROM email_verification_tokens WHERE token = ?', [token])
  if (new Date(row.expiresAt).getTime() < Date.now()) return null
  return row.userId
}

// --- Password reset tokens ---

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000 // 1 hour

export const createPasswordResetToken = async (userId) => {
  const token = randomUUID()
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString()
  await run('INSERT INTO password_reset_tokens (token, userId, expiresAt) VALUES (?, ?, ?)', [token, userId, expiresAt])
  return token
}

export const consumePasswordResetToken = async (token) => {
  if (!token) return null
  const row = await get('SELECT * FROM password_reset_tokens WHERE token = ?', [token])
  if (!row) return null
  await run('DELETE FROM password_reset_tokens WHERE token = ?', [token])
  if (new Date(row.expiresAt).getTime() < Date.now()) return null
  return row.userId
}

// --- Sessions ---

const SESSION_TTL_MS = 12 * 60 * 60 * 1000 // 12 hours

export const createSession = async (userId, stage) => {
  const token = randomUUID()
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  await run('INSERT INTO sessions (token, userId, stage, expiresAt) VALUES (?, ?, ?, ?)', [token, userId, stage, expiresAt])
  return token
}

export const getSession = async (token) => {
  if (!token) return null
  const session = await get('SELECT * FROM sessions WHERE token = ?', [token])
  if (!session) return null

  if (new Date(session.expiresAt).getTime() < Date.now()) {
    await run('DELETE FROM sessions WHERE token = ?', [token])
    return null
  }

  return session
}

export const setSessionStage = (token, stage) =>
  run('UPDATE sessions SET stage = ? WHERE token = ?', [stage, token])

export const deleteSession = (token) => {
  if (!token) return Promise.resolve()
  return run('DELETE FROM sessions WHERE token = ?', [token])
}

// --- Login lockout (per IP, same thresholds as msp-quotation-generator) ---

const MAX_LOGIN_ATTEMPTS = 5
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000 // 15 minutes

// Returns remaining lockout ms if the IP is currently locked out, otherwise 0.
export const getLoginLockoutRemainingMs = async (ip) => {
  if (!ip) return 0
  const row = await get('SELECT lockedUntil FROM login_attempts WHERE ip = ?', [ip])
  if (!row?.lockedUntil) return 0

  const remaining = new Date(row.lockedUntil).getTime() - Date.now()
  return remaining > 0 ? remaining : 0
}

export const registerLoginFailure = async (ip) => {
  if (!ip) return
  const row = await get('SELECT failCount FROM login_attempts WHERE ip = ?', [ip])
  const failCount = (row?.failCount || 0) + 1
  const lockedUntil = failCount >= MAX_LOGIN_ATTEMPTS
    ? new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString()
    : null

  await run(
    `
      INSERT INTO login_attempts (ip, failCount, lockedUntil) VALUES (?, ?, ?)
      ON CONFLICT(ip) DO UPDATE SET failCount = excluded.failCount, lockedUntil = excluded.lockedUntil
    `,
    [ip, failCount, lockedUntil]
  )
}

export const clearLoginFailures = async (ip) => {
  if (!ip) return
  await run('DELETE FROM login_attempts WHERE ip = ?', [ip])
}
