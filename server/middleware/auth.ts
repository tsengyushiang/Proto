import type { Request, RequestHandler, Response } from 'express'
import { config } from '../config.ts'
import { errorMessage } from '../../shared/errors.ts'
import { userOfSession, userOfTicket, userOfToken } from '../services/accounts.ts'
import type { User } from '../services/user.ts'

const COOKIE = 'proto_session'

export const sessionOf = (req: Request) =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`).exec(req.headers.cookie ?? '')?.[1] ?? ''

export function setSession(res: Response, id: string, age: number) {
  const secure = config.publicUrl.startsWith('https:') ? '; Secure' : ''
  res.set('set-cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`)
}

export const bearer = (req: Request) => userOfToken(/^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '')

export const refuse = (res: Response) =>
  void res.status(401).json({ error: errorMessage('loginNeeded'), code: 'loginNeeded' })

/** A person logged in to the app, an agent's token, or a ticket for one export. */
export function userOfRequest(req: Request): User | null {
  const found = bearer(req) ?? userOfSession(sessionOf(req))
  if (found || req.method !== 'GET' || req.path !== '/export') return found
  // A list of names would be signed as one name and read as none: only plain text is taken.
  const { ticket, project } = req.query
  return typeof ticket === 'string' && typeof project === 'string' ? userOfTicket(ticket, project) : null
}

export const requireUser: RequestHandler = (req, res, next) => {
  const user = userOfRequest(req)
  if (!user) return refuse(res)
  res.locals.user = user
  next()
}
