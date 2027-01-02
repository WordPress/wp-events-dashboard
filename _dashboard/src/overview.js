import { series, statuses, filterGroups, DAY, scheduleFor, inReport, eventFormats } from './model.js'
import { $, fmt, date, pct, esc, signed, heading, saveState } from './ui.js'
import { eventSummary, stages } from './reports.js'

function activity(counts, gpOnly = false) {
  const source = gpOnly ? 'gatherpress' : 'meetup'
  const label = gpOnly ? 'GatherPress' : 'Meetup'
  const keys = Object.keys(statuses).filter((k) => k !== 'unknown' || counts[k])
  return `<section class="panel activity"><div class="row"><h2 class="wp-block-heading">Group activity</h2><a href="#/meetups?source=${source}">Groups →</a></div>
 <p class="figure">${fmt(counts.all)} <span>${label} groups</span></p>
 <div class="stack" aria-hidden="true">${keys
   .map((k) => `<i style="flex:${counts[k] || 0};background:${statuses[k][2]}"></i>`)
   .join('')}</div>
 ${keys
   .map((k) => {
     const [label, when, color] = statuses[k]
     return `<a class="bucket" href="#/meetups?source=${source}&status=${k}"><i style="background:${color}"></i><span>${label}<small>${when}</small></span><b>${fmt(
       counts[k] || 0,
     )}</b><span>${pct(counts[k] || 0, counts.all)}</span></a>`
   })
   .join('')}</section>`
}

function upcomingPanel(groups, asOf) {
  const now = Date.now()
  const totals = { upcoming: 0, unscheduled: 0, returning: 0 }
  const counts = { 'in-person': 0, online: 0, hybrid: 0, unknown: 0 }
  let available = 0
  const platforms = new Set()
  for (const g of groups) {
    const events = scheduleFor(g, asOf, now)
    if (!events) continue
    available++
    platforms.add(g.source === 'gatherpress' ? 'GatherPress' : 'Meetup')
    for (const key of Object.keys(totals))
      if (inReport(g, events, key, asOf)) totals[key]++
    for (const e of events) counts[e.format]++
  }
  const report = (need, count, text, note) =>
    `<a href="#/meetups?need=${need}${need === 'unscheduled' ? '' : '&sort=next'}"><strong>${fmt(count)}</strong> ${text} →<small>${note}</small></a>`
  return `<section class="panel schedule" aria-labelledby="upcoming-title">
    <h2 class="wp-block-heading" id="upcoming-title">Upcoming community events</h2>
    ${available ? `<div class="schedule-links">
      ${report('upcoming', totals.upcoming, 'Groups with events', 'At least one event listed')}
      ${report('unscheduled', totals.unscheduled, 'Active, no event listed', 'Met in the past 90 days')}
      ${report('returning', totals.returning, 'Possible returns', 'Scheduled after more than 90 days away')}
    </div>
    <div class="event-formats">Events by format ${Object.entries(counts)
      .filter(([key, n]) => key !== 'unknown' || n)
      .map(([key, n]) => `<a href="#/meetups?need=next-${key}&sort=next">${eventFormats[key]} (${fmt(n)})</a>`).join('')}</div>` : ''}
    <p>${available ? `Schedules available for ${fmt(available)} of ${fmt(groups.length)} groups (${[...platforms].join(' and ')}).` : 'Schedules unavailable.'} ${available < groups.length ? 'Groups without verified schedules are excluded. ' : ''}<a href="#/about">Data sources</a></p>
  </section>`
}

function scoreboard(m, end) {
  if (!m.changeStart) return ''
  const returned = m.allGroups.filter((g) => g.change === 'reactivated')
  const quiet = m.allGroups.filter((g) => g.change === 'newlyQuiet')
  const members = returned.reduce((sum, g) => sum + g.members, 0)
  const diff = returned.length - quiet.length
  const summary = diff === 0
    ? 'As many groups returned as went quiet.'
    : `${fmt(Math.abs(diff))} more ${Math.abs(diff) === 1 ? 'group' : 'groups'} ${diff > 0 ? 'returned than went quiet' : 'went quiet than returned'}.`
  return `<section class="panel scoreboard" aria-labelledby="score-title">
 <div><h2 class="wp-block-heading" id="score-title">Reactivation scoreboard</h2>
 <small>Meetup · ${date(m.changeStart)} to ${date(end)}</small></div>
 <a href="#/meetups?need=reactivated"><strong>${fmt(returned.length)}</strong> Reactivated →
 <small>Met again after more than 90 days</small></a>
 <a href="#/meetups?need=newlyQuiet"><strong>${fmt(quiet.length)}</strong> Newly quiet →
 <small>Passed 90 days without meeting again</small></a>
 <p><b>${summary}</b> Returning groups have ${fmt(members)} memberships. This doesn’t measure attendance.</p>
 </section>`
}

