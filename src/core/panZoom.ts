/**
 * panZoom.ts — Wraps any inline <svg> with a draggable/zoomable
 * viewport plus zoom-in/out/reset/expand controls, and a fullscreen modal for
 * the expand action. No pan-zoom library is installed (see package.json) —
 * this hand-rolls the transform math, which is a handful of lines.
 *
 * The svg is pinned to its natural pixel size (from its own viewBox) and all
 * positioning — including the initial centered "fit to read" view — goes
 * through the same translate/scale transform. This keeps the math for
 * cursor-centered zoom exact: there's no separate flex-centering offset for
 * it to disagree with, and no percentage-width sizing for the browser to
 * resolve ambiguously against a shrink-to-fit parent (both were the cause of
 * an earlier version rendering diagrams tiny and blurry after zoom).
 *
 * Library-agnostic: knows nothing about mermaid. Callers (mermaidPanZoom.ts,
 * previewRuntime.renderMermaid()) re-run it after every render pass, since
 * morphdom wipes any wrapper this module adds back to raw source/SVG on each
 * doc edit. Class names stay `em-mermaid__*` (shared styling, see components.css).
 */

import { smoothScrollIntoView } from './motion'

export interface Size {
  w: number
  h: number
}

interface Transform {
  x: number
  y: number
  scale: number
}

const MIN_SCALE = 0.1
const MAX_SCALE = 8
const WHEEL_STEP = 1.12
const BUTTON_STEP = 1.25

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

function applyTransform(stage: HTMLElement, t: Transform): void {
  stage.style.transform = `translate(${t.x}px, ${t.y}px) scale(${t.scale})`
}

/** Scales content to fit (never upscaling past 1:1) and centers it in the current viewport size. */
function fitTransform(viewport: HTMLElement, content: Size): Transform {
  const vw = viewport.clientWidth || content.w
  const vh = viewport.clientHeight || content.h
  const scale = Math.min(1, vw / content.w, vh / content.h) || 1
  return {
    x: (vw - content.w * scale) / 2,
    y: (vh - content.h * scale) / 2,
    scale,
  }
}

interface Controls {
  bar: HTMLElement
  zoomIn: HTMLElement
  zoomOut: HTMLElement
  reset: HTMLElement
  expand?: HTMLElement
  grow?: HTMLElement
  help: HTMLElement
}

/** Lets another module move a diagram without desyncing this one's transform. */
export interface PanHandle {
  /** Shift the view by a screen-pixel delta. */
  panBy: (dx: number, dy: number) => void
  /** Refit to the viewport's current size — call after anything resizes the
   *  viewport out from under the cached transform (e.g. explorerSync.ts's
   *  width/pin toggle), since fitTransform() otherwise only runs once, at wiring time. */
  reset: () => void
}

/**
 * Handles keyed by the `.mermaid` panel element. The pan/zoom transform lives
 * in a `wireViewport` closure, so writing `stage.style.transform` from outside
 * would be silently overwritten by the next drag. explorerSync uses this to
 * bring a clicked node into view.
 */
const panHandles = new WeakMap<HTMLElement, PanHandle>()

export function getPanHandle(el: HTMLElement): PanHandle | undefined {
  return panHandles.get(el)
}

