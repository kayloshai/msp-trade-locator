import { existsSync, unlinkSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateTotpCode, generateTotpSecret, verifyTotpCode } from '../totp.js'

const TEST_DB_PATH = './server/tests/.tmp-auth-test.sqlite'

let db

beforeAll(async () => {
  if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH)
  process.env.SQLITE_DB_PATH = TEST_DB_PATH
  db = await import('../db.js')
  await db.initializeDatabase()
})

afterAll(() => new Promise((resolve) => {
  db.db.close(() => {
    if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH)
    resolve()
  })
}))

describe('hashPassword / verifyPassword', () => {
  it('verifies a correct password and rejects an incorrect one', () => {
    const hash = db.hashPassword('correct horse battery staple')
    expect(db.verifyPassword('correct horse battery staple', hash)).toBe(true)
    expect(db.verifyPassword('wrong password', hash)).toBe(false)
  })

  it('salts each hash differently even for the same password', () => {
    expect(db.hashPassword('same-password')).not.toEqual(db.hashPassword('same-password'))
  })
})

describe('totp', () => {
  it('accepts the current code and one step of drift either side, rejects a wrong one', () => {
    const secret = generateTotpSecret()
    const code = generateTotpCode(secret)
    expect(verifyTotpCode(secret, code)).toBe(true)
    expect(verifyTotpCode(secret, code, Date.now() + 30_000)).toBe(true)
    expect(verifyTotpCode(secret, code, Date.now() - 30_000)).toBe(true)
    expect(verifyTotpCode(secret, '000000')).toBe(false)
  })
})

describe('createUser / email verification', () => {
  it('creates an unverified user and verifies it via a one-time token', async () => {
    const userId = await db.createUser({ email: 'verify@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: 'Verify Me' })
    const user = await db.getUserById(userId)
    expect(Boolean(user.emailVerified)).toBe(false)

    const token = await db.createEmailVerificationToken(userId)
    const resolvedUserId = await db.consumeEmailVerificationToken(token)
    expect(resolvedUserId).toBe(userId)
    await db.setEmailVerified(userId)

    const verifiedUser = await db.getUserById(userId)
    expect(Boolean(verifiedUser.emailVerified)).toBe(true)
  })

  it('rejects a duplicate email at the database level', async () => {
    await db.createUser({ email: 'dupe@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    await expect(
      db.createUser({ email: 'dupe@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    ).rejects.toThrow()
  })

  it('a verification token can only be consumed once', async () => {
    const userId = await db.createUser({ email: 'onceonly@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    const token = await db.createEmailVerificationToken(userId)

    expect(await db.consumeEmailVerificationToken(token)).toBe(userId)
    expect(await db.consumeEmailVerificationToken(token)).toBeNull()
  })
})

describe('password reset tokens', () => {
  it('resolves to the right user and cannot be reused', async () => {
    const userId = await db.createUser({ email: 'reset@example.com', passwordHash: db.hashPassword('oldpassword1'), displayName: null })
    const token = await db.createPasswordResetToken(userId)

    expect(await db.consumePasswordResetToken(token)).toBe(userId)
    expect(await db.consumePasswordResetToken(token)).toBeNull()
  })

  it('an expired token is rejected', async () => {
    const userId = await db.createUser({ email: 'expired@example.com', passwordHash: db.hashPassword('oldpassword1'), displayName: null })
    const token = await db.createPasswordResetToken(userId)
    // Backdate the token's expiry directly, since createPasswordResetToken always sets a 1h TTL.
    await db.run('UPDATE password_reset_tokens SET expiresAt = ? WHERE token = ?', [new Date(Date.now() - 1000).toISOString(), token])

    expect(await db.consumePasswordResetToken(token)).toBeNull()
  })
})

describe('sessions', () => {
  it('ties a session to a specific user and stage', async () => {
    const userId = await db.createUser({ email: 'session@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    const token = await db.createSession(userId, 'pending_mfa')
    const session = await db.getSession(token)

    expect(session.userId).toBe(userId)
    expect(session.stage).toBe('pending_mfa')

    await db.setSessionStage(token, 'authenticated')
    expect((await db.getSession(token)).stage).toBe('authenticated')
  })

  it('deleting a session makes it unresolvable', async () => {
    const userId = await db.createUser({ email: 'deletesession@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    const token = await db.createSession(userId, 'authenticated')
    await db.deleteSession(token)
    expect(await db.getSession(token)).toBeNull()
  })
})

describe('TOTP enrollment flags', () => {
  it('enabling TOTP flips totpEnabled and disabling clears the secret', async () => {
    const userId = await db.createUser({ email: 'totp@example.com', passwordHash: db.hashPassword('p4ssword'), displayName: null })
    const secret = generateTotpSecret()
    await db.setPendingTotpSecret(userId, secret)
    await db.enableTotpForUser(userId)

    let user = await db.getUserById(userId)
    expect(Boolean(user.totpEnabled)).toBe(true)
    expect(user.totpSecret).toBe(secret)

    await db.disableTotpForUser(userId)
    user = await db.getUserById(userId)
    expect(Boolean(user.totpEnabled)).toBe(false)
    expect(user.totpSecret).toBeNull()
  })
})

describe('login lockout', () => {
  it('locks out an IP after repeated failures, and clears on success', async () => {
    const ip = '10.0.0.99'
    for (let i = 0; i < 5; i += 1) {
      await db.registerLoginFailure(ip)
    }
    expect(await db.getLoginLockoutRemainingMs(ip)).toBeGreaterThan(0)

    await db.clearLoginFailures(ip)
    expect(await db.getLoginLockoutRemainingMs(ip)).toBe(0)
  })

  it('does not lock out before the threshold is reached', async () => {
    const ip = '10.0.0.100'
    for (let i = 0; i < 4; i += 1) {
      await db.registerLoginFailure(ip)
    }
    expect(await db.getLoginLockoutRemainingMs(ip)).toBe(0)
  })
})
