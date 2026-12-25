// The page side of the canvas. It draws the state the server streams, keeps the viewport, and sends back what the team
// answers. Frames lie side by side and stack their elements, so neither the agent nor this page works out coordinates.
'use strict'

const MERMAID = {
  src: 'https://cdn.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js',
  integrity: 'sha384-TxQHtmX41zT7+Usuq2Lc2q3Scx8O5jnvSSzQp9Gc4i6ikEsihcZ8gi3eLehP3b5F',
}
const TEXTS = {
  en: {
    listening: 'Waiting for your answer', working: 'The agent is working', away: 'No connection to the agent', ended: 'This session has ended',
    say: 'Tell the agent something', send: 'Send', fit: 'Show all', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
    showMe: 'The agent is pointing at something. Show it', own: 'Or put it in your own words', ownOnly: 'Your answer', submit: 'Answer',
    approve: 'Approve', changes: 'Ask for changes', whatChanges: 'What should change?', approved: 'Approved', changesAsked: 'Changes asked',
    again: 'Change this answer', suggested: 'suggested', start: 'You started here', level: 'Refining here', tryIt: 'Click to try it, Esc to stop',
  },
  nl: {
    listening: 'Wacht op jullie antwoord', working: 'De agent is bezig', away: 'Geen verbinding met de agent', ended: 'Deze sessie is afgelopen',
    say: 'Zeg iets tegen de agent', send: 'Verstuur', fit: 'Toon alles', zoomIn: 'Inzoomen', zoomOut: 'Uitzoomen',
    showMe: 'De agent wijst iets aan. Toon het', own: 'Of zeg het in je eigen woorden', ownOnly: 'Jullie antwoord', submit: 'Antwoord',
    approve: 'Akkoord', changes: 'Vraag aanpassing', whatChanges: 'Wat moet er anders?', approved: 'Akkoord', changesAsked: 'Aanpassing gevraagd',
    again: 'Wijzig dit antwoord', suggested: 'voorstel', start: 'Hier begonnen jullie', level: 'Hier refinen we', tryIt: 'Klik om te proberen, Esc om te stoppen',
  },
}
const WIDTHS = { note: 580, tickets: 640, diagram: 900, prototype: 1100, question: 680, approval: 680 }

const $ = (id) => document.getElementById(id)
const viewport = $('viewport')
const world = $('world')
let state = null
let t = TEXTS.en

// The token arrives behind the #, which never travels to a server. It is taken out of the address bar because that
// bar is usually on a shared screen, and kept for a reload of this tab.
const token = location.hash.slice(1) || sessionStorage.getItem('token')
if (location.hash) {
  sessionStorage.setItem('token', token)
  history.replaceState(null, '', '/')
}

async function send(event) {
  const response = await fetch('/api/event', {
    method: 'POST',
    headers: { 'x-canvas-token': token, 'content-type': 'application/json' },
    body: JSON.stringify(event),
  })
  if (!response.ok) throw new Error((await response.json()).error)
}

function make(tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'class') node.className = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false))
  return node
}

// ---------------------------------------------------------------- markdown (escaped first, then a small safe subset)

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function inline(source) {
  const codes = []
  return escapeHtml(source)
    .replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${codes[index]}</code>`)
}

function markdown(source) {
  const lines = source.replace(/\r/g, '').replace(/\u0000/g, '').split('\n')
  const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => inline(cell.trim()))
  const LIST = /^\s*([-*]|\d+[.)])\s+/
  let html = ''
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    const heading = line.match(/^(#{1,4})\s+(.*)/)
    if (!line.trim()) i++
    else if (line.startsWith('```')) {
      const body = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) body.push(lines[i])
      i++
      html += `<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`
    } else if (heading) {
      const level = Math.min(heading[1].length + 2, 5)
      html += `<h${level}>${inline(heading[2])}</h${level}>`
      i++
    } else if (LIST.test(line)) {
      const tag = /^\s*\d/.test(line) ? 'ol' : 'ul'
      html += `<${tag}>`
      while (i < lines.length && LIST.test(lines[i])) {
        let item = lines[i++].replace(LIST, '')
        while (i < lines.length && /^\s+\S/.test(lines[i]) && !LIST.test(lines[i])) item += ` ${lines[i++].trim()}`
        html += `<li>${inline(item)}</li>`
      }
      html += `</${tag}>`
    } else if (line.includes('|') && /^\s*\|?\s*:?-+/.test(lines[i + 1] ?? '')) {
      html += `<table><thead><tr>${cells(line).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) html += `<tr>${cells(lines[i]).map((c) => `<td>${c}</td>`).join('')}</tr>`
      html += '</tbody></table>'
    } else {
      const body = []
      while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && !/^(#{1,4}\s|```)/.test(lines[i])) body.push(lines[i++])
      html += `<p>${inline(body.join('\n')).replace(/\n/g, '<br>')}</p>`
    }
  }
  return html
}