function buildControls(doc: Document, withExpand: boolean, noun: string): Controls {
  const bar = doc.createElement('div')
  bar.className = 'em-mermaid__controls'

  const makeButton = (label: string, action: string, title: string): HTMLButtonElement => {
    const btn = doc.createElement('button')
    btn.type = 'button'
    btn.className = 'em-mermaid__btn'
    btn.dataset.action = action
    btn.title = title
    btn.setAttribute('aria-label', title)
    btn.textContent = label
    bar.appendChild(btn)
    return btn
  }

  const zoomOut = makeButton('−', 'zoom-out', 'Zoom out')
  const reset = makeButton('⟳', 'reset', 'Reset view')
  const zoomIn = makeButton('+', 'zoom-in', 'Zoom in')
  const grow = withExpand ? makeButton('⇕', 'grow', 'Grow to full height (f)') : undefined
  const expand = withExpand ? makeButton('⤢', 'expand', 'Expand') : undefined
  // ponytail: guide is a native title tooltip (hover), same mechanism every
  // other button already uses — no popover component needed for one block of text.
  const help = makeButton(
    '?',
    'help',
    [
      withExpand ? `Scroll: zoom (click ${noun} first to enable)` : 'Scroll: zoom',
      'Right-drag: pan',
      'Double right-click: reset view',
      'Esc to disable (to scroll page instead of zooming)',
      `F: grow to full height (after clicking ${noun} to activate it)`,
    ].join('\n'),
  )

  return { bar, zoomIn, zoomOut, reset, expand, grow, help }
}

/**
 * Only one inline diagram's wheel-zoom is "activated" (click-to-enable) at a
 * time, so scrolling the page past a diagram doesn't hijack the wheel.
 * A single document-level listener (installed once) deactivates the current
 * one on any click outside it.
 */
let activeZoomGate: { viewport: HTMLElement; setActive: (v: boolean) => void } | null = null
let deactivateListenerInstalled = false

/** "Grow" action per viewport, so the single document-level `f` handler can act on the active one. */
const growActions = new WeakMap<HTMLElement, () => void>()

function ensureDeactivateListener(doc: Document): void {
  if (deactivateListenerInstalled) return
  deactivateListenerInstalled = true
  doc.addEventListener(
    'pointerdown',
    e => {
      if (activeZoomGate && !activeZoomGate.viewport.contains(e.target as Node)) {
        activeZoomGate.setActive(false)
        activeZoomGate = null
      }
    },
    true,
  )
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape' && activeZoomGate) {
      activeZoomGate.setActive(false)
      activeZoomGate = null
    } else if (e.key.toLowerCase() === 'f' && activeZoomGate) {
      // Fires only for the viewport the user clicked into scroll-zoom activation on.
      growActions.get(activeZoomGate.viewport)?.()
    }
  })
}

/**
 * Wires wheel-zoom, drag-to-pan, dblclick/button reset, and expand onto a
 * viewport. When `gateZoom` is set, wheel-zoom stays off (page scrolls
 * normally) until the user clicks the diagram to activate it — skipped for
 * the fullscreen modal, which has no surrounding page to fight over scroll.
 */
