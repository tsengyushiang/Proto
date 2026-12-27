import { AppError } from '../lib/errors.ts'
import {
  allElements,
  applyEdits,
  attr,
  childElements,
  classes,
  fragmentRoot,
  type Edit,
  type Element,
} from '../lib/html.ts'
import type { ListedParam, Param, Params, PropValues } from '../../shared/types.ts'

/**
 * What a component takes. The demo page declares it as JSON in <script data-params>, and the
 * template says what each parameter changes:
 *   data-param-text="name"              its text
 *   data-param-slot="name"              a slot, which pages fill with other components
 *   data-param-attr="href:name …"       attributes
 *   data-param-class="name name:x name:x-*"  classes: the value, x while true, x-<value>
 *   data-param-show="name" or "name=value"   whether it is shown
 *
 * A component it is made with stands in it as a copy, which keeps bindings of its own. What this
 * component says of it: data-use-props, the values; data-use-pass="theirs:mine …", parameters
 * handed on; data-use-show, as data-param-show.
 */
export interface Declaration {
  params: Params
  /** What it tells of, by name. Only told: nothing is passed. */
  events: Record<string, string>
}

const TYPES = ['text', 'boolean', 'option', 'slot']

export function declarationScript(declaration: Declaration): string {
  const json = JSON.stringify(declaration).replaceAll('<', '\\u003c')
  return `<script type="application/json" data-params>${json}</script>`
}

export const scriptOf = (page: string) =>
  allElements(page).find((el) => el.tagName === 'script' && attr(el, 'data-params') !== undefined)

/** Nothing for a component that declares nothing: its copies are left as they are. */
export function readDeclaration(page: string): Declaration | undefined {
  const script = scriptOf(page)
  if (!script) return undefined
  try {
    const text = script.childNodes.map((n) => ('value' in n ? n.value : '')).join('')
    const { params = {}, events = {} } = JSON.parse(text) as Partial<Declaration>
    return { params, events }
  } catch {
    return undefined
  }
}

interface Binding {
  kind: 'text' | 'slot' | 'attr' | 'class' | 'show'
  name: string
  /** The attribute, the class, or the value it is shown for. */
  detail?: string
}

const words = (value: string | undefined) => (value ?? '').split(/\s+/).filter(Boolean)

/** The elements a component is itself made of: those of the components in it are theirs. */
export const ownElements = (el: Element): Element[] => [
  el,
  ...childElements(el).flatMap((child) => (attr(child, 'data-map-component') === undefined ? ownElements(child) : [])),
]

/** The components that stand directly in an element. */
export const nestedIn = (el: Element): Element[] =>
  childElements(el).flatMap((child) => (attr(child, 'data-map-component') === undefined ? nestedIn(child) : [child]))

/** What is handed on to a component inside: its parameter, and the one of this component. */
export const passes = (el: Element) =>
  words(attr(el, 'data-use-pass')).map((pair) => {
    const [theirs, mine = theirs] = pair.split(':')
    return { theirs, mine }
  })

/** Whether a "name" or "name=value" holds. */
export const holds = (condition: string, valueOf: (name: string) => unknown) => {
  const [name, detail] = condition.split('=')
  return detail === undefined ? !!valueOf(name) : String(valueOf(name)) === detail
}

export function bindings(el: Element): Binding[] {
  const found: Binding[] = []
  for (const kind of ['text', 'slot'] as const) {
    const name = attr(el, `data-param-${kind}`)
    if (name) found.push({ kind, name })
  }
  for (const pair of words(attr(el, 'data-param-attr'))) {
    const [detail, name = ''] = pair.split(/:(?=[^:]*$)/)
    found.push({ kind: 'attr', name, detail })
  }
  for (const pair of words(attr(el, 'data-param-class'))) {
    const [name, detail] = pair.split(':')
    found.push({ kind: 'class', name, detail })
  }
  for (const pair of words(attr(el, 'data-param-show'))) {
    const [name, detail] = pair.split('=')
    found.push({ kind: 'show', name, detail })
  }
  return found
}

const wrong = (detail: string) => new AppError('invalidInput', { detail })

/** Attributes a parameter may not change: Proto keeps them, and they would let in code or styles. */
const KEPT = /^(class|style|on.*|data-map-.*|data-param-.*)$/

const allNested = (el: Element): Element[] => nestedIn(el).flatMap((inner) => [inner, ...allNested(inner)])

/** Refuses a declaration the template does not carry out. */
export function checkDeclaration({ params }: Declaration, template: string) {
  for (const [name, param] of Object.entries(params)) {
    if (!/^[a-zA-Z][\w-]*$/.test(name)) throw wrong(`the parameter name ${name}`)
    if (!TYPES.includes(param.type)) throw wrong(`${name}: type is one of ${TYPES.join(', ')}`)
    if (param.type === 'option' && !param.options?.length) throw wrong(`${name}: an option needs options`)
    if (param.default !== undefined) checkValue(name, param, param.default)
  }
  const bound = new Set<string>()
  const top = fragmentRoot(template)
  for (const el of allNested(top)) {
    const used = [...passes(el).map((p) => p.mine), ...words(attr(el, 'data-use-show')).map((c) => c.split('=')[0])]
    for (const name of used) {
      if (!Object.hasOwn(params, name)) throw wrong(`a component inside names ${name}, which params does not declare`)
      bound.add(name)
    }
  }
  for (const el of ownElements(top)) {
    for (const { kind, name, detail } of bindings(el)) {
      const param = Object.hasOwn(params, name) ? params[name] : undefined
      if (!param) throw wrong(`data-param-${kind} names ${name}, which params does not declare`)
      if ((kind === 'slot') !== (param.type === 'slot')) {
        throw wrong(`${name}: a slot is bound with data-param-slot, and only a slot is`)
      }
      if (kind === 'attr' && (!detail || KEPT.test(detail))) throw wrong(`${name}: the attribute ${detail}`)
      if (kind === 'class' && param.type === 'boolean' && !detail) throw wrong(`${name}: give the class, ${name}:x`)
      bound.add(name)
    }
  }
  const idle = Object.keys(params).filter((name) => !bound.has(name))
  if (idle.length) throw wrong(`nothing in the element is bound to ${idle.join(', ')} (data-param-…)`)
}

