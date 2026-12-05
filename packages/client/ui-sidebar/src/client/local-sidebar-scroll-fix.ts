/**
 * Local fork fix for the Android Chrome fractional-DPR sidebar scroll deadlock.
 * Replaces strict `@container scroll-state(scrollable: bottom)` gating with a
 * `< 1px`-tolerant `data-sidebar-scroll-locked` attribute on the sidebar
 * scrollport, and disables nested locking in mobile drawer mode.
 * Companion CSS lives in `packages/client/ui-theme/src/styles/local-overrides.css`.
 * See `LOCAL_CHANGES.md` for full details.
 */

/** Sub-pixel tolerance matching scroll-handoff's `atEnd()` threshold. */
const END_TOLERANCE_PX = 1

/**
 * Whether the sidebar scrollport is inside the mobile drawer overlay.
 * @param viewport - Sidebar `[data-sidebar-scrollport]` element.
 * @returns `true` when rendered inside `[data-sidebar-drawer]`.
 */
export function isDrawerScrollport(viewport: HTMLElement): boolean {
  return viewport.closest('[data-sidebar-drawer]') !== null
}

/**
 * Synchronize `data-sidebar-scroll-locked` on the sidebar scrollport with a
 * `< 1px` sub-pixel tolerance so Chromium's fractional-DPR rounding never
 * leaves the inner session list permanently stuck at `overflow-y: hidden`.
 * @param viewport - Sidebar `[data-sidebar-scrollport]` element.
 * @returns Disposer that removes listeners, observers, and the attribute.
 */
export function attachSidebarScrollState(viewport: HTMLElement): () => void {
  const sync = (): void => {
    const locked = !isDrawerScrollport(viewport)
      && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop >= END_TOLERANCE_PX
    if (locked) {
      if (!viewport.hasAttribute('data-sidebar-scroll-locked')) {
        viewport.setAttribute('data-sidebar-scroll-locked', '')
      }
    } else if (viewport.hasAttribute('data-sidebar-scroll-locked')) {
      viewport.removeAttribute('data-sidebar-scroll-locked')
    }
  }

  const onScroll = (): void => { sync() }
  viewport.addEventListener('scroll', onScroll, { passive: true })

  let resizeObserver: ResizeObserver | undefined
  const observed = new Set<Element>()
  const observeChildren = (): void => {
    if (resizeObserver === undefined) return
    const current = new Set<Element>([viewport, ...viewport.children])
    for (const el of observed) {
      if (!current.has(el)) {
        resizeObserver.unobserve(el)
        observed.delete(el)
      }
    }
    for (const el of current) {
      if (!observed.has(el)) {
        resizeObserver.observe(el)
        observed.add(el)
      }
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(sync)
    observeChildren()
  }

  let mutationObserver: MutationObserver | undefined
  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(() => {
      observeChildren()
      sync()
    })
    mutationObserver.observe(viewport, { childList: true })
  }

  sync()

  return () => {
    viewport.removeEventListener('scroll', onScroll)
    resizeObserver?.disconnect()
    observed.clear()
    mutationObserver?.disconnect()
    viewport.removeAttribute('data-sidebar-scroll-locked')
  }
}
