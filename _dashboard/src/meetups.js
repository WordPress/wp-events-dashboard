import {
  age,
  filterGroups,
  formats,
  sorts,
  statuses,
  status,
  positions,
  sources,
  attention,
  changes,
  sourceOf,
  scheduleFor,
  upcoming,
  upcomingFormats,
  eventFormats,
  isSchedule,
} from './model.js'
import { $, esc, fmt, date, link, options, heading, saveState, load } from './ui.js'
import { drawMap } from './map.js'
const initial = {
  q: '',
  country: '',
  format: 'all',
  status: 'all',
  sort: 'members',
  source: 'all',
  need: 'all',
  view: 'list',
  page: 1,
}
const limit = 25

const PRIVATE = 'Not public'
function eventList(g, report, asOf, now) {
  const events = scheduleFor(g, asOf, now)
  if (!events) return '<small>Schedule unavailable</small>'
  if (!events.length) return '<small>No upcoming event listed</small>'
  const matching = Object.hasOwn(upcomingFormats, report)
    ? events.filter((e) => 'next-' + e.format === report)
    : events
  const item = (e) => `<div class="event"><small>${date(e.date)} · ${eventFormats[e.format] || 'Unspecified'}</small>${link(e.url, e.title + ' ↗')}</div>`
  const more = matching.length - 1
  return item(matching[0]) + (more
    ? `<details><summary>${more} more ${more === 1 ? 'event' : 'events'}</summary>${matching.slice(1).map(item).join('')}</details>`
    : '')
}

function row(g, index, report, asOf, now, gpOnly) {
  let detail = ''
  if (report === 'reactivated')
    detail = `<small>Returned ${date(g.met)} after ${age(g.previous, g.met)} days. Previous meeting: ${date(g.previous)}.</small>`
  if (report === 'newlyQuiet') detail = `<small>Quiet since ${date(g.since)}</small>`
  const [label, when, color] = statuses[status(g)]
  const n = g.leaders?.length || 0
  const gp = sourceOf(g) === 'gatherpress'
  return `<tr>
 <th scope="row">${link(g.url, g.group)}<small>${esc(
   [g.city, g.country, gp && !gpOnly ? 'GatherPress' : ''].filter(Boolean).join(', '),
 )}</small>${detail}${eventList(g, report, asOf, now)}</th>
 <td class="status" title="${when}"><i style="background:${color}"></i>${label}</td>
 ${gpOnly ? '' : `<td data-title="Members">${g.members === null && gp ? PRIVATE : fmt(g.members)}</td>`}
 <td data-title="Last met">${
   g.last ? date(g.last) : g.cat === 'Never' ? 'No event recorded' : 'Unknown'
 }${g.recurringSeries ? '<small>Repeats. Past dates incomplete.</small>' : ''}</td>
 <td data-title="Last in person">${g.lastInPerson ? date(g.lastInPerson) : 'No record'}<small>${
   Number.isInteger(g.inPerson365) ? fmt(g.inPerson365) + ' in past year' : ''
 }</small></td>
 ${gpOnly ? '' : `<td class="people">${
   n
     ? `<button data-org="${index}" aria-haspopup="dialog" aria-label="${n} ${
         n === 1 ? 'organizer' : 'organizers'
       } for ${esc(g.group)}">${fmt(n)} ${n === 1 ? 'organizer' : 'organizers'} ›</button>`
     : g.leaders === null
     ? `<span title="${esc(
         gp ? 'GatherPress organizer counts are not public' : 'Not in this report',
       )}">${PRIVATE}</span>`
     : 'None listed'
 }</td>`}</tr>`
}

