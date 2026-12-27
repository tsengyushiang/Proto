import path from 'node:path'
import express, { Router, type Request, type Response } from 'express'
import { onlyReads, runAction } from '../actions/index.ts'
import { bearer, userOfRequest } from '../middleware/auth.ts'
import { requireTrusted, requireTrustedFile } from '../middleware/security.ts'
import { AppError } from '../lib/errors.ts'
import { exportProject, restoreProject } from '../services/archive.ts'
import { projectRoot } from '../services/project.ts'
import { zipFolder } from '../services/delivery.ts'
import { config } from '../config.ts'
import { previewKey, shareOf } from '../services/accounts.ts'
import { asUser, me, userDir, type User } from '../services/user.ts'
import { listPrompts, systemRecords, withFailures } from '../services/prompts.ts'
import {
  current,
  firstProject,
  getState,
  isOpen,
  projectDirs,
  subscribe,
  sync,
  viewing,
} from '../services/workspace.ts'

export const apiRouter = Router()

/** On the project the page names, or else on the first there is. */
const scoped = <T>(res: Response, name: unknown, run: () => T): T =>
  asUser(res.locals.user as User, () => viewing(typeof name === 'string' && name ? name : firstProject(), run))

/** The state, with what only this person is told. */
function stateForUser() {
  const state = getState()
  const { name } = me()!
  return { ...state, previewKey: previewKey(name), share: state.path ? shareOf(name, state.name) : null }
}
const header = (req: Request) => decodeURIComponent(req.get('x-map-project') ?? '')

apiRouter.get('/state', (req, res) => void res.json(scoped(res, header(req), stateForUser)))

/** The messages with all their calls, which the state leaves out for older ones. */
apiRouter.get('/history', (req, res) => {
  scoped(res, header(req), () => {
    if (req.query.system !== undefined) {
      return void res.json(systemRecords([config.systemDir, ...projectDirs()]).slice(-100))
    }
    res.json(isOpen() ? withFailures(current(), listPrompts(current())).slice(-100) : [])
  })
})

apiRouter.get('/events', (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  res.write(': connected\n\n')
  const { name } = res.locals.user as User
  const unsubscribe = subscribe((only) => {
    const theirs = !only || only === name
    if (userOfRequest(req)) return void (theirs && res.write('data: change\n\n'))
    // Logged out or closed meanwhile. Of its own changes the page is still told, so that it reads
    // once more and finds that out; of what others do, nothing.
    unsubscribe()
    res.end(theirs ? 'data: change\n\n' : undefined)
  })
  res.on('close', unsubscribe)
})

apiRouter.get('/download', (req, res) => {
  scoped(res, req.query.project, () => {
    // Zipped first: a failure must not be answered as a file to save.
    const zip = Buffer.from(zipFolder(current()))
    res.attachment(`${path.basename(current())}.zip`)
    res.send(zip)
  })
})

apiRouter.get('/export', (req, res) => {
  scoped(res, req.query.project, () => {
    const archive = Buffer.from(exportProject(current(), { records: req.query.records !== '0' }))
    res.attachment(`${path.basename(current())}.protoproj`)
    res.type('application/octet-stream').send(archive)
  })
})

const file = express.raw({ type: 'application/octet-stream', limit: '200mb' })
apiRouter.post('/import', requireTrustedFile, file, (req, res) => {
  asUser(res.locals.user as User, () => {
    const root = projectRoot(userDir(), String(req.query.name ?? ''))
    restoreProject(root, req.body)
    viewing(path.basename(root), () => {
      sync()
      res.json({ result: null, state: stateForUser() })
    })
  })
})

apiRouter.post('/:action', requireTrusted, (req, res) => {
  // What opens a project to the world is for a person logged in, not for an agent's token.
  if (/^(create|remove)_share$/.test(String(req.params.action)) && bearer(req)) {
    throw new AppError('forbidden', {}, 403)
  }
  scoped(res, header(req), () => {
    const result = runAction(String(req.params.action), req.body, 'app')
    const name = String(req.params.action)
    res.json(onlyReads(name) ? { result } : { result, state: stateForUser() })
  })
})
