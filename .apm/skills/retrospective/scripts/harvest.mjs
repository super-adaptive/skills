#!/usr/bin/env node
// Finds friction signals in the Claude Code transcripts (and optionally the git history) of one delivery run.
// Deterministic on purpose: this script finds and counts, the model interprets.
//
//   node harvest.mjs --tickets ABC-1,ABC-2 [--branches feat/abc-1-x,...] [--since 2026-11-18]
//     [--repo /path/to/repo --git-range <before>..<after>] [--projects-dir ~/.claude/projects] [--out harvest.json]
//
// No dependencies: Node built-ins only.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const EXCERPT = 240
const FAIL_LOOP_MIN = 3
const CHURN_MIN = 5
const CONTEXT_WINDOW_TOOLS = 20
const NGRAM = 3

// Hints only. The model decides what a message really is.
const CORRECTION_RE =
  /\b(nee|niet|stop|fout|verkeerd|gebruik|liever|juist|eigenlijk|no|don'?t|wrong|instead|actually|use|never|always)\b/i
const INTERRUPT_RE = /\[Request interrupted by user/
const PERMISSION_RE =
  /(haven'?t granted it yet|permission(s)? (to use|denied|required)|doesn'?t want to proceed|requires approval|not in the allowed tools)/i
const HOOK_RE = /hook[^\n]{0,80}(block|denied|error|fail)/i
const COMPACT_RE = /This session is being continued from a previous conversation/
const SKIP_HUMAN_RE = /^\s*(<command-|<local-command|<system-reminder>|Caveat:)/
// The phase of a session is the first skill or slash command the user started it with.
const PHASE_RE = /(?:<command-name>|^)\s*\/([a-z][\w:-]*)/m
const OWN_PHASES = new Set(['retrospective', 'retro'])
const AGENT_COMMIT_RE = /(Co-Authored-By:\s*Claude|Generated with \[Claude Code\])/i

function parseArgs(argv) {
  const get = (name) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const list = (value) => (value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [])
  const tickets = list(get('tickets'))
  if (!tickets.length) {
    console.error('harvest: --tickets is required (comma separated ticket keys)')
    process.exit(2)
  }
  const since = get('since') ? new Date(get('since')) : new Date(Date.now() - 30 * 24 * 3600 * 1000)
  return {
    tickets,
    branches: list(get('branches')),
    since,
    projectsDir: (get('projects-dir') ?? join(homedir(), '.claude', 'projects')).replace(/^~/, homedir()),
    repo: get('repo'),
    gitRange: get('git-range'),
    out: get('out'),
  }
}

function walkJsonl(dir, depth = 3) {
  if (!existsSync(dir) || depth < 0) return []
  const found = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    let stat
    try {
      stat = statSync(path)
    } catch {
      continue
    }
    if (stat.isDirectory()) found.push(...walkJsonl(path, depth - 1))
    else if (name.endsWith('.jsonl')) found.push(path)
  }
  return found
}

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      if (block.type === 'text') return block.text ?? ''
      if (block.type === 'tool_result') return textOf(block.content)
      return ''
    })
    .join('\n')
}

