import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config.ts'
import { AppError } from '../lib/errors.ts'
import { readJson, writeAtomic, writeJson } from '../lib/files.ts'
import { isProject } from './project.ts'
import { userDir, type User } from './user.ts'

/**
 * Accounts, their sessions and the links to shared projects, in `.accounts/` of the data folder.
 * The first account is the administrator, who makes all others.
 */
interface Account extends User {
  password: string
  /** What this person's agents send. */
  token: string
  disabled?: boolean
}

export interface Share {
  user: string
  project: string
}

export const MIN_PASSWORD = 8
const SESSION = 30 * 24 * 60 * 60 * 1000
const TICKET = 30 * 60 * 1000

const file = (name: string) => path.join(config.dataDir, '.accounts', name)
const accounts = () => readJson<Account[]>(file('users.json'), [])
const saveAccounts = (all: Account[]) => writeJson(file('users.json'), all)

const random = (bytes: number) => randomBytes(bytes).toString('base64url')
const newToken = () => `proto_${random(24)}`

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

function hashed(password: string, salt = random(16)) {
  return `${salt}:${scryptSync(password, salt, 32).toString('base64url')}`
}

const matches = (password: string, stored: string) => same(hashed(password, stored.split(':')[0]), stored)

function assertPassword(password: string) {
  if (password.length < MIN_PASSWORD) throw new AppError('shortPassword', { min: MIN_PASSWORD })
}

const userOf = ({ name, admin, system }: Account): User => ({ name, admin, system })
const active = (test: (a: Account) => boolean) => accounts().find((a) => !a.disabled && test(a))

export const hasAccounts = () => accounts().length > 0

export const userNamed = (name: string) => {
  const found = active((a) => a.name === name)
  return found ? userOf(found) : null
}

/** For the administrator: everybody, without secrets. */
export const listAccounts = () =>
  accounts().map(({ name, admin, system, disabled = false }) => ({ name, admin, system, disabled }))

export function createAccount(name: string, password: string, { admin = false, system = false } = {}): User {
  // It names a folder.
  if (!/^[a-z0-9][a-z0-9_-]{1,29}$/.test(name)) throw new AppError('badUserName')
  assertPassword(password)
  const all = accounts()
  if (all.some((a) => a.name === name)) throw new AppError('userExists')
  const account = { name, admin, system, password: hashed(password), token: newToken() }
  saveAccounts([...all, account])
  fs.mkdirSync(userDir(name), { recursive: true })
  return userOf(account)
}

/** The first account. Projects made before there were accounts become its own. */
export function createAdmin(name: string, password: string): User {
  if (hasAccounts()) throw new AppError('forbidden', {}, 403)
  const user = createAccount(name, password, { admin: true, system: true })
  const loose = fs
    .readdirSync(config.dataDir)
    .filter((n) => !n.startsWith('.') && isProject(path.join(config.dataDir, n)))
  for (const project of loose) fs.renameSync(path.join(config.dataDir, project), path.join(userDir(name), project))
  return user
}

function change(name: string, edit: (account: Account) => void) {
  const all = accounts()
  const account = all.find((a) => a.name === name)
  if (!account) throw new AppError('notFound', {}, 404)
  edit(account)
  saveAccounts(all)
}

export function updateAccount(name: string, input: { password?: string; system?: boolean; disabled?: boolean }) {
  if (input.password !== undefined) assertPassword(input.password)
  change(name, (account) => {
    // The administrator stays one who can do everything.
    if (account.admin && (input.system === false || input.disabled)) throw new AppError('forbidden', {}, 403)
    if (input.password !== undefined) {
      account.password = hashed(input.password)
      // Whoever knew the old one may have copied the token: agents are connected again.
      account.token = newToken()
    }
    if (input.system !== undefined) account.system = input.system
    if (input.disabled !== undefined) account.disabled = input.disabled
  })
  // A new password or a closed account also ends what was logged in.
  if (input.password !== undefined || input.disabled) endSessions(name)
}

/** Checked where there is no such account, so that the time taken does not tell. */
const NOBODY = hashed(random(16))

export function checkPassword(name: string, password: string): boolean {
  const account = active((a) => a.name === name)
  const right = matches(password, account?.password ?? NOBODY)
  return !!account && right
}

export const tokenOf = (name: string) => accounts().find((a) => a.name === name)?.token ?? ''

export function renewToken(name: string): string {
  const token = newToken()
  change(name, (account) => (account.token = token))
  return token
}

export function userOfToken(token: string): User | null {
  const found = token && active((a) => same(a.token, token))
  return found ? userOf(found) : null
}

