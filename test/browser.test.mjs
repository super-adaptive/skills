// The canvas in a real browser: what the team sees and clicks, and what the agent gets back.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, beforeEach, afterEach, test } from 'node:test'
import { chromium } from 'playwright'

const SCRIPT = resolve(import.meta.dirname, '../.apm/skills/refine/scripts/canvas.mjs')
const MERMAID = resolve(import.meta.dirname, '../node_modules/mermaid/dist/mermaid.min.js')
const PROTOTYPE = `<button onclick="this.textContent='Paid'">Pay</button>
<script>fetch('https://example.com').catch(() => { document.body.dataset.network = 'blocked' })
try { parent.document.title } catch { document.body.dataset.parent = 'blocked' }</script>`

let browser
let page
let cwd
let errors
before(async () => { browser = await chromium.launch() })
after(() => browser.close())

const run = (args, input) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', input: input && JSON.stringify(input) })
  assert.equal(status, 0, stderr)
  return JSON.parse(stdout)
}
const apply = (...operations) => run(['apply'], operations)
const events = () => run(['wait', '--timeout', '5']).events

beforeEach(async () => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'browser-')))
  const { url } = run(['start', '--session', 'ABC-1', '--title', 'Guest checkout', '--no-open'])
  page = await browser.newPage({ viewport: { width: 1600, height: 900 }, reducedMotion: 'reduce' })
  errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ path: MERMAID, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto(url)
  apply({ op: 'frame', id: 'f', title: 'Guests' }, { op: 'frame', id: 'g', title: 'Later' })
})
afterEach(async () => {
  await page.close()
  run(['stop'])
  assert.deepEqual(errors, [])
})

const card = (id) => page.locator(`[data-id="${id}"]`)
const question = { op: 'put', id: 'q', frame: 'f', type: 'question', question: 'When do we offer an account?', options: [{ label: 'After paying', recommended: true }, { label: 'Never' }] }

async function onScreen(id) {
  const box = await card(id).boundingBox()
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= 1600 && box.y + box.height <= 900
}

test('the team answers with an option and their own words, and can correct it', async () => {
  apply(question, { op: 'focus', ids: ['q'] })
  const answer = card('q').getByRole('button', { name: 'Answer', exact: true })
  assert.equal(await answer.isDisabled(), true)
  await card('q').getByText('After paying').click()
  await card('q').getByRole('textbox').fill('but only once')
  await answer.click()
  await card('q').getByText('but only once').waitFor()
  assert.equal(await answer.count(), 0)
  assert.deepEqual(events().map((e) => [e.type, e.id, e.selected, e.text]), [['answer', 'q', ['After paying'], 'but only once']])

  await card('q').getByRole('button', { name: 'Change this answer' }).click()
  await card('q').getByText('Never').click()
  await card('q').getByRole('button', { name: 'Answer', exact: true }).click()
  await card('q').getByRole('button', { name: 'Change this answer' }).waitFor()
  const [changed] = events()
  assert.deepEqual([changed.selected, changed.changed], [['Never'], true])
})

test('a half-typed answer survives changes elsewhere on the canvas', async () => {
  apply(question, { op: 'focus', ids: ['q'] })
  await card('q').getByRole('textbox').fill('We think')
  apply({ op: 'put', id: 'n', frame: 'g', type: 'note', markdown: 'New **note**' }, { op: 'focus', ids: ['n'] })
  await card('n').locator('strong').waitFor()
  assert.equal(await card('q').getByRole('textbox').inputValue(), 'We think')
  // Someone is typing, so the view stays and the page offers to go there.
  assert.equal(await onScreen('q'), true)
  await page.locator('#show-me').click()
  assert.equal(await onScreen('n'), true)
})

test('asking for changes needs words; approving does not', async () => {
  apply({ op: 'put', id: 'a', frame: 'f', type: 'approval', title: 'Is this it?', markdown: '- one\n- two' }, { op: 'focus', ids: ['a'] })
  await card('a').getByRole('button', { name: 'Ask for changes' }).click()
  assert.equal(await card('a').getByRole('textbox').evaluate((n) => n === document.activeElement), true)
  await card('a').getByRole('textbox').fill('Leave out two')
  await page.keyboard.press('Control+Enter')
  await card('a').getByText('Changes asked').waitFor()
  assert.deepEqual(events().map((e) => [e.type, e.approved, e.text]), [['approval', false, 'Leave out two']])
})

test('the agent moves the view and the facilitator pans and zooms', async () => {
  apply(question, { op: 'put', id: 'n', frame: 'g', type: 'note', markdown: 'x' }, { op: 'focus', ids: ['q'] })
  await card('q').waitFor()
  assert.equal(await onScreen('q'), true)
  const transform = () => page.locator('#world').evaluate((n) => n.style.transform)
  const first = await transform()
  await page.mouse.move(20, 450)
  await page.mouse.down()
  await page.mouse.move(120, 480)
  await page.mouse.up()
  const panned = await transform()
  assert.notEqual(panned, first)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Control')
  assert.notEqual((await transform()).split('scale')[1], panned.split('scale')[1])
  await page.getByRole('button', { name: 'Show all' }).click()
  assert.equal((await onScreen('q')) && (await onScreen('n')), true)
})

test('diagrams are drawn; a broken one is reported once', async () => {
  apply({ op: 'put', id: 'd', frame: 'f', type: 'diagram', mermaid: 'flowchart LR\n a[Basket] --> b[Pay]' }, { op: 'focus', ids: ['d'] })
  await card('d').locator('svg').getByText('Basket').waitFor()
  apply({ op: 'put', id: 'bad', frame: 'f', type: 'diagram', mermaid: 'flowchart LR\n a[[[ -->' })
  await card('bad').locator('pre').waitFor()
  await page.reload()
  await card('bad').locator('pre').waitFor()
  await page.waitForTimeout(300)
  assert.deepEqual(events().map((e) => [e.type, e.id]), [['diagram-error', 'bad']])
})

test('without access to Mermaid the source is shown and the agent is told to send an SVG', async () => {
  await page.unroute('https://cdn.jsdelivr.net/**')
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort())
  apply({ op: 'put', id: 'd', frame: 'f', type: 'diagram', mermaid: 'flowchart LR\n a --> b' })
  await card('d').locator('pre').waitFor()
  await page.waitForTimeout(200)
  assert.match(events()[0].message, /as "svg" instead/)
})

test('a prototype works on click, cannot reach the network or the page, and Esc gives the canvas back', async () => {
  apply({ op: 'put', id: 'p', frame: 'f', type: 'prototype', title: 'Pay', html: PROTOTYPE }, { op: 'focus', ids: ['p'] })
  await card('p').getByRole('button', { name: /Click to try it/ }).click()
  const inside = page.frameLocator('[data-id="p"] iframe')
  await inside.getByRole('button', { name: 'Pay' }).click()
  await inside.getByRole('button', { name: 'Paid' }).waitFor()
  await inside.locator('body[data-network=blocked][data-parent=blocked]').waitFor()
  await page.keyboard.press('Escape')
  await card('p').getByRole('button', { name: /Click to try it/ }).waitFor()
})

test('text from the team or a ticket never becomes markup', async () => {
  apply({ op: 'put', id: 'n', frame: 'f', type: 'note', title: '<b>t</b>', markdown: '<img src=x onerror=alert(1)> [x](javascript:alert(1))' })
  await card('n').waitFor()
  assert.equal(await card('n').locator('img, b, a').count(), 0)
})

test('the token leaves the address bar and a reload still works', async () => {
  apply(question)
  await card('q').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await page.reload()
  await card('q').waitFor()
})