async function organizers(g, trigger) {
  const root = $('ui-dialog')
  trigger.setAttribute('aria-busy', true)
  try {
    await load('dialog.js')
    if (!trigger.isConnected) return
    root.innerHTML = `<ui-dialog-content hidden><div class="row"><ui-dialog-title>Organizers</ui-dialog-title><ui-dialog-close><button aria-label="Close organizers">×</button></ui-dialog-close></div><ui-dialog-description>${esc(
      g.group,
    )}</ui-dialog-description>
 <ul>${g.leaders.map((l) => `<li>${link(l.u, l.n)}</li>`).join('')}</ul></ui-dialog-content>`
    trigger.focus({ preventScroll: true })
    root.open = true
  } catch {
    if (trigger.isConnected) $('#resultsMeta').textContent = 'Could not load organizers. Try again.'
  } finally {
    trigger.removeAttribute('aria-busy')
  }
}

export function meetups({ meetups: m, dates, gatherpress }, _history, params) {
  const groups = m.allGroups
  const gpOnly = m.gatherpressOnly
  const defaults = gpOnly ? { ...initial, sort: 'name' } : initial
  const sortOptions = { ...sorts }
  if (gpOnly) delete sortOptions.members
  const both = gatherpress && !gpOnly
  const asOf = gpOnly ? dates.gatherpress : dates.meetups
  const { all, ...needs } = attention
  if (gpOnly) delete needs['no-organizer']
  const reports = { all, ...needs, ...upcoming, ...upcomingFormats, ...(m.changeStart ? changes : {}) }
  const countries = Object.fromEntries(
    [...new Set(groups.map((g) => g.country).filter(Boolean))].sort().map((c) => [c, c]),
  )
  const categories = {
    all: 'All',
    ...Object.fromEntries(
      Object.entries(statuses)
        .filter(([k]) => k !== 'unknown' || groups.some((g) => status(g) === k))
        .map(([k, v]) => [k, v[0]]),
    ),
  }
  const state = {
    ...defaults,
    q: params.get('q') || '',
    page: Math.max(1, parseInt(params.get('page'), 10) || 1),
  }
  for (const [k, choices] of Object.entries({
    country: countries,
    format: formats,
    source: both ? sources : { all: 1 },
    need: reports,
    status: categories,
    sort: sortOptions,
    view: gpOnly ? { list: 1 } : { list: 1, map: 1 },
  })) {
    if (Object.hasOwn(choices, params.get(k))) state[k] = params.get(k)
  }
  if (both && Object.hasOwn(changes, state.need)) state.source = 'meetup'
  const select = (id, label, items) =>
    `<label>${label}<select id="${id}">${options(items, state[id])}</select></label>`
  heading(gatherpress ? 'Community groups' : 'Meetup groups', asOf)
  $('#main').innerHTML = `
 <section class="filters" aria-label="Find groups"><div id="mobileContext"></div>
 <div class="fields"><div class="search wp-block-group wporg-events__filters__search">${
   $('#group-search').innerHTML
 }</div>
 <button id="moreFilters" aria-controls="country need${
   both ? ' source' : ''
 } format sort statusPills" aria-expanded="false">Filters</button>
 ${select('country', 'Country', { '': 'All countries', ...countries })}
 <label>Group report<select id="need">${options({ all }, state.need)}
 <optgroup label="Upcoming events">${options(upcoming, state.need)}</optgroup>
 <optgroup label="Upcoming by format">${options(upcomingFormats, state.need)}</optgroup>
 <optgroup label="Needs attention">${options(needs, state.need)}</optgroup>
 ${m.changeStart ? `<optgroup label="Reactivation scoreboard · Meetup">${options(changes, state.need)}</optgroup>` : ''}</select></label>${
   both ? select('source', 'Platform', sources) : ''
 }
 ${select('format', 'Format (past year)', formats)}${select('sort', 'Sort by', sortOptions)}</div>
 <div id="statusPills" role="group" aria-label="Group activity">${Object.entries(categories)
   .map(([k, label]) => `<button data-status="${k}">${label} <span></span></button>`)
   .join('')}</div>
 <div class="tools"><strong id="resultsMeta" role="status"></strong><button id="clearFilters">Reset</button>
 ${gpOnly ? '' : '<div class="segment" role="group" aria-label="View"><button data-view="list">List</button><button data-view="map">Map</button></div>'}</div>
 <p id="needNote" class="need-note" hidden></p>
 </section><div id="results"></div><ui-dialog></ui-dialog>`
  let destroy = () => {},
    rows = [],
    coords
  const body = $('#results')
  function render() {
    destroy()
    const now = Date.now()
    const result = filterGroups(groups, state, asOf, now)
    rows = result.rows
    const pages = Math.max(1, Math.ceil(rows.length / limit))
    state.page = Math.min(state.page, pages)
    const start = (state.page - 1) * limit
    saveState('meetups', state, defaults)
    for (const b of document.querySelectorAll('[data-status]')) {
      b.setAttribute('aria-pressed', b.dataset.status === state.status)
      b.querySelector('span').textContent = fmt(result.counts[b.dataset.status] || 0)
    }
    for (const b of document.querySelectorAll('[data-view]'))
      b.setAttribute('aria-pressed', b.dataset.view === state.view)
    const active = ['country', 'need', 'source', 'format', 'sort', 'status'].filter(
      (k) => state[k] !== defaults[k],
    )
    $('#moreFilters').textContent = active.length ? 'Filters (' + active.length + ')' : 'Filters'
    $('#moreFilters').title = active
      .map(
        (k) =>
          ({
            country: state.country,
            need: reports[state.need],
            source: sources[state.source],
            format: formats[state.format],
            status: categories[state.status],
            sort: sorts[state.sort],
          })[k],
      )
      .join(', ')
    $('#mobileContext').textContent = $('#moreFilters').title
    const map = state.view === 'map'
    const reset = $('#clearFilters')
    const clear = ['q', 'country', 'need', 'source', 'format', 'status', 'sort', 'page'].every(
      (k) => state[k] === defaults[k],
    )
    reset.setAttribute('aria-disabled', clear)
    reset.title = clear
      ? 'All filters and sorting are at their defaults'
      : 'Reset search, filters and sort'
    $('#resultsMeta').textContent = `${fmt(rows.length)} ${rows.length === 1 ? 'group' : 'groups'}`
    const note = $('#needNote')
    const stale = both && gatherpress.asOf !== asOf && state.source !== 'meetup'
    const movement = Object.hasOwn(changes, state.need)
    note.hidden = !isSchedule(state.need) && !movement && !result.unknownOrganizers && state.need !== 'quiet' && !stale
    note.textContent = result.unknownOrganizers
      ? `${fmt(result.unknownOrganizers)} GatherPress ${
          result.unknownOrganizers === 1 ? 'group is' : 'groups are'
        } not included. GatherPress organizer counts are not public.`
      : state.need === 'quiet'
      ? 'Requires a recorded event more than 183 days ago. Groups with missing history or incomplete recurring dates are excluded.'
      : ''
    if (isSchedule(state.need)) {
      note.textContent = state.need === 'unscheduled'
        ? 'Met in the past 90 days and has no upcoming event listed.'
        : state.need === 'returning'
        ? 'Last met more than 90 days ago and has an event scheduled. Incomplete recurring histories are excluded.'
        : (Object.hasOwn(upcomingFormats, state.need) ? upcomingFormats[state.need] + ' events only. ' : '') +
          'Dates are local to each event. Select an event to view details and RSVP.'
      if (result.unknownSchedules)
        note.textContent += ` Schedule unavailable for ${fmt(result.unknownSchedules)} ${result.unknownSchedules === 1 ? 'group' : 'groups'}. These groups are excluded.`
    }
    if (movement) {
      const description = state.need === 'reactivated'
        ? 'Met again after a verified gap of more than 90 days.'
        : 'Last met 91 to 180 days ago.'
      note.textContent = `${reports[state.need]} · Meetup only · ${date(m.changeStart)} to ${date(asOf)}. ${description}`
    }
    if (!movement && stale) note.textContent += ` GatherPress data is from ${date(gatherpress.asOf)}.`
    if (!rows.length && isSchedule(state.need) && result.unknownSchedules) {
      body.innerHTML = '<div class="empty">No verified matches. Some schedules are unavailable.</div>'
    } else if (!rows.length) {
      body.innerHTML =
        '<div class="empty"><h2 class="wp-block-heading">No groups match</h2><button id="emptyClear">Clear filters</button></div>'
      $('#emptyClear').onclick = reset.onclick
    } else if (map) {
      coords ??= positions(m.map)
      destroy = drawMap(body, rows, coords)
    } else {
      body.innerHTML = `<table aria-label="${gatherpress ? 'Community groups' : 'Meetup groups'}">
 <thead><tr>${['Group and events', 'Activity', 'Members', 'Last met', 'Last in person', 'Organizers']
   .filter((h) => !gpOnly || !['Members', 'Organizers'].includes(h))
   .map((h) => `<th scope="col">${h}</th>`)
   .join('')}</tr></thead>
 <tbody>${rows
   .slice(start, start + limit)
   .map((g, i) => row(g, i + start, state.need, asOf, now, gpOnly))
   .join('')}</tbody></table>
 ${
   pages > 1
     ? `<div class="pager"><button data-page="-1" aria-disabled="${state.page === 1}" title="${
         state.page === 1 ? 'First page' : 'Previous page'
       }">← Previous</button><span>${
         state.page
       } of ${pages}</span><button data-page="1" aria-disabled="${state.page === pages}" title="${
         state.page === pages ? 'Last page' : 'Next page'
       }">Next →</button></div>`
     : ''
 }`
    }
  }
  function update(changes) {
    Object.assign(state, { page: 1 }, changes)
    render()
  }
  $('#moreFilters').onclick = (e) => {
    const expanded = $('.filters').classList.toggle('expanded')
    e.currentTarget.setAttribute('aria-expanded', expanded)
  }
  $('#clearFilters').onclick = () => {
    if ($('#clearFilters').matches('[aria-disabled=true]')) return
    for (const k of ['country', 'q', 'need', 'source', 'format', 'sort'])
      if ($('#' + k)) $('#' + k).value = defaults[k]
    update({ ...defaults, view: state.view })
    $('#q').focus({ preventScroll: true })
  }
  $('.filters').onclick = (e) => {
    const b = e.target.closest('button')
    if (b?.dataset.status) update({ status: b.dataset.status })
    if (b?.dataset.view && state.view !== b.dataset.view) {
      state.view = b.dataset.view
      render()
    }
  }
  $('#q').value = state.q
  $('#q').title = gpOnly ? 'Search groups or places' : 'Search groups, places, or organizers'
  if (matchMedia('(max-width: 360px)').matches) $('#q').placeholder = 'Search'
  if (gpOnly) $('.search label').textContent = $('#q').title
  $('#q').form.onsubmit = (event) => {
    event.preventDefault()
    $('#q').focus()
  }
  $('#q').oninput = (e) => update({ q: e.target.value })
  for (const k of ['country', 'need', 'source', 'format', 'sort'])
    if ($('#' + k)) $('#' + k).onchange = (e) => {
      const value = e.target.value
      const next = { [k]: value }
      if (k === 'need' && isSchedule(value)) {
        next.status = 'all'
        if (value !== 'unscheduled') next.sort = $('#sort').value = 'next'
      }
      if (k === 'need' && Object.hasOwn(changes, value)) {
        if ($('#source')) next.source = $('#source').value = 'meetup'
        next.status = 'all'
      }
      if (k === 'source' && value !== 'meetup' && Object.hasOwn(changes, state.need))
        next.need = $('#need').value = 'all'
      update(next)
    }
  body.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b || b.matches('[aria-disabled=true],[aria-busy=true]')) return
    if (b.dataset.org) organizers(rows[+b.dataset.org], b)
    if (b.dataset.page) {
      update({ page: state.page + Number(b.dataset.page) })
      body.scrollIntoView({ block: 'start' })
      body.querySelector('tbody a')?.focus({ preventScroll: true })
    }
  }
  render()
  return {
    dispose() {
      destroy()
      const dialog = $('ui-dialog')
      if (dialog?.open) dialog.open = false
    },
  }
}
