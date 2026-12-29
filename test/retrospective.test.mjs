// The retrospective's scripts against a made-up transcript: what harvest finds, and when the ledger says act.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const SCRIPTS = resolve(import.meta.dirname, '../.apm/skills/retrospective/scripts')
const folder = () => realpathSync(mkdtempSync(join(tmpdir(), 'retrospective-')))

function run(script, args, env = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}

let clock = Date.parse('2026-12-18T09:00:00Z')
const at = () => new Date((clock += 60000)).toISOString()
const user = (content, extra = {}) => ({ type: 'user', sessionId: 's1', timestamp: at(), message: { role: 'user', content }, ...extra })
const assistant = (id, content) => ({ type: 'assistant', sessionId: 's1', timestamp: at(), message: { id, role: 'assistant', content, usage: { input_tokens: 10, output_tokens: 5 } } })
const bash = (id, command) => assistant(`m-${id}`, [{ type: 'tool_use', id, name: 'Bash', input: { command } }])
const result = (id, text, isError) => user([{ type: 'tool_result', tool_use_id: id, content: text, is_error: isError }])

function transcript(dir, name, lines) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
}

test('harvest finds corrections, interrupts, fail loops and permission prompts in the sessions of the run', () => {
  const projects = folder()
  const dir = join(projects, '-work-shop')
  transcript(dir, 's1.jsonl', [
    user('<command-name>/implement</command-name> <command-args>ABC-1</command-args>', { cwd: '/work/shop', gitBranch: 'feat/abc-1-cart' }),
    bash('t1', 'pnpm vitest run cart'),
    result('t1', 'FAIL cart.test.ts', true),
    bash('t2', 'pnpm vitest run cart'),
    result('t2', 'FAIL cart.test.ts', true),
    bash('t3', 'pnpm vitest run cart'),
    result('t3', 'FAIL cart.test.ts', true),
    user('nee, gebruik eerst pnpm build'),
    bash('t4', 'pnpm vitest run cart'),
    result('t4', 'ok', false),
    bash('t5', 'rm -rf dist'),
    result('t5', "Claude requested permissions to use Bash, but you haven't granted it yet.", true),
    user('[Request interrupted by user]'),
  ])
  // A session about another ticket, and a retrospective session, are left out.
  transcript(dir, 's2.jsonl', [user('/implement XYZ-9', { sessionId: 's2' })])
  transcript(dir, 's3.jsonl', [user('<command-name>/retrospective</command-name> ABC-1', { sessionId: 's3' })])

  const harvest = JSON.parse(run('harvest.mjs', ['--tickets', 'ABC-1', '--since', '2026-01-01', '--projects-dir', projects]))
  assert.equal(harvest.run.sessionCount, 1)
  assert.equal(harvest.run.sessions[0].phase, 'implement')
  assert.equal(harvest.run.sessions[0].branch, 'feat/abc-1-cart')
  const { signals } = harvest
  assert.equal(signals.corrections.length, 1)
  assert.equal(signals.corrections[0].likelyCorrection, true)
  assert.equal(signals.interrupts.length, 1)
  assert.deepEqual(signals.failLoops.map((f) => [f.command, f.streak]), [['pnpm vitest', 3]])
  assert.equal(signals.permissionDenials.length, 1)
  assert.equal(signals.permissionDenials[0].command, 'rm -rf dist')
  assert.equal(harvest.metrics.byPhase.implement.tokensOut, 25)
})

test('the ledger acts on a small fix at once, on a new skill only after repetition across tickets', () => {
  const home = folder()
  const env = { RETRO_HOME: home }
  const finding = (key, primitive, runId, tickets, project = '/work/shop') => ({
    key, family: 'repetition', primitive, scope: 'project', summary: key, runId, project, tickets,
    evidence: [{ session: 's1', line: 1, excerpt: '…' }],
  })
  const add = (findings) => {
    const file = join(home, `findings-${Math.random()}.json`)
    writeFileSync(file, JSON.stringify(findings))
    return run('ledger.mjs', ['add', '--file', file], env)
  }
  const due = () => JSON.parse(run('ledger.mjs', ['due'], env)).map((e) => e.key)

  add([finding('build-first', 'claude-md', 'r1', ['ABC-1']), finding('release-steps', 'skill', 'r1', ['ABC-1'])])
  assert.deepEqual(due(), ['build-first'])

  // The same run twice counts once.
  add([finding('release-steps', 'skill', 'r1', ['ABC-1'])])
  add([finding('release-steps', 'skill', 'r2', ['ABC-1'])])
  assert.deepEqual(due(), ['build-first'])

  // A third run on another ticket, in another project: due, and no longer about one project.
  add([finding('release-steps', 'skill', 'r3', ['DEF-2'], '/work/api')])
  assert.deepEqual(due(), ['build-first', 'release-steps'])
  const entries = JSON.parse(readFileSync(join(home, 'ledger.json'), 'utf8'))
  assert.equal(entries.find((e) => e.key === 'release-steps').scope, 'global')

  run('ledger.mjs', ['set', 'build-first', 'rejected', '--note', 'not wanted'], env)
  assert.deepEqual(due(), ['release-steps'])
  add([finding('build-first', 'claude-md', 'r4', ['ABC-3'])])
  assert.deepEqual(due(), ['build-first', 'release-steps'])
})

test('the ledger refuses a finding without evidence and writes nothing', () => {
  const home = folder()
  const file = join(home, 'findings.json')
  writeFileSync(file, JSON.stringify([{ key: 'x', primitive: 'docs', scope: 'project', runId: 'r1', evidence: [] }]))
  const result = spawnSync(process.execPath, [join(SCRIPTS, 'ledger.mjs'), 'add', '--file', file], { encoding: 'utf8', env: { ...process.env, RETRO_HOME: home } })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /no evidence/)
  assert.throws(() => readFileSync(join(home, 'ledger.json')))
})
