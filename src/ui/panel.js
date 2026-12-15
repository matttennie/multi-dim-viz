/**
 * Builds the top-right control panel and wires it to callbacks.
 *
 * createPanel(options) -> {
 *   el,                          // the root HTMLElement to append into #ui
 *   setFps(value),               // update the FPS readout
 *   setRotate(on),               // reflect the Rotate switch
 *   setShapeChange(on),          // reflect the Shape Change switch
 *   setShapeChangeEnabled(on),   // enable or dim the Shape Change row
 *   syncShape(type, dim, sides), // apply a shape's ranges to the steppers
 *   setMathOpen(open),           // sync the math button with the drawer
 *   focusMathButton(),           // hand focus back after the drawer closes
 * }
 *
 * options = {
 *   shapes:  Array<{ value, label, usesSides }>,
 *   state:   shared state object (read for initial values),
 *   onShape(value), onDim(value), onSides(value),
 *   onMode('lines'|'planes'), onProjection('perspective'|'orthographic'),
 *   onRotateToggle(boolean), onShapeChangeToggle(boolean),
 *   onMathToggle(),            // the math button was pressed
 *   mathPanelId: string,       // id of the drawer the button controls
 * }
 */
import { shapeLimits } from '../geometry/shapes.js'

export function createPanel(options) {
  const {
    shapes,
    state,
    onShape,
    onDim,
    onSides,
    onMode,
    onProjection,
    onRotateToggle,
    onShapeChangeToggle,
    onMathToggle,
    mathPanelId,
  } = options

  const el = document.createElement('div')
  el.className = 'panel'

  // --- Top row: mode toggle + FPS ------------------------------------------
  const top = document.createElement('div')
  top.className = 'panel__top'

  const modeControl = makeSegmented({
    label: 'View mode',
    options: [
      { value: 'lines', text: 'Lines' },
      { value: 'planes', text: 'Planes' },
    ],
    value: state.mode,
    onChange: onMode,
  })

  const fps = document.createElement('div')
  fps.className = 'fps'
  const fpsValue = document.createElement('span')
  fpsValue.className = 'fps__value'
  fpsValue.textContent = '60'
  fps.append('FPS ', fpsValue)

  top.append(modeControl.el, fps)
  el.append(top)
  el.append(divider())

  const initLim = shapeLimits(state.type)

  // --- Shape dropdown (custom; menu renders inside the page) ----------------
  const dropdown = makeDropdown({
    options: shapes,
    value: state.type,
    label: 'Shape',
    // main.js clamps state into the new shape's range and calls syncShape().
    onChange: (value) => onShape(value),
  })
  const shapeRow = document.createElement('div')
  // The label stacks above the full-width dropdown.
  shapeRow.className = 'panel__row panel__row--stack'
  shapeRow.append(makeLabel('Shape'), dropdown.el)
  el.append(shapeRow)

  // --- Dimensions stepper --------------------------------------------------
  const dimStepper = makeStepper({
    label: 'Dimensions',
    initial: state.dim,
    min: initLim.dimMin,
    max: initLim.dimMax,
    onChange: onDim,
  })
  const dimRow = row('Dimensions', dimStepper.el)
  el.append(dimRow)

  // --- Sides stepper -------------------------------------------------------
  const sidesStepper = makeStepper({
    label: 'Sides',
    initial: state.sides,
    min: initLim.sidesMin,
    max: initLim.sidesMax,
    onChange: onSides,
  })
  const sidesRow = row('Sides', sidesStepper.el)
  el.append(sidesRow)

  // Reflect a shape's parameter ranges in the controls. Called by main.js right
  // after it clamps state into the newly selected shape's range.
  function syncShape(type, dim, sides) {
    const lim = shapeLimits(type)
    const dimFixed = lim.dimMin === lim.dimMax
    dimStepper.setRange(lim.dimMin, lim.dimMax)
    dimStepper.setValue(dim)
    dimStepper.setDisabled(dimFixed)
    dimRow.classList.toggle('panel__row--disabled', dimFixed)
    sidesStepper.setRange(lim.sidesMin, lim.sidesMax)
    sidesStepper.setValue(sides)
    sidesStepper.setDisabled(!lim.usesSides)
    sidesRow.classList.toggle('panel__row--disabled', !lim.usesSides)
  }
  syncShape(state.type, state.dim, state.sides)

  el.append(divider())

  // --- Rotate toggle -------------------------------------------------------
  const rotateSwitch = makeSwitch(state.spaceRotating, 'Rotate', onRotateToggle)
  el.append(row('Rotate', rotateSwitch.el))

  const shapeChangeSwitch = makeSwitch(
    state.shapeChanging,
    'Shape Change',
    onShapeChangeToggle,
  )
  const shapeChangeRow = row('Shape Change', shapeChangeSwitch.el)
  el.append(shapeChangeRow)

  // --- Projection toggle (perspective <-> orthographic) --------------------
  const projectionControl = makeSegmented({
    label: 'Projection',
    options: [
      { value: 'perspective', text: 'Persp' },
      { value: 'orthographic', text: 'Ortho' },
    ],
    value: state.projection,
    onChange: onProjection,
  })
  el.append(row('Projection', projectionControl.el))

  // --- Math drawer toggle --------------------------------------------------
  el.append(divider())
  const mathBtn = document.createElement('button')
  mathBtn.type = 'button'
  mathBtn.className = 'panel__btn'
  mathBtn.setAttribute('aria-controls', mathPanelId)
  const setMathOpen = (open) => {
    mathBtn.textContent = open ? 'Hide the math' : 'Show the math'
    mathBtn.setAttribute('aria-expanded', String(open))
  }
  setMathOpen(false)
  mathBtn.addEventListener('click', () => onMathToggle())
  el.append(mathBtn)

  const hint = document.createElement('div')
  hint.className = 'hint'
  hint.textContent = 'Drag to rotate · scroll/pinch to zoom'
  el.append(hint)

  return {
    el,
    setFps(value) {
      const text = String(value)
      if (fpsValue.textContent !== text) fpsValue.textContent = text
    },
    setRotate(value) {
      rotateSwitch.setChecked(value)
    },
    setShapeChange(value) {
      shapeChangeSwitch.setChecked(value)
    },
    // Shape Change only has meaning above 3 dimensions; main.js disables it
    // (without clearing the underlying state) whenever nothing is hidden.
    setShapeChangeEnabled(on) {
      shapeChangeSwitch.setDisabled(!on)
      shapeChangeRow.classList.toggle('panel__row--disabled', !on)
    },
    syncShape,
    setMathOpen,
    focusMathButton() {
      mathBtn.focus()
    },
  }
}

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------
// A group of mutually exclusive buttons. Clicking one marks it active, then
// reports its value.
function makeSegmented({ label, options, value, onChange }) {
  const group = document.createElement('div')
  group.className = 'seg'
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)

  const buttons = options.map((option) => {
    const button = document.createElement('button')
    button.className = 'seg__btn'
    button.type = 'button'
    button.textContent = option.text
    button.addEventListener('click', () => {
      setActive(option.value)
      onChange(option.value)
    })
    return button
  })

  function setActive(active) {
    buttons.forEach((button, i) => {
      const isActive = options[i].value === active
      button.classList.toggle('seg__btn--active', isActive)
      button.setAttribute('aria-pressed', String(isActive))
    })
  }
  setActive(value)

  group.append(...buttons)
  return { el: group }
}

