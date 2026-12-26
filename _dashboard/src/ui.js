import { validDate, age, count } from './model.js'
export const $ = (s) => document.querySelector(s)
const number = new Intl.NumberFormat('en-US')
export const fmt = (n) => (Number.isFinite(n) ? number.format(n) : 'Unavailable')
export const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const dates = [false, true].map(
  (year) =>
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: year ? 'numeric' : undefined,
      timeZone: 'UTC',
    }),
)
export const date = (d, full = true) => (validDate(d) ? dates[+full].format(Date.parse(d)) : 'Unknown')
export const signed = (n) => (n > 0 ? '+' + fmt(n) : fmt(n))
export const pct = (n, total) =>
  count(n) && total > 0 ? Math.round((1000 * n) / total) / 10 + '%' : 'Unavailable'
export const link = (url, title) =>
  /^https?:\/\//i.test(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`
    : esc(title)
export function heading(title, d) {
  const days = age(d)
  $('#page-title').textContent = title
  const stamp = $('.stamp')
  stamp.hidden = false
  stamp.href = d ? '#/about' : 'https://github.com/WordPress/wp-events-dashboard'
  stamp.classList.toggle('late', days > 2 || days < 0)
  stamp.textContent = d
    ? `Report for ${date(d)} UTC${
        days > 2 ? ' · ' + days + ' days old' : days < 0 ? ' · Check date' : ''
      }`
    : 'View on GitHub ↗'
}
export const options = (pairs, val) =>
  Object.entries(pairs)
    .map(
      ([k, label]) => `<option value="${esc(k)}" ${val === k ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
export function saveState(view, state, defaults) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(state)) if (v !== defaults[k]) params.set(k, v)
  history.replaceState(null, '', '#/' + view + (params.size ? '?' + params : ''))
}
const scripts = new Map()
export function load(src) {
  if (!scripts.has(src))
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = 'dashboard/' + src
        script.onload = resolve
        script.onerror = () => {
          scripts.delete(src)
          script.remove()
          reject(Error(src))
        }
        document.head.append(script)
      }),
    )
  return scripts.get(src)
}
