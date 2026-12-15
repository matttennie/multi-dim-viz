/**
 * The "Math" side drawer: a plain-language explanation of the current shape.
 *
 * createMathPanel(options?) -> {
 *   el,            // the <aside> to append to document.body
 *   update(state), // { type, dim, sides, projection }; renders when open
 *   open(), close(), toggle(), isOpen(),
 * }
 *
 * options = { onChange(open, restoreFocus) }  // after every open/close;
 *   restoreFocus is true when focus was inside the drawer as it closed
 *
 * The content comes from explainShape() (src/math/explain.js). Prose is built
 * with text nodes only; TeX goes through KaTeX, whose HTML is generated from
 * our own constants, so it is the only thing set with innerHTML. Diagrams are
 * SVG built with createElementNS (src/ui/mathDiagrams.js).
 */
import katex from 'katex'
import 'katex/dist/katex.min.css'

import { explainShape } from '../math/explain.js'
import { renderDiagram } from './mathDiagrams.js'

export const MATH_PANEL_ID = 'math-panel'

export function createMathPanel(options = {}) {
  const { onChange } = options

  const el = document.createElement('aside')
  el.id = MATH_PANEL_ID
  el.className = 'math-panel'
  el.setAttribute('aria-label', 'Math behind the shape')
  el.hidden = true

  // --- Header (stays put while the body scrolls) ----------------------------
  const header = document.createElement('header')
  header.className = 'math-panel__header'
  const heading = document.createElement('div')
  heading.className = 'math-panel__heading'
  const title = document.createElement('h2')
  title.className = 'math-panel__title'
  const subtitle = document.createElement('p')
  subtitle.className = 'math-panel__subtitle'
  heading.append(title, subtitle)
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'math-panel__close'
  closeBtn.textContent = '×'
  closeBtn.setAttribute('aria-label', 'Close math panel')
  header.append(heading, closeBtn)

  const body = document.createElement('div')
  body.className = 'math-panel__body'
  body.tabIndex = 0 // lets keyboard users scroll the content
  el.append(header, body)

  // --- State ---------------------------------------------------------------
  let current = null // latest state passed to update()
  let renderedKey = null // key of the content currently in the DOM
  let renderedType = null
  let isOpenNow = false

  function render() {
    if (!current) return
    const { type, dim, sides, projection } = current
    const key = [type, dim, sides, projection].join('|')
    if (key === renderedKey) return
    const content = explainShape({ type, dim, sides, projection })
    title.textContent = content.title
    subtitle.textContent = content.subtitle
    body.replaceChildren(...content.sections.map(renderSection))
    if (type !== renderedType) body.scrollTop = 0
    renderedKey = key
    renderedType = type
  }

  function update(state) {
    current = {
      type: state.type,
      dim: state.dim,
      sides: state.sides,
      projection: state.projection,
    }
    if (isOpenNow) render()
  }

  function setOpen(value) {
    if (value === isOpenNow) return
    const hadFocus = !value && el.contains(document.activeElement)
    isOpenNow = value
    el.hidden = !value
    if (value) {
      render()
      document.addEventListener('keydown', onKeydown, true)
    } else {
      document.removeEventListener('keydown', onKeydown, true)
    }
    if (onChange) onChange(value, hadFocus)
  }

  // Capture phase, so an open Shape dropdown (which closes itself on Escape)
  // still gets the first Escape instead of this drawer closing too.
  function onKeydown(e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (document.querySelector('.dropdown--open')) return
    setOpen(false)
  }

  closeBtn.addEventListener('click', () => setOpen(false))

  return {
    el,
    update,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpenNow),
    isOpen: () => isOpenNow,
  }
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------

