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
