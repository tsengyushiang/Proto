import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { AppError } from '../lib/errors.ts'
import { listFiles, readJson, resolveInside, writeAtomic, writeJson } from '../lib/files.ts'
import {
  allElements,
  applyEdits,
  attr,
  bodyElements,
  childElements,
  classes,
  descendants,
  fragmentRoot,
  inner,
  isInteractive,
  named,
  newId,
  outer,
  setAttribute,
  textOf,
  type Edit,
  type Element,
} from '../lib/html.ts'
import { select } from '../lib/select.ts'
import type { ComponentInfo, Params, PropValues } from '../../shared/types.ts'
import {
  attributeEdits,
  bind,
  checkDeclaration,
  checkValues,
  declarationScript,
  listed,
  readDeclaration,
  scriptOf,
  sortProps,
  storedProps,
  type Declaration,
} from './params.ts'
import { demoPage } from './templates.ts'

/**
 * A component is a folder, components/<name>/ or project-components/<name>/, with a demo page that opens on its own, and its
 * CSS and JS. In the demo page the element with data-component="<name>", or else the first one, is
 * what pages copy; its parameters are declared as params.ts says.
 */
export const INDEX_FILE = 'components/components.json'
/** Components a project made for itself. Those of the design system, and its copy, are in components/. */
export const OWN_DIR = 'project-components'
type Index = Record<string, { version: number; hash: string }>

export function checkName(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name ?? '')) throw new AppError('badComponentName')
  return name
}

/** The folder of a component, from the root of the project or of the design system. */
export const componentDir = (root: string, name: string) =>
  fs.existsSync(path.join(root, OWN_DIR, checkName(name), `${name}.html`)) ? `${OWN_DIR}/${name}` : `components/${name}`

export const componentFile = (root: string, name: string, extension: 'html' | 'css' | 'js') =>
  `${componentDir(root, name)}/${name}.${extension}`

export const readIndex = (root: string) => readJson<Index>(path.join(root, INDEX_FILE), {})

export const componentNames = (root: string): string[] =>
  ['components', OWN_DIR].flatMap((dir) =>
    listFiles(root, dir).flatMap((f) => /^[^/]+\/([^/]+)\/\1\.html$/.exec(f)?.[1] ?? []),
  )

export function readPart(root: string, name: string, extension: 'html' | 'css' | 'js'): string {
  const file = resolveInside(root, componentFile(root, name, extension))
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
}

export interface Parsed {
  description: string
  /** A state of the component's own, such as open, to the data-map-key that is clicked to reach it. */
  stateKeys: Record<string, string>
  /** What pages copy. */
  template: string
  /** What the demo needs next to it, such as the button that opens it. */
  extra: string[]
  declaration?: Declaration
}

/** The elements a demo shows: those of its demo section, or of the body. */
function shown(page: string): Element[] {
  const body = allElements(page).find((el) => el.tagName === 'body')
  const top = body ? childElements(body).filter((el) => !['script', 'style'].includes(el.tagName)) : []
  const held =
    top[0]?.tagName === 'section' && attr(top[0], 'data-component') === undefined && demoSection(top[0])
      ? childElements(top[0])
      : top
  // The table a demo holds rows in is not one of the things it shows.
  return held.flatMap((el) =>
    attr(el, 'data-demo-rows') === undefined ? [el] : childElements(el).flatMap((part) => childElements(part)),
  )
}

const demoSection = (el: Element) => attr(el, 'data-demo') !== undefined || attr(el, 'data-variant') !== undefined

const rootAmong = (elements: Element[], name: string) =>
  elements.flatMap(descendants).find((el) => attr(el, 'data-component') === name) ?? elements[0]

const clean = (html: string) => html.replace(/\s+data-map-(?:id|rev|component|component-version|props)="[^"]*"/g, '')

/** A row on its own needs a table around it to be kept. */
const holdRows = (html: string) =>
  /^\s*<tr\b/i.test(html) ? `<table class="table" data-demo-rows>${html}</table>` : html

export function parsePage(source: string, name: string): Parsed {
  const meta = allElements(source).filter((el) => el.tagName === 'meta')
  const stateKeys = Object.fromEntries(
    meta.flatMap((el) => {
      const state = /^state:(.+)$/.exec(attr(el, 'name') ?? '')?.[1]
      return state ? [[state, attr(el, 'content') ?? '']] : []
    }),
  )
  const described = meta.find((el) => attr(el, 'name') === 'description')
  const elements = shown(source)
  const root = rootAmong(elements, name)
  return {
    description: (described && attr(described, 'content')) || '',
    stateKeys,
    template: root ? clean(outer(source, root)) : '',
    extra: elements.filter((el) => el !== root).map((el) => clean(outer(source, el))),
    declaration: readDeclaration(source),
  }
}