function prose(source, extra = '') {
  const node = make('div', { class: `prose ${extra}` })
  node.innerHTML = markdown(source)
  return node
}

// ---------------------------------------------------------------- elements

const draw = {
  note: (e) => [e.title && make('h3', {}, e.title), prose(e.markdown)],

  tickets(e) {
    const list = (items) => make('ul', {}, ...items.map((ticket) => {
      const level = ticket.key === e.level
      const start = ticket.key === e.start
      return make('li', {},
        make('div', { class: `ticket ${start ? 'start' : ''} ${level ? 'level' : ''}` },
          make('span', { class: 'meta' }, [ticket.type, ticket.key, ticket.status].filter(Boolean).join(' · ')),
          make('span', { class: 'name' }, ticket.title),
          (level || start) && make('span', { class: 'mark' }, level ? t.level : t.start)),
        ticket.children?.length ? list(ticket.children) : null)
    }))
    return [e.title && make('h3', {}, e.title), list(e.items)]
  },

  diagram(e) {
    const drawing = make('div', { class: 'drawing' })
    if (e.svg) {
      const source = /^<svg[^>]*\sxmlns=/.test(e.svg.trim()) ? e.svg.trim() : e.svg.trim().replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"')
      // As an image, so a script inside the drawing never runs.
      drawing.append(make('img', { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`, alt: e.caption ?? e.title ?? '' }))
    } else drawMermaid(e, drawing)
    return [e.title && make('h3', {}, e.title), drawing, e.caption && make('p', { class: 'caption' }, e.caption)]
  },

  prototype(e, node) {
    const frame = make('iframe', { src: `/prototype/${encodeURIComponent(e.id)}?key=${state.viewKey}&rev=${e.rev}`, sandbox: 'allow-scripts allow-forms allow-modals', title: e.title ?? e.id, style: `height:${Number(e.height) || 700}px` })
    // The cover lets the canvas pan and zoom across the prototype until someone wants to use it.
    const cover = make('button', { class: 'cover', type: 'button', onclick: () => activate(node) }, make('span', {}, t.tryIt))
    return [make('h3', {}, e.title ?? e.id), make('div', { class: 'screen' }, frame, cover)]
  },

  question: (e, node) => ask(e, node),
  approval: (e, node) => ask(e, node),
}

function activate(node) {
  for (const other of document.querySelectorAll('.prototype.live')) {
    other.classList.remove('live')
    other.querySelector('.cover').hidden = false
  }
  if (!node) return
  node.classList.add('live')
  node.querySelector('.cover').hidden = true
  node.querySelector('iframe').focus()
}

let mermaidLoading = null
function loadMermaid() {
  mermaidLoading ??= new Promise((done, failed) => {
    const script = make('script', { src: MERMAID.src, integrity: MERMAID.integrity, crossorigin: 'anonymous' })
    script.onload = () => {
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: { fontFamily: 'system-ui, sans-serif', fontSize: '20px', primaryColor: '#fff4d6', primaryTextColor: '#1d2330', primaryBorderColor: '#1d2330', lineColor: '#1d2330' },
      })
      done(window.mermaid)
    }
    script.onerror = () => {
      mermaidLoading = null
      failed(new Error('Mermaid could not be loaded in this browser (no access to cdn.jsdelivr.net). Send this diagram as "svg" instead.'))
    }
    document.head.append(script)
  })
  return mermaidLoading
}

let drawings = 0
async function drawMermaid(e, target) {
  try {
    const mermaid = await loadMermaid()
    const { svg } = await mermaid.render(`drawing-${++drawings}`, e.mermaid)
    target.innerHTML = svg
  } catch (error) {
    target.replaceChildren(make('pre', {}, e.mermaid))
    send({ type: 'diagram-error', id: e.id, rev: e.rev, message: error.message }).catch(() => {})
  }
  catchUp()
}

const reopened = new Set()

function ask(e, node) {
  const approval = e.type === 'approval'
  const open = !e.answer || reopened.has(e.id)
  node.classList.add('ask', open ? 'open' : 'done')
  const head = [
    (e.header ?? null) && make('p', { class: 'header' }, e.header),
    make('h3', { class: 'question' }, approval ? e.title : e.question),
    e.markdown && prose(e.markdown, 'context'),
  ]
  if (!open) {
    const { selected = [], text, approved } = e.answer
    const given = approval ? [approved ? t.approved : t.changesAsked, text] : [selected.join(', '), text]
    return [...head,
      make('p', { class: `given ${approval && !approved ? 'change' : ''}` }, given.filter(Boolean).join('\n')),
      make('button', { class: 'again', type: 'button', onclick: () => { reopened.add(e.id); redraw(e.id) } }, t.again)]
  }

  const problem = make('p', { class: 'problem', role: 'alert', hidden: true })
  const words = make('textarea', { rows: 1, 'aria-label': approval ? t.whatChanges : t.own, placeholder: approval ? t.whatChanges : e.options.length ? t.own : t.ownOnly })
  const options = (e.options ?? []).map((option) => make('label', { class: 'option' },
    make('input', { type: e.multi ? 'checkbox' : 'radio', name: `q-${e.id}`, value: option.label, checked: e.answer?.selected?.includes(option.label) }),
    make('span', { class: 'label' }, option.label, option.recommended && make('span', { class: 'suggested' }, t.suggested)),
    option.description && make('span', { class: 'why' }, option.description)))
  words.value = e.answer?.text ?? ''

  const picked = () => options.map((o) => o.querySelector('input')).filter((i) => i.checked).map((i) => i.value)
  const submit = async (answer) => {
    buttons.forEach((b) => { b.disabled = true })
    try {
      await send({ type: 'answer', id: e.id, rev: e.rev, text: words.value, ...answer })
      reopened.delete(e.id)
      redraw(e.id)
    } catch (error) {
      problem.textContent = error.message
      problem.hidden = false
      buttons.forEach((b) => { b.disabled = false })
      check()
    }
  }
  const buttons = approval
    ? [make('button', { type: 'button', onclick: () => submit({ approved: true }) }, t.approve),
       make('button', { type: 'button', class: 'second', onclick: () => (words.value.trim() ? submit({ approved: false }) : words.focus()) }, t.changes)]
    : [make('button', { type: 'button', onclick: () => submit({ selected: picked() }) }, t.submit)]
  const check = () => { if (!approval) buttons[0].disabled = !picked().length && !words.value.trim() }
  check()

  return [...head,
    options.length > 0 && make('fieldset', { 'aria-label': e.question, onchange: check }, ...options),
    words, make('div', { class: 'actions' }, ...buttons), problem].map((child) => {
    if (child === words) {
      words.addEventListener('input', check)
      words.addEventListener('keydown', (key) => {
        if (key.key !== 'Enter' || !(key.metaKey || key.ctrlKey) || buttons[0].disabled) return
        // In an approval, written words mean changes, never a silent yes.
        if (approval && words.value.trim()) buttons[1].click()
        else buttons[0].click()
      })
    }
    return child
  })
}

// ---------------------------------------------------------------- drawing the state

const drawn = new Map()

function element(e) {
  const signature = JSON.stringify([e.rev, e.answer ?? null, state.viewKey, reopened.has(e.id)])
  const known = drawn.get(e.id)
  if (known?.signature === signature) return known.node
  const node = make('article', { class: `element ${e.type}`, 'data-id': e.id, style: `width:${Number(e.width) || WIDTHS[e.type]}px` })
  drawn.set(e.id, { signature, node })
  node.append(...draw[e.type](e, node).filter(Boolean))
  return node
}

// Leaves a node that is already in place alone: moving it would reload an iframe and drop the text cursor.
function arrange(parent, nodes) {
  for (const child of [...parent.children]) if (!nodes.includes(child)) child.remove()
  nodes.forEach((node, index) => { if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null) })
}

function render() {
  for (const id of drawn.keys()) if (!state.elements.some((e) => e.id === id)) drawn.delete(id)
  arrange(world, state.frames.map((f) => {
    const id = `frame-${f.id}`
    const node = $(id) ?? make('section', { class: 'frame', id, 'data-id': f.id }, make('h2'), make('div', { class: 'stack' }))
    node.firstChild.textContent = f.title
    arrange(node.lastChild, state.elements.filter((e) => e.frame === f.id).map(element))
    return node
  }))
  document.title = state.title
  $('title').textContent = state.title
  setAgent(state.listening ? 'listening' : 'working')
}

function redraw(id) {
  drawn.delete(id)
  render()
}

function setAgent(mode) {
  $('agent').className = mode
  $('agent-text').textContent = mode === 'working' ? state?.status || t.working : t[mode]
}

// ---------------------------------------------------------------- viewport

const MARGIN = 60
const BAR = 90
let view = { x: MARGIN, y: MARGIN, scale: 1 }
let shownView = 0
let lastTouch = 0
let target = null

function place(next, animate = false) {
  view = next
  world.classList.toggle('moving', animate)
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
  const dot = 26 * view.scale * (view.scale < 0.5 ? 2 : 1)
  viewport.style.backgroundSize = `${dot}px ${dot}px`
  viewport.style.backgroundPosition = `${view.x}px ${view.y}px`
}

// Offsets within the world, so the result doesn't depend on the current zoom or a running animation.
function boxOf(node) {
  let x = 0
  let y = 0
  for (let n = node; n && n !== world; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop }
  return { left: x, top: y, right: x + node.offsetWidth, bottom: y + node.offsetHeight }
}

function show(ids, animate = true) {
  const nodes = [...(ids === 'all' ? world.children : world.querySelectorAll('[data-id]'))].filter((n) => ids === 'all' || ids.includes(n.dataset.id))
  if (!nodes.length) return
  // The first element of a frame brings the frame's title along, instead of cutting through it.
  const boxes = nodes.map((n) => (n.matches('.stack > :first-child') ? { ...boxOf(n), top: boxOf(n.closest('.frame')).top } : boxOf(n)))
  const box = { left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)), right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)) }
  const width = innerWidth - 2 * MARGIN
  const height = innerHeight - MARGIN - BAR - 20
  const scale = Math.min(Math.max(Math.min(width / (box.right - box.left), height / (box.bottom - box.top)), 0.08), innerWidth > 2200 ? 2 : 1.35)
  target = ids
  place({
    scale,
    x: (innerWidth - (box.right - box.left) * scale) / 2 - box.left * scale,
    y: MARGIN + Math.max((height - (box.bottom - box.top) * scale) / 2, 0) - box.top * scale,
  }, animate)
}

function zoomAt(x, y, factor, animate = false) {
  touched()
  const scale = Math.min(Math.max(view.scale * factor, 0.08), 4)
  const ratio = scale / view.scale
  place({ scale, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio }, animate)
}

function touched() {
  lastTouch = Date.now()
  target = null
}

// The agent moves the view, but never away from someone who is typing, trying a prototype or just panned.
const busy = () =>
  Date.now() - lastTouch < 3000 ||
  document.querySelector('.prototype.live') !== null ||
  (document.activeElement?.matches('textarea, input[type=text], #say-text') && document.activeElement.value.trim() !== '')

function follow() {
  if (state.view.seq === shownView) return
  const first = shownView === 0
  if (!first && busy()) {
    $('show-me').hidden = false
    return
  }
  goThere(!first)
}

function goThere(animate = true) {
  shownView = state.view.seq
  $('show-me').hidden = true
  activate(null)
  show(state.view.ids, animate)
}

// Content that grows after it was shown (a diagram that finishes) still fits, unless someone moved on.
function catchUp() {
  if (target && Date.now() - lastTouch > 500) show(target)
}

viewport.addEventListener('wheel', (event) => {
  event.preventDefault()
  if (event.ctrlKey || event.metaKey) zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.004)))
  else {
    touched()
    const step = event.deltaMode ? 30 : 1
    place({ ...view, x: view.x - (event.shiftKey ? event.deltaY || event.deltaX : event.deltaX) * step, y: view.y - (event.shiftKey ? 0 : event.deltaY) * step })
  }
}, { passive: false })

viewport.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.prototype')) activate(null)
  if (event.button > 1 || event.target.closest('button, textarea, input, label, a')) return
  const from = { x: event.clientX - view.x, y: event.clientY - view.y }
  const move = (e) => {
    touched()
    place({ ...view, x: e.clientX - from.x, y: e.clientY - from.y })
  }
  viewport.setPointerCapture(event.pointerId)
  viewport.classList.add('panning')
  viewport.addEventListener('pointermove', move)
  const stop = () => {
    viewport.removeEventListener('pointermove', move)
    viewport.classList.remove('panning')
  }
  viewport.addEventListener('pointerup', stop, { once: true })
  viewport.addEventListener('pointercancel', stop, { once: true })
})

// Focusing a field makes the browser scroll the clipped canvas; the transform is the only thing that may move it.
viewport.addEventListener('scroll', () => viewport.scrollTo(0, 0))

addEventListener('keydown', (event) => {
  if (event.key === 'Escape') activate(null)
  if (event.target.closest?.('input, textarea') || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key === '0') { touched(); show('all') }
  if (event.key === '+' || event.key === '=') zoomAt(innerWidth / 2, innerHeight / 2, 1.25, true)
  if (event.key === '-') zoomAt(innerWidth / 2, innerHeight / 2, 0.8, true)
})
addEventListener('message', (event) => {
  if (event.data === 'canvas:release' && [...document.querySelectorAll('.prototype iframe')].some((f) => f.contentWindow === event.source)) activate(null)
})
addEventListener('resize', catchUp)

// ---------------------------------------------------------------- bar and connection

$('zoom-fit').onclick = () => { touched(); show('all') }
$('zoom-in').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 1.25, true)
$('zoom-out').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 0.8, true)
$('show-me').onclick = () => goThere()
$('say').onsubmit = async (event) => {
  event.preventDefault()
  const words = $('say-text').value.trim()
  if (!words) return
  try {
    await send({ type: 'message', text: words })
    $('say-text').value = ''
  } catch {
    setAgent('away')
  }
}

function translate(language) {
  t = TEXTS[language] ?? TEXTS.en
  document.documentElement.lang = TEXTS[language] ? language : 'en'
  $('say-text').placeholder = t.say
  $('say-text').setAttribute('aria-label', t.say)
  $('say').querySelector('button').textContent = t.send
  $('zoom-fit').textContent = t.fit
  $('zoom-in').setAttribute('aria-label', t.zoomIn)
  $('zoom-out').setAttribute('aria-label', t.zoomOut)
  $('show-me').textContent = t.showMe
}

translate('en')
const stream = new EventSource(`/api/stream?token=${encodeURIComponent(token ?? '')}`)
stream.onmessage = ({ data }) => {
  const first = state === null
  state = JSON.parse(data)
  if (first) translate(state.language)
  render()
  if (first && state.view.seq === 0) show('all', false)
  follow()
}
let ended = false
stream.addEventListener('stopped', () => { ended = true; setAgent('ended') })
stream.onopen = () => { ended = false }
stream.onerror = () => setAgent(ended ? 'ended' : 'away')
