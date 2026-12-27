import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

// The configuration is read on import, so it has to be set first.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'map-accounts-'))
process.env.DATA_DIR = data
const PORT = 4398
process.env.PORT = String(PORT)
const { createApp } = await import('../server/app.ts')
const { prepareSystem } = await import('../server/services/workspace.ts')
const { createProject } = await import('../server/services/project.ts')
const { applySystem } = await import('../server/services/system.ts')
const { config } = await import('../server/config.ts')

// A project from before there were accounts.
prepareSystem()
createProject(path.join(data, 'old'))
applySystem(config.systemDir, path.join(data, 'old'))
const server = createApp().listen(PORT, '127.0.0.1')

after(() => {
  server.closeAllConnections()
  server.close()
  fs.rmSync(data, { recursive: true, force: true })
})

interface Reply {
  status: number
  body: string
  cookie: string
}

function send(url: string, { body, headers = {} }: { body?: object; headers?: Record<string, string> } = {}) {
  return new Promise<Reply>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: url,
        method: body ? 'POST' : 'GET',
        headers: { ...(body && { 'content-type': 'application/json' }), ...headers },
      },
      (res) => {
        let text = ''
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode!, body: text, cookie: res.headers['set-cookie']?.[0].split(';')[0] ?? '' }),
        )
      },
    )
    req.on('error', reject)
    req.end(body && JSON.stringify(body))
  })
}

const json = (reply: Reply) => JSON.parse(reply.body)
const as = (cookie: string) => ({
  get: (url: string) => send(url, { headers: { cookie } }),
  post: (url: string, body: object = {}, headers: Record<string, string> = {}) =>
    send(url, { body, headers: { cookie, ...headers } }),
})

/** One tool call of an agent, with the token it was connected with. */
async function tool(token: string, name: string, args: object = {}) {
  const reply = await send('/mcp', {
    headers: { authorization: `Bearer ${token}` },
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { prompt: 'make it', replyingTo: '', ...args } },
    },
  })
  const { result } = json(reply)
  return { failed: !!result.isError, text: result.content[0].text as string, all: JSON.stringify(result.content) }
}

let admin: ReturnType<typeof as>
let amy: ReturnType<typeof as>
let adminToken = ''
let amyToken = ''