export function readComponent(root: string, name: string): Parsed {
  const source = readPart(root, name, 'html')
  const parsed = source ? parsePage(source, name) : undefined
  if (!parsed?.template) throw new AppError('componentNotFound', {}, 404)
  return parsed
}

/** Classes a component's CSS defines: the first class of each selector. */
export function ownedClasses(css: string): string[] {
  // Split at the braces: matching "text before a brace" by expression takes quadratic time.
  const parts = css.replace(/\/\*[\s\S]*?\*\//g, '').split(/([{}])/)
  const selectors = parts.filter((_part, i) => parts[i + 1] === '{')
  const first = selectors.flatMap((list) => list.split(',').flatMap((s) => /\.(-?[_a-zA-Z][\w-]*)/.exec(s)?.[1] ?? []))
  return [...new Set(first)]
}

/** The states that change how a component looks. */
export function statesOf(css: string, parsed: Parsed): string[] {
  const found = [
    /:hover/.test(css) && 'hover',
    /:focus/.test(css) && 'focus',
    /:active/.test(css) && 'active',
    /:disabled|\[disabled\]/.test(css) && 'disabled',
  ].filter((s): s is string => !!s)
  return ['default', ...found, ...Object.keys(parsed.stateKeys)]
}

const elementsOf = (copy: Element): Element[] => [
  copy,
  ...childElements(copy).flatMap((child) =>
    // Copies of other components are not this component's.
    attr(child, 'data-map-component') !== undefined ? [] : elementsOf(child),
  ),
]

const own = (copy: Element | undefined, key: string | undefined) =>
  key === undefined || !copy ? undefined : elementsOf(copy).find((el) => attr(el, 'data-map-key') === key)

/** Pairs template children with the children of a copy: by key, then in order among the same tag. */
function pair(template: Element[], copyRoot: Element | undefined, children: Element[]): (Element | undefined)[] {
  const byKey = template.map((t) => own(copyRoot, attr(t, 'data-map-key')))
  const used = new Set(byKey)
  return template.map((t, i) => {
    if (byKey[i]) return byKey[i]
    const next = children.find((c) => !used.has(c) && c.tagName === t.tagName)
    used.add(next)
    return next
  })
}

/** Attributes that name another element by its id. A copy has names of its own. */
const POINTERS = ['id', 'for', 'data-open', 'data-tab', 'aria-controls', 'aria-labelledby', 'aria-describedby']

interface Meta {
  name: string
  version: number
}

/**
 * The markup of one copy: the template with the values given. From the copy it replaces come only
 * what tells its elements apart and what the page put in its slots.
 */
export function render(
  { template, declaration }: Pick<Parsed, 'template' | 'declaration'>,
  meta: Meta,
  values: PropValues = {},
  copy?: { source: string; el: Element },
): string {
  const bound = bind(template, declaration?.params ?? {}, values)
  const edits: Edit[] = []
  const top = fragmentRoot(bound)

  const walk = (t: Element, c: Element | undefined, root: boolean) => {
    // The parser adds elements the source leaves out, such as <tbody>: there is nothing to mark.
    if (t.sourceCodeLocation) {
      const changes = new Map<string, string | null>()
      const bindsAttr = attr(t, 'data-param-attr') ?? ''
      for (const { name, value } of c?.attrs ?? []) {
        if (/^data-map-(component|component-version|props)$/.test(name)) continue
        const wanted = attr(t, name)
        const pointer = POINTERS.includes(name) || (name === 'href' && value.startsWith('#'))
        if (name.startsWith('data-map-')) {
          if (wanted === undefined || name !== 'data-map-key') changes.set(name, value)
        } else if (pointer && wanted !== undefined && !bindsAttr.includes(`${name}:`)) changes.set(name, value)
      }
      if (!c || !attr(c, 'data-map-id')) changes.set('data-map-id', newId())
      if (root) {
        changes.set('data-map-component', meta.name)
        changes.set('data-map-component-version', String(meta.version))
        if (Object.keys(values).length) changes.set('data-map-props', JSON.stringify(values))
      }
      edits.push(...attributeEdits(bound, t, changes))
    }
    const slot = attr(t, 'data-param-slot')
    if (slot) {
      const filled = copy && elementsOf(copy.el).find((el) => attr(el, 'data-param-slot') === slot)
      if (filled) {
        const { startTag, endTag } = t.sourceCodeLocation!
        if (endTag)
          edits.push({ start: startTag!.endOffset, end: endTag.startOffset, text: inner(copy.source, filled) })
        return
      }
    }
    const children = childElements(t)
    const olds = pair(children, copy?.el, c ? childElements(c) : [])
    children.forEach((child, i) => walk(child, olds[i], false))
  }

  walk(top, copy?.el, true)
  const result = applyEdits(bound, edits)
  return outer(result, fragmentRoot(result))
}

/** What tells elements apart, and may be any value in a copy. */
const FREE = /^(data-map-.*|class|hidden)$/

/**
 * Whether a copy is no longer what its component makes of its values. What pages put in its slots
 * is theirs.
 */
export function differs(copy: Element, expected: string): boolean {
  const attributes = (el: Element) =>
    el.attrs
      .filter((a) => !FREE.test(a.name) && !POINTERS.includes(a.name) && !(a.name === 'href' && a.value[0] === '#'))
      .map((a) => `${a.name}=${a.value}`)
      .toSorted()
      .join('\n')
  const match = (t: Element, c: Element): boolean => {
    if (t.tagName !== c.tagName || attributes(t) !== attributes(c)) return false
    if (classes(t).toSorted().join(' ') !== classes(c).toSorted().join(' ')) return false
    if ((attr(t, 'hidden') === undefined) !== (attr(c, 'hidden') === undefined)) return false
    if (attr(t, 'data-param-slot') !== undefined) return true
    const a = childElements(t)
    const b = childElements(c)
    return textOf(t, false) === textOf(c, false) && a.length === b.length && a.every((child, i) => match(child, b[i]))
  }
  return !match(fragmentRoot(expected), copy)
}

/**
 * Whether a copy was written before its component had parameters. What it says is nowhere but in
 * it, so it is never made again. One just marked has no version yet and is not such a copy.
 */
function predates(el: Element, params: Params): boolean {
  if (attr(el, 'data-map-component-version') === undefined) return false
  const within = descendants(el)
  if (within.some((e) => attr(e, 'data-map-prop') !== undefined) || attr(el, 'data-map-variant') !== undefined)
    return true
  return Object.keys(params).length > 0 && !within.some((e) => e.attrs.some((a) => a.name.startsWith('data-param-')))
}

/** What is wrong with a copy, if anything. A component that declares nothing has no say. */
export function copyProblems(source: string, el: Element, name: string, parsed: Parsed) {
  if (!parsed.declaration || predates(el, parsed.declaration.params)) return { stale: [], differs: false }
  const { values, stale } = sortProps(parsed.declaration.params, storedProps(el))
  const expected = render(parsed, { name, version: 1 }, values, { source, el })
  return { stale, differs: differs(el, expected) }
}

export const copiesIn = (source: string) => bodyElements(source).filter((el) => attr(el, 'data-map-component'))

/**
 * Brings the copies on a page up to the components: a copy not marked with the current version is
 * made again from the values it was given.
 */
export function syncCopies(source: string, system: string): string {
  const index = readIndex(system)
  const names = new Set(componentNames(system))
  const done = new Set<string>()
  let page = source
  for (;;) {
    // Inner copies first: the outer one takes over their new markup with its content.
    const copy = copiesIn(page)
      .reverse()
      .find((el) => {
        const id = attr(el, 'data-map-id') ?? ''
        return !done.has(id) && names.has(attr(el, 'data-map-component')!)
      })
    if (!copy) return page
    const name = attr(copy, 'data-map-component')!
    done.add(attr(copy, 'data-map-id') ?? '')
    const version = index[name]?.version ?? 1
    if (attr(copy, 'data-map-component-version') === String(version)) continue
    const parsed = parsePage(readPart(system, name, 'html'), name)
    if (!parsed.declaration || !parsed.template || predates(copy, parsed.declaration.params)) continue
    // What the component no longer takes stays noted, for check_screens to tell.
    const stored = storedProps(copy)
    const { values } = sortProps(parsed.declaration.params, stored)
    let next = render(parsed, { name, version }, values, { source: page, el: copy })
    if (Object.keys(stored).length) {
      const root = fragmentRoot(next)
      next = applyEdits(next, attributeEdits(next, root, new Map([['data-map-props', JSON.stringify(stored)]])))
    }
    const { startOffset, endOffset } = copy.sourceCodeLocation!
    page = applyEdits(page, [{ start: startOffset, end: endOffset, text: next }])
  }
}

/** Tells whether a component changed. */
export function digestOf(root: string, name: string): string {
  const hash = createHash('sha256')
  for (const extension of ['html', 'css', 'js'] as const) hash.update(`${readPart(root, name, extension)}\0`)
  return hash.digest('hex')
}

/**
 * Gives every element of the component versions that changed a new number. `completed` holds what
 * demo pages were before they were only made whole: those keep theirs.
 */
export function stampVersions(system: string, completed = new Map<string, string>()) {
  const old = readIndex(system)
  const next: Index = {}
  for (const name of componentNames(system)) {
    const digest = digestOf(system, name)
    const before = old[name]
    next[name] =
      before?.hash === digest
        ? before
        : before && before.hash === completed.get(name)
          ? { version: before.version, hash: digest }
          : { version: (before?.version ?? 0) + 1, hash: digest }
  }
  if (JSON.stringify(old) !== JSON.stringify(next)) writeJson(path.join(system, INDEX_FILE), next)
}

/** Adds a key to every element of a template that can be acted on and has none. */
export function addKeys(template: string): string {
  const root = fragmentRoot(template)
  const all = descendants(root)
  const used = new Set(all.flatMap((el) => attr(el, 'data-map-key') ?? []))
  const edits: Edit[] = []
  for (const el of all) {
    if (!isInteractive(el) || attr(el, 'data-map-key') !== undefined) continue
    const words = attr(el, 'data-map-prop') ?? (attr(el, 'data-close') !== undefined ? 'close' : textOf(el))
    const slug = words
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 20)
    const base = slug || el.tagName
    let key = base
    for (let n = 2; used.has(key); n++) key = `${base}-${n}`
    used.add(key)
    edits.push(setAttribute(template, el, 'data-map-key', key))
  }
  return applyEdits(template, edits)
}

