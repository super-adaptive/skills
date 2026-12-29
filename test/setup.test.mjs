import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync,
} from 'node:fs'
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

// World-writable, and nothing more open than that needs.
const looseMode = (path) => (/\.(json|md)$/.test(path) ? 0o602 : 0o702)

test('above the repository, a config that anyone can change is skipped with a message', () => {
  for (const loose of ['', '.super-adaptive', '.super-adaptive/config.json']) {
    const parent = folder()
    const web = repo(join(parent, 'web'))
    install(parent, FULL)
    chmodSync(join(parent, loose), looseMode(loose))
    const { json, stderr } = setup(web, ['status'])
    assert.equal(json.root, web)
    assert.equal(json.handOverTo, null)
    assert.equal(json.skipped, join(parent, '.super-adaptive/config.json'))
    assert.equal(stderr.trim().split('\n').length, 1)
    assert.ok(stderr.includes(join(parent, '.super-adaptive/config.json')) && stderr.includes('--root'), stderr)
    const forced = setup(web, ['status', '--root', parent]).json
    assert.deepEqual([forced.root, forced.skipped], [parent, null])
  }
})

test('above the repository, a config the group can change still counts', () => {
  const parent = folder()
  const web = repo(join(parent, 'web'))
  install(parent, FULL)
  for (const path of ['', '.super-adaptive', '.super-adaptive/config.json']) chmodSync(join(parent, path), 0o775)
  const { json, stderr } = setup(web, ['status'])
  assert.equal(json.root, parent)
  assert.equal(json.skipped, null)
  assert.equal(stderr, '')
})

test('inside the repository, and in the current folder without one, permissions change nothing', () => {
  const top = repo()
  mkdirSync(join(top, 'src'))
  const plain = folder()
  for (const [root, cwd] of [[top, join(top, 'src')], [plain, plain]]) {
    install(root, FULL)
    chmodSync(root, 0o702)
    const { json, stderr } = setup(cwd, ['status'])
    assert.equal(json.root, root)
    assert.equal(json.config.language, 'nl')
    assert.equal(stderr, '')
  }
})

test('without a repository, a loose config above the current folder is skipped', () => {
  const parent = folder()
  mkdirSync(join(parent, 'sub'))
  install(parent, FULL)
  chmodSync(parent, 0o702)
  const { json, stderr } = setup(join(parent, 'sub'), ['status'])
  assert.equal(json.root, join(parent, 'sub'))
  assert.match(stderr, /--root/)
})

test('the message about a skipped config is safe to copy and stays on one line', () => {
  const parent = join(folder(), "it's $(id)\n\u001b[31mred")
  const web = repo(join(parent, 'web'))
  install(parent, FULL)
  chmodSync(parent, 0o702)
  const { stderr } = setup(web, ['status'])
  assert.ok(stderr.includes("it'\\''s $(id)"), stderr)
  assert.doesNotMatch(stderr.trimEnd(), /\p{Cc}/u)
})

test('above the repository, a skill copy that anyone can change is not followed or replaced', () => {
  for (const loose of ['.claude', '.claude/skills', '.claude/skills/refine', '.claude/skills/refine/SKILL.md']) {
    const parent = folder()
    const web = repo(join(parent, 'web'))
    install(parent, FULL)
    const file = join(parent, '.claude/skills/refine/SKILL.md')
    assert.equal(setup(web, ['status']).json.handOverTo, file)
    writeFileSync(file, 'planted')
    chmodSync(join(parent, loose), looseMode(loose))
    const { json, stderr } = setup(web, ['status'])
    assert.equal(json.root, parent)
    assert.deepEqual([json.handOverTo, json.local, json.ready, json.projectVersion], [null, false, false, null])
    assert.equal(json.skipped, join(parent, '.claude/skills/refine'))
    assert.match(stderr, /^Skipped .*--root.*\n$/)
    for (const args of [[], ['--update']]) {
      const result = install(web, { language: 'en' }, { args })
      assert.equal(result.status, 1)
      assert.match(result.stderr, /--root/)
    }
    assert.equal(readFileSync(file, 'utf8'), 'planted')
    assert.equal(setup(web, ['status']).json.config.language, 'nl')
    assert.equal(setup(web, ['status', '--root', parent]).json.handOverTo, file)
  }
})

test('above the repository, nothing is installed into a folder that anyone can change', () => {
  const parent = folder()
  const web = repo(join(parent, 'web'))
  install(parent, FULL)
  chmodSync(join(parent, '.claude'), 0o702)
  assert.equal(install(web, { ideas: { path: 'docs/ideas' } }, { skill: 'ideation' }).status, 1)
  assert.equal(existsSync(join(parent, '.claude/skills/ideation')), false)
})

test('the retrospective needs only the ticket system and its access', () => {
  const dir = repo()
  assert.deepEqual(setup(dir, ['status'], { skill: 'retrospective' }).json.missing, ['language', 'tickets.system', 'tickets.access'])
  install(dir, FULL)
  assert.deepEqual(setup(dir, ['status'], { skill: 'retrospective' }).json.missing, [])
})

