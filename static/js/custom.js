// Dark mode button (layouts/partials/nav/menus/main.html). The theme itself is
// set early, by layouts/partials/head/extra.html.
(() => {
  const button = document.getElementById('theme-toggler')
  if (!button) return

  const root = document.documentElement
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)')
  const deviceTheme = () => (prefersDark.matches ? 'dark' : 'light')

  const setTheme = theme => {
    root.dataset.theme = theme
    button.setAttribute('aria-pressed', theme === 'dark')
  }

  // Storage can be blocked. The button then only works for the current page.
  const savedTheme = () => {
    try {
      return localStorage.getItem('theme')
    } catch {
      return null
    }
  }

  setTheme(root.dataset.theme)

  button.addEventListener('click', () => {
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    setTheme(theme)
    try {
      // Only remember a choice that differs from the device, so that going back
      // to the device's theme also goes back to following it.
      if (theme === deviceTheme()) localStorage.removeItem('theme')
      else localStorage.setItem('theme', theme)
    } catch {}
  })

  prefersDark.addEventListener('change', () => {
    if (!savedTheme()) setTheme(deviceTheme())
  })
})(); // needed, or the next ( would call this

// Table of contents of a blog post (layouts/partials/entry/toc.html): open it
// when it has its own column, and highlight the section being read.
(() => {
  const details = document.querySelector('.entry-toc details')
  if (!details) return

  const nav = details.querySelector('nav')
  // Same width as in static/css/custom.css.
  const hasColumn = window.matchMedia('(min-width: 1300px)')

  const sections = [...nav.querySelectorAll('a')]
    .map(link => ({
      link,
      heading: document.getElementById(decodeURIComponent(link.hash.slice(1)))
    }))
    .filter(({ heading }) => heading)

  const scrollMargin = () =>
    sections.length
      ? parseFloat(getComputedStyle(sections[0].heading).scrollMarginTop)
      : 0

  let current

  // Scroll the list itself when the highlighted link is out of its view.
  const revealCurrent = () => {
    if (!current || !details.open) return
    const list = nav.getBoundingClientRect()
    const link = current.link.getBoundingClientRect()
    if (link.top < list.top || link.bottom > list.bottom) {
      nav.scrollTop += link.top - list.top - (list.height - link.height) / 2
    }
  }

  const update = () => {
    const page = document.documentElement
    const atBottom = window.scrollY + window.innerHeight >= page.scrollHeight - 2

    // The last heading above this line starts the section being read. The line
    // is just below where a heading ends up after following a link to it. The
    // last sections of a post can be too short to ever scroll up to it.
    const line = scrollMargin() + 8
    const next = atBottom
      ? sections[sections.length - 1]
      : sections.filter(s => s.heading.getBoundingClientRect().top <= line).pop()

    if (next === current) return
    if (current) current.link.removeAttribute('aria-current')
    current = next
    if (current) current.link.setAttribute('aria-current', 'location')
    revealCurrent()
  }

  let queued = false
  const queueUpdate = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      update()
    })
  }

  const setOpen = () => {
    details.open = hasColumn.matches
  }

  setOpen()
  update()

  hasColumn.addEventListener('change', setOpen)
  window.addEventListener('scroll', queueUpdate, { passive: true })
  window.addEventListener('resize', queueUpdate)
  details.addEventListener('toggle', revealCurrent)
  nav.addEventListener('click', event => {
    if (event.target.closest('a') && !hasColumn.matches) details.open = false
  })
})()
