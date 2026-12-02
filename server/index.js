import express from 'express'
import { initializeDatabase } from './db.js'
import { authRouter } from './routes/auth.js'

const PORT = Number.parseInt(process.env.PORT || '4100', 10)
const HOST = process.env.API_HOST || '127.0.0.1'
const ALLOWED_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173'

export const parseCookies = (header = '') =>
  Object.fromEntries(
    String(header || '').split(';')
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => { const i = c.indexOf('='); return [c.slice(0, i).trim(), c.slice(i + 1).trim()] })
  )

// DigitalOcean/most reverse proxies terminate TLS and forward the original
// client IP via X-Forwarded-For; fall back to the socket address for local/
// direct connections. Only trust the proxy header once Caddy/nginx actually
// sits in front of this process (see deploy/ - it binds to 127.0.0.1).
export const extractClientIp = (req) => {
  const forwardedFor = req.headers['x-forwarded-for']
  if (forwardedFor) {
    return String(forwardedFor).split(',')[0].trim()
  }
  return req.socket?.remoteAddress || ''
}

const app = express()
app.use(express.json())
app.use((req, _res, next) => {
  req.cookies = parseCookies(req.headers.cookie)
  req.clientIp = extractClientIp(req)
  next()
})
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN)
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    res.sendStatus(204)
    return
  }
  next()
})

app.use('/api/auth', authRouter)

const bootstrap = async () => {
  await initializeDatabase()
  app.listen(PORT, HOST, () => {
    // eslint-disable-next-line no-console
    console.log(`Trade Locator API ready at http://${HOST}:${PORT}`)
  })
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start Trade Locator API', error)
  process.exit(1)
})
