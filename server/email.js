// Sends transactional emails via Resend's HTTP API (https://resend.com) - a plain
// fetch() call, no SDK/dependency needed. Configure with RESEND_API_KEY, EMAIL_FROM
// (a sender address verified on the Resend domain) and APP_URL (the site to link
// back to) in the environment. Mirrors msp-quotation-generator's server/email.js
// pattern but with this app's own templates/credentials - a separate Resend
// account/sender, not shared with the quotation generator.
const RESEND_ENDPOINT = 'https://api.resend.com/emails'
const REQUEST_TIMEOUT_MS = 10000

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const sendEmail = async ({ to, subject, text, html }) => {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM
  if (!apiKey || !from) {
    throw new Error('Email is not configured on this server (missing RESEND_API_KEY / EMAIL_FROM).')
  }

  const timeoutController = new AbortController()
  const timeout = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS)

  let response
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from, to, subject, text, html }),
      signal: timeoutController.signal
    })
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Email provider did not respond within ${REQUEST_TIMEOUT_MS / 1000}s.`)
    }
    throw new Error(`Could not reach the email provider: ${error.message}`)
  } finally {
    clearTimeout(timeout)
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Email provider returned ${response.status}${detail ? `: ${detail}` : ''}.`)
  }
}

export const sendVerificationEmail = async ({ to, verifyUrl }) => {
  const safeUrl = escapeHtml(verifyUrl)
  const text = [
    'Welcome to MSP Trade Locator!',
    '',
    `Verify your email address: ${verifyUrl}`,
    '',
    'This link expires in 24 hours. If you did not sign up, ignore this email.'
  ].join('\n')

  const html = `
    <div style="font-family: -apple-system, Segoe UI, Roboto, sans-serif; max-width: 480px; margin: 0 auto; color: #333;">
      <h2 style="color: #245436;">Verify your email</h2>
      <p>Welcome to MSP Trade Locator! Confirm your email address to finish setting up your account.</p>
      <p><a href="${safeUrl}" style="display: inline-block; background: #4caf50; color: #fff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600;">Verify email</a></p>
      <p style="font-size: 12px; color: #999;">This link expires in 24 hours. If you did not sign up, you can ignore this email.</p>
    </div>
  `

  await sendEmail({ to, subject: 'Verify your email - MSP Trade Locator', text, html })
}

export const sendPasswordResetEmail = async ({ to, resetUrl }) => {
  const safeUrl = escapeHtml(resetUrl)
  const text = [
    'A password reset was requested for your MSP Trade Locator account.',
    '',
    `Reset your password: ${resetUrl}`,
    '',
    "This link expires in 1 hour. If you didn't request this, ignore this email."
  ].join('\n')

  const html = `
    <div style="font-family: -apple-system, Segoe UI, Roboto, sans-serif; max-width: 480px; margin: 0 auto; color: #333;">
      <h2 style="color: #245436;">Reset your password</h2>
      <p>A password reset was requested for your MSP Trade Locator account.</p>
      <p><a href="${safeUrl}" style="display: inline-block; background: #4caf50; color: #fff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600;">Reset password</a></p>
      <p style="font-size: 12px; color: #999;">This link expires in 1 hour. If you didn't request this, you can ignore this email.</p>
    </div>
  `

  await sendEmail({ to, subject: 'Reset your password - MSP Trade Locator', text, html })
}
