#!/usr/bin/env node
// The refinement canvas: a local web page the agent draws on and the team answers on.
//
//   node canvas.mjs start --session <name> [--title <t>] [--language en|nl] [--no-open]
//   node canvas.mjs apply [<file>|-]          change the canvas: a JSON list of operations
//   node canvas.mjs wait [--timeout <sec>]    block until the team answers or writes something
//   node canvas.mjs state                     everything on the canvas, with all answers
//   node canvas.mjs stop
//
// The server listens on 127.0.0.1 only. Everything but the static page needs the session's token.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(import.meta.url)
const ASSETS = resolve(dirname(SCRIPT), '..', 'assets')
const IDLE_LIMIT_MS = 12 * 60 * 60 * 1000
const MAX_BODY = 8 * 1024 * 1024
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i

// ---------------------------------------------------------------- canvas model

const text = (value) => typeof value === 'string' && value.trim() !== ''

const ELEMENTS = {
  note: (e) => (text(e.markdown) ? null : 'needs "markdown"'),
  tickets: (e) => {
    if (!Array.isArray(e.items) || !e.items.length) return 'needs "items": a list of tickets'
    const bad = (items) => items.some((t) => !text(t?.key) || !text(t?.title) || (t.children && (!Array.isArray(t.children) || bad(t.children))))
    return bad(e.items) ? 'every ticket needs "key" and "title"; "children" is a list' : null
  },
  diagram: (e) => (text(e.mermaid) || text(e.svg) ? null : 'needs "mermaid" or "svg"'),
  prototype: (e) => (text(e.html) ? null : 'needs "html" or "file"'),
  question: (e) => {
    if (!text(e.question)) return 'needs "question"'
    if (!Array.isArray(e.options)) return 'needs "options" (an empty list makes it an open question)'
    if (e.options.some((o) => !text(o?.label))) return 'every option needs a "label"'
    if (new Set(e.options.map((o) => o.label)).size !== e.options.length) return 'option labels must differ'
    return null
  },
  approval: (e) => (text(e.title) ? null : 'needs "title"'),
}

const answerable = (element) => element?.type === 'question' || element?.type === 'approval'

export function emptyState({ session, title, language }) {
  return { session, title, language, revision: 0, frames: [], elements: [], view: { seq: 0, ids: 'all' }, status: '' }
}

function checkAnswer(element, { selected = [], text: words = '', approved }) {
  if (typeof words !== 'string') throw new Error('"text" must be a string')
  if (element.type === 'approval') {
    if (typeof approved !== 'boolean') throw new Error(`"${element.id}" needs "approved": true or false`)
    return { approved, text: words.trim() }
  }
  if (!Array.isArray(selected)) throw new Error('"selected" must be a list of option labels')
  const unknown = selected.find((label) => !element.options.some((o) => o.label === label))
  if (unknown !== undefined) throw new Error(`"${element.id}" has no option "${unknown}"`)
  if (selected.length > 1 && !element.multi) throw new Error(`"${element.id}" takes one option`)
  if (!selected.length && !words.trim()) throw new Error('An answer needs an option or a text')
  return { selected, text: words.trim() }
}

// Applies all operations or none: the caller keeps its old state when this throws.
export function applyOperations(state, operations) {
  if (!Array.isArray(operations)) throw new Error('Send a JSON list of operations')
  const next = structuredClone(state)
  operations.forEach((op, index) => {
    const refuse = (why) => {
      throw new Error(`Operation ${index + 1} (${op?.op ?? 'no "op"'}): ${why}`)
    }
    const find = (id) => next.elements.find((element) => element.id === id)
    switch (op?.op) {
      case 'frame': {
        if (!ID.test(op.id ?? '')) refuse('needs an "id" of letters, digits, dots and dashes')
        if (!text(op.title)) refuse('needs a "title"')
        const frame = next.frames.find((f) => f.id === op.id)
        if (find(op.id)) refuse(`"${op.id}" is already an element`)
        if (frame) frame.title = op.title
        else next.frames.push({ id: op.id, title: op.title })
        break
      }
      case 'put': {
        const { op: _, ...element } = op
        if (!ID.test(element.id ?? '')) refuse('needs an "id" of letters, digits, dots and dashes')
        if (!Object.hasOwn(ELEMENTS, element.type ?? '')) refuse(`"type" must be one of ${Object.keys(ELEMENTS).join(', ')}`)
        if (!next.frames.some((f) => f.id === element.frame)) refuse(`there is no frame "${element.frame}"; add it first`)
        if (next.frames.some((f) => f.id === element.id)) refuse(`"${element.id}" is already a frame`)
        const wrong = ELEMENTS[element.type](element)
        if (wrong) refuse(wrong)
        const at = next.elements.findIndex((e) => e.id === element.id)
        // Replacing a question asks it again, so an earlier answer goes.
        delete element.answer
        element.rev = at < 0 ? 1 : next.elements[at].rev + 1
        if (at < 0) next.elements.push(element)
        else next.elements[at] = element
        break
      }
      case 'remove': {
        if (!find(op.id) && !next.frames.some((f) => f.id === op.id)) refuse(`there is no "${op.id}"`)
        next.elements = next.elements.filter((e) => e.id !== op.id && e.frame !== op.id)
        next.frames = next.frames.filter((f) => f.id !== op.id)
        break
      }
      case 'focus': {
        const ids = op.ids === 'all' ? 'all' : [op.ids].flat()
        const unknown = ids === 'all' ? [] : ids.filter((id) => !find(id) && !next.frames.some((f) => f.id === id))
        if (unknown.length) refuse(`"ids" must be "all" or a list of ids on the canvas; there is no "${unknown[0]}"`)
        next.view = { seq: next.view.seq + 1, ids }
        break
      }
      case 'status':
        next.status = String(op.text ?? '')
        break
      case 'answer': {
        const element = find(op.id)
        if (!answerable(element)) refuse(`"${op.id}" is not a question or approval`)
        try {
          element.answer = checkAnswer(element, op)
        } catch (error) {
          refuse(error.message)
        }
        break
      }
      default:
        refuse('"op" must be one of frame, put, remove, focus, status, answer')
    }
  })
  next.revision++
  return next
}

