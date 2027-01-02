import { $ } from './ui.js'
import { project, validDate } from './model.js'
import { overview } from './overview.js'
import { events, sources } from './reports.js'
import { meetups } from './meetups.js'

const routes = { pulse: overview, meetups, wordcamps: events, about: sources }
const base = location.protocol === 'file:' ? 'https://wordpress.github.io/wp-events-dashboard/' : './'
let data,
  historyRows = [],
  view,
  busy = false,
  pending
const notice = $('#notice')
function route(focus = true) {
  if (!data) return
  view?.dispose?.()
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?')
  const key = Object.hasOwn(routes, path) ? path : 'pulse'
  for (const tab of document.querySelectorAll('#tabs a'))
    tab.id === 'tab-' + key
      ? tab.setAttribute('aria-current', 'page')
      : tab.removeAttribute('aria-current')
  view = routes[key](data, historyRows, new URLSearchParams(query))
  document.title = $('#page-title').textContent + ' | WordPress Events'
  if (focus) {
    window.scrollTo(0, 0)
    $('#main').focus({ preventScroll: true })
  }
}
function navigate(e) {
  const a = e.target.closest('a[href^="#/"]')
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  if (e.type === 'pointerdown' && e.pointerType !== 'mouse') return
  e.preventDefault()
  if (e.type === 'click' && a === pending) {
    pending = null
    return
  }
  // Core closes its navigation on page load. Hash routes stay on this page.
  a.closest('.is-menu-open')?.querySelector('.wp-block-navigation__responsive-container-close')?.click()
  if (e.type === 'pointerdown') pending = a
  if (location.hash !== a.hash) history.pushState(null, '', a.hash)
  route()
}
document.addEventListener('pointerdown', (e) => {
  pending = null
  delete document.body.dataset.keyboard
  navigate(e)
})
document.addEventListener('keydown', (e) => {
  pending = null
  document.body.dataset.keyboard = ''
  const links = [...document.querySelectorAll('#tabs a')],
    i = links.indexOf(e.target)
  if (i < 0) return
  const j = {
    ArrowRight: (i + 1) % links.length,
    ArrowLeft: (i + links.length - 1) % links.length,
    Home: 0,
    End: links.length - 1,
  }[e.key]
  if (j !== undefined) {
    e.preventDefault()
    links[j].focus()
  }
})
document.addEventListener('click', navigate)
$('.skip').onclick = (e) => {
  e.preventDefault()
  $('#main').focus()
}
window.addEventListener('hashchange', () => route())

function parseHistory(value) {
  if (!Array.isArray(value)) throw Error('Invalid history')
  return value.filter((r) => validDate(r?.date)).sort((a, b) => a.date.localeCompare(b.date))
}
async function fetchJSON(file) {
  const response = await fetch(base + file, {
    cache: 'no-cache',
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('Report unavailable')
  return response.json()
}
const key = 'wp-events:report-v3'
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (!saved) return
    data = project(saved.data)
    historyRows = parseHistory(saved.historyRows)
    route(false)
  } catch {
    data = null
  }
}
function announce(text, action, label) {
  notice.textContent = text
  if (action) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = action
    notice.append(' ', button)
  }
}
let checkedAt = 0
async function refresh() {
  if (busy) return
  busy = true
  checkedAt = Date.now()
  if (!data) notice.textContent = ''
  // A stalled history request must not lock the directory or the current totals.
  const daily = fetchJSON('history.json')
    .then(parseHistory)
    .catch(() => [])
  try {
    const next = await fetchJSON('dashboard-report.json')
      .then(project)
      .catch(() => null)
    if (!next) {
      if (!data) {
        $('#page-title').textContent = 'Reports unavailable'
        $('#main').innerHTML = '<p>Check your connection and try again.</p>'
      }
      announce(
        data ? 'Showing the last saved report.' : 'Could not reach the dashboard.',
        refresh,
        'Retry',
      )
      return
    }
    const cold = !data
    if (cold) {
      data = next
      historyRows = null
      route(false)
    }
    const fresh = next.meetups.gatherpressOnly ? [] : await daily
    const rows = next.meetups.gatherpressOnly ? [] : fresh.length ? fresh : historyRows || []
    const message = next.meetups.gatherpressOnly || fresh.length
      ? ''
      : rows.length
      ? 'Using saved daily history.'
      : 'Daily history unavailable. Current counts still work.'
    const snapshot = JSON.stringify({ data: next, historyRows: rows })
    function apply() {
      data = next
      historyRows = rows
      try {
        localStorage.setItem(key, snapshot)
      } catch {}
      announce(message, message ? refresh : null, 'Retry')
      if (cold) view?.setHistory?.(rows)
      else route(false)
    }
    if (cold) apply()
    else if (snapshot === JSON.stringify({ data, historyRows })) {
      announce(message, message ? refresh : null, 'Retry')
    } else if (document.activeElement !== document.body || window.scrollY > 0) {
      announce('Updated reports available.', apply, 'Show updates')
    } else apply()
  } finally {
    busy = false
  }
}
restore()
refresh()
const interval = 30 * 60 * 1000
setInterval(() => {
  if (!document.hidden) refresh()
}, interval)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - checkedAt > interval) refresh()
})