export interface Parts {
  html?: string
  css?: string
  js?: string
  description?: string
  params?: Params
  events?: Record<string, string>
}

/** A full demo page is taken as it is. Elements alone replace what the demo shows. */
function nextPage(name: string, parts: Parts, current: Parsed | null): string | null {
  const { html, description, params, events } = parts
  if (html === undefined && description === undefined && !params && !events && !current) return null
  const declared: Declaration = {
    params: params ?? current?.declaration?.params ?? {},
    events: events ?? current?.declaration?.events ?? {},
  }
  if (html !== undefined && /<html\b|data-params|<section[^>]*data-demo/i.test(html)) {
    const script = scriptOf(html)
    if (script && !params && !events) return html
    const at = script?.sourceCodeLocation
    const without = at ? html.slice(0, at.startOffset) + html.slice(at.endOffset) : html
    const added = declarationScript(declared)
    return /<\/head>/i.test(without)
      ? without.replace(/<\/head>/i, () => `  ${added}\n</head>`)
      : `${added}\n${without}`
  }
  if (html === undefined && description === undefined && !params && !events) return null
  let template = current?.template ?? ''
  let extra = current?.extra ?? []
  if (html !== undefined) {
    const page = `<body>${holdRows(html)}</body>`
    const elements = shown(page)
    const root = rootAmong(elements, name)
    if (!root) throw new AppError('componentOneRoot')
    template = outer(page, root)
    const others = elements.filter((el) => el !== root).map((el) => outer(page, el))
    if (others.length) extra = others
  }
  return demoPage(name, {
    description: description ?? current?.description ?? '',
    stateKeys: current?.stateKeys ?? {},
    declaration: declared,
    template,
    extra,
  })
}