// ---------------------------------------------------------------- server

function writeJson(path, value, mode = 0o600) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2), { mode })
  renameSync(`${path}.tmp`, path)
}

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null)

const STATIC = {
  '/': ['canvas.html', 'text/html; charset=utf-8'],
  '/canvas.js': ['canvas.js', 'text/javascript; charset=utf-8'],
  '/canvas.css': ['canvas.css', 'text/css; charset=utf-8'],
}
const PAGE_POLICY = [
  "default-src 'none'",
  "connect-src 'self'",
  "frame-src 'self'",
  'img-src data:',
  'font-src data:',
  "script-src 'self' https://cdn.jsdelivr.net/npm/mermaid@13.0.0/",
  "style-src 'self' 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')
// A prototype is a sealed box: its own origin, inline code only, no network.
const PROTOTYPE_POLICY = [
  'sandbox allow-scripts allow-forms allow-modals',
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "form-action 'none'",
].join('; ')

// Keys pressed inside the prototype never reach the page around it, so the prototype passes Esc on.
const RELEASE = `<script>addEventListener('keydown', (e) => { if (e.key === 'Escape') parent.postMessage('canvas:release', '*') })</script>`

export async function serve(dir) {
  const files = { state: join(dir, 'canvas.json'), events: join(dir, 'events.json'), server: join(dir, 'server.json') }
  let state = readJson(files.state)
  const log = readJson(files.events) ?? { delivered: 0, events: [] }
  const previous = readJson(files.server)
  const token = previous?.token ?? randomBytes(24).toString('hex')
  // Prototypes get a key of their own, so they never see the token.
  const viewKey = randomBytes(12).toString('hex')
  const pages = new Set()
  let waiter = null
  let lastUse = Date.now()

  const publicState = () => ({
    ...state,
    viewKey,
    listening: waiter !== null,
    elements: state.elements.map(({ html, ...element }) => element),
  })
  const broadcast = () => {
    const message = `data: ${JSON.stringify(publicState())}\n\n`
    for (const page of pages) page.write(message)
  }
  const commit = (next) => {
    writeJson(files.state, next)
    state = next
    broadcast()
  }
  const deliver = () => {
    if (!waiter || log.delivered >= log.events.length) return
    const { reply } = waiter
    const events = log.events.slice(log.delivered)
    log.delivered = log.events.length
    writeJson(files.events, log)
    waiter = null
    reply({ events })
    broadcast()
  }
  const record = (event) => {
    log.events.push({ seq: log.events.length + 1, at: new Date().toISOString(), ...event })
    writeJson(files.events, log)
    deliver()
  }

  // What the team does on the page.
  function fromPage(body) {
    if (body.type === 'message') {
      if (!text(body.text)) throw new Error('An empty message')
      record({ type: 'message', text: body.text.trim() })
      return
    }
    const element = state.elements.find((e) => e.id === body.id)
    if (!element) throw new Error(`There is no "${body.id}" on the canvas any more`)
    if (body.type === 'diagram-error') {
      const known = log.events.some((e) => e.type === 'diagram-error' && e.id === body.id && e.rev === body.rev)
      if (!known && element.rev === body.rev) record({ type: 'diagram-error', id: body.id, rev: body.rev, message: String(body.message).slice(0, 500) })
      return
    }
    if (body.type !== 'answer' || !answerable(element)) throw new Error('Unknown event')
    if (body.rev !== element.rev) throw new Error('The question has changed; answer the new version')
    const answer = checkAnswer(element, body)
    const changed = element.answer !== undefined
    commit({
      ...state,
      revision: state.revision + 1,
      elements: state.elements.map((e) => (e === element ? { ...e, answer } : e)),
    })
    record({ type: element.type === 'approval' ? 'approval' : 'answer', id: element.id, ...answer, ...(changed && { changed }) })
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const send = (status, body, headers = {}) => {
      const isText = typeof body === 'string' || Buffer.isBuffer(body)
      response.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        ...headers,
      })
      response.end(isText ? body : JSON.stringify(body))
    }
    // Only the two local names: a foreign name pointing at 127.0.0.1 (DNS rebinding) gets nothing.
    const { port } = server.address()
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(request.headers.host)) return send(403, { error: 'Wrong host' })

    if (request.method === 'GET' && Object.hasOwn(STATIC, url.pathname)) {
      const [file, type] = STATIC[url.pathname]
      return send(200, readFileSync(join(ASSETS, file)), { 'content-type': type, 'content-security-policy': PAGE_POLICY })
    }
    if (request.method === 'GET' && url.pathname.startsWith('/prototype/')) {
      const element = state.elements.find((e) => e.id === url.pathname.slice('/prototype/'.length))
      if (url.searchParams.get('key') !== viewKey || element?.type !== 'prototype') return send(404, { error: 'No such prototype' })
      return send(200, element.html + RELEASE, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PROTOTYPE_POLICY })
    }

    // EventSource can't send headers, so only the stream takes the token from the address.
    const given = url.pathname === '/api/stream' ? url.searchParams.get('token') : request.headers['x-canvas-token']
    if (given !== token) return send(401, { error: 'Wrong token' })
    lastUse = Date.now()

    try {
      switch (`${request.method} ${url.pathname}`) {
        case 'GET /api/stream':
          response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
          response.write(`retry: 1000\ndata: ${JSON.stringify(publicState())}\n\n`)
          pages.add(response)
          request.on('close', () => pages.delete(response))
          return
        case 'GET /api/state':
          return send(200, {
            ...state,
            elements: state.elements.map(({ html, ...element }) => (html ? { ...element, htmlLength: html.length } : element)),
            pagesOpen: pages.size,
            undelivered: log.events.length - log.delivered,
          })
        case 'GET /api/wait': {
          const seconds = Math.min(Math.max(Number(url.searchParams.get('timeout')) || 540, 1), 6 * 60 * 60)
          waiter?.reply({ events: [], replaced: true })
          const timer = setTimeout(() => {
            if (waiter !== mine) return
            waiter = null
            send(200, { events: [], timedOut: true })
            broadcast()
          }, seconds * 1000)
          const mine = {
            reply: (body) => {
              clearTimeout(timer)
              send(200, body)
            },
          }
          waiter = mine
          response.on('close', () => {
            clearTimeout(timer)
            if (waiter !== mine) return
            waiter = null
            broadcast()
          })
          broadcast()
          deliver()
          return
        }
        case 'POST /api/apply':
          commit(applyOperations(state, await readBody(request)))
          return send(200, { ok: true, revision: state.revision, pagesOpen: pages.size })
        case 'POST /api/event':
          fromPage(await readBody(request))
          return send(200, { ok: true })
        case 'POST /api/stop':
          send(200, { ok: true })
          return shutDown()
        default:
          return send(404, { error: 'Not found' })
      }
    } catch (error) {
      if (!response.headersSent) send(400, { error: error.message })
    }
  })

  function shutDown() {
    for (const page of pages) page.end('event: stopped\ndata: {}\n\n')
    waiter?.reply({ events: [], stopped: true })
    // The token and port stay on file, so a tab that is still open reconnects when the session resumes.
    const info = readJson(files.server)
    if (info) writeJson(files.server, { ...info, pid: null })
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 500).unref()
  }

  const listen = (port) =>
    new Promise((done, failed) => {
      server.once('error', failed)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', failed)
        done()
      })
    })
  await listen(previous?.port ?? 0).catch(() => listen(0))
  server.requestTimeout = 0
  const { port } = server.address()
  writeJson(files.server, { pid: process.pid, port, token, url: `http://127.0.0.1:${port}/#${token}` })

  setInterval(() => {
    for (const page of pages) page.write(': still here\n\n')
    if (!pages.size && !waiter && Date.now() - lastUse > IDLE_LIMIT_MS) shutDown()
  }, 25_000).unref()
  process.on('SIGTERM', shutDown)
  process.on('SIGINT', shutDown)
}

