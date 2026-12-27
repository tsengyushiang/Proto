import fs from 'node:fs'
import { tryOut } from '../services/components.ts'
import path from 'node:path'
import { Router } from 'express'
import { config } from '../config.ts'
import { AppError } from '../lib/errors.ts'
import { shareAt, userOfPreviewKey, viewOfKey } from '../services/accounts.ts'
import { asUser, type User } from '../services/user.ts'
import { resolveInside } from '../lib/files.ts'
import { demoAsOnScreens } from '../preview/demo.ts'
import { holdStates, previewHtml } from '../preview/render.ts'
import { terminologyPage, tokensPage } from '../preview/systemPages.ts'
import { isScreenPath } from '../services/spec.ts'
import { parseTerms, readTerminology } from '../services/terminology.ts'
import { readTokens } from '../services/tokens.ts'
import { firstProject, folderOf, listProjects } from '../services/workspace.ts'

const NOT_MADE =
  '<!doctype html><html><head><meta charset="utf-8"></head><body><p>尚未製作 · Not made yet</p></body></html>'

// The project's scripts run, but without an origin and without a way to send anything. Nothing is
// loaded from outside the platform: a page holds what it needs, or this server does.
const POLICY = [
  'sandbox allow-scripts allow-forms allow-modals',
  "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "base-uri 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
].join('; ')

/**
 * Serves the files of the open project: /preview/features/home/home.html.
 * The design system is under /preview/~system/, which needs no project.
 */
export const previewRouter = Router()

previewRouter.get('/{*file}', (req, res) => {
  const { user, asked } = allowed(decodeURIComponent(req.path.slice(1)))
  const { headers, type, body } = asUser(user, () => servePreview(asked, req.query.lang, req.query.props))
  res.set(headers).type(type).send(body)
})

/** What a shared address gives: the screens and what they load. No specification, map or records. */
const DEMO =
  /^(?:features\/([^/]+)\/\1\.html|(?:features|components|project-components|styles|assets)\/.+\.(?:css|js|json|png|jpe?g|gif|webp|svg|ico|avif|woff2?|ttf|otf))$/i

/**
 * Who a preview address is read for. A sandboxed page sends no cookie, so the address says it:
 * ~k/<key>/... is an account's own, ~s/<token>/... one shared project.
 */
function allowed(path: string): { user: User; asked: string } {
  const [, kind, key, rest] = /^~([ks])\/([^/]+)\/(.*)$/.exec(path) ?? []
  const parts = rest?.split(/[/\\]/) ?? []
  if (kind === 'k') {
    const user = userOfPreviewKey(key)
    if (user) return { user, asked: rest }
    const view = viewOfKey(key)
    if (view) {
      // Whatever project the address names, the key's is read.
      const file = rest.replace(/^~p\/[^/]+\//, '')
      const owner = { name: view.owner, admin: false, system: false }
      // Not left to fall back to another project of the owner.
      if (asUser(owner, listProjects).includes(view.project)) {
        const asked = file.startsWith('~system/') ? file : `~p/${view.project}/${file}`
        return { user: owner, asked }
      }
    }
  }
  if (kind === 's' && DEMO.test(rest) && !parts.some((p) => p.startsWith('.'))) {
    const share = shareAt(key)
    // Not left to fall back to another project of the owner.
    if (share && asUser(share.owner, listProjects).includes(share.project)) {
      return { user: share.owner, asked: `~p/${share.project}/${rest}` }
    }
  }
  throw new AppError('notFound', {}, 404)
}

/** One file of the preview, by what follows /preview/ in its address. */
export function servePreview(asked: string, lang?: unknown, props?: unknown) {
  // Looking up a name is sending something too.
  const headers: Record<string, string> = { 'x-dns-prefetch-control': 'off' }
  // /preview/~p/<project>/... is a page of that project; without it, of the first there is.
  const own = /^~p\/([^/]+)\/(.*)$/.exec(asked)
  const relative = own ? own[2] : asked
  const match = /^~system\/(.*)$/.exec(relative)
  const dir = match ? config.systemDir : folderOf(own ? own[1] : firstProject())
  // The tokens and terminology of the design system, or a project's copy of them.
  const sheet = match ? match[1] : relative
  if (/^~(tokens|terminology)\.html$/.test(sheet)) {
    const html =
      sheet === '~tokens.html'
        ? tokensPage(readTokens(dir), lang)
        : terminologyPage(parseTerms(readTerminology(dir)), lang)
    headers['content-security-policy'] = POLICY
    return { headers, type: 'html', body: previewHtml(html) }
  }
  const file = resolveInside(dir, match ? match[1] : relative)
  // A link of the specification may lead to a screen still to be made.
  const planned = !match && isScreenPath(relative) && !fs.existsSync(file)
  const content = planned ? Buffer.from(NOT_MADE) : fs.readFileSync(file)
  headers['content-security-policy'] = POLICY
  // The sandboxed preview has no origin, and fonts need this to load.
  if (/\.(woff2?|ttf|otf)$/i.test(file)) headers['access-control-allow-origin'] = '*'
  const type = path.extname(file) || 'application/octet-stream'
  const demo = match ? null : /^((?:project-)?components\/([a-z0-9-]+))\/\2\.html$/.exec(relative)
  let body: string | Buffer = content
  if (file.endsWith('.html')) {
    // The design system's demos take values too.
    const component = /^(?:~system\/)?(?:project-)?components\/([a-z0-9-]+)\/\1\.html$/.exec(relative)?.[1]
    const source = component ? tried(dir, content.toString('utf8'), component, props) : content.toString('utf8')
    body = previewHtml(demo ? demoAsOnScreens(source, dir, demo[1], demo[2]) : source)
  } else if (file.endsWith('.css')) body = holdStates(content.toString('utf8'))
  return { headers, type, body }
}

/** The values asked for in the address, on the demo page. The preview is sandboxed. */
function tried(root: string, page: string, name: string, props: unknown) {
  if (typeof props !== 'string') return page
  try {
    const given = JSON.parse(props) as unknown
    return given && typeof given === 'object' ? tryOut(root, page, name, given as Record<string, unknown>) : page
  } catch {
    return page
  }
}
