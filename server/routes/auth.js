import { Router } from 'express'
import QRCode from 'qrcode'
import {
  hashPassword,
  verifyPassword,
  isValidEmail,
  getUserByEmail,
  getUserById,
  createUser,
  setEmailVerified,
  updateUserPassword,
  updateUserDisplayName,
  setPendingTotpSecret,
  enableTotpForUser,
  disableTotpForUser,
  createEmailVerificationToken,
  consumeEmailVerificationToken,
  createPasswordResetToken,
  consumePasswordResetToken,
  createSession,
  getSession,
  setSessionStage,
  deleteSession,
  getLoginLockoutRemainingMs,
  registerLoginFailure,
  clearLoginFailures
} from '../db.js'
import { generateTotpSecret, verifyTotpCode, buildOtpauthUrl } from '../totp.js'
import { sendVerificationEmail, sendPasswordResetEmail } from '../email.js'

export const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || 'tl_session'
const SESSION_TTL_S = 12 * 60 * 60
const COOKIE_SECURE = process.env.COOKIE_SECURE !== 'false'

export const authRouter = Router()

// Links in verification/reset emails are clicked from an external mail client,
// landing on this site cross-site - SameSite=Strict would drop the cookie in
// that exact case, so this uses Lax (unlike msp-quotation-generator's admin
// tool, which has no such external-link flow and can afford Strict).
const cookieOptions = () =>
  `HttpOnly; ${COOKIE_SECURE ? 'Secure; ' : ''}SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_S}`

const setSessionCookie = (res, token) => {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; ${cookieOptions()}`)
}

const clearSessionCookie = (res) => {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; ${COOKIE_SECURE ? 'Secure; ' : ''}SameSite=Lax; Path=/; Max-Age=0`)
}

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
  emailVerified: !!user.emailVerified,
  totpEnabled: !!user.totpEnabled
})

// Resolves the caller's session from the cookie. Does not throw - callers
// decide what an absent/expired session means for their endpoint.
const resolveSession = async (req) => {
  const token = req.cookies?.[SESSION_COOKIE]
  const session = await getSession(token)
  if (!session) return { token: null, session: null, user: null }
  const user = await getUserById(session.userId)
  return { token, session, user }
}

const requireAuthenticated = async (req, res, next) => {
  const { session, user } = await resolveSession(req)
  if (!session || session.stage !== 'authenticated' || !user) {
    res.status(401).json({ error: 'Not authenticated.' })
    return
  }
  req.session = session
  req.user = user
  next()
}

authRouter.post('/signup', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim()
    const password = String(req.body?.password || '')
    const displayName = String(req.body?.displayName || '').trim() || null

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' })
      return
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      res.status(400).json({ error: 'Password must be at least 8 characters and contain both a letter and a number.' })
      return
    }

    const existing = await getUserByEmail(email)
    if (existing) {
      res.status(409).json({ error: 'This email address is already in use. Please use a different email or log in.' })
      return
    }

    const userId = await createUser({ email, passwordHash: hashPassword(password), displayName })

    const token = await createEmailVerificationToken(userId)
    const appUrl = process.env.APP_URL || ''
    const verifyUrl = `${appUrl}/verify-email?token=${token}`
    try {
      await sendVerificationEmail({ to: email, verifyUrl })
    } catch (emailError) {
      // eslint-disable-next-line no-console
      console.error('Failed to send verification email', emailError)
    }

    res.json({ success: true })
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Signup failed', error)
    res.status(500).json({ error: 'Sign up failed. Please try again.' })
  }
})

authRouter.get('/verify-email', async (req, res) => {
  const userId = await consumeEmailVerificationToken(String(req.query?.token || ''))
  if (!userId) {
    res.status(400).json({ error: 'That verification link is invalid or has expired.' })
    return
  }
  await setEmailVerified(userId)
  res.json({ success: true })
})