/* Sessions: only a hash of what the browser holds is kept. */

type Sessions = Record<string, { user: string; until: number }>
const sessions = () => readJson<Sessions>(file('sessions.json'), {})
const digest = (value: string) => createHash('sha256').update(value).digest('base64url')

const keep = (all: Sessions, test: (s: Sessions[string], key: string) => boolean) =>
  writeJson(file('sessions.json'), Object.fromEntries(Object.entries(all).filter(([k, s]) => test(s, k))))

export function startSession(name: string): { id: string; age: number } {
  const id = random(32)
  const all = { ...sessions(), [digest(id)]: { user: name, until: Date.now() + SESSION } }
  keep(all, (s) => s.until > Date.now())
  return { id, age: SESSION / 1000 }
}

export function userOfSession(id: string): User | null {
  const session = id ? sessions()[digest(id)] : undefined
  return session && session.until > Date.now() ? userNamed(session.user) : null
}

export const endSession = (id: string) => keep(sessions(), (_, key) => key !== digest(id))
const endSessions = (name: string) => keep(sessions(), (s) => s.user !== name)

/*
 * The preview is sandboxed without an origin, so it sends no cookie: what it may read is said in
 * its address instead. Both keys below are signed, and nothing of them is stored.
 */

function secret(): string {
  if (!fs.existsSync(file('secret'))) writeAtomic(file('secret'), random(32))
  return fs.readFileSync(file('secret'), 'utf8')
}

const sign = (...parts: (string | number)[]) =>
  createHmac('sha256', secret()).update(parts.join('\n')).digest('base64url')

/** Ends with the password and the token it was made under. */
export function previewKey(name: string): string {
  const account = accounts().find((a) => a.name === name)
  return account ? `${name}.${sign('preview', name, account.password, account.token)}` : ''
}

export function userOfPreviewKey(key: string): User | null {
  const name = key.split('.')[0]
  return same(previewKey(name), key) ? userNamed(name) : null
}

/** A project of another account, as the administrator names it: `<account>/<project>`. */
export interface Viewed {
  owner: string
  project: string
}

/**
 * The preview key for looking at another account's project. It reads that one project alone: the
 * project's scripts can see the address, so neither the administrator's key goes in, nor the owner's.
 */
export function viewKey(admin: string, { owner, project }: Viewed): string {
  const account = accounts().find((a) => a.name === admin)
  if (!account) return ''
  const what = Buffer.from(JSON.stringify([admin, owner, project])).toString('base64url')
  return `${what}.${sign('view', what, account.password, account.token)}`
}

export function viewOfKey(key: string): Viewed | null {
  try {
    const [admin, owner, project] = JSON.parse(Buffer.from(key.split('.')[0], 'base64url').toString()) as string[]
    if (!userNamed(admin)?.admin || !same(viewKey(admin, { owner, project }), key)) return null
    return { owner, project }
  } catch {
    return null
  }
}

/** Lets an agent fetch one project's file for a while, without being given the token again. */
export function exportTicket(name: string, project: string, until = Date.now() + TICKET): string {
  const account = accounts().find((a) => a.name === name)
  // Ends with the password and the token it was made under.
  return account ? `${name}.${until}.${sign('export', name, project, until, account.password, account.token)}` : ''
}

export function userOfTicket(ticket: string, project: string): User | null {
  const [name, until] = ticket.split('.')
  if (!(Number(until) > Date.now())) return null
  return same(exportTicket(name, project, Number(until)), ticket) ? userNamed(name) : null
}

/* Shared projects: an address that cannot be guessed, until it is closed. */

const shares = () => readJson<Record<string, Share>>(file('shares.json'), {})

const without = ({ user, project }: Share) =>
  Object.fromEntries(Object.entries(shares()).filter(([, s]) => s.user !== user || s.project !== project))

export const shareOf = (user: string, project: string) =>
  Object.entries(shares()).find(([, s]) => s.user === user && s.project === project)?.[0] ?? null

export function createShare(share: Share): string {
  const token = random(18)
  // One at a time: a new address closes the old one.
  writeJson(file('shares.json'), { ...without(share), [token]: share })
  return token
}

export const removeShare = (share: Share) => writeJson(file('shares.json'), without(share))

/** What a shared address shows; nothing once it is closed, or its owner's account is. */
export function shareAt(token: string): (Share & { owner: User }) | null {
  const all = shares()
  const share = Object.hasOwn(all, token) ? all[token] : undefined
  const owner = share && userNamed(share.user)
  return share && owner ? { ...share, owner } : null
}
