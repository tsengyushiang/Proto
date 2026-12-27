import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { bearer, refuse, sessionOf, setSession, userOfRequest } from '../middleware/auth.ts'
import { requireTrusted } from '../middleware/security.ts'
import { AppError } from '../lib/errors.ts'
import * as accounts from '../services/accounts.ts'
import { asUser, type User } from '../services/user.ts'
import { notify } from '../services/workspace.ts'

export const authRouter = Router()

const ATTEMPTS = 5
const PAUSE = 60 * 1000
const failed = new Map<string, { count: number; at: number }>()

/** Slows down guessing: after a few wrong passwords a name has to wait. */
function attempt(name: string, password: string) {
  const before = failed.get(name)
  const recent = before && Date.now() - before.at < PAUSE ? before.count : 0
  if (recent >= ATTEMPTS) throw new AppError('tooManyAttempts', {}, 429)
  if (accounts.checkPassword(name, password)) return void failed.delete(name)
  if (failed.size > 1000) failed.clear()
  failed.set(name, { count: recent + 1, at: Date.now() })
  throw new AppError('badLogin', {}, 401)
}

const credentials = z.object({ name: z.string().max(60), password: z.string().max(200) })

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new AppError('invalidInput', { detail: z.prettifyError(parsed.error) })
  return parsed.data
}

function enter(res: Response, user: User) {
  const { id, age } = accounts.startSession(user.name)
  setSession(res, id, age)
  res.json({ user })
}

/** Preview addresses end with the token: open apps of the account read again for new ones. */
const readAgain = (res: Response, user: User) => res.on('finish', () => asUser(user, notify))

/**
 * Runs for the person logged in; `admin` for the administrator alone. Accounts are managed in the
 * app: an agent's token, the administrator's too, changes none.
 */
function logged(req: Request, res: Response, run: (user: User) => unknown, admin = false) {
  if (bearer(req)) throw new AppError('forbidden', {}, 403)
  const user = userOfRequest(req)
  if (!user) return refuse(res)
  if (admin && !user.admin) throw new AppError('forbidden', {}, 403)
  res.json(run(user) ?? {})
}

authRouter.get('/me', (req, res) => {
  const user = userOfRequest(req)
  res.json({ user, setup: !accounts.hasAccounts(), ...(user && { token: accounts.tokenOf(user.name) }) })
})

authRouter.post('/setup', requireTrusted, (req, res) => {
  const { name, password } = read(credentials, req.body)
  enter(res, accounts.createAdmin(name, password))
})

authRouter.post('/login', requireTrusted, (req, res) => {
  const { name, password } = read(credentials, req.body)
  attempt(name, password)
  enter(res, accounts.userNamed(name)!)
})

authRouter.post('/logout', requireTrusted, (req, res) => {
  accounts.endSession(sessionOf(req))
  setSession(res, '', 0)
  res.json({})
})

authRouter.post('/password', requireTrusted, (req, res) =>
  logged(req, res, (user) => {
    const input = read(z.object({ old: z.string().max(200), password: z.string().max(200) }), req.body)
    attempt(user.name, input.old)
    accounts.updateAccount(user.name, { password: input.password })
    // Changing it ends every session, this one too, and renews the token.
    const { id, age } = accounts.startSession(user.name)
    setSession(res, id, age)
    readAgain(res, user)
    return { token: accounts.tokenOf(user.name) }
  }),
)

authRouter.post('/token', requireTrusted, (req, res) =>
  logged(req, res, (user) => {
    readAgain(res, user)
    return { token: accounts.renewToken(user.name) }
  }),
)

authRouter.get('/users', (req, res) => logged(req, res, () => accounts.listAccounts(), true))

authRouter.post('/users', requireTrusted, (req, res) =>
  logged(
    req,
    res,
    () => {
      const { name, password } = read(credentials, req.body)
      accounts.createAccount(name, password)
      return accounts.listAccounts()
    },
    true,
  ),
)

authRouter.post('/users/:name', requireTrusted, (req, res) =>
  logged(
    req,
    res,
    () => {
      const input = z.object({
        password: z.string().max(200).optional(),
        system: z.boolean().optional(),
        disabled: z.boolean().optional(),
      })
      accounts.updateAccount(String(req.params.name), read(input, req.body))
      return accounts.listAccounts()
    },
    true,
  ),
)
