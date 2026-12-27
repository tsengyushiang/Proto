import fs from 'node:fs'
import path from 'node:path'
import type { State } from '../../shared/types.ts'
import { config } from '../config.ts'
import { AppError } from '../lib/errors.ts'
import { componentComments, listComments, withImplemented } from './comments.ts'
import { listComponents } from './components.ts'
import { dropHistory, pageRevisions, revisionOf, snapshot } from './snapshot.ts'
import { screensInSpec, specFiles } from './spec.ts'
import { avoidedWords } from './check.ts'
import { checkScreen, systemRules } from './compliance.ts'
import { isSeeded, seedSystem } from './seed.ts'
import { migrateProject, migrateSystem } from './migrate.ts'
import { refreshReadme } from './readme.ts'
import { listAccounts } from './accounts.ts'
import { adoptProject, normalizeSystem, ownComponents, unsynced, updateProject } from './system.ts'
import { describeElements, readMap } from './map.ts'
import { assertProject, isProject } from './project.ts'
import { assertSystemEditor, me, userDir, usersDir } from './user.ts'
import { screenNames, screenPath, syncScreens, writeIndex } from './screens.ts'
import { parseTerms, readTerminology } from './terminology.ts'
import { readTokens } from './tokens.ts'
import {
  lastChanged,
  lastFailure,
  lastSystemFailure,
  listPrompts,
  renamesIn,
  systemRecords,
  withFailures,
} from './prompts.ts'

/** Told whose projects changed; nobody's name for what everybody sees. */
type Listener = (only: string | undefined) => void

const listeners = new Set<Listener>()

export function subscribe(listener: Listener) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Differs whenever the design system or a comment on it does. Records of messages are one's own. */
function sharedStamp() {
  const comments = path.join(config.systemDir, '.map', 'comments.json')
  return revisionOf(config.systemDir) + (fs.existsSync(comments) ? fs.readFileSync(comments, 'utf8') : '')
}

let shared = ''

export function notify() {
  const now = sharedStamp()
  const only = now === shared ? me()?.name : undefined
  shared = now
  listeners.forEach((listener) => listener(only))
}

/**
 * The project of the request or call being run. Every one names its own, so that nothing one person
 * or agent looks at moves what another sees or changes. Calls run one at a time.
 */
let named: string | null = null

export const isOpen = () => named !== null

export function current(): string {
  if (!named) throw new AppError('openFirst', {}, 409)
  return named
}

/** Runs on one project; null for none, or for one that is not there yet. */
export function inProject<T>(dir: string | null, run: () => T): T {
  const before = named
  named = dir
  try {
    return run()
  } finally {
    named = before
  }
}

const known = (name: string) => (listProjects().includes(name) ? path.join(userDir(), name) : null)

/** Runs a request of the app on the project its address names. */
export const viewing = <T>(name: string, run: () => T): T => inProject(known(name), run)

/** The folder of the project an address names, for reading its files. */
export const folderOf = (name: string) => known(name) ?? current()

/** What a request that names no project is shown. */
export const firstProject = () => listProjects()[0] ?? ''

/** The project folders of who is asking. */
export const projectDirs = () => listProjects().map((name) => path.join(userDir(), name))

const projectsIn = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => !n.startsWith('.') && isProject(path.join(dir, n))) : []

/** Those of every account, for what the server does by itself. */
function allProjectDirs() {
  const accounts = fs.existsSync(usersDir()) ? fs.readdirSync(usersDir()).map((name) => userDir(name)) : []
  return [config.dataDir, ...accounts].flatMap((dir) => projectsIn(dir).map((name) => path.join(dir, name)))
}

/** Adds element IDs and links, and gives a project of an earlier release its copy. */
export function sync() {
  const project = current()
  migrateProject(project)
  normalizeSystem(project)
  syncScreens(project, project)
  writeIndex(project)
  adoptProject(config.systemDir, project)
  refreshReadme(project)
}

/**
 * Puts the design system together the first time, or brings one of an earlier release up to
 * date. Projects of earlier releases are given their copy.
 */
export function prepareSystem() {
  const system = config.systemDir
  if (isSeeded(system)) {
    if (migrateSystem(system)) normalizeSystem(system)
  } else {
    const all = allProjectDirs()
    const first = all.find((dir) => path.basename(dir) === config.seedProject)
    seedSystem(system, first ? [first, ...all.filter((dir) => dir !== first)] : all)
  }
  dropHistory(system)
  for (const project of allProjectDirs()) {
    try {
      updateProject(system, project)
      inProject(project, sync)
    } catch (error) {
      console.error(`Design system not copied to ${project}:`, error)
    }
  }
  shared = sharedStamp()
}