function makeLabel(text) {
  const span = document.createElement('span')
  span.className = 'panel__label'
  span.textContent = text
  return span
}

function row(labelText, control) {
  const rowEl = document.createElement('div')
  rowEl.className = 'panel__row'
  rowEl.append(makeLabel(labelText), control)
  return rowEl
}

function divider() {
  const line = document.createElement('div')
  line.className = 'panel__divider'
  return line
}

function makeStepper({ label, initial, min, max, onChange }) {
  const wrap = document.createElement('div')
  wrap.className = 'stepper'
  wrap.setAttribute('role', 'group')
  wrap.setAttribute('aria-label', label)

  const minus = document.createElement('button')
  minus.className = 'stepper__btn'
  minus.type = 'button'
  minus.textContent = '−' // U+2212 minus sign, not a hyphen
  minus.setAttribute('aria-label', `Decrease ${label}`)

  const input = document.createElement('input')
  input.className = 'stepper__input'
  input.type = 'number'
  input.setAttribute('aria-label', label)
  input.min = String(min)
  input.max = String(max)
  input.value = String(initial)

  const plus = document.createElement('button')
  plus.className = 'stepper__btn'
  plus.type = 'button'
  plus.textContent = '+'
  plus.setAttribute('aria-label', `Increase ${label}`)

  let value = initial
  let curMin = min
  let curMax = max
  let disabled = false

  const clamp = (n) => Math.max(curMin, Math.min(curMax, n))
  const refresh = () => {
    input.value = String(value)
    input.disabled = disabled
    minus.disabled = disabled || value <= curMin
    plus.disabled = disabled || value >= curMax
    wrap.setAttribute('aria-disabled', String(disabled))
  }
  // User-initiated change: clamp, reflect, and notify.
  const apply = (next) => {
    if (Number.isNaN(next)) {
      refresh()
      return
    }
    value = clamp(next)
    refresh()
    onChange(value)
  }
  // External sync: reflect a value WITHOUT notifying (avoids rebuild loops).
  const setValue = (next) => {
    value = clamp(next)
    refresh()
  }
  // Update the allowed range (when the selected shape changes) and re-clamp.
  const setRange = (newMin, newMax) => {
    curMin = newMin
    curMax = newMax
    input.min = String(newMin)
    input.max = String(newMax)
    value = clamp(value)
    refresh()
  }
  const setDisabled = (on) => {
    disabled = on
    refresh()
  }

  minus.addEventListener('click', () => apply(value - 1))
  plus.addEventListener('click', () => apply(value + 1))
  input.addEventListener('focus', () => input.select())
  input.addEventListener('mouseup', (event) => {
    // Keep the whole number highlighted after a mouse click instead of placing
    // the caret at the clicked character.
    event.preventDefault()
  })
  input.addEventListener('change', () => apply(parseInt(input.value, 10)))

  refresh()
  wrap.append(minus, input, plus)
  return { el: wrap, setRange, setValue, setDisabled }
}