async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY) throw new Error('Too large: at most 8 MB at once')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

// ---------------------------------------------------------------- commands

function fail(message) {
  console.error(message)
  process.exit(1)
}

function projectRoot() {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.super-adaptive', 'config.json'))) return dir
    if (dirname(dir) === dir) return process.cwd()
  }
}

const sessionsDir = () => join(projectRoot(), '.super-adaptive', 'sessions')

function sessionDir(name) {
  const current = join(sessionsDir(), 'current')
  const session = name ?? (existsSync(current) ? readFileSync(current, 'utf8').trim() : null)
  if (!session) fail('No canvas session here. Begin with: canvas.mjs start --session <name>')
  return join(sessionsDir(), session)
}

async function call(dir, path, { method = 'GET', body } = {}) {
  const info = readJson(join(dir, 'server.json'))
  if (!info) throw new Error('The canvas is not running. Start it again with the same --session; nothing is lost.')
  // node:http instead of fetch: fetch gives up after five minutes without an answer, and a team may talk for longer.
  const { request } = await import('node:http')
  return new Promise((done, failed) => {
    const outgoing = request(
      { host: '127.0.0.1', port: info.port, path, method, headers: { 'x-canvas-token': info.token, 'content-type': 'application/json' } },
      async (response) => {
        try {
          const chunks = []
          for await (const chunk of response) chunks.push(chunk)
          const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (response.statusCode === 200) done(result)
          else failed(new Error(result.error))
        } catch (error) {
          failed(error)
        }
      },
    )
    outgoing.on('error', () => failed(new Error('The canvas is not running. Start it again with the same --session; nothing is lost.')))
    outgoing.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

const isRunning = (dir) => call(dir, '/api/state').then(() => true, () => false)

function openBrowser(url) {
  const [command, args] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => {})
  child.unref()
}

async function start({ session, title, language = 'en', noOpen }) {
  if (!ID.test(session ?? '')) fail('--session needs a name of letters, digits, dots and dashes, such as ABC-123')
  const dir = join(sessionsDir(), session)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dirname(sessionsDir()), '.gitignore'), 'sessions/\n')
  const statePath = join(dir, 'canvas.json')
  const resumed = existsSync(statePath)
  if (!resumed) writeJson(statePath, emptyState({ session, title: title ?? session, language }))
  writeFileSync(join(sessionsDir(), 'current'), session)

  if (!(await isRunning(dir))) {
    const log = openSync(join(dir, 'server.log'), 'a')
    spawn(process.execPath, [SCRIPT, 'serve', '--dir', dir], { detached: true, stdio: ['ignore', log, log] }).unref()
    const deadline = Date.now() + 8000
    while (!(await isRunning(dir))) {
      if (Date.now() > deadline) fail(`The canvas did not start. See ${join(dir, 'server.log')}`)
      await new Promise((done) => setTimeout(done, 100))
    }
  }
  const { url } = readJson(join(dir, 'server.json'))
  if (!noOpen) openBrowser(url)
  console.log(JSON.stringify({ url, session, resumed }, null, 2))
}

