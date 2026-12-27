import express from 'express'
import { config } from './config.ts'
import { requireUser } from './middleware/auth.ts'
import { handleErrors } from './middleware/errors.ts'
import { refusePreview, requireKnownHost } from './middleware/security.ts'
import { apiRouter } from './routes/api.ts'
import { authRouter } from './routes/auth.ts'
import { mcpRouter } from './routes/mcp.ts'
import { previewRouter } from './routes/preview.ts'
import { sharesRouter } from './routes/shares.ts'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  // Health checks come from the cluster, under another host name.
  app.get('/healthz', (_req, res) => void res.json({ ok: true }))
  app.use(requireKnownHost)
  // An import carries a whole project in one request.
  app.use(express.json({ limit: '40mb' }))
  app.use('/mcp', refusePreview, mcpRouter)
  app.use('/api/auth', refusePreview, authRouter)
  // Open to everyone who has the address.
  app.use('/api/shares', refusePreview, sharesRouter)
  app.use('/api', refusePreview, requireUser, apiRouter)
  app.use('/preview', previewRouter)
  // The app frames only its own previews. This also holds where a frame goes by itself, as when a
  // script of a project sends its page elsewhere. And nobody frames the app, to have its buttons
  // pressed unknowingly.
  app.use((_req, res, next) => {
    res.set('content-security-policy', "frame-src 'self' data: blob:; frame-ancestors 'none'")
    next()
  })
  app.use(express.static(config.distDir))
  app.use(handleErrors)
  return app
}