function checkValue(name: string, { type, options }: Param, value: unknown): string | boolean {
  if (type === 'slot')
    throw wrong(`${name} is a slot, not a value: put components in it with insert_component and into`)
  if (type === 'boolean') {
    if (value === true || value === 'true') return true
    if (value === false || value === 'false') return false
    throw wrong(`${name} is true or false`)
  }
  if (typeof value !== 'string') throw wrong(`${name} is text`)
  if (type === 'option' && !options!.includes(value)) throw wrong(`${name} is one of ${options!.join(', ')}`)
  return value
}

/** The values as the component declares them; anything else is refused. */
export function checkValues(component: string, params: Params, values: Record<string, unknown>): PropValues {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => {
      if (!Object.hasOwn(params, name)) {
        const has = Object.keys(params).join(', ') || 'none'
        throw wrong(`${component} has no parameter ${name}; it has: ${has}`)
      }
      return [name, checkValue(name, params[name], value)]
    }),
  )
}

/** What a copy was given. */
export function storedProps(copy: Element): Record<string, unknown> {
  try {
    const found = JSON.parse(attr(copy, 'data-map-props') ?? '{}') as unknown
    return found && typeof found === 'object' ? (found as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Of what a copy was given, what the component still takes, and the names it no longer does. */
export function sortProps(params: Params, stored: Record<string, unknown>) {
  const values: PropValues = {}
  const stale: string[] = []
  for (const [name, value] of Object.entries(stored)) {
    try {
      Object.assign(values, checkValues('', params, { [name]: value }))
    } catch {
      stale.push(name)
    }
  }
  return { values, stale }
}

/** The changes to the start tag of one element; null takes an attribute away. */
export function attributeEdits(source: string, el: Element, changes: Map<string, string | null>): Edit[] {
  const { attrs, startTag } = el.sourceCodeLocation!
  const edits: Edit[] = []
  let added = ''
  for (const [name, value] of changes) {
    const existing = attrs?.[name]
    const text = value === null ? '' : `${name}="${value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`
    if (!existing) {
      if (value !== null) added += ` ${text}`
      continue
    }
    // The space before a removed attribute goes with it.
    const space = value === null && /\s/.test(source[existing.startOffset - 1]) ? 1 : 0
    edits.push({ start: existing.startOffset - space, end: existing.endOffset, text })
  }
  if (added) {
    const at = startTag!.endOffset - (source[startTag!.endOffset - 2] === '/' ? 2 : 1)
    edits.push({ start: at, end: at, text: added })
  }
  return edits
}

/** What a parameter is when this much is given. */
export function valueOf(params: Params, given: PropValues, name: string) {
  const param = Object.hasOwn(params, name) ? params[name] : undefined
  if (!param) return undefined
  const value = given[name] ?? param.default
  if (value !== undefined) return value
  return param.type === 'boolean' ? false : param.type === 'option' ? param.options![0] : undefined
}

/** The template as it looks with these values. Slots are filled by the page. */
export function bind(template: string, params: Params, given: PropValues): string {
  const edits: Edit[] = []
  for (const el of ownElements(fragmentRoot(template))) {
    if (!el.sourceCodeLocation) continue
    const changes = new Map<string, string | null>()
    let list: string[] | undefined
    for (const { kind, name, detail } of bindings(el)) {
      if (!Object.hasOwn(params, name) || kind === 'slot') continue
      const value = valueOf(params, given, name)
      const { type, options = [] } = params[name]
      if (kind === 'text') {
        const { startTag, endTag } = el.sourceCodeLocation
        if (value === undefined || !startTag || !endTag) continue
        const text = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        edits.push({ start: startTag.endOffset, end: endTag.startOffset, text })
      } else if (kind === 'attr') {
        if (value === undefined) continue
        if (type !== 'boolean') changes.set(detail!, value === '' ? null : String(value))
        // ARIA attributes say false; others are only there or not.
        else if (detail!.startsWith('aria-')) changes.set(detail!, String(value))
        else changes.set(detail!, value ? '' : null)
      } else if (kind === 'class') {
        list ??= classes(el)
        const of = (v: string) => (detail ? detail.replace('*', v) : v)
        const every = type === 'boolean' ? [detail!] : options.map(of)
        list = list.filter((c) => !every.includes(c))
        const next = type === 'boolean' ? value && detail : value && of(String(value))
        if (next) list.push(String(next))
      } else {
        const shown = detail === undefined ? !!value : String(value) === detail
        changes.set('hidden', shown ? null : '')
      }
    }
    if (list) changes.set('class', list.join(' '))
    edits.push(...attributeEdits(template, el, changes))
  }
  return applyEdits(template, edits)
}

/** Adds to each text the attribute it goes into, which says what to fill in. */
export function listed({ template, declaration }: { template: string; declaration?: Declaration }) {
  const params: Record<string, ListedParam> = { ...declaration?.params }
  if (!declaration || !template) return params
  for (const el of ownElements(fragmentRoot(template))) {
    for (const { kind, name, detail } of bindings(el)) {
      if (kind === 'attr' && params[name]?.type === 'text') params[name] = { ...params[name], attribute: detail }
    }
  }
  return params
}