test('closes everything until someone is logged in', async () => {
  for (const url of ['/api/state', '/api/export?project=old', '/preview/features/home/home.html']) {
    assert.ok([401, 404].includes((await send(url)).status), url)
  }
  assert.equal((await send('/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401)
  assert.equal(json(await send('/api/auth/me')).setup, true)
})

test('gives the first account the projects that were there, and lets it make others', async () => {
  const first = await send('/api/auth/setup', { body: { name: 'boss', password: 'password-1' } })
  assert.equal(first.status, 200)
  admin = as(first.cookie)
  adminToken = json(await admin.get('/api/auth/me')).token
  assert.deepEqual(json(await admin.get('/api/state')).projects, ['old'])
  // Once only.
  assert.equal((await send('/api/auth/setup', { body: { name: 'eve', password: 'password-2' } })).status, 403)

  assert.equal((await admin.post('/api/auth/users', { name: 'amy', password: 'password-3' })).status, 200)
  const login = await send('/api/auth/login', { body: { name: 'amy', password: 'password-3' } })
  amy = as(login.cookie)
  amyToken = json(await amy.get('/api/auth/me')).token
  assert.equal((await send('/api/auth/login', { body: { name: 'amy', password: 'wrong-pass' } })).status, 401)
  assert.equal((await amy.get('/api/auth/users')).status, 403)
})

test('manages accounts for a person logged in, never for a token', async () => {
  const headers = { authorization: `Bearer ${adminToken}` }
  assert.equal((await send('/api/auth/users', { headers })).status, 403)
  for (const [url, body] of [
    ['/api/auth/users', { name: 'eve', password: 'password-9' }],
    ['/api/auth/users/boss', { password: 'password-9' }],
    ['/api/auth/token', {}],
    ['/api/auth/password', { old: 'password-1', password: 'password-9' }],
  ] as const) {
    assert.equal((await send(url, { body, headers })).status, 403, url)
  }
})

test('shows each account its own projects only', async () => {
  assert.deepEqual(json(await amy.get('/api/state')).projects, [])
  assert.equal((await tool(amyToken, 'list_projects')).text, '[]')
  assert.equal((await tool(amyToken, 'list_files', { project: 'old' })).failed, true)
  // The same name is free for another account.
  assert.equal((await tool(amyToken, 'create_project', { path: 'old' })).failed, false)
  assert.equal((await tool(amyToken, 'create_project', { path: 'secret' })).failed, false)
  assert.deepEqual(json(await admin.get('/api/state')).projects, ['old'])
  assert.equal((await admin.get('/api/export?project=secret')).status, 409)
})

test('tells the design system messages only to who sent them, and locks changing it', async () => {
  const refused = await tool(amyToken, 'add_token', { name: '--color-amy', value: '#000000' })
  assert.equal(refused.failed, true)
  assert.match(refused.text, /may not change the design system/)
  assert.equal((await tool(adminToken, 'add_token', { name: '--color-boss', value: '#111111' })).failed, false)
  assert.equal(json(await amy.get('/api/state')).systemPrompts.length, 1) // her own refused call
  assert.doesNotMatch(JSON.stringify(json(await amy.get('/api/state')).systemPrompts), /color-boss/)

  assert.equal((await admin.post('/api/auth/users/amy', { system: true })).status, 200)
  assert.equal((await tool(amyToken, 'add_token', { name: '--color-amy', value: '#000000' })).failed, false)
})

test('serves a preview with the account key, and a shared demo without one', async () => {
  const project = { 'x-map-project': 'secret' }
  const state = json(await send('/api/state', { headers: { cookie: await cookieOf('amy'), ...project } }))
  const screen = '~p/secret/features/home/home.html'
  assert.equal((await send(`/preview/~k/${state.previewKey}/${screen}`)).status, 200)
  assert.equal((await send(`/preview/~k/amy.nothing/${screen}`)).status, 404)

  const token = json(await amy.post('/api/create_share', {}, project)).result as string
  const { page } = json(await send(`/api/shares/${token}`))
  assert.equal((await send(`/preview/~s/${token}/${page}`)).status, 200)
  for (const hidden of ['spec/index.html', 'map.json', 'README.md', '.map/prompts.json', 'features/%2e%2e/map.json']) {
    assert.equal((await send(`/preview/~s/${token}/${hidden}`)).status, 404, hidden)
  }

  await amy.post('/api/remove_share', {}, project)
  assert.equal((await send(`/api/shares/${token}`)).status, 404)
  assert.equal((await send(`/preview/~s/${token}/${page}`)).status, 404)
})

test('lets an agent save its export with the ticket it is told', async () => {
  const told = (await tool(amyToken, 'report_done', { project: 'secret', summary: 'done' })).text
  const url = /"http:\/\/[^/]+(\/api\/export[^"]*)"/.exec(told)![1]
  assert.equal((await send(url)).status, 200)
  assert.equal((await send(url.replace('project=secret', 'project=old'))).status, 401)
})

/** The events an open app of this login is sent. */
function events(cookie: string) {
  const stream = { heard: '', ended: false, close: () => {}, opened: Promise.resolve() }
  stream.opened = new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/events', headers: { cookie } }, (res) => {
      res.on('data', (chunk) => {
        if (String(chunk).includes('data:')) stream.heard += chunk
        resolve()
      })
      res.on('end', () => (stream.ended = true))
    })
    stream.close = () => req.destroy()
  })
  return stream
}

const delivered = () => new Promise((resolve) => setTimeout(resolve, 100))

test('tells an open app of its own changes and of the design system only', async () => {
  const stream = events(await cookieOf('amy'))
  await stream.opened
  await tool(adminToken, 'create_project', { path: 'bosses' })
  await delivered()
  assert.equal(stream.heard, '')
  await tool(amyToken, 'create_project', { path: 'amys' })
  await delivered()
  assert.match(stream.heard, /change/)
  stream.heard = ''
  await tool(adminToken, 'add_token', { name: '--color-shared', value: '#222222' })
  await delivered()
  assert.match(stream.heard, /change/)
  stream.close()
})

test('tells a logged out stream nothing of what others do', async () => {
  const cookie = await cookieOf('amy')
  const stream = events(cookie)
  await stream.opened
  await as(cookie).post('/api/auth/logout')
  await tool(adminToken, 'create_project', { path: 'after' })
  await delivered()
  assert.equal(stream.ended, true)
  assert.equal(stream.heard, '')
})

test('a new password replaces the token and ends export tickets and streams', async () => {
  const cookie = await cookieOf('amy')
  const told = (await tool(amyToken, 'report_done', { project: 'secret', summary: 'done' })).text
  const url = /"http:\/\/[^/]+(\/api\/export[^"]*)"/.exec(told)![1]
  const stream = events(cookie)
  await stream.opened

  const changed = await as(cookie).post('/api/auth/password', { old: 'password-3', password: 'password-4' })
  assert.equal(changed.status, 200)
  const old = amyToken
  amyToken = json(changed).token
  assert.notEqual(amyToken, old)
  assert.equal((await send('/mcp', { headers: { authorization: `Bearer ${old}` }, body: {} })).status, 401)
  assert.equal((await send(url)).status, 401)

  await delivered()
  // Told at once to read again, and closed.
  assert.equal(stream.ended, true)
  assert.equal((await tool(amyToken, 'list_projects')).failed, false)
  amy = as((await send('/api/auth/login', { body: { name: 'amy', password: 'password-4' } })).cookie)
})