function chartScale(points) {
  if (points.length < 2) return null
  const values = points.map((p) => p.value)
  const low = Math.min(...values),
    high = Math.max(...values)
  const step = Math.max(1, Math.ceil((high - low) / 4))
  const floor = Math.max(0, Math.floor((low + high) / 2) - 2 * step)
  const y = (p) => 100 - ((p.value - floor) * 25) / step
  return { low, high, floor, step, y }
}
function plot(points, days, end, label, scale) {
  if (!scale) return '<div class="empty">There aren’t enough daily reports to show this trend.</div>'
  const { low, high, floor, step, y } = scale
  const x = (p) => (100 * p.day) / days
  const runs = []
  for (const p of points) {
    if (runs.at(-1)?.at(-1).day !== p.day - 1) runs.push([])
    runs.at(-1).push(p)
  }
  const line = runs
    .map((run) => {
      const d = run.map((p, i) => `${i ? 'L' : 'M'}${x(p)},${y(p)}`).join(' ')
      return `<path d="${d} L${x(run.at(-1))},100 L${x(
        run[0],
      )},100 Z" fill="url(#wash)"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
    })
    .join('')
  const first = points[0],
    last = points.at(-1)
  const labels = [0, 0.5, 1].map((f) =>
    date(new Date(Date.parse(end) - (1 - f) * days * DAY).toISOString().slice(0, 10), false),
  )
  return `<div id="chart" role="group" aria-label="${esc(label)}. ${fmt(first.value)} on ${date(
    first.date,
  )} to ${fmt(last.value)} on ${date(last.date)}. Range ${fmt(low)} to ${fmt(high)}.">
 ${[0, 1, 2, 3, 4]
   .map(
     (k) =>
       `<div class="gridline" style="bottom:${k * 25}%"><span>${fmt(floor + step * k)}</span></div>`,
   )
   .join('')}
 <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".16"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>${line}</svg>
 ${runs
   .map((r) => r.at(-1))
   .map((p) => `<i class="point" style="left:${x(p)}%;top:${y(p)}%"></i>`)
   .join('')}
 <div class="axis">${labels.map((l) => `<span>${l}</span>`).join('')}</div>
 <div id="cursor" hidden><i class="point"></i></div>
 <input id="inspect" aria-label="Explore daily values" type="range" min="0" max="${
   points.length - 1
 }" value="${points.length - 1}">
 </div>`
}
function explore(points, days, scale) {
  const input = $('#inspect')
  if (!input) return
  const cursor = $('#cursor'),
    chart = $('#chart'),
    readout = $('#reading')
  const initial = readout.textContent
  function show(i) {
    const p = points[i]
    input.value = i
    cursor.hidden = false
    cursor.style.left = (100 * p.day) / days + '%'
    cursor.firstChild.style.top = scale.y(p) + '%'
    readout.textContent = date(p.date) + ' · ' + fmt(p.value)
    input.setAttribute('aria-valuetext', readout.textContent)
  }
  function reset() {
    cursor.hidden = true
    readout.textContent = initial
  }
  input.onfocus = () => show(+input.value)
  input.oninput = () => show(+input.value)
  input.onblur = reset
  input.onpointerdown = (e) => {
    e.preventDefault()
    input.focus({ preventScroll: true })
    input.setPointerCapture(e.pointerId)
    input.onpointermove(e)
  }
  input.onpointermove = (e) => {
    const rect = chart.getBoundingClientRect(),
      day = ((e.clientX - rect.left) / rect.width) * days
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(p.day - day) < Math.abs(points[best].day - day)) best = i
    })
    show(best)
  }
  input.onpointerleave = () => {
    if (!input.matches(':focus-visible')) reset()
  }
}
export function overview(data, history, params) {
  const { meetups: m, pipeline: p, dates } = data
  if (m.gatherpressOnly) {
    heading('Community overview', dates.gatherpress)
    const { counts } = filterGroups(m.allGroups, {})
    $('#main').innerHTML = `<div class="pair">${activity(counts, true)}${upcomingPanel(m.allGroups, dates.gatherpress)}</div>
      <div class="pair">${eventSummary(data, true)}${stages(data, true)}</div>`
    return
  }
  const { counts } = filterGroups(m.allGroups, { source: 'meetup' })
  const metrics = {
    groups: {
      label: 'Active groups',
      period: 'Meetup, past 90 days',
      read: (r) => r.met90d,
      end: dates.meetups,
      current: counts.active ?? 0,
    },
    members: {
      label: 'Active members',
      period: 'Meetup, past 365 days',
      read: (r) => r.activeMembers365d,
      end: dates.meetups,
    },
    events: {
      label: 'Meetup events',
      period: 'Past 90 days',
      read: (r) => r.events90d,
      end: dates.meetups,
    },
    applications: {
      label: 'Applications',
      period: 'Currently open',
      read: (r) => r.pipeline?.activeFunnelTotal,
      end: dates.pipelineCounts,
      current: p.activeFunnelTotal,
    },
  }
  const defaults = { metric: 'groups', days: 30 }
  const state = {
    metric: Object.hasOwn(metrics, params.get('metric')) ? params.get('metric') : 'groups',
    days: params.get('days') === '90' ? 90 : 30,
  }
  heading('Community overview', dates.meetups)
  $('#main').innerHTML = `${$('#statistics').innerHTML}
 <div class="lead-grid">
 <section class="panel trends"><div class="row"><h2 class="wp-block-heading" id="metricTitle"></h2><div class="segment" role="group" aria-label="Comparison window">${[
   30, 90,
 ]
   .map((n) => `<button data-days="${n}">${n} days</button>`)
   .join('')}</div></div>
 <div id="trend"></div></section>${activity(counts)}</div>
 ${scoreboard(m, dates.meetups)}
 ${upcomingPanel(m.allGroups, dates.meetups)}
 <div class="pair">${eventSummary(data, true)}${stages(data, true)}</div>`
  const template = $('.metrics button')
  template.replaceWith(
    ...Object.entries(metrics).map(([key, { label, period }]) => {
      const button = template.cloneNode(true)
      button.dataset.metric = key
      button.querySelector('span').textContent = label
      const caption = document.createElement('small')
      caption.textContent = period
      button.append(caption)
      button.setAttribute('aria-controls', 'trend')
      return button
    }),
  )
  function draw() {
    const { days, metric } = state
    $('#metricTitle').textContent = metrics[metric].label
    let selected
    for (const button of document.querySelectorAll('[data-metric]')) {
      const k = button.dataset.metric
      const { read, end, current } = metrics[k]
      const result = series(history || [], read, end, days, current)
      const last = result.points.at(-1)
      button.querySelector('b').textContent =
        last?.day === days ? fmt(last.value) : history ? 'N/A' : '…'
      button.setAttribute('aria-pressed', k === metric)
      if (k === metric) selected = result
    }
    for (const b of document.querySelectorAll('[data-days]'))
      b.setAttribute('aria-pressed', +b.dataset.days === days)
    const { points, delta } = selected
    const { label, end } = metrics[metric]
    if (history === null) {
      $('#trend').innerHTML = '<div class="skeleton" role="status" aria-label="Loading trends"></div>'
      return
    }
    const start = points.length
      ? new Date(Date.parse(end) - days * DAY).toISOString().slice(0, 10)
      : null
    const scale = chartScale(points)
    const message =
      delta != null
        ? `${signed(delta)} over ${days} days`
        : points.at(-1)?.day !== days && points.length
        ? `Last report ${date(points.at(-1).date, false)}`
        : points.length > 1
        ? 'Incomplete range'
        : 'No comparison'
    $('#trend').innerHTML = `<div class="explain" aria-live="polite"><span>${
      start ? date(start, false) + ' to ' + date(end) : label
    }</span><strong id="reading">${message}</strong></div>${plot(points, days, end, label, scale)}`
    if (points.some((p, i) => i && p.day - points[i - 1].day > 1))
      $('#trend').insertAdjacentHTML(
        'beforeend',
        '<small class="gapnote">Gaps indicate missing daily reports.</small>',
      )
    explore(points, days, scale)
  }
  function choose(e) {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.metric) state.metric = b.dataset.metric
    if (b.dataset.days) state.days = +b.dataset.days
    saveState('pulse', state, defaults)
    draw()
  }
  $('.trends').onclick = choose
  $('.metrics').onclick = choose
  draw()
  return {
    setHistory(rows) {
      history = rows
      draw()
    },
  }
}
