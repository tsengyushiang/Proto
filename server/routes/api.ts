import path from 'node:path'
import express, { Router, type Request, type Response } from 'express'
import { onlyReads, runAction } from '../actions/index.ts'
import { bearer, sessionOf, userOfRequest } from '../middleware/auth.ts'
import { requireTrusted, requireTrustedFile } from '../middleware/security.ts'
import { AppError } from '../lib/errors.ts'
import { exportProject, restoreProject } from '../services/archive.ts'
import { projectRoot } from '../services/project.ts'
import { zipFolder } from '../services/delivery.ts'
import { config } from '../config.ts'
import { previewKey, shareOf, userOfSession, viewKey, type Viewed } from '../services/accounts.ts'
import { asUser, me, userDir, type User } from '../services/user.ts'
import { listPrompts, systemRecords, withFailures } from '../services/prompts.ts'
import {
  current,
  firstProject,
  getState,
  inProject,
  isOpen,
  othersProjects,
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
  const { name, admin } = me()!
  return {
    ...state,
    others: admin ? othersProjects() : [],
    previewKey: previewKey(name),
    share: state.path ? shareOf(name, state.name) : null,
  }
}

/** A person at the administrator's browser, not an agent with the token. */
const isAdminAtApp = (req: Request) => !bearer(req) && !!userOfSession(sessionOf(req))?.admin

/**
 * The project of another account that the administrator asks for, named `<account>/<project>`; null
 * for one's own. It is only looked at and exported: everything that changes is refused.
 */
function othersProject(req: Request, name: unknown): (Viewed & { dir: string }) | null {
  if (typeof name !== 'string' || !name.includes('/')) return null
  if (!isAdminAtApp(req)) throw new AppError('forbidden', {}, 403)
  const [owner, project, ...more] = name.split('/')
  // Only what the server itself lists, so no name leads out of the data folder.
  if (more.length || !asUser(req.res!.locals.user as User, othersProjects).includes(name)) {
    throw new AppError('notFound', {}, 404)
  }
  return { owner, project, dir: path.join(userDir(owner), project) }
}

/** Runs on another account's project, still as the administrator. */
const looking = <T>(res: Response, { dir }: { dir: string }, run: () => T): T =>
  asUser(res.locals.user as User, () => inProject(dir, run))

function othersState(res: Response, other: Viewed & { dir: string }) {
  return looking(res, other, () => ({
    ...stateForUser(),
    name: `${other.owner}/${other.project}`,
    readOnly: true,
    previewKey: viewKey(me()!.name, other),
    share: null,
  }))
}

/** What the statistics page asks for: the only actions on another's project. */
const LOOKS = /^(get_activity|get_failures|get_other_tool_use|list_tool_names)$/
const header = (req: Request) => decodeURIComponent(req.get('x-map-project') ?? '')

apiRouter.get('/state', (req, res) => {
  const other = othersProject(req, header(req))
  res.json(other ? othersState(res, other) : scoped(res, header(req), stateForUser))
})

/** The messages with all their calls, which the state leaves out for older ones. */
apiRouter.get('/history', (req, res) => {
  const other = othersProject(req, header(req))
  const run = () => {
    if (req.query.system !== undefined) {
      return void res.json(systemRecords([config.systemDir, ...projectDirs()]).slice(-100))
    }
    res.json(isOpen() ? withFailures(current(), listPrompts(current())).slice(-100) : [])
  }
  if (other) looking(res, other, run)
  else scoped(res, header(req), run)
})

apiRouter.get('/events', (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  res.write(': connected\n\n')
  const { name } = res.locals.user as User
  const unsubscribe = subscribe((only) => {
    const theirs = !only || only === name
    // The administrator may be looking at anybody's project.
    if (userOfRequest(req)) return void ((theirs || isAdminAtApp(req)) && res.write('data: change\n\n'))
    // Logged out or closed meanwhile. Of its own changes the page is still told, so that it reads
    // once more and finds that out; of what others do, nothing.
    unsubscribe()
    res.end(theirs ? 'data: change\n\n' : undefined)
  })
  res.on('close', unsubscribe)
})

apiRouter.get('/download', (req, res) => {
  const other = othersProject(req, req.query.project)
  const run = () => {
    // Zipped first: a failure must not be answered as a file to save.
    const zip = Buffer.from(zipFolder(current()))
    res.attachment(`${path.basename(current())}.zip`)
    res.send(zip)
  }
  if (other) looking(res, other, run)
  else scoped(res, req.query.project, run)
})

apiRouter.get('/export', (req, res) => {
  const other = othersProject(req, req.query.project)
  const run = () => {
    const archive = Buffer.from(exportProject(current(), { records: req.query.records !== '0' }))
    res.attachment(`${path.basename(current())}.protoproj`)
    res.type('application/octet-stream').send(archive)
  }
  if (other) looking(res, other, run)
  else scoped(res, req.query.project, run)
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
  const name = String(req.params.action)
  const other = othersProject(req, header(req))
  if (other) {
    if (!LOOKS.test(name)) throw new AppError('readOnlyProject', {}, 403)
    return void looking(res, other, () => res.json({ result: runAction(name, req.body, 'app') }))
  }
  scoped(res, header(req), () => {
    const result = runAction(name, req.body, 'app')
    res.json(onlyReads(name) ? { result } : { result, state: stateForUser() })
  })
})
