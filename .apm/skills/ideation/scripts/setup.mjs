#!/usr/bin/env node
// Finds out whether this project has its own version of the skill, and installs one.
//
//   node setup.mjs status                  what is installed, configured and detected (JSON)
//   node setup.mjs install --config <f|->  copy the skill into the project, merge the config
//   node setup.mjs install --update        also replace an older project-local copy
//
// Canonical source: shared/scripts/setup.mjs. The copies inside the skills are generated.
import { execFileSync } from 'node:child_process'
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONFIG_DIR = '.super-adaptive'
const CONFIG_VERSION = 1
const SPEC_FRAMEWORKS = ['openspec', 'superpowers', 'markdown']
const SHIP_ROUTES = ['pull-request', 'local-merge']
const MERGE_STRATEGIES = ['merge', 'squash', 'rebase']
// Cheap to expensive, so that a failure shows early.
const CHECK_SCRIPTS = ['lint', 'typecheck', 'test', 'build']
const LOCKFILES = [['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn']]
const CI_PATHS = ['.github/workflows', '.gitlab-ci.yml', 'azure-pipelines.yml', 'Jenkinsfile', '.circleci']

const skillDir = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
const skill = basename(skillDir)

// The settings each skill can't do without. Everything else is optional.
const REQUIRED = {
  refine: (config) => {
    const paths = ['language', 'tickets.system', 'specs.framework', 'specs.path']
    if (get(config, 'tickets.system') !== 'none') paths.push('tickets.access', 'tickets.hierarchy', 'tickets.refineUpTo')
    return paths
  },
  ideation: () => ['language', 'ideas.path'],
  retrospective: (config) => {
    const paths = ['language', 'tickets.system']
    if (get(config, 'tickets.system') !== 'none') paths.push('tickets.access')
    return paths
  },
  'ship-it': (config) => [...REQUIRED.retrospective(config), 'ship.route', 'ship.mergeStrategy', 'ship.checks'],
}

function get(object, path) {
  return path.split('.').reduce((value, key) => value?.[key], object)
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function merge(base, extra) {
  const result = { ...base }
  for (const [key, value] of Object.entries(extra)) {
    result[key] = isObject(value) && isObject(base?.[key]) ? merge(base[key], value) : value
  }
  return result
}

function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function childRepos(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, '.git')))
    .map((entry) => entry.name)
    .sort()
}

// The config holds commands that get run, so one that another user could have planted doesn't count. Group access is
// fine: that is what umask 002 gives. Windows has no owner to compare.
function isOwn(...paths) {
  if (!process.getuid) return true
  try {
    return paths.every((path) => {
      const { uid, mode } = statSync(path)
      return uid === process.getuid() && !(mode & 0o002)
    })
  } catch {
    return false
  }
}

