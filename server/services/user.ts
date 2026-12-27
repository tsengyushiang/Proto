import path from 'node:path'
import { config } from '../config.ts'
import { AppError } from '../lib/errors.ts'

/** Who a request or a call is for. */
export interface User {
  name: string
  admin: boolean
  /** May change the design system, which everybody shares. */
  system: boolean
}

/**
 * Set around each request and call, which run one at a time. There is none only inside the server
 * itself, as when it starts: every route says who it is for before it reads anything.
 */
let user: User | null = null

export const me = () => user

export function asUser<T>(who: User | null, run: () => T): T {
  const before = user
  user = who
  try {
    return run()
  } finally {
    user = before
  }
}

/** Where all accounts keep their projects. Hidden, so it is never taken for a project. */
export const usersDir = () => path.join(config.dataDir, '.users')

/** The folder that holds the projects of who is asking. */
export const userDir = (name = user?.name) => (name ? path.join(usersDir(), name) : config.dataDir)

export const canEditSystem = () => !user || user.admin || user.system

export function assertSystemEditor() {
  if (!canEditSystem()) throw new AppError('systemLocked', {}, 403)
}

/** What a person did to the design system is shown to them alone: it can name their projects. */
export const ownRecord = (by?: string) => !user || (by ? by === user.name : user.admin)