function wireViewport(
  viewport: HTMLElement,
  stage: HTMLElement,
  controls: Controls,
  content: Size,
  gateZoom: boolean,
  onExpand?: () => void,
): PanHandle {
  let t = fitTransform(viewport, content)
  applyTransform(stage, t)

  const zoomAt = (nextScale: number, cx: number, cy: number) => {
    const clamped = clampScale(nextScale)
    const ratio = clamped / t.scale
    t = { x: cx - (cx - t.x) * ratio, y: cy - (cy - t.y) * ratio, scale: clamped }
    applyTransform(stage, t)
  }

  const reset = () => {
    t = fitTransform(viewport, content)
    applyTransform(stage, t)
  }

  let active = !gateZoom
  const setActive = (v: boolean) => {
    active = v
    viewport.classList.toggle('em-mermaid__viewport--active', v)
  }
  if (gateZoom) {
    const doc = viewport.ownerDocument
    ensureDeactivateListener(doc)
    viewport.title = 'Click to enable scroll-to-zoom'
  }

  viewport.addEventListener(
    'wheel',
    e => {
      if (!active) return // let the page scroll normally until activated
      e.preventDefault()
      const rect = viewport.getBoundingClientRect()
      zoomAt(t.scale * (e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP), e.clientX - rect.left, e.clientY - rect.top)
    },
    { passive: false },
  )

  let dragging = false
  let lastX = 0
  let lastY = 0
  let lastRightClickAt = 0
  const DBLCLICK_MS = 400
  viewport.addEventListener('contextmenu', e => e.preventDefault()) // right button drags instead of opening the menu
  viewport.addEventListener('pointerdown', e => {
    if (gateZoom && !active) {
      activeZoomGate?.setActive(false)
      setActive(true)
      activeZoomGate = { viewport, setActive }
    }
    if (e.button !== 2) return // left button: leave native text selection alone
    e.preventDefault()

    // Chromium doesn't reliably fire 'dblclick' for the right button, so
    // detect it by hand from consecutive right-button pointerdowns.
    const now = e.timeStamp
    if (now - lastRightClickAt < DBLCLICK_MS) {
      lastRightClickAt = 0
      reset()
      return
    }
    lastRightClickAt = now

    dragging = true
    lastX = e.clientX
    lastY = e.clientY
    viewport.setPointerCapture(e.pointerId)
    viewport.classList.add('em-mermaid__viewport--dragging')
  })
  viewport.addEventListener('pointermove', e => {
    if (!dragging) return
    t.x += e.clientX - lastX
    t.y += e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    applyTransform(stage, t)
  })
  const endDrag = () => {
    dragging = false
    viewport.classList.remove('em-mermaid__viewport--dragging')
  }
  viewport.addEventListener('pointerup', endDrag)
  viewport.addEventListener('pointerleave', endDrag)

  controls.zoomIn.addEventListener('click', () => {
    const rect = viewport.getBoundingClientRect()
    zoomAt(t.scale * BUTTON_STEP, rect.width / 2, rect.height / 2)
  })
  controls.zoomOut.addEventListener('click', () => {
    const rect = viewport.getBoundingClientRect()
    zoomAt(t.scale / BUTTON_STEP, rect.width / 2, rect.height / 2)
  })
  controls.reset.addEventListener('click', reset)
  controls.expand?.addEventListener('click', () => onExpand?.())

  return {
    panBy(dx, dy) {
      // `t.x`/`t.y` are in unscaled parent pixels — the transform is
      // `translate(x,y) scale(s)`, so a screen-pixel delta maps 1:1.
      t.x += dx
      t.y += dy
      applyTransform(stage, t)
    },
    reset,
  }
}

export interface ViewportOpts {
  /** Word for the thing being viewed in the help text: 'diagram' (mermaid) or 'figure'. */
  noun?: string
  /** Extra classes for the stage, so svg styling that depends on an ancestor
   *  (scoped `<style>` rules, inherited fill/colour) still applies after the svg
   *  moves into the expand modal. */
  stageClass?: string
}

const stageClassName = (opts: ViewportOpts) => ['em-mermaid__stage', opts.stageClass].filter(Boolean).join(' ')

let activeModalClose: (() => void) | null = null

/** Moves `svg` into a fullscreen overlay with its own pan/zoom, returning it to `originalStage` on close. */
function openModal(doc: Document, svg: SVGElement, originalStage: HTMLElement, content: Size, opts: ViewportOpts): void {
  activeModalClose?.()

  const overlay = doc.createElement('div')
  overlay.className = 'em-mermaid-modal'

  const panel = doc.createElement('div')
  panel.className = 'em-mermaid-modal__panel'

  const controls = buildControls(doc, false, opts.noun ?? 'diagram')
  const closeBtn = doc.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'em-mermaid-modal__close'
  closeBtn.setAttribute('aria-label', 'Close')
  closeBtn.textContent = '×'

  const viewport = doc.createElement('div')
  viewport.className = 'em-mermaid__viewport em-mermaid__viewport--modal'
  const stage = doc.createElement('div')
  stage.className = stageClassName(opts)

  stage.appendChild(svg)
  viewport.appendChild(stage)
  panel.appendChild(controls.bar)
  panel.appendChild(closeBtn)
  panel.appendChild(viewport)
  overlay.appendChild(panel)
  doc.body.appendChild(overlay)

  wireViewport(viewport, stage, controls, content, false)

  const close = () => {
    // ponytail: if the doc was edited while the modal was open, originalStage
    // may already be detached (renderMermaid rebuilt it) — svg just lands in
    // a detached node instead of the live DOM, which is harmless since that
    // render pass already produced its own fresh svg.
    originalStage.appendChild(svg)
    overlay.remove()
    doc.removeEventListener('keydown', onKey)
    if (activeModalClose === close) activeModalClose = null
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }
  doc.addEventListener('keydown', onKey)
  closeBtn.addEventListener('click', close)
  overlay.addEventListener('click', e => {
    if (e.target === overlay) close()
  })

  activeModalClose = close
}