/**
 * Writes a component to the design system, or with `own` to a project as one of its own. Parts
 * that are not given stay as they are.
 */
export function writeComponent(system: string, name: string, parts: Parts, own = false) {
  const existing = readPart(system, name, 'html')
  const page = nextPage(name, parts, existing ? parsePage(existing, name) : null)
  const dir = existing ? componentDir(system, name) : `${own ? OWN_DIR : 'components'}/${checkName(name)}`
  const file = (extension: string) => `${dir}/${name}.${extension}`
  if (page !== null) {
    const parsed = parsePage(page, name)
    if (!parsed.template) throw new AppError('componentOneRoot')
    if (parsed.declaration) checkDeclaration(parsed.declaration, parsed.template)
    writeAtomic(resolveInside(system, file('html')), page)
  } else if (!existing) {
    throw new AppError('componentNotFound', {}, 404)
  }
  for (const extension of ['css', 'js'] as const) {
    const content = parts[extension]
    if (content !== undefined) writeAtomic(resolveInside(system, file(extension)), content)
  }
}

/** Marks an element of a page as the first copy of a component, and returns its markup. */
export function takeElement(page: string, elementId: string, name: string) {
  const element = bodyElements(page).find((e) => attr(e, 'data-map-id') === elementId)
  if (!element) throw new AppError('elementNotOnScreen', {}, 404)
  if (element.tagName === 'body') throw new AppError('wholePage')
  return {
    template: addKeys(clean(outer(page, element))),
    page: applyEdits(page, [setAttribute(page, element, 'data-map-component', name)]),
  }
}