function makeSwitch(initial, label, onChange) {
  const labelEl = document.createElement('label')
  labelEl.className = 'switch'
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('role', 'switch')
  input.checked = initial
  input.setAttribute('aria-label', label)
  const track = document.createElement('span')
  track.className = 'switch__track'
  const thumb = document.createElement('span')
  thumb.className = 'switch__thumb'
  track.append(thumb)
  labelEl.append(input, track)
  input.addEventListener('change', () => onChange(input.checked))
  return {
    el: labelEl,
    setChecked(value) {
      input.checked = value
    },
    setDisabled(value) {
      input.disabled = value
    },
  }
}

// Counter that keeps each dropdown's menu id unique.
let dropdownId = 0

/**
 * A select-only combobox whose menu is plain DOM positioned within the page
 * (not a native OS popup), so it always renders inside the browser window.
 * DOM focus stays on the field; aria-activedescendant names the active option.
 *   options : Array<{ value, label }>
 *   value   : initial selected value
 *   onChange(value)
 */
function makeDropdown({ options, value, label, onChange }) {
  dropdownId += 1
  const menuId = `dropdown-${dropdownId}`
  const root = document.createElement('div')
  root.className = 'dropdown'

  const field = document.createElement('button')
  field.type = 'button'
  field.className = 'dropdown__field'
  field.setAttribute('role', 'combobox')
  field.setAttribute('aria-label', label)
  field.setAttribute('aria-haspopup', 'listbox')
  field.setAttribute('aria-expanded', 'false')
  field.setAttribute('aria-controls', menuId)
  const fieldText = document.createElement('span')
  fieldText.className = 'dropdown__text'
  const caret = document.createElement('span')
  caret.className = 'dropdown__caret'
  caret.textContent = '▾'
  field.append(fieldText, caret)

  const menu = document.createElement('div')
  menu.className = 'dropdown__menu'
  menu.id = menuId
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', label)

  let current = value
  const labelFor = (optionValue) => {
    const option = options.find((opt) => opt.value === optionValue)
    return option ? option.label : ''
  }
  fieldText.textContent = labelFor(current)

  const optionEls = options.map((option) => {
    const item = document.createElement('button')
    item.type = 'button'
    item.tabIndex = -1
    item.id = `${menuId}-${option.value}`
    item.className =
      'dropdown__option' +
      (option.value === current ? ' dropdown__option--active' : '')
    item.textContent = option.label
    item.dataset.value = option.value
    item.setAttribute('role', 'option')
    item.setAttribute('aria-selected', String(option.value === current))
    item.addEventListener('click', () => {
      choose(option.value)
      close()
      field.focus()
    })
    menu.append(item)
    return item
  })
  const initialActive = optionEls.find((item) => item.dataset.value === current)
  if (initialActive)
    field.setAttribute('aria-activedescendant', initialActive.id)

  root.append(field, menu)

  let open = false
  const openMenu = () => {
    open = true
    root.classList.add('dropdown--open')
    field.setAttribute('aria-expanded', 'true')
    document.addEventListener('pointerdown', onOutside, true)
    document.addEventListener('keydown', onKey)
  }
  const close = () => {
    open = false
    root.classList.remove('dropdown--open')
    field.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', onOutside, true)
    document.removeEventListener('keydown', onKey)
  }
  const onOutside = (e) => {
    if (!root.contains(e.target)) close()
  }
  // Listens on the document while the menu is open, not on the field alone:
  // Safari does not focus a button on click, so after a mouse open a
  // field-only listener would miss the keys. Arrow keys, Home and End select
  // as they move, like a native select.
  const onKey = (e) => {
    // The field's own handler already took this key press (for example the
    // ArrowDown that opened the menu).
    if (e.defaultPrevented) return
    if (e.key === 'Escape') {
      close()
      field.focus()
    } else if (e.key === 'Tab') {
      // Focus moves on by itself; only the menu needs closing.
      close()
    } else {
      const index = options.findIndex((option) => option.value === current)
      const last = options.length - 1
      const targets = {
        ArrowDown: Math.min(last, index + 1),
        ArrowUp: Math.max(0, index - 1),
        Home: 0,
        End: last,
      }
      if (!Object.hasOwn(targets, e.key)) return
      e.preventDefault()
      const next = targets[e.key]
      // Re-selecting the current option would reset the shape for no reason.
      if (next !== index) choose(options[next].value)
    }
  }
  const choose = (optionValue) => {
    current = optionValue
    fieldText.textContent = labelFor(optionValue)
    optionEls.forEach((item) => {
      const selected = item.dataset.value === optionValue
      item.classList.toggle('dropdown__option--active', selected)
      item.setAttribute('aria-selected', String(selected))
      if (selected) field.setAttribute('aria-activedescendant', item.id)
    })
    onChange(optionValue)
  }

  field.addEventListener('click', () => (open ? close() : openMenu()))
  // On the closed field, ArrowDown/ArrowUp open the menu without changing the
  // selection.
  field.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
      e.preventDefault()
      openMenu()
    }
  })

  return { el: root }
}
