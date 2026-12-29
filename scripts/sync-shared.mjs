// Copies shared/ into every skill. A skill is installed as a folder of its own, so it can't reach outside it.
//   node scripts/sync-shared.mjs          copy
//   node scripts/sync-shared.mjs --check  fail when a copy differs
import { cpSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const skills = readdirSync(join(root, '.apm/skills'))
const files = readdirSync(join(root, 'shared'), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(join(root, 'shared').length + 1))

const read = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

let stale = 0
for (const skill of skills) {
  for (const file of files) {
    const from = join(root, 'shared', file)
    const to = join(root, '.apm/skills', skill, file)
    if (read(from) === read(to)) continue
    stale++
    if (process.argv.includes('--check')) console.error(`Out of date: .apm/skills/${skill}/${file}. Run: npm run sync`)
    else {
      cpSync(from, to)
      console.log(`Copied ${file} to ${skill}`)
    }
  }
}
if (stale && process.argv.includes('--check')) process.exit(1)