// Lets the agent keep prototypes and drawings in files instead of escaping them into JSON.
function inlineFiles(operations) {
  if (!Array.isArray(operations)) return operations
  return operations.map((op) => {
    if (op?.op !== 'put' || !op.file) return op
    const { file, ...rest } = op
    return { ...rest, [{ prototype: 'html', diagram: 'svg', note: 'markdown' }[op.type] ?? 'file']: readFileSync(resolve(file), 'utf8') }
  })
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const options = {}
  let input = '-'
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--no-open') options.noOpen = true
    else if (['--session', '--title', '--language', '--timeout', '--dir'].includes(rest[i]) && rest[i + 1] !== undefined) options[rest[i].slice(2)] = rest[++i]
    else if (!rest[i].startsWith('--')) input = rest[i]
    else fail(`Unknown option: ${rest[i]}`)
  }
  const print = (value) => console.log(JSON.stringify(value, null, 2))
  switch (command) {
    case 'start':
      return start(options)
    case 'serve':
      return serve(options.dir)
    case 'apply': {
      const operations = inlineFiles(JSON.parse(readFileSync(input === '-' ? 0 : input, 'utf8')))
      return print(await call(sessionDir(options.session), '/api/apply', { method: 'POST', body: operations }))
    }
    case 'wait':
      return print(await call(sessionDir(options.session), `/api/wait?timeout=${Number(options.timeout) || 540}`))
    case 'state':
      return print(await call(sessionDir(options.session), '/api/state'))
    case 'stop': {
      const result = await call(sessionDir(options.session), '/api/stop', { method: 'POST' })
      rmSync(join(sessionsDir(), 'current'), { force: true })
      return print(result)
    }
    default:
      fail('Usage: canvas.mjs start | apply | wait | state | stop')
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === SCRIPT) main().catch((error) => fail(error.message))
