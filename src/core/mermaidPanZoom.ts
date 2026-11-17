/**
 * mermaidPanZoom.ts — Mermaid-specific layer over the shared svg viewport
 * (panZoom.ts): the paired legend panel and the pan handle explorerSync uses.
 *
 * Called by previewRuntime.renderMermaid() after every render pass (both
 * cache-hit restores and fresh mermaid.run() output), since morphdom wipes
 * any wrapper added back to raw source/SVG on each doc edit.
 */

import { enhanceSvgViewport, getPanHandle, type PanHandle } from './panZoom'

/** Lets another module move a diagram without desyncing the viewport's transform. */
export type MermaidPanHandle = PanHandle

export function getMermaidPanHandle(el: HTMLElement): MermaidPanHandle | undefined {
  return getPanHandle(el)
}

/**
 * Collapsed/expanded choice for a diagram's legend panel, keyed by the
 * `.mermaid` element — relied on because previewRuntime.ts re-reads
 * `el.textContent` from that exact node on every pass, so it survives
 * morphdom even though its children get rebuilt. Defaults to false (expanded).
 */
const legendCollapsed = new WeakMap<HTMLElement, boolean>()

/**
 * Wraps every rendered `.mermaid > svg` with the shared pan/zoom viewport and
 * lays out its legend. Expects `blocks` to be freshly (re)rendered — each
 * element's only child is the mermaid `<svg>`.
 */
export function enhanceMermaidZoom(blocks: HTMLElement[]): void {
  blocks.forEach(el => {
    const content = enhanceSvgViewport(el)
    if (!content) return

    // A paired legend panel, if this diagram sits inside a :::legend-rendered
    // wrapper (see legend.ts) — sibling only, never a child of `el`, since
    // previewRuntime.ts reads `el`'s own textContent as the diagram source.
    const legendPanel = el.parentElement?.classList.contains('em-legend-wrap')
      ? el.parentElement.querySelector<HTMLElement>(':scope > .em-mermaid__legend')
      : null
    if (!legendPanel) return

    // Row (default CSS layout) for a wide chart, column for a tall one.
    legendPanel.classList.toggle('em-mermaid__legend--col', content.h > content.w)
    // Click collapses to a small button, click again re-expands; restore the
    // choice from the previous render pass.
    legendPanel.classList.toggle('em-mermaid__legend--collapsed', legendCollapsed.get(el) ?? false)
    legendPanel.addEventListener('click', () => {
      const next = !legendPanel.classList.contains('em-mermaid__legend--collapsed')
      legendPanel.classList.toggle('em-mermaid__legend--collapsed', next)
      legendCollapsed.set(el, next)
    })
  })
}