/** Changes the design system. Projects take the change over when they are synced. */
export function changeSystem(change: (system: string) => void) {
  assertSystemEditor()
  change(config.systemDir)
  normalizeSystem(config.systemDir)
}

/** Makes a project the call has created or filled the one it goes on with. */
export function enterProject(dir: string) {
  assertProject(dir)
  named = dir
  sync()
}

/** Removes a project with its history. */
export function deleteProject(name: string) {
  // Only a name the server itself lists, so nothing outside the data folder can be removed.
  const dir = known(name)
  if (!dir) throw new AppError('notFound', {}, 404)
  fs.rmSync(dir, { recursive: true, force: true })
  if (named === dir) named = null
}

export const listProjects = (): string[] => projectsIn(userDir())

/** The projects of all other accounts, as `<account>/<project>`, for the administrator to look at. */
export const othersProjects = (): string[] =>
  listAccounts()
    .filter((a) => a.name !== me()?.name)
    .flatMap((a) => projectsIn(userDir(a.name)).map((name) => `${a.name}/${name}`))

/** A file broken by an outside edit must not take the whole app down. */
function orEmpty<T>(read: () => T[]): T[] {
  try {
    return read()
  } catch {
    return []
  }
}

/** Records the state holds with their calls. */
const RECENT = 10

/** The design system is there whether or not a project is open. */
function systemState() {
  const root = named
  const system = config.systemDir
  return {
    tokens: orEmpty(() => readTokens(system)),
    terms: orEmpty(() => parseTerms(readTerminology(system))),
    systemRevision: revisionOf(system),
    components: orEmpty(() => listComponents(system, root)),
    componentComments: componentComments(system),
    systemPrompts: orEmpty(() => systemRecords([config.systemDir, ...projectDirs()]).slice(-30)),
    systemFailure: lastSystemFailure([config.systemDir, ...projectDirs()]) ?? null,
  }
}

/** Screen name to what on it goes against the design system. */
function violations(project: string) {
  const rules = systemRules(project)
  return Object.fromEntries(
    screenNames(project).flatMap((name) => {
      const problems = orEmpty(() => checkScreen(fs.readFileSync(path.join(project, screenPath(name)), 'utf8'), rules))
      return problems.length ? [[name, problems]] : []
    }),
  )
}

export function getState(): State {
  const root = named
  const base = { projects: listProjects(), path: root, ...systemState() }
  if (!root) {
    const map = { start: '', screens: [], interactions: [] }
    const none = { projectComponents: [], projectComponentComments: [] }
    const empty = {
      violations: {},
      comments: [],
      revision: '',
      pageRevisions: {},
      spec: [],
      prompts: [],
      changed: {},
      specOf: {},
      planned: [],
      renames: [],
      behind: [],
      avoided: [],
      failedAt: '',
      failure: null,
      ...none,
    }
    return { ...base, name: '', map, ...empty }
  }
  const files = snapshot(root)
  const spec = specFiles(root)
  const records = listPrompts(root)
  const pages = [...screenNames(root).map(screenPath), ...spec.map((s) => s.file)]
  const map = describeElements(root, readMap(root))
  const revisions = pageRevisions(files, pages)
  return {
    ...base,
    name: path.basename(root),
    map,
    violations: violations(root),
    comments: withImplemented(
      root,
      listComments(root).filter((c) => !c.component),
    ),
    // Everything the project has: what it made and its copy of the design system's.
    projectComponents: orEmpty(() => {
      const own = new Set(ownComponents(root!))
      return listComponents(root!, root).map((c) => ({ ...c, from: own.has(c.name) ? 'project' : 'system' }) as const)
    }),
    projectComponentComments: componentComments(root),
    revision: revisionOf(root, files),
    behind: orEmpty(() => unsynced(config.systemDir, root!)),
    avoided: orEmpty(() => avoidedWords(root!)),
    pageRevisions: revisions,
    spec,
    // The calls are most of it, and only those of the latest are looked at: the history asks for all.
    changed: lastChanged(records),
    ...screensInSpec(root),
    renames: renamesIn(records),
    prompts: withFailures(root, records)
      .slice(-100)
      .map((record, i, all) => (i < all.length - RECENT ? { ...record, calls: [] } : record)),
    failedAt: lastFailure(root)?.time ?? '',
    failure: lastFailure(root) ?? null,
  }
}