// Names come from the file system, so one with a line break or an escape code can't be printed as it is.
const printable = (text) =>
  text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`)

const refusal = (path, root) =>
  `${printable(path)}: other users own it or can change it. To use it anyway, pass --root ${shellPath(printable(root))}`

// The first one is the nearest, so that is the one to settle first.
let skipped = null
function skip(path, root) {
  console.error(`Skipped ${refusal(path, root)}`)
  skipped ??= path
}

// The repository, or the current folder without one. What lies above it may be someone else's.
const boundary = (cwd) => git(cwd, 'rev-parse', '--show-toplevel') || cwd
const isWithin = (top, dir) => !relative(top, dir).startsWith('..')

// The nearest folder that is already configured, else the git root, else the current folder. The search stops at the
// home folder, so a stray config there never claims every project. Above the repository the config must be the user's
// own.
function findRoot(cwd) {
  const home = realpathSync(homedir())
  const top = boundary(cwd)
  for (let dir = cwd; dir !== home; dir = dirname(dir)) {
    const path = join(dir, CONFIG_DIR, 'config.json')
    if (existsSync(path)) {
      if (isWithin(top, dir) || isOwn(dir, dirname(path), path)) return dir
      skip(path, dir)
    }
    if (dirname(dir) === dir) break
  }
  return top
}

// The agent follows the project's copy of the skill, so above the repository it must be the user's own too. The check
// stops at SKILL.md. A folder on the way there counts even when there is no copy yet: an install would write into it.
function foreignCopy(root) {
  if (trusted) return false
  const parts = ['.claude', 'skills', skill, 'SKILL.md']
  return !isOwn(...parts.map((_, i) => join(root, ...parts.slice(0, i + 1))).filter(existsSync))
}

function versionOf(dir) {
  try {
    return readFileSync(join(dir, 'SKILL.md'), 'utf8').match(/^\s+version:\s*"?([^"\s]+)"?\s*$/m)?.[1] ?? null
  } catch {
    return null
  }
}

function readConfig(root) {
  const path = join(root, CONFIG_DIR, 'config.json')
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(`${path} is not valid JSON: ${error.message}`)
  }
}

const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isTextList = (value) => Array.isArray(value) && value.every(isText)
// An empty "when" could mean always or never, so it is refused.
const isWhen = (value) => value === undefined || (isTextList(value) && value.length > 0)
const isCommandList = (value) => Array.isArray(value) && value.every((item) => isText(item?.run) && isWhen(item.when))

function shipProblems(ship = {}) {
  if (!isObject(ship)) return ['ship must be an object']
  const rules = {
    route: [(value) => SHIP_ROUTES.includes(value), `one of ${SHIP_ROUTES.join(', ')}`],
    mergeStrategy: [(value) => MERGE_STRATEGIES.includes(value), `one of ${MERGE_STRATEGIES.join(', ')}`],
    checks: [isTextList, 'a list of commands'],
    beforeMerge: [isCommandList, 'a list of { "run": "...", "when": ["glob"] }, "when" optional'],
    afterMerge: [isCommandList, 'a list of { "run": "...", "when": ["glob"] }, "when" optional'],
    protectedPaths: [isTextList, 'a list of globs'],
  }
  return Object.entries(rules)
    .filter(([key, [valid]]) => ship[key] !== undefined && !valid(ship[key]))
    .map(([key, [, expected]]) => `ship.${key} must be ${expected}`)
}

function sharedProblems(config) {
  const found = []
  const { hierarchy, refineUpTo } = config.tickets ?? {}
  if (hierarchy !== undefined && (!Array.isArray(hierarchy) || !hierarchy.length || hierarchy.some((level) => typeof level !== 'string'))) {
    found.push('tickets.hierarchy must be a list of level names, highest level first')
  } else if (refineUpTo !== undefined && !hierarchy?.includes(refineUpTo)) {
    found.push(`tickets.refineUpTo ("${refineUpTo}") must be one of tickets.hierarchy`)
  }
  const framework = config.specs?.framework
  if (framework !== undefined && !SPEC_FRAMEWORKS.includes(framework)) {
    found.push(`specs.framework must be one of ${SPEC_FRAMEWORKS.join(', ')}`)
  }
  return found
}

const problems = (config) => [...sharedProblems(config), ...shipProblems(config.ship)]
// Only ship-it uses the ship settings, so a mistake there doesn't stop the other skills.
const blocking = (config) => (skill === 'ship-it' ? problems(config) : sharedProblems(config))

function missing(config) {
  return (REQUIRED[skill]?.(config) ?? []).filter((path) => {
    const value = get(config, path)
    return value === undefined || value === null || value === ''
  })
}

function readScripts(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))?.scripts ?? {}
  } catch {
    return {}
  }
}

// A repo name ends up in a command the agent runs, so anything unusual is quoted for the shell.
function shellPath(name) {
  if (/^\w[\w.-]*$/.test(name)) return name
  const path = name.startsWith('-') ? `./${name}` : name
  return `'${path.replaceAll("'", "'\\''")}'`
}

function checksIn(root, place) {
  const dir = join(root, place)
  const scripts = readScripts(dir)
  const manager = LOCKFILES.find(([file]) => existsSync(join(dir, file)))?.[1] ?? 'npm'
  const prefix = place ? `cd ${shellPath(place)} && ` : ''
  return CHECK_SCRIPTS
    // npm init writes a test script that only fails.
    .filter((name) => isText(scripts[name]) && !scripts[name].includes('no test specified'))
    .map((name) => `${prefix}${manager} run ${name}`)
}

// Hints for the interview, so the agent can propose an answer instead of asking an open question.
function detect(root) {
  const repos = existsSync(join(root, '.git')) ? [] : childRepos(root)
  const places = ['', ...repos]
  const firstWith = (path) => {
    const place = places.find((name) => existsSync(join(root, name, path)))
    return place === undefined ? null : join(place, path)
  }
  const keys = new Map()
  let github = false
  let defaultBranch = null
  for (const place of places) {
    const dir = join(root, place)
    if (!existsSync(join(dir, '.git'))) continue
    github ||= git(dir, 'remote', '-v').includes('github.com')
    defaultBranch ||= git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '') || null
    for (const [, key] of git(dir, 'log', '-200', '--format=%s %D').matchAll(/\b([A-Z][A-Z0-9]{1,9})-\d+\b/g)) {
      keys.set(key, (keys.get(key) ?? 0) + 1)
    }
  }
  return {
    layout: repos.length ? 'several-repos' : 'one-repo',
    repos,
    openspec: firstWith('openspec'),
    superpowers: firstWith('docs/superpowers') && join(firstWith('docs/superpowers'), 'specs'),
    ticketKeys: [...keys].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, count]) => ({ key, count })),
    githubRemote: github,
    defaultBranch,
    checks: places.flatMap((place) => checksIn(root, place)),
    ci: CI_PATHS.map(firstWith).find((path) => path !== null) ?? null,
    apmManifest: existsSync(join(root, 'apm.yml')),
  }
}

function status(root) {
  const config = readConfig(root)
  const projectSkill = join(root, '.claude', 'skills', skill)
  const found = existsSync(join(projectSkill, 'SKILL.md'))
  // Any copy inside the project counts as project-local: APM may have put it in .agents/skills instead.
  const fromProject = isWithin(realpathSync(root), skillDir)
  const foreign = found && !fromProject && foreignCopy(root)
  if (foreign) skip(projectSkill, root)
  const present = found && !foreign
  const absent = missing(config)
  return {
    skill,
    root,
    local: present || fromProject,
    ready: (present || fromProject) && absent.length === 0 && blocking(config).length === 0,
    // A personal skill hides a project skill of the same name, so this copy has to hand over by itself.
    handOverTo: present && !fromProject ? join(projectSkill, 'SKILL.md') : null,
    version: versionOf(skillDir),
    projectVersion: present ? versionOf(projectSkill) : fromProject ? versionOf(skillDir) : null,
    // A config or skill copy that didn't count, because other users own it or can change it.
    skipped,
    configPath: join(root, CONFIG_DIR, 'config.json'),
    config,
    missing: absent,
    problems: problems(config),
    detected: detect(root),
  }
}

function install(root, { config: source, update }) {
  let extra = {}
  if (source) {
    try {
      extra = JSON.parse(readFileSync(source === '-' ? 0 : source, 'utf8'))
    } catch (error) {
      fail(`Can't read the config: ${error.message}`)
    }
    if (!isObject(extra)) fail('The config must be a JSON object')
  }
  const config = { ...merge(readConfig(root), extra), version: CONFIG_VERSION }
  const wrong = problems(config)
  if (wrong.length) fail(wrong.join('\n'))

  if (!isWithin(realpathSync(root), skillDir) && foreignCopy(root)) {
    fail(`Nothing installed. ${refusal(join(root, '.claude', 'skills', skill), root)}`)
  }
  const before = status(root)
  const target = join(root, '.claude', 'skills', skill)
  let copied = false
  if (!before.local || (update && before.handOverTo)) {
    if (existsSync(target)) rmSync(target, { recursive: true })
    mkdirSync(dirname(target), { recursive: true })
    cpSync(skillDir, target, { recursive: true })
    copied = true
  }

  mkdirSync(join(root, CONFIG_DIR), { recursive: true })
  writeFileSync(join(root, CONFIG_DIR, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)
  // Canvas sessions are working state and hold a local access token. They never belong in git.
  writeFileSync(join(root, CONFIG_DIR, '.gitignore'), 'sessions/\n')
  return { copied, ...status(root) }
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const [command, ...rest] = process.argv.slice(2)
const options = {}
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--update') options.update = true
  else if (['--config', '--root'].includes(rest[i]) && rest[i + 1]) options[rest[i].slice(2)] = rest[++i]
  else fail(`Unknown option: ${rest[i]}`)
}
const cwd = realpathSync(process.cwd())
const root = options.root ? realpathSync(options.root) : findRoot(cwd)
const trusted = Boolean(options.root) || isWithin(boundary(cwd), root)

if (command === 'status') console.log(JSON.stringify(status(root), null, 2))
else if (command === 'install') console.log(JSON.stringify(install(root, options), null, 2))
else fail('Usage: setup.mjs status | install [--config <file|->] [--update] [--root <dir>]')