authRouter.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim()
    const password = String(req.body?.password || '')
    const clientIp = req.clientIp

    const lockoutRemainingMs = await getLoginLockoutRemainingMs(clientIp)
    if (lockoutRemainingMs > 0) {
      const minutes = Math.ceil(lockoutRemainingMs / 60000)
      res.status(429).json({ error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` })
      return
    }

    const user = await getUserByEmail(email)
    if (!user || !verifyPassword(password, user.passwordHash)) {
      await registerLoginFailure(clientIp)
      res.status(401).json({ error: 'Invalid email or password.' })
      return
    }

    await clearLoginFailures(clientIp)

    if (!user.emailVerified) {
      try {
        const token = await createEmailVerificationToken(user.id)
        const appUrl = process.env.APP_URL || ''
        await sendVerificationEmail({ to: user.email, verifyUrl: `${appUrl}/verify-email?token=${token}` })
      } catch (emailError) {
        // eslint-disable-next-line no-console
        console.error('Failed to resend verification email', emailError)
      }
      res.status(403).json({ error: "Please verify your email address. We've sent you a new verification email." })
      return
    }

    if (user.totpEnabled) {
      const token = await createSession(user.id, 'pending_mfa')
      setSessionCookie(res, token)
      res.json({ needsMfa: true })
      return
    }

    const token = await createSession(user.id, 'authenticated')
    setSessionCookie(res, token)
    res.json({ needsMfa: false, user: publicUser(user) })
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Login failed', error)
    res.status(500).json({ error: 'Login failed. Please try again.' })
  }
})

authRouter.post('/verify-totp', async (req, res) => {
  const { token, session, user } = await resolveSession(req)
  if (!session || session.stage !== 'pending_mfa' || !user) {
    res.status(401).json({ error: 'No login in progress.' })
    return
  }

  const code = String(req.body?.code || '')
  if (!user.totpSecret || !verifyTotpCode(user.totpSecret, code)) {
    res.status(401).json({ error: 'Invalid code.' })
    return
  }

  await setSessionStage(token, 'authenticated')
  res.json({ success: true, user: publicUser(user) })
})

authRouter.post('/request-password-reset', async (req, res) => {
  const email = String(req.body?.email || '').trim()
  const user = await getUserByEmail(email)
  if (user) {
    try {
      const token = await createPasswordResetToken(user.id)
      const appUrl = process.env.APP_URL || ''
      const resetUrl = `${appUrl}/reset-password?token=${token}`
      await sendPasswordResetEmail({ to: user.email, resetUrl })
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to send password reset email', error)
    }
  }
  // Same response whether or not the email exists, so a caller can't use this
  // endpoint to discover which addresses have an account.
  res.json({ success: true })
})

authRouter.post('/reset-password', async (req, res) => {
  const password = String(req.body?.password || '')
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    res.status(400).json({ error: 'Password must be at least 8 characters and contain both a letter and a number.' })
    return
  }

  const userId = await consumePasswordResetToken(String(req.body?.token || ''))
  if (!userId) {
    res.status(400).json({ error: 'That reset link is invalid or has expired.' })
    return
  }

  await updateUserPassword(userId, hashPassword(password))
  res.json({ success: true })
})

authRouter.post('/logout', async (req, res) => {
  const { token } = await resolveSession(req)
  await deleteSession(token)
  clearSessionCookie(res)
  res.json({ success: true })
})

authRouter.get('/me', requireAuthenticated, (req, res) => {
  res.json({ user: publicUser(req.user) })
})

authRouter.put('/profile', requireAuthenticated, async (req, res) => {
  const displayName = String(req.body?.displayName || '').trim()
  await updateUserDisplayName(req.user.id, displayName || null)
  const user = await getUserById(req.user.id)
  res.json({ user: publicUser(user) })
})

authRouter.post('/totp/enroll', requireAuthenticated, async (req, res) => {
  const secret = generateTotpSecret()
  await setPendingTotpSecret(req.user.id, secret)
  const otpauthUrl = buildOtpauthUrl(secret, { account: req.user.email })
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl)
  res.json({ qrDataUrl, secret })
})

authRouter.post('/totp/confirm', requireAuthenticated, async (req, res) => {
  const code = String(req.body?.code || '')
  if (!req.user.totpSecret || !verifyTotpCode(req.user.totpSecret, code)) {
    res.status(400).json({ error: 'Invalid code. Please try again.' })
    return
  }
  await enableTotpForUser(req.user.id)
  res.json({ success: true })
})

authRouter.post('/totp/disable', requireAuthenticated, async (req, res) => {
  await disableTotpForUser(req.user.id)
  res.json({ success: true })
})