const DEFAULT_PANEL_HEIGHT_MIN = 120
const DEFAULT_PANEL_HEIGHT_MAX = 640

/**
 * Wraps the `<svg>` inside `el` with a pan/zoom viewport and control bar.
 * Expects `el`'s only content to be that svg (freshly rendered, not already
 * wrapped). Returns the svg's natural size so callers can lay out siblings
 * (e.g. a legend), or undefined when `el` holds no svg.
 */
export function enhanceSvgViewport(el: HTMLElement, opts: ViewportOpts = {}): Size | undefined {
  const svg = el.querySelector<SVGSVGElement>('svg')
  if (!svg) return undefined // parse error — nothing to wrap

  const doc = el.ownerDocument

  // Pin the svg to its own natural pixel size (from its viewBox) so pan/zoom
  // transforms have an unambiguous, crisp base to scale from — a responsive
  // width:100%/max-width would otherwise resolve against whatever
  // shrink-to-fit size our wrapper divs end up with.
  const box = svg.viewBox?.baseVal
  const rect = box && box.width && box.height ? null : svg.getBoundingClientRect()
  const content: Size = {
    w: box?.width || rect?.width || 100,
    h: box?.height || rect?.height || 100,
  }
  svg.style.width = `${content.w}px`
  svg.style.height = `${content.h}px`
  svg.style.maxWidth = 'none'

  const viewport = doc.createElement('div')
  viewport.className = 'em-mermaid__viewport'
  const stage = doc.createElement('div')
  stage.className = stageClassName(opts)
  stage.appendChild(svg)
  viewport.appendChild(stage)
  el.appendChild(viewport)

  const controls = buildControls(doc, true, opts.noun ?? 'diagram')
  el.appendChild(controls.bar)

  // Default panel height: fit the svg's own aspect ratio at the panel's
  // current width, so the first render needs no zoom/pan to read. Skipped once
  // the user has manually resized the panel (native `resize: vertical` sets an
  // inline height on `el`).
  if (!el.style.height) {
    const fitScale = Math.min(1, el.clientWidth / content.w) || 1
    const height = Math.min(DEFAULT_PANEL_HEIGHT_MAX, Math.max(DEFAULT_PANEL_HEIGHT_MIN, content.h * fitScale))
    el.style.height = `${height}px`
  }

  const handle = wireViewport(viewport, stage, controls, content, true, () =>
    openModal(doc, svg, stage, content, opts),
  )
  panHandles.set(el, handle)

  // "Grow" is a one-way resize of the resizable panel itself (distinct from
  // "expand", which pops a fullscreen modal): fill the browser viewport
  // height minus top/bottom margin, refit via the reset button, then scroll
  // it into view.
  const grow = () => {
    const marginY = 24 // ponytail: mirrors --sp-lg; not read from CSS to avoid a rem->px lookup for one number
    el.style.height = `${Math.max(DEFAULT_PANEL_HEIGHT_MIN, window.innerHeight - marginY * 2)}px`
    controls.reset.click()
    smoothScrollIntoView(el, 'center')
  }
  controls.grow?.addEventListener('click', grow)
  growActions.set(viewport, grow) // `f` handled once, document-level (ensureDeactivateListener)

  return content
}
