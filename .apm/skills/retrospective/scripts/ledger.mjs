#!/usr/bin/env node
// The friction ledger: one entry per recurring friction, with every occurrence and its evidence. Counting and thresholds
// live here and not in the model, so that what gets proposed is reproducible.
//
//   node ledger.mjs list                      key, primitive, scope, count and status of every entry
//   node ledger.mjs add --file findings.json  add findings (a JSON array); one occurrence per run per key
//   node ledger.mjs due                       entries that crossed their threshold and need action (JSON)
//   node ledger.mjs set <key> <status> [--ref <url or key>] [--note <text>]
//   node ledger.mjs stats                     how good the retrospective is: applied and rejected per primitive
//
// Storage: $RETRO_HOME/ledger.json, default ~/.claude/retrospective. It is personal and spans projects, so that a
// friction seen in a second project is noticed. Optional $RETRO_HOME/config.json:
//   { "thresholds": { "hook": 2 }, "minTickets": { "skill": 2 } }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DEFAULT_THRESHOLDS = {
  'claude-md': 1,
  rule: 1,
  allowlist: 1,
  docs: 1,
  'skill-edit': 2,
  'refine-rubric': 2,
  hook: 2,
  script: 3,
  skill: 3,
  workflow: 3,
}
const DEFAULT_MIN_TICKETS = { script: 2, skill: 2, workflow: 2 }
const PRIMITIVES = Object.keys(DEFAULT_THRESHOLDS)
const SCOPES = ['project', 'global', 'pipeline']
const STATUSES = ['watching', 'pr-open', 'ticketed', 'applied', 'rejected']

const home = (process.env.RETRO_HOME ?? join(homedir(), '.claude', 'retrospective')).replace(/^~/, homedir())
const ledgerPath = join(home, 'ledger.json')
const configPath = join(home, 'config.json')

function die(message) {
  console.error(`ledger: ${message}`)
  process.exit(2)
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    die(`${path} is not valid JSON: ${error.message}`)
  }
}

const config = readJson(configPath, {})
const thresholds = { ...DEFAULT_THRESHOLDS, ...(config.thresholds ?? {}) }
const minTickets = { ...DEFAULT_MIN_TICKETS, ...(config.minTickets ?? {}) }

const load = () => readJson(ledgerPath, [])

function save(entries) {
  mkdirSync(home, { recursive: true })
  entries.sort((a, b) => a.key.localeCompare(b.key))
  writeFileSync(ledgerPath, `${JSON.stringify(entries, null, 2)}\n`)
}

const distinctTickets = (entry) => new Set(entry.occurrences.flatMap((o) => o.tickets)).size

function isDue(entry) {
  const count = entry.occurrences.length
  const threshold = thresholds[entry.primitive] ?? 3
  if (entry.status === 'watching') return count >= threshold && distinctTickets(entry) >= (minTickets[entry.primitive] ?? 1)
  // A rejected idea only comes back once its evidence has doubled since the rejection.
  if (entry.status === 'rejected') return count >= Math.max(threshold, (entry.rejectedAtCount ?? count) * 2)
  return false
}

const [command, ...rest] = process.argv.slice(2)
const flag = (name) => {
  const i = rest.indexOf(`--${name}`)
  return i >= 0 ? rest[i + 1] : undefined
}
const now = new Date().toISOString()

switch (command) {
  case 'list': {
    for (const e of load()) {
      console.log([e.key, e.primitive, e.scope, `${e.occurrences.length}x/${distinctTickets(e)}t`, e.status, e.summary].join(' | '))
    }
    break
  }

  case 'add': {
    const findings = readJson(flag('file') ?? die('add needs --file findings.json'), null)
    if (!Array.isArray(findings)) die('the findings file must hold a JSON array')
    const entries = load()
    let added = 0
    let recurring = 0
    for (const f of findings) {
      if (!f.key || !/^[a-z0-9][a-z0-9-]*$/.test(f.key)) die(`invalid key "${f.key}": use kebab-case`)
      if (!PRIMITIVES.includes(f.primitive)) die(`unknown primitive "${f.primitive}" for ${f.key}`)
      if (!SCOPES.includes(f.scope)) die(`unknown scope "${f.scope}" for ${f.key}`)
      if (!f.runId) die(`finding ${f.key} has no runId`)
      if (!Array.isArray(f.evidence) || !f.evidence.length) die(`finding ${f.key} has no evidence`)
    }
    for (const f of findings) {
      const occurrence = { runId: f.runId, date: now.slice(0, 10), project: f.project, tickets: f.tickets ?? [], evidence: f.evidence.slice(0, 5) }
      const existing = entries.find((e) => e.key === f.key)
      if (!existing) {
        const { key, family, primitive, scope, summary, proposal } = f
        entries.push({ key, family, primitive, scope, summary, proposal, status: 'watching', occurrences: [occurrence], updatedAt: now })
        added++
      } else if (!existing.occurrences.some((o) => o.runId === f.runId)) {
        existing.occurrences.push(occurrence)
        existing.summary = f.summary || existing.summary
        existing.proposal = f.proposal || existing.proposal
        // A friction seen in a second project is no longer about one project.
        if (existing.scope === 'project' && new Set(existing.occurrences.map((o) => o.project)).size > 1) existing.scope = 'global'
        existing.updatedAt = now
        recurring++
      }
    }
    save(entries)
    console.log(`ledger: ${added} new, ${recurring} recurring, ${entries.filter(isDue).length} due`)
    break
  }

  case 'due': {
    console.log(JSON.stringify(load().filter(isDue), null, 2))
    break
  }

  case 'set': {
    const [key, status] = rest
    if (!key || !STATUSES.includes(status)) die(`usage: set <key> <${STATUSES.join('|')}> [--ref x] [--note y]`)
    const entries = load()
    const entry = entries.find((e) => e.key === key) ?? die(`no entry "${key}"`)
    entry.status = status
    if (status === 'rejected') entry.rejectedAtCount = entry.occurrences.length
    if (flag('ref')) entry.ref = flag('ref')
    if (flag('note')) entry.note = flag('note')
    entry.updatedAt = now
    save(entries)
    console.log(`ledger: ${key} -> ${status}`)
    break
  }

  case 'stats': {
    const rows = {}
    for (const e of load()) {
      rows[e.primitive] ??= Object.fromEntries(STATUSES.map((s) => [s, 0]))
      rows[e.primitive][e.status]++
    }
    console.log('primitive | watching | open | applied | rejected | precision')
    for (const [primitive, r] of Object.entries(rows)) {
      const decided = r.applied + r.rejected
      const precision = decided ? `${Math.round((r.applied / decided) * 100)}%` : '-'
      console.log(`${primitive} | ${r.watching} | ${r['pr-open'] + r.ticketed} | ${r.applied} | ${r.rejected} | ${precision}`)
    }
    break
  }

  default:
    die('usage: ledger.mjs list | add --file <findings.json> | due | set <key> <status> | stats')
}
