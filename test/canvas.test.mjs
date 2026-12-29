import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { applyOperations, emptyState } from '../.apm/skills/refine/scripts/canvas.mjs'

const SCRIPT = resolve(import.meta.dirname, '../.apm/skills/refine/scripts/canvas.mjs')
const QUESTION = { op: 'put', id: 'q1', frame: 'f', type: 'question', question: 'Who?', options: [{ label: 'A' }, { label: 'B' }] }
const FRAME = { op: 'frame', id: 'f', title: 'Frame' }
const started = []

function project() {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'canvas-')))
  const run = (args, input) => {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', input: input && JSON.stringify(input) })
    return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : null }
  }
  const start = (...extra) => {
    const { json, stderr } = run(['start', '--session', 'ABC-1', '--no-open', ...extra])
    assert.ok(json, stderr)
    const url = new URL(json.url)
    return { ...json, origin: url.origin, token: url.hash.slice(1) }
  }
  started.push(() => run(['stop']))
  return { cwd, run, start }
}
after(() => started.forEach((stop) => stop()))

const post = (canvas, event) =>
  fetch(`${canvas.origin}/api/event`, { method: 'POST', headers: { 'x-canvas-token': canvas.token }, body: JSON.stringify(event) })

test('operations apply together or not at all', () => {
  const state = emptyState({ session: 's', title: 's', language: 'en' })
  assert.throws(() => applyOperations(state, [FRAME, { ...QUESTION, frame: 'nope' }]), /Operation 2 \(put\): there is no frame "nope"/)
  assert.equal(state.frames.length, 0)
  assert.throws(() => applyOperations(state, [FRAME, { op: 'focus', ids: ['x'] }]), /no "x"/)
  assert.throws(() => applyOperations(state, [FRAME, { op: 'focus' }]), /"ids" must be/)
  assert.throws(() => applyOperations(state, [{ op: 'draw' }]), /"op" must be one of/)
})

test('asking a question again clears its answer', () => {
  let state = applyOperations(emptyState({ session: 's', title: 's', language: 'en' }), [FRAME, QUESTION, { op: 'answer', id: 'q1', selected: ['A'] }])
  assert.deepEqual(state.elements[0].answer, { selected: ['A'], text: '' })
  state = applyOperations(state, [{ ...QUESTION, question: 'Who else?' }])
  assert.equal(state.elements[0].answer, undefined)
  assert.equal(state.elements[0].rev, 2)
  assert.throws(() => applyOperations(state, [{ op: 'answer', id: 'q1', selected: ['A', 'B'] }]), /takes one option/)
  assert.throws(() => applyOperations(state, [{ op: 'answer', id: 'q1', selected: ['C'] }]), /no option "C"/)
})

test('wait returns an answer given while waiting, and one given before', async () => {
  const { cwd, run, start } = project()
  const canvas = start()
  run(['apply'], [FRAME, QUESTION])

  const waiting = spawn(process.execPath, [SCRIPT, 'wait', '--timeout', '20'], { cwd })
  let output = ''
  waiting.stdout.on('data', (chunk) => { output += chunk })
  await new Promise((done) => setTimeout(done, 500))
  assert.equal((await post(canvas, { type: 'answer', id: 'q1', rev: 1, selected: ['B'], text: ' and guests ' })).status, 200)
  await new Promise((done) => waiting.on('close', done))
  const [event] = JSON.parse(output).events
  assert.deepEqual([event.type, event.id, event.selected, event.text], ['answer', 'q1', ['B'], 'and guests'])

  await post(canvas, { type: 'message', text: 'One more thing' })
  assert.equal(run(['wait', '--timeout', '5']).json.events[0].text, 'One more thing')
  assert.deepEqual(run(['wait', '--timeout', '1']).json, { events: [], timedOut: true })
})

test('an answer to an older version of a question is refused', async () => {
  const { run, start } = project()
  const canvas = start()
  run(['apply'], [FRAME, QUESTION])
  run(['apply'], [{ ...QUESTION, question: 'Changed?' }])
  const response = await post(canvas, { type: 'answer', id: 'q1', rev: 1, selected: ['A'] })
  assert.equal(response.status, 400)
})

test('a stopped session resumes at the same address with everything on it', () => {
  const { run, start } = project()
  const first = start('--title', 'Checkout')
  run(['apply'], [FRAME, QUESTION, { op: 'answer', id: 'q1', selected: ['A'] }])
  run(['stop'])
  assert.match(run(['state', '--session', 'ABC-1']).stderr, /not running/)
  const second = start()
  assert.equal(second.resumed, true)
  assert.equal(second.url, first.url)
  const { json } = run(['state'])
  assert.equal(json.title, 'Checkout')
  assert.deepEqual(json.elements[0].answer.selected, ['A'])
})

test('strangers get nothing', async () => {
  const { cwd, run, start } = project()
  const canvas = start()
  writeFileSync(join(cwd, 'p.html'), '<h1>Prototype</h1>')
  run(['apply'], [FRAME, { op: 'put', id: 'p', frame: 'f', type: 'prototype', file: 'p.html' }])

  assert.equal((await fetch(`${canvas.origin}/api/state`)).status, 401)
  assert.equal((await fetch(`${canvas.origin}/api/stream?token=wrong`)).status, 401)
  assert.equal((await fetch(`${canvas.origin}/prototype/p`)).status, 404)
  assert.equal((await fetch(`${canvas.origin}/../scripts/canvas.mjs`)).status, 401)
  const port = new URL(canvas.origin).port
  const status = await new Promise((done) => request({ host: '127.0.0.1', port, path: '/', headers: { host: `evil.example:${port}` } }, (r) => done(r.statusCode)).end())
  assert.equal(status, 403)

  const { viewKey } = JSON.parse((await firstMessage(canvas)).slice('data: '.length))
  const prototype = await fetch(`${canvas.origin}/prototype/p?key=${viewKey}`)
  assert.match(await prototype.text(), /^<h1>Prototype<\/h1>/)
  assert.match(prototype.headers.get('content-security-policy'), /^sandbox allow-scripts/)
  assert.equal(readFileSync(join(cwd, '.super-adaptive/.gitignore'), 'utf8'), 'sessions/\n')
})

async function firstMessage({ origin, token }) {
  const response = await fetch(`${origin}/api/stream?token=${token}`)
  const reader = response.body.getReader()
  const { value } = await reader.read()
  await reader.cancel()
  return new TextDecoder().decode(value).split('\n').find((line) => line.startsWith('data: '))
}
