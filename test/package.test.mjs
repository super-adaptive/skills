// What APM and the agent need to find the skills: names, descriptions, versions and files that exist.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const root = resolve(import.meta.dirname, '..')
const read = (path) => readFileSync(join(root, path), 'utf8')
const version = read('apm.yml').match(/^version:\s*(\S+)/m)[1]

for (const skill of readdirSync(join(root, '.apm/skills'))) {
  test(`${skill} is a valid skill`, () => {
    const source = read(`.apm/skills/${skill}/SKILL.md`)
    const front = source.match(/^---\n([\s\S]*?)\n---\n/)[1]
    assert.equal(front.match(/^name:\s*(\S+)/m)[1], skill)
    const description = front.match(/^description:\s*(.+)/m)[1]
    assert.ok(description.length > 100 && description.length <= 1024, `description has ${description.length} characters`)
    assert.equal(front.match(/^\s+version:\s*"?([^"\s]+)/m)[1], version)
    assert.ok(source.split('\n').length < 500)
  })

  test(`${skill} only points at files it ships`, () => {
    const folder = join(root, '.apm/skills', skill)
    const texts = ['SKILL.md', ...readdirSync(join(folder, 'references')).map((f) => `references/${f}`)]
    for (const file of texts) {
      const source = readFileSync(join(folder, file), 'utf8')
      for (const [path] of source.matchAll(/(?<![\w/.-])(references|scripts|assets)\/[\w-]+\.\w+/g)) {
        assert.ok(existsSync(join(folder, path)), `${skill}/${file} mentions ${path}`)
      }
    }
  })
}

// Claude Code gives no update while this version stays the same. `apm pack --check-versions` misses it: for an entry with
// source ./ it compares the version at the top of apm.yml with itself.
test('the marketplace offers the version in apm.yml', () => {
  const { plugins } = JSON.parse(read('.claude-plugin/marketplace.json'))
  assert.deepEqual(plugins.map((plugin) => plugin.version), [version])
})

// Claude Code installs what a lockfile in the plugin root asks for, on the machine of everyone who installs the plugin.
test('the plugin brings no npm dependencies', () => {
  const manifest = JSON.parse(read('package.json'))
  assert.deepEqual(Object.keys(manifest).filter((key) => /dependencies$/i.test(key)), [])
  const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb']
  assert.deepEqual(lockfiles.filter((file) => existsSync(join(root, file))), [])
})

test('the pinned Mermaid hash is the one of the published file', () => {
  const page = read('.apm/skills/refine/assets/canvas.js')
  const hash = createHash('sha384').update(readFileSync(join(root, 'test/node_modules/mermaid/dist/mermaid.min.js'))).digest('base64')
  assert.ok(page.includes(`sha384-${hash}`))
})

test('ship-it writes the pending file the retrospective reads', () => {
  const keys = (path) => Object.keys(JSON.parse(read(path).match(/```json\n([\s\S]*?)```/)[1]))
  const written = keys('.apm/skills/ship-it/references/finishing.md')
  assert.deepEqual(written, keys('.apm/skills/retrospective/references/delivery-integration.md'))
})