const SHIP = { route: 'pull-request', mergeStrategy: 'merge', checks: ['npm test'] }

test('ship-it asks only for its own settings, and an empty check list is an answer', () => {
  const dir = repo()
  install(dir, FULL)
  const { missing } = setup(dir, ['status'], { skill: 'ship-it' }).json
  assert.deepEqual(missing, ['ship.route', 'ship.mergeStrategy', 'ship.checks'])
  const { json } = install(dir, { ship: { ...SHIP, checks: [] } }, { skill: 'ship-it' })
  assert.equal(json.ready, true)
  assert.equal(json.config.tickets.system, 'jira')
})

test('wrong ship settings are refused', () => {
  const wrong = [{ route: 'push' }, { mergeStrategy: 'octopus' }, { checks: 'npm test' }, { checks: [''] },
    { afterMerge: ['npm run x'] }, { beforeMerge: [{ run: 'x', when: 'src/**' }] },
    { afterMerge: [{ run: 'x', when: [] }] }, { protectedPaths: 'ci' }]
  for (const part of wrong) {
    const result = install(repo(), { ship: { ...SHIP, ...part } }, { skill: 'ship-it' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, new RegExp(`ship\\.${Object.keys(part)[0]}`))
  }
})

test('ship settings that are not an object are refused', () => {
  for (const ship of ['pull-request', ['npm test'], null]) {
    const result = install(repo(), { ship }, { skill: 'ship-it' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /ship must be an object/)
  }
})

test('wrong ship settings in an existing config stop only ship-it, but no skill installs on top of them', () => {
  for (const ship of [{ ...SHIP, route: 'push' }, 'pull-request']) {
    const dir = repo()
    install(dir, { ...FULL, ship: SHIP })
    install(dir, {}, { skill: 'ship-it' })
    const path = join(dir, '.super-adaptive/config.json')
    writeFileSync(path, JSON.stringify({ ...FULL, ship }))
    const refine = setup(dir, ['status']).json
    assert.equal(refine.ready, true)
    assert.match(refine.problems.join(), /^ship/)
    assert.equal(setup(dir, ['status'], { skill: 'ship-it' }).json.ready, false)
    assert.equal(install(dir, {}).status, 1)
    writeFileSync(path, JSON.stringify({ ...FULL, specs: { ...FULL.specs, framework: 'other' } }))
    assert.equal(setup(dir, ['status']).json.ready, false)
  }
})

test('extra commands with and without paths are accepted', () => {
  const ship = {
    ...SHIP,
    beforeMerge: [{ run: 'npm run e2e', when: ['src/**'] }],
    afterMerge: [{ run: 'npm run x' }],
    protectedPaths: ['policy/**'],
  }
  assert.equal(install(repo(), { ...FULL, ship }, { skill: 'ship-it' }).json.ready, true)
})

test('check scripts are detected in order, with the package manager of the lockfile', () => {
  const dir = repo()
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { build: 'x', test: 'x', lint: 'x', dev: 'x' } }))
  writeFileSync(join(dir, 'bun.lock'), '')
  const { checks } = setup(dir, ['status'], { skill: 'ship-it' }).json.detected
  assert.deepEqual(checks, ['bun run lint', 'bun run test', 'bun run build'])
})

test('with several repos each check says which repo it runs in', () => {
  const parent = folder()
  for (const name of ['api', "it's $HOME", '-web']) {
    repo(join(parent, name))
    writeFileSync(join(parent, name, 'package.json'), JSON.stringify({ scripts: { test: 'x' } }))
  }
  writeFileSync(join(parent, 'api/pnpm-lock.yaml'), '')
  mkdirSync(join(parent, 'api/.circleci'))
  const { detected } = setup(parent, ['status']).json
  assert.deepEqual(detected.checks, [
    "cd './-web' && npm run test",
    'cd api && pnpm run test',
    "cd 'it'\\''s $HOME' && npm run test",
  ])
  assert.equal(detected.ci, 'api/.circleci')
})

test('a placeholder test script and a broken package.json give no checks', () => {
  const dir = repo()
  const placeholder = 'echo "Error: no test specified" && exit 1'
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: placeholder } }))
  assert.deepEqual(setup(dir, ['status']).json.detected.checks, [])
  writeFileSync(join(dir, 'package.json'), '{')
  assert.deepEqual(setup(dir, ['status']).json.detected.checks, [])
})

test('a script that is not a string is no check and does not crash', () => {
  const dir = repo()
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 1, lint: 'x' } }))
  assert.deepEqual(setup(dir, ['status']).json?.detected.checks, ['npm run lint'])
})

test('the default branch comes from the remote, whatever its name', () => {
  const dir = repo()
  assert.equal(setup(dir, ['status']).json.detected.defaultBranch, null)
  execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk'], { cwd: dir })
  assert.equal(setup(dir, ['status']).json.detected.defaultBranch, 'trunk')
})
