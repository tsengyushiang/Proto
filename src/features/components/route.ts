export interface Shown {
  name: string
}

/**
 * Every component has its own address: `#components/<name>` for one the project made,
 * with `system/` in front for one of the design system.
 */
export function componentHref({ name }: Shown, own: boolean) {
  return `#${own ? '' : 'system/'}components/${encodeURIComponent(name)}`
}

export function parseComponentHref(hash: string): Shown {
  const [name = ''] = hash
    .replace(/^#(system\/)?components\/?/, '')
    .split('/')
    .map(decodeURIComponent)
  return { name }
}

/** Listed above the components of the design system, and above a project's copies of them. */
export const SHEETS = ['~tokens', '~terminology'] as const

export type Sheet = (typeof SHEETS)[number]

export const isSheet = (name: string): name is Sheet => (SHEETS as readonly string[]).includes(name)

export const sheetLabel = (name: Sheet) => (name === '~tokens' ? 'tabs.tokens' : 'tabs.terminology')

/** Asked for in a project that has made no component of its own. */
export const NONE_OWN = '~own'
