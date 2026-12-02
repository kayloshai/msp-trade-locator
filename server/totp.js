import { createHmac, randomBytes } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_SECONDS = 30
const DIGITS = 6

export const generateTotpSecret = () => {
  const bytes = randomBytes(20)
  let bits = ''
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, '0')
  }

  let secret = ''
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    secret += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)]
  }

  return secret
}

const base32Decode = (base32) => {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = ''
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char)
    if (index === -1) continue
    bits += index.toString(2).padStart(5, '0')
  }

  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2))
  }

  return Buffer.from(bytes)
}

const hotp = (secret, counter) => {
  const key = base32Decode(secret)
  const counterBuffer = Buffer.alloc(8)
  counterBuffer.writeBigUInt64BE(BigInt(counter))

  const hmac = createHmac('sha1', key).update(counterBuffer).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff)

  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0')
}

export const generateTotpCode = (secret, atTimeMs = Date.now()) => {
  const counter = Math.floor(atTimeMs / 1000 / STEP_SECONDS)
  return hotp(secret, counter)
}

// Allows the current step and one step either side to tolerate clock drift.
export const verifyTotpCode = (secret, code, atTimeMs = Date.now()) => {
  const cleanCode = String(code || '').trim()
  if (!/^\d{6}$/.test(cleanCode)) return false

  const counter = Math.floor(atTimeMs / 1000 / STEP_SECONDS)
  for (let drift = -1; drift <= 1; drift += 1) {
    if (hotp(secret, counter + drift) === cleanCode) return true
  }

  return false
}

export const buildOtpauthUrl = (secret, { issuer = 'MSP Trade Locator', account = 'account' } = {}) => {
  const label = encodeURIComponent(`${issuer}:${account}`)
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS)
  })

  return `otpauth://totp/${label}?${params.toString()}`
}