test('a new token ends preview addresses; a token opens no share', async () => {
  const cookie = (await send('/api/auth/login', { body: { name: 'amy', password: 'password-4' } })).cookie
  const project = { cookie, 'x-map-project': 'secret' }
  const address = async () =>
    `/preview/~k/${json(await send('/api/state', { headers: project })).previewKey}/~p/secret/features/home/home.html`
  const old = await address()
  assert.equal((await send(old)).status, 200)

  const bearer = { authorization: `Bearer ${amyToken}`, 'x-map-project': 'secret' }
  for (const action of ['create_share', 'remove_share']) {
    assert.equal((await send(`/api/${action}`, { body: {}, headers: bearer })).status, 403, action)
  }

  amyToken = json(await as(cookie).post('/api/auth/token')).token
  assert.equal((await send(old)).status, 404)
  assert.equal((await send(await address())).status, 200)
})

test('takes an export ticket for one plainly named project only', async () => {
  await tool(amyToken, 'create_project', { path: 'a,b' })
  const told = (await tool(amyToken, 'report_done', { project: 'a,b', summary: 'done' })).text
  const url = /"http:\/\/[^/]+(\/api\/export[^"]*)"/.exec(told)![1]
  assert.equal((await send(url)).status, 200)
  assert.equal((await send(url.replace('project=a%2Cb', 'project=a&project=b'))).status, 401)
})

test('ends the sessions and tokens of a closed account', async () => {
  await admin.post('/api/auth/users/amy', { disabled: true })
  assert.equal((await amy.get('/api/state')).status, 401)
  assert.equal((await send('/api/auth/login', { body: { name: 'amy', password: 'password-4' } })).status, 401)
  assert.equal((await send('/mcp', { headers: { authorization: `Bearer ${amyToken}` }, body: {} })).status, 401)
})

async function cookieOf(name: string) {
  return (await send('/api/auth/login', { body: { name, password: 'password-3' } })).cookie
}

test('lets the administrator look at and export the projects of others, but change nothing', async () => {
  const login = (name: string, password: string) => send('/api/auth/login', { body: { name, password } })
  const session = await login('boss', 'password-1')
  const boss = as(session.cookie)
  assert.equal((await boss.post('/api/auth/users', { name: 'dora', password: 'password-9' })).status, 200)
  const amy = as((await login('dora', 'password-9')).cookie)
  assert.equal((await amy.post('/api/create_project', { path: 'hers' })).status, 200)
  const at = { 'x-map-project': encodeURIComponent('dora/hers') }
  const read = (url: string, headers: Record<string, string> = {}) =>
    send(url, { headers: { cookie: session.cookie, ...at, ...headers } })

  const state = json(await read('/api/state'))
  assert.equal(state.name, 'dora/hers')
  assert.equal(state.readOnly, true)
  assert.ok(state.others.includes('dora/hers'))
  assert.equal((await read('/api/export?project=dora/hers')).status, 200)
  assert.equal((await boss.post('/api/get_activity', {}, at)).status, 200)
  const page = `/preview/~k/${state.previewKey}/~p/hers/index.html`
  assert.equal((await send(page)).status, 200)

  for (const [action, args] of [
    ['delete_project', { path: 'hers' }],
    ['add_comment', { screen: 'home', comment: 'no' }],
    ['get_prompt', {}],
    ['create_share', {}],
  ] as const) {
    assert.equal((await boss.post(`/api/${action}`, args, at)).status, 403, action)
  }
  assert.ok(json(await amy.get('/api/state')).projects.includes('hers'))

  // Nobody else, and no agent, the administrator's included.
  const token = json(await boss.get('/api/auth/me')).token
  const agent = await send('/api/export?project=dora/hers', { headers: { authorization: `Bearer ${token}` } })
  assert.equal(agent.status, 403)
  assert.equal((await amy.get('/api/export?project=boss/old')).status, 403)
  assert.equal((await read('/api/export?project=dora/nothing')).status, 404)
  assert.equal((await read('/api/export?project=../hers')).status, 404)
  assert.deepEqual(json(await amy.get('/api/state')).others, [])
})