/**
 * Gives the ids of a copy names the page does not use, so that copies never act on each other. A
 * demo page's "example-" is left out: the copy is not an example.
 */
function ownIds(copy: string, page: string): string {
  const taken = new Set(allElements(page).flatMap((el) => attr(el, 'id') ?? []))
  const renamed = new Map<string, string>()
  const elements = descendants(fragmentRoot(copy))
  for (const id of elements.flatMap((el) => attr(el, 'id') ?? [])) {
    const base = id.replace(/^example-/, '')
    let next = base
    for (let n = 2; taken.has(next); n++) next = `${base}-${n}`
    if (next === id) {
      taken.add(id)
      continue
    }
    taken.add(next)
    renamed.set(id, next)
  }
  const edits = elements.flatMap((el) =>
    el.attrs.flatMap(({ name, value }) => {
      const next = POINTERS.includes(name)
        ? renamed.get(value)
        : name === 'href' && value.startsWith('#') && renamed.has(value.slice(1))
          ? `#${renamed.get(value.slice(1))}`
          : undefined
      return next ? [setAttribute(copy, el, name, next)] : []
    }),
  )
  return applyEdits(copy, edits)
}

/** A word with a closing tag, or an element that has none, is HTML; "<name>" alone is not. */
/** Names the copy itself, unlike any other element of the page, so that steps can point at it. */
function ownKey(copy: string, page: string, name: string): string {
  const top = fragmentRoot(copy)
  if (attr(top, 'data-map-key') !== undefined) return copy
  const taken = new Set(allElements(page).flatMap((el) => attr(el, 'data-map-key') ?? []))
  for (const el of descendants(top)) taken.add(attr(el, 'data-map-key') ?? '')
  const base = attr(top, 'id') ?? name
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`
  return applyEdits(copy, [setAttribute(copy, top, 'data-map-key', key)])
}

/** Where a copy goes: inside an element (start, end) or beside it (before, after). */
export interface Place {
  into?: string
  position?: 'start' | 'end' | 'before' | 'after'
}

/** The offset in a page where a copy goes. into: a data-map-id, a data-map-key or a CSS selector. */
function placeIn(page: string, { into, position = 'end' }: Place): number {
  const all = bodyElements(page)
  const beside = position === 'before' || position === 'after'
  let target = all.find((e) => e.tagName === 'main') ?? all[0]
  if (into !== undefined) {
    let found = named(all, into)
    if (!found.length) found = select(all, into)
    if (!found.length) throw new AppError('elementNotOnScreen', {}, 404)
    if (found.length > 1) {
      const ids = found.map((e) => attr(e, 'data-map-id')).join(', ')
      throw new AppError('invalidInput', { detail: `into names ${found.length} elements (${ids}): give one` })
    }
    target = found[0]
  } else if (beside) throw new AppError('invalidInput', { detail: `position ${position} needs into` })
  const { startOffset, endOffset, startTag, endTag } = target?.sourceCodeLocation ?? {}
  // Nothing goes beside the body, or into an element that holds nothing, as an image.
  const at = beside
    ? target.tagName === 'body'
      ? undefined
      : position === 'before'
        ? startOffset
        : endOffset
    : position === 'start'
      ? endTag && startTag?.endOffset
      : endTag?.startOffset
  if (at === undefined) throw new AppError('noPlaceForComponent')
  return at
}

export interface Copy extends Place {
  props?: Record<string, unknown>
  /** data-map-key of the copy itself, for steps to point at. */
  key?: string
  /** data-map-item of a repeated item. */
  item?: string
}

/**
 * Adds a copy at the end of a page's main element, or of its body, or where place says. Returns
 * the page and the copy's id attribute, which what opens it has to name.
 */
export function insertCopy(page: string, system: string, name: string, { props = {}, key, item, ...place }: Copy) {
  const parsed = readComponent(system, name)
  const params = parsed.declaration?.params ?? {}
  const values = checkValues(name, params, props)
  const at = placeIn(page, place)
  const version = readIndex(system)[name]?.version ?? 1
  const filled = render(parsed, { name, version }, values)
  let copy = addKeys(ownIds(filled, page))
  const given = new Map<string, string>()
  if (key !== undefined) given.set('data-map-key', key)
  if (item !== undefined) given.set('data-map-item', item)
  copy = applyEdits(copy, attributeEdits(copy, fragmentRoot(copy), given))
  copy = ownKey(copy, page, name)
  return { page: applyEdits(page, [{ start: at, end: at, text: `${copy}\n` }]), id: attr(fragmentRoot(copy), 'id') }
}

/**
 * A demo page with its component given these values, to try them out. Nothing is written, and what
 * cannot be applied leaves the page as it is.
 */
export function tryOut(page: string, name: string, given: Record<string, unknown>): string {
  const { declaration } = parsePage(page, name)
  const root = rootAmong(shown(page), name)
  if (!declaration || !root) return page
  try {
    const template = outer(page, root)
    const next = bind(template, declaration.params, sortProps(declaration.params, given).values)
    const { startOffset, endOffset } = root.sourceCodeLocation!
    return applyEdits(page, [{ start: startOffset, end: endOffset, text: next }])
  } catch {
    return page
  }
}

/** Changes what one copy was given; null goes back to the default. Its slots keep what is in them. */
export function setProps(page: string, system: string, elementId: string, props: Record<string, unknown>) {
  const el = copiesIn(page).find((e) => attr(e, 'data-map-id') === elementId)
  if (!el) throw new AppError('elementNotOnScreen', {}, 404)
  const name = attr(el, 'data-map-component')!
  const parsed = readComponent(system, name)
  if (!parsed.declaration) throw new AppError('invalidInput', { detail: `${name} declares no parameters` })
  const { params } = parsed.declaration
  if (predates(el, params)) {
    const detail = `this copy of ${name} is older than its parameters: delete it and use insert_component`
    throw new AppError('invalidInput', { detail })
  }
  const reset = Object.keys(props).filter((key) => props[key] === null)
  const given = checkValues(name, params, Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null)))
  const values = { ...sortProps(params, storedProps(el)).values, ...given }
  for (const key of reset) delete values[key]
  const version = readIndex(system)[name]?.version ?? 1
  const next = render(parsed, { name, version }, values, { source: page, el })
  const { startOffset, endOffset } = el.sourceCodeLocation!
  return { name, page: applyEdits(page, [{ start: startOffset, end: endOffset, text: next }]) }
}

/**
 * Whether an element is a copy of a component: marked as one, or written by hand with its name or
 * a class of its outermost element.
 */
function copyTest(name: string, parsed: Parsed, css: string) {
  const root = parsed.template ? fragmentRoot(parsed.template) : null
  const own = new Set(ownedClasses(css))
  const outer = root ? classes(root).filter((c) => own.has(c)) : []
  return (el: Element) => {
    const marked = attr(el, 'data-map-component')
    if (marked) return marked === name
    return attr(el, 'data-component') === name || classes(el).some((c) => outer.includes(c))
  }
}

/** Every component of the system, with its copies in a project. */
export function listComponents(system: string, project: string | null): ComponentInfo[] {
  const index = readIndex(system)
  const pages = project
    ? listFiles(project, 'features').flatMap((f) => {
        const screen = /^features\/([^/]+)\/\1\.html$/.exec(f)?.[1]
        return screen ? [{ screen, elements: bodyElements(fs.readFileSync(path.join(project, f), 'utf8')) }] : []
      })
    : []
  return componentNames(system).map((name) => {
    const parsed = parsePage(readPart(system, name, 'html'), name)
    const css = readPart(system, name, 'css')
    const isCopy = copyTest(name, parsed, css)
    return {
      name,
      version: index[name]?.version ?? 1,
      description: parsed.description,
      classes: ownedClasses(css),
      params: listed(parsed),
      events: parsed.declaration?.events ?? {},
      states: statesOf(css, parsed),
      copies: pages.flatMap(({ screen, elements }) =>
        elements.filter(isCopy).map((el) => ({
          screen,
          id: attr(el, 'data-map-id') ?? '',
          text: textOf(el).slice(0, 60),
          ...(attr(el, 'data-map-props') !== undefined && { props: storedProps(el) as PropValues }),
        })),
      ),
    }
  })
}