function tag(name, className, text) {
  const node = document.createElement(name)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** KaTeX HTML for one TeX string. Never throws: bad TeX shows as red text. */
function texHtml(tex, displayMode) {
  return katex.renderToString(tex, { throwOnError: false, displayMode })
}

function texNode(tex, displayMode) {
  const span = tag(
    'span',
    displayMode ? 'math-tex math-tex--display' : 'math-tex',
  )
  span.innerHTML = texHtml(tex, displayMode)
  return span
}

const EMPHASIS = /(\*\*[^*]+\*\*|\*[^*]+\*)/

/** Plain text with **bold** and *italic*, as text nodes (no innerHTML). */
function emphasisNodes(text) {
  return text
    .split(EMPHASIS)
    .filter((part) => part !== '')
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return tag('strong', '', part.slice(2, -2))
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return tag('em', '', part.slice(1, -1))
      }
      return document.createTextNode(part)
    })
}

/** Prose with inline TeX between $...$ (odd segments after splitting on $). */
function inlineNodes(text) {
  return text
    .split('$')
    .flatMap((segment, i) =>
      i % 2 === 1 ? [texNode(segment, false)] : emphasisNodes(segment),
    )
}

function renderSection(section) {
  const wrap = tag('section', 'math-section')
  wrap.append(tag('h3', 'math-section__title', section.heading))
  for (const block of section.blocks) wrap.append(renderBlock(block))
  return wrap
}

function renderBlock(block) {
  switch (block.kind) {
    case 'h':
      return tag('h4', 'math-h', block.text)
    case 'eq': {
      const box = tag('div', 'math-eq')
      box.append(texNode(block.tex, true))
      return box
    }
    case 'eqread':
      return renderEqRead(block)
    case 'eqlist': {
      const box = tag('div', 'math-eqlist')
      for (const tex of block.items) {
        const row = tag('div', 'math-eqlist__row')
        row.append(texNode(tex, false))
        box.append(row)
      }
      return box
    }
    case 'diagram': {
      const fig = tag('figure', 'math-fig')
      fig.append(renderDiagram(block.diagram))
      if (block.caption)
        fig.append(tag('figcaption', 'math-fig__cap', block.caption))
      return fig
    }
    case 'note': {
      const note = tag('p', 'math-note')
      note.append(...inlineNodes(block.text))
      return note
    }
    case 'counts':
      return renderCounts(block.rows)
    case 'seq':
      return renderSeq(block)
    case 'glossary':
      return renderGlossary(block.items)
    default: {
      const p = tag('p', 'math-p')
      p.append(...inlineNodes(block.text))
      return p
    }
  }
}

/** An equation with its plain-English reading beside (or under) it. */
function renderEqRead({ tex, reading, stack }) {
  const box = tag(
    'div',
    stack ? 'math-eqread math-eqread--stack' : 'math-eqread',
  )
  const eq = tag('div', 'math-eqread__tex')
  eq.append(texNode(tex, true))
  const read = tag('div', 'math-eqread__read')
  read.append(...inlineNodes(reading))
  box.append(eq, read)
  return box
}

function renderCounts(rows) {
  const list = tag('div', 'math-counts')
  for (const row of rows) {
    const item = tag('div', 'math-count')
    item.append(
      tag('div', 'math-count__label', row.label),
      renderEqRead({ tex: row.tex, reading: row.why, stack: true }),
    )
    list.append(item)
  }
  return list
}

function renderSeq({ label, items, current }) {
  const wrap = tag('div', 'math-seq')
  wrap.append(tag('div', 'math-seq__label', label))
  const chips = tag('ul', 'math-seq__chips')
  for (const item of items) {
    const chip = tag('li', 'math-chip')
    if (item.dim === current) {
      chip.classList.add('math-chip--current')
      chip.setAttribute('aria-current', 'true')
    }
    chip.append(
      tag('span', 'math-chip__dim', `${item.dim}D`),
      tag('span', 'math-chip__value', String(item.value)),
    )
    chips.append(chip)
  }
  wrap.append(chips)
  return wrap
}

function renderGlossary(items) {
  const list = tag('dl', 'math-glossary')
  for (const item of items) {
    const term = tag('dt', 'math-glossary__term')
    term.append(texNode(item.tex, false))
    const def = tag('dd', 'math-glossary__def')
    def.append(...inlineNodes(item.text))
    list.append(term, def)
  }
  return list
}