function clip(text) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT)}…` : flat
}

// "FOO=1 pnpm vitest run src/a.test.ts && ..." becomes "pnpm vitest": the command, not its arguments.
function normCmd(command) {
  const first = (command ?? '').trim().split('\n')[0].split(/\s*(?:&&|\|\||;|\|)\s*/)[0]
  const kept = []
  for (const token of first.split(/\s+/)) {
    if (!token || /^[A-Z_][A-Z0-9_]*=/.test(token) || token.startsWith('-')) continue
    kept.push(token.replace(/['"]/g, '').replace(/\d+/g, 'N'))
    if (kept.length === 2) break
  }
  return kept.join(' ')
}

function minutesBetween(a, b) {
  const minutes = (Date.parse(b) - Date.parse(a)) / 60000
  return Number.isFinite(minutes) ? Math.round(minutes * 10) / 10 : 0
}

const round = (n) => Math.round(n * 10) / 10

function hasToolResult(entry) {
  const content = entry?.message?.content
  return Array.isArray(content) && content.some((block) => block?.type === 'tool_result')
}

const args = parseArgs(process.argv.slice(2))
const needles = [...args.tickets, ...args.branches].map((s) => s.toLowerCase())

const sessions = []
const corrections = []
const interrupts = []
const permissionDenials = []
const hookBlocks = []
const compactions = []
const questionsToUser = []
const toolErrors = new Map()
const failLoops = []
const ngramSessions = new Map()
const readSessions = new Map()
const churn = new Map()

const files = walkJsonl(args.projectsDir).filter((file) => {
  try {
    return statSync(file).mtime >= args.since
  } catch {
    return false
  }
})

for (const file of files) {
  const raw = readFileSync(file, 'utf8')
  const lower = raw.toLowerCase()
  if (!needles.some((needle) => lower.includes(needle))) continue

  const entries = []
  raw.split('\n').forEach((text, i) => {
    if (!text.trim()) return
    try {
      entries.push({ e: JSON.parse(text), line: i + 1 })
    } catch {
      // a half-written last line, or not a transcript line
    }
  })
  if (!entries.length) continue

  const sessionId = entries.find((x) => x.e.sessionId)?.e.sessionId ?? file
  const firstHuman = entries.find((x) => x.e.type === 'user' && !x.e.isMeta && !hasToolResult(x.e))
  const phase = (textOf(firstHuman?.e.message?.content).match(PHASE_RE)?.[1] ?? 'other').toLowerCase()
  // Never analyse a retrospective session itself.
  if (OWN_PHASES.has(phase.split(':').pop())) continue

  const stamps = entries.map((x) => x.e.timestamp).filter(Boolean)
  const info = {
    id: sessionId,
    file,
    phase,
    cwd: entries.find((x) => x.e.cwd)?.e.cwd ?? '',
    branch: entries.find((x) => x.e.gitBranch)?.e.gitBranch ?? '',
    sidechain: entries.some((x) => x.e.isSidechain === true),
    start: stamps[0] ?? '',
    end: stamps.at(-1) ?? '',
    durationMin: stamps.length ? minutesBetween(stamps[0], stamps.at(-1)) : 0,
    tokensIn: 0,
    tokensOut: 0,
    humanWaitMin: 0,
  }

  const seenMessages = new Set()
  const toolUses = new Map()
  const failStreak = new Map()
  const commands = []
  let toolCount = 0
  let editedYet = false
  let humanCount = 0
  let lastAssistantAt = ''

  for (const { e, line } of entries) {
    const ref = { session: sessionId, file, line, ts: e.timestamp ?? '' }

    if (e.type === 'system' && (e.subtype === 'compact_boundary' || COMPACT_RE.test(textOf(e.content)))) {
      compactions.push(ref)
      continue
    }

    if (e.type === 'assistant') {
      const message = e.message ?? {}
      // One API message is spread over several transcript lines; count its usage once.
      if (message.id && !seenMessages.has(message.id)) {
        seenMessages.add(message.id)
        const usage = message.usage ?? {}
        info.tokensIn += (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
        info.tokensOut += usage.output_tokens ?? 0
      }
      lastAssistantAt = e.timestamp ?? lastAssistantAt
      for (const block of Array.isArray(message.content) ? message.content : []) {
        if (block?.type !== 'tool_use') continue
        toolCount++
        const name = block.name ?? ''
        const input = block.input ?? {}
        toolUses.set(block.id, { name, input })

        if (name === 'Bash') {
          const key = normCmd(input.command)
          if (key && commands.at(-1) !== key) commands.push(key)
        }
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) {
          editedYet = true
          const path = input.file_path ?? input.notebook_path
          if (path) {
            const c = churn.get(path) ?? { file: path, total: 0, perSession: {} }
            c.total++
            c.perSession[sessionId] = (c.perSession[sessionId] ?? 0) + 1
            churn.set(path, c)
          }
        }
        if (name === 'Read' && !editedYet && toolCount <= CONTEXT_WINDOW_TOOLS && input.file_path) {
          const seen = readSessions.get(input.file_path) ?? new Set()
          seen.add(sessionId)
          readSessions.set(input.file_path, seen)
        }
        if (name === 'AskUserQuestion' && Array.isArray(input.questions)) {
          for (const q of input.questions) questionsToUser.push({ ...ref, question: clip(q?.question ?? '') })
        }
      }
      continue
    }

    if (e.type !== 'user') continue

    if (hasToolResult(e)) {
      for (const block of e.message.content) {
        if (block?.type !== 'tool_result') continue
        const use = toolUses.get(block.tool_use_id)
        const tool = use?.name ?? 'unknown'
        const output = textOf(block.content)
        const failed = block.is_error === true
        const at = { ...ref, excerpt: clip(output) }

        if (PERMISSION_RE.test(output)) {
          permissionDenials.push({ ...at, tool, command: use?.input?.command ? clip(use.input.command) : undefined })
        } else if (HOOK_RE.test(output)) {
          hookBlocks.push({ ...at, tool })
        } else if (failed) {
          const key = `${tool}: ${clip(output.split('\n')[0] ?? '').replace(/\d+/g, 'N').slice(0, 80)}`
          const t = toolErrors.get(key) ?? { tool, key, count: 0, examples: [] }
          t.count++
          if (t.examples.length < 3) t.examples.push(at)
          toolErrors.set(key, t)
        }

        if (tool === 'Bash' && use) {
          const command = normCmd(use.input.command)
          if (!command) continue
          const streak = failStreak.get(command)
          if (failed) failStreak.set(command, streak ? { ...streak, n: streak.n + 1, last: at } : { n: 1, first: at, last: at })
          else if (streak) {
            if (streak.n >= FAIL_LOOP_MIN) failLoops.push({ session: sessionId, command, streak: streak.n, first: streak.first, last: streak.last })
            failStreak.delete(command)
          }
        }
      }
      continue
    }

    if (e.isMeta) continue
    const text = textOf(e.message?.content)
    if (!text.trim()) continue
    if (/^\s*<command-(name|message)>/.test(text)) {
      humanCount++ // a slash command the user typed counts as a prompt
      continue
    }
    if (SKIP_HUMAN_RE.test(text)) continue
    humanCount++
    if (lastAssistantAt && e.timestamp) info.humanWaitMin += Math.max(0, minutesBetween(lastAssistantAt, e.timestamp))
    if (INTERRUPT_RE.test(text)) {
      interrupts.push({ ...ref, excerpt: clip(text), phase })
      continue
    }
    if (humanCount === 1) continue // the opening prompt is not a correction
    corrections.push({ ...ref, excerpt: clip(text), likelyCorrection: CORRECTION_RE.test(text), phase })
  }

  for (const [command, streak] of failStreak) {
    if (streak.n >= FAIL_LOOP_MIN) failLoops.push({ session: sessionId, command, streak: streak.n, first: streak.first, last: streak.last })
  }
  for (let i = 0; i + NGRAM <= commands.length; i++) {
    const gram = commands.slice(i, i + NGRAM).join('  →  ')
    const seen = ngramSessions.get(gram) ?? new Set()
    seen.add(sessionId)
    ngramSessions.set(gram, seen)
  }
  info.humanWaitMin = round(info.humanWaitMin)
  sessions.push(info)
}

// Commits in the run's range that no agent made: work someone did by hand, and could perhaps automate.
const humanCommits = []
let gitError
if (args.repo && args.gitRange) {
  try {
    const git = (...a) => execFileSync('git', ['-C', args.repo, ...a], { encoding: 'utf8' })
    for (const record of git('log', '--format=%H%x1f%an%x1f%s%x1f%b%x1e', args.gitRange).split('\x1e')) {
      const [sha, author, subject, body] = record.trim().split('\x1f')
      if (!sha || AGENT_COMMIT_RE.test(`${subject}\n${body ?? ''}`)) continue
      const changed = git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean)
      humanCommits.push({ sha: sha.slice(0, 10), author, subject, files: changed })
    }
  } catch (error) {
    gitError = String(error?.message ?? error).slice(0, 200)
  }
}

const mainSessions = sessions.filter((s) => !s.sidechain).length || 1
const byPhase = {}
for (const s of sessions) {
  const p = (byPhase[s.phase] ??= { sessions: 0, minutes: 0, tokensIn: 0, tokensOut: 0, humanWaitMin: 0 })
  p.sessions++
  p.minutes = round(p.minutes + s.durationMin)
  p.tokensIn += s.tokensIn
  p.tokensOut += s.tokensOut
  p.humanWaitMin = round(p.humanWaitMin + s.humanWaitMin)
}

const result = {
  run: {
    tickets: args.tickets,
    branches: args.branches,
    since: args.since.toISOString(),
    generatedAt: new Date().toISOString(),
    sessionCount: sessions.length,
    sessions,
    gitError,
  },
  signals: {
    corrections,
    interrupts,
    questionsToUser,
    humanCommits,
    repeatedSequences: [...ngramSessions]
      .filter(([, seen]) => seen.size >= 2)
      .map(([sequence, seen]) => ({ sequence, sessions: seen.size }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 20),
    contextDiscovery: [...readSessions]
      .filter(([, seen]) => seen.size >= 2 && seen.size / mainSessions >= 0.4)
      .map(([path, seen]) => ({ file: path, sessions: seen.size, share: Math.round((seen.size / mainSessions) * 100) / 100 }))
      .sort((a, b) => b.sessions - a.sessions),
    failLoops,
    toolErrors: [...toolErrors.values()].sort((a, b) => b.count - a.count).slice(0, 25),
    churn: [...churn.values()]
      .filter((c) => Object.values(c.perSession).some((n) => n >= CHURN_MIN))
      .sort((a, b) => b.total - a.total),
    permissionDenials,
    hookBlocks,
    compactions,
  },
  metrics: { byPhase },
}

const json = JSON.stringify(result, null, 2)
if (args.out) {
  writeFileSync(args.out, json)
  const s = result.signals
  console.log(
    `harvest: ${sessions.length} sessions, ${s.corrections.length} mid-run messages, ${s.interrupts.length} interrupts, ` +
      `${s.failLoops.length} fail loops, ${s.permissionDenials.length} permission denials, ${s.humanCommits.length} human commits -> ${args.out}`,
  )
} else {
  console.log(json)
}
