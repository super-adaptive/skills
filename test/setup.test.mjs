import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const SKILLS = resolve(import.meta.dirname, '../.apm/skills')
const FULL = {
  language: 'nl',
  tickets: { system: 'jira', access: 'atlassian-mcp', hierarchy: ['Initiative', 'Epic', 'Feature', 'Story'], refineUpTo: 'Epic' },
  specs: { framework: 'openspec', path: 'openspec' },
}

const folder = () => realpathSync(mkdtempSync(join(tmpdir(), 'setup-')))

function repo(dir = folder(), message = 'first') {
  mkdirSync(dir, { recursive: true })
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'ignore' })
  git('init')
  git('commit', '--allow-empty', '-m', message)
  return dir
}

function setup(cwd, args, { input, skill = 'refine', from = SKILLS } = {}) {
  const result = spawnSync(process.execPath, [join(from, skill, 'scripts/setup.mjs'), ...args], { cwd, encoding: 'utf8', input })
  return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : null }
}

const install = (cwd, config, options = {}) => setup(cwd, ['install', '--config', '-', ...(options.args ?? [])], { ...options, input: JSON.stringify(config) })

test('a fresh project is not ready and says what is missing', () => {
  const { json } = setup(repo(), ['status'])
  assert.equal(json.ready, false)
  assert.equal(json.handOverTo, null)
  assert.deepEqual(json.missing, ['language', 'tickets.system', 'specs.framework', 'specs.path', 'tickets.access', 'tickets.hierarchy', 'tickets.refineUpTo'])
})

test('without a ticket system nothing is asked about tickets', () => {
  const dir = repo()
  install(dir, { tickets: { system: 'none' } })
  assert.deepEqual(setup(dir, ['status']).json.missing, ['language', 'specs.framework', 'specs.path'])
})

test('installing copies the skill, writes the config and keeps sessions out of git', () => {
  const dir = repo()
  const { json } = install(dir, FULL)
  assert.equal(json.copied, true)
  assert.equal(json.ready, true)
  assert.equal(json.handOverTo, join(dir, '.claude/skills/refine/SKILL.md'))
  assert.ok(existsSync(join(dir, '.claude/skills/refine/scripts/canvas.mjs')))
  assert.equal(readFileSync(join(dir, '.super-adaptive/.gitignore'), 'utf8'), 'sessions/\n')
})

test('the project copy does not hand over to itself', () => {
  const dir = repo()
  install(dir, FULL)
  const { json } = setup(dir, ['status'], { from: join(dir, '.claude/skills') })
  assert.equal(json.ready, true)
  assert.equal(json.handOverTo, null)
})

test('a copy deployed by APM into .agents counts as project-local', () => {
  const dir = repo()
  cpSync(join(SKILLS, 'refine'), join(dir, '.agents/skills/refine'), { recursive: true })
  const { json } = install(dir, FULL, { from: join(dir, '.agents/skills') })
  assert.equal(json.copied, false)
  assert.equal(json.ready, true)
})

test('the second skill reuses the shared answers and asks only for its own', () => {
  const dir = repo()
  install(dir, FULL)
  assert.deepEqual(setup(dir, ['status'], { skill: 'ideation' }).json.missing, ['ideas.path'])
  const { json } = install(dir, { ideas: { path: 'docs/ideas' } }, { skill: 'ideation' })
  assert.equal(json.ready, true)
  assert.deepEqual(json.config.tickets, FULL.tickets)
})

test('a second install leaves local edits alone; --update replaces them', () => {
  const dir = repo()
  install(dir, FULL)
  const skillFile = join(dir, '.claude/skills/refine/SKILL.md')
  writeFileSync(skillFile, 'edited by the team')
  assert.equal(install(dir, {}).json.copied, false)
  assert.equal(readFileSync(skillFile, 'utf8'), 'edited by the team')
  assert.equal(install(dir, {}, { args: ['--update'] }).json.copied, true)
  assert.notEqual(readFileSync(skillFile, 'utf8'), 'edited by the team')
})

test('a wrong config is refused before anything is written', () => {
  const dir = repo()
  const result = install(dir, { ...FULL, tickets: { ...FULL.tickets, refineUpTo: 'Saga' } })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /refineUpTo/)
  assert.equal(existsSync(join(dir, '.super-adaptive')), false)
  assert.equal(existsSync(join(dir, '.claude')), false)
})

test('a parent folder with several repos is one project, also from inside a repo', () => {
  const parent = folder()
  repo(join(parent, 'web'))
  repo(join(parent, 'api'), 'ABC-12 add login')
  mkdirSync(join(parent, 'api/openspec'))
  const { detected, root } = setup(parent, ['status']).json
  assert.equal(root, parent)
  assert.equal(detected.layout, 'several-repos')
  assert.deepEqual(detected.repos, ['api', 'web'])
  assert.equal(detected.openspec, 'api/openspec')
  assert.deepEqual(detected.ticketKeys, [{ key: 'ABC', count: 1 }])
  install(parent, FULL)
  assert.equal(setup(join(parent, 'web'), ['status']).json.root, parent)
})

test('the retrospective needs only the ticket system and its access', () => {
  const dir = repo()
  assert.deepEqual(setup(dir, ['status'], { skill: 'retrospective' }).json.missing, ['language', 'tickets.system', 'tickets.access'])
  install(dir, FULL)
  assert.deepEqual(setup(dir, ['status'], { skill: 'retrospective' }).json.missing, [])
})
