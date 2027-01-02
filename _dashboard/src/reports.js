import { $, date, fmt, esc, signed, heading, options, saveState } from './ui.js'
import { count, age } from './model.js'

function bars(rows) {
  const max = Math.max(1, ...rows.map(([, v]) => (count(v) ? v : 0)))
  return `<dl class="bars">${rows
    .map(
      ([k, v]) =>
        `<div><dt>${esc(k)}</dt><dd><span aria-hidden="true"><i style="width:${
          count(v) ? (100 * v) / max : 0
        }%"></i></span><b>${fmt(v)}</b></dd></div>`,
    )
    .join('')}</dl>`
}
export function eventSummary({ events: e, dates }, compact = false) {
  const year = Number(dates.events?.slice(0, 4))
  const diff = count(e.ytd) && count(e.ytdPrev) ? signed(e.ytd - e.ytdPrev) : null
  return `<section class="panel"><div class="row"><h2 class="wp-block-heading">${
    compact ? 'WordCamps &amp; events' : 'Year to date'
  }</h2>${compact ? '<a href="#/wordcamps">Events →</a>' : ''}</div>
 <p class="figure">${fmt(e.ytd)} <span>started by ${date(dates.events)}</span></p>
 ${bars([
   [year, e.ytd],
   [year - 1, e.ytdPrev],
 ])}
 <p class="note">${
   diff !== null ? diff + ' compared with the same period last year. ' : ''
 }The full ${year} calendar lists ${fmt(e.calendar)} events.</p>
 ${compact ? '' : `<h3>Full calendar by format</h3>${bars(e.formats || [])}`}</section>`
}
export function stages({ pipeline: p, dates }, compact = false) {
  const rows = p.funnelOrder.map((k) => [k, p.funnelCounts[k]])
  return `<section class="panel"><div class="row"><h2 class="wp-block-heading">Applications</h2>${
    compact ? '<a href="#/wordcamps?section=stages">All stages →</a>' : ''
  }</div>
 <p class="figure">${fmt(p.activeFunnelTotal)} <span>open on ${date(dates.pipelineCounts)}</span></p>
 ${compact ? '<h3>Largest stages</h3>' : ''}
 ${bars(compact ? rows.sort((a, b) => b[1] - a[1]).slice(0, 3) : rows)}
 <p class="note">${fmt(p.scheduledCount)} scheduled events are counted separately.${
   compact
     ? ''
     : ` The last individual application export is dated ${date(
         dates.pipelineDetail,
       )}. Only totals are shown here.`
 }</p></section>`
}
const reports = {
  year: [
    'Calendar by year',
    ['All formats', 'Flagships', 'Local WordCamps', 'Campus Connect', 'New formats'],
    'Each year includes all listed dates, including future events.',
  ],
  country: [
    'Calendar by country',
    ['All formats', 'Local WordCamps', 'Campus Connect', 'New formats'],
    'The source lists the top 12 countries plus the United States. Flagships are excluded.',
  ],
  month: [
    'Monthly activity',
    ['New applications', 'Confirmed', 'Cancelled', 'Declined', 'Closed'],
    'Each count tracks a different action. A single application can appear in several columns.',
  ],
}
export function events(data, _history, params) {
  const { events: e, pipeline: p, dates } = data
  const state = {},
    defaults = {}
  for (const [key, [, labels]] of Object.entries(reports)) {
    defaults[key] = '0'
    state[key] = labels.map((_, i) => String(i)).includes(params.get(key)) ? params.get(key) : '0'
  }
  const stageFirst = params.get('section') === 'stages'
  if (stageFirst) state.section = 'stages'
  const panels = [eventSummary(data), stages(data)]
  heading('WordCamps & events', dates.events)
  $('#main').innerHTML = `<div class="pair">${(stageFirst ? panels.reverse() : panels).join('')}
 ${Object.entries(reports)
   .map(
     ([k, [title, labels, note]]) =>
       `<section class="panel"><h2 class="wp-block-heading">${title}</h2><select aria-label="${title}" id="${k}">${options(
         labels,
         state[k],
       )}</select><div id="${k}Results" aria-live="polite"></div><p class="note">${note} ${
         k === 'month'
           ? 'Through ' + date(dates.momentum) + '. The latest month may be incomplete.'
           : k === 'country'
           ? 'Calendar year ' + esc(dates.events?.slice(0, 4)) + '.'
           : ''
       }</p></section>`,
   )
   .join('')}
 <section class="panel"><h2 class="wp-block-heading">Other counts</h2><h3>All application years</h3>${bars(
   [
     ['Cancelled', p.cancelledCount],
     ['Declined', p.declinedCount],
   ],
 )}
 <h3>Attendance and organizing</h3><p class="note">The source gives no reporting period for these counts. First-time and returning totals may overlap or omit people.</p>
 ${bars(
   Object.entries({
     attUnique: 'Unique attendees',
     attendees: 'Total attendance',
     attFirst: 'First-time attendees',
     attReturn: 'Returning attendees',
     orgUnique: 'Unique organizers',
     orgFirst: 'First-time organizers',
     orgReturn: 'Returning organizers',
   }).map(([k, l]) => [l, e.bench?.[k]]),
 )}</section></div>`
  for (const k of Object.keys(reports)) {
    const select = $('#' + k)
    function draw() {
      const i = +state[k]
      const total = (values) =>
        i ? values[i - 1] : values.every(count) ? values.reduce((a, b) => a + b, 0) : null
      let rows
      if (k === 'month')
        rows = Object.entries(p.momentum || {})
          .sort()
          .reverse()
          .map(([ym, r]) => [ym, r[['newApps', 'confirmed', 'cancelled', 'declined', 'closed'][i]]])
      if (k === 'year')
        rows = Object.entries(e.byYear || {})
          .reverse()
          .map(([year, v]) => [year, total(v)])
      if (k === 'country')
        rows = (e.byCountry || [])
          .map(([country, ...v]) => [country, total(v)])
          .sort((a, b) => b[1] - a[1])
      $('#' + k + 'Results').innerHTML = rows.length ? bars(rows) : '<p>No reports available.</p>'
    }
    select.onchange = () => {
      state[k] = select.value
      saveState('wordcamps', state, defaults)
      draw()
    }
    draw()
  }
}
export function sources({ dates, meetups: m, gatherpress }, history) {
  const rows = [
    ...(!m.gatherpressOnly ? [['Meetup groups', dates.meetups]] : []),
    ...(gatherpress ? [['GatherPress groups', gatherpress.asOf]] : []),
    ['WordCamps and events', dates.events],
    ['Application counts', dates.pipelineCounts],
    ['Monthly activity', dates.momentum],
    ...(!m.gatherpressOnly ? [['Daily history', history?.at(-1)?.date]] : []),
    ['Individual applications (excluded)', dates.pipelineDetail],
  ]
  heading('Data sources')
  $(
    '#main',
  ).innerHTML = `<div class="pair"><section class="panel"><h2 class="wp-block-heading">Report dates</h2><p>Dates use UTC. The public dashboard normally refreshes overnight.</p>
 <dl class="sources">${rows
   .map(
     ([k, d]) =>
       `<div><dt>${k}</dt><dd>${date(d)}${age(d) > 2 ? ' · ' + age(d) + ' days old' : ''}</dd></div>`,
   )
   .join('')}</dl>
</section>
 <section class="panel"><h2 class="wp-block-heading">How to read the numbers</h2>
 <h3>Upcoming community events</h3>
 <p>Event dates use local time. Choose a title to view the event and RSVP. Each scheduled date counts once in its format. A group can have several events. Unavailable or outdated schedules are excluded.</p>
 <p>Active groups met in the last 90 days. A possible return means a group last met more than 90 days ago and has a new date listed. First meetings and incomplete recurring histories are excluded. A scheduled event does not count as a reactivation.</p>
 ${m.gatherpressOnly ? '' : `<h3>Meetups</h3><p>${fmt(
   m.members,
 )} members and ${fmt(m.organizers)} organizers across ${fmt(
   m.countries,
 )} countries. Adding group memberships can count the same person twice.</p>
 <p>Group activity uses the last event date. Meetup reports member activity separately. It does not measure attendance.</p>`}${
   gatherpress
     ? `<h3>GatherPress</h3><p>${fmt(
         gatherpress.groups,
       )} groups from the <a href="https://events.wordpress.org/group/">WordPress Groups directory</a>, read from each group's public event list. Member and organizer counts and group coordinates are unavailable publicly. Past dates for repeating events may be incomplete. ${m.gatherpressOnly ? 'Meetup history and its scoreboard are archived in the previous dashboard.' : 'A group moving between platforms may appear in both lists.'}</p>`
     : ''
 }
 ${m.gatherpressOnly ? '' : `<h3>Reactivation scoreboard</h3><p>We check the past 90 days for Meetup groups in the current directory. A group is <a href="#/meetups?need=reactivated">reactivated</a> if it met after a gap of more than 90 days between consecutive events. We use changes in the event count and meeting dates to verify the gap. A first meeting or an unverified gap doesn’t count.</p>
 <p>A <a href="#/meetups?need=newlyQuiet">newly quiet</a> group last met 91 to 180 days ago. We count each group once. GatherPress doesn’t provide complete recurring event dates.</p>
 <h3>Trends</h3><p>Each point is a daily report. A gap means there was no report. Changes require both dates. The 30 and 90 day controls set the chart range, while each metric keeps its own activity window.</p>`}
 <h3>Events</h3><p>Counts use event start dates and exclude cancelled and rejected events. Applications are separate from the calendar. The number of open applications can rise when more arrive or when processing slows.</p>
 ${m.gatherpressOnly ? '' : `<h3>Maps</h3><p>Locations are approximate. Darker lines mark country borders. Lighter lines show states and provinces. Zoom in for smaller regions. Boundaries come from <a href="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/">Natural Earth</a>. Select a marker for an area map on OpenStreetMap.</p>`}
 <a href="events-dashboard.html">Previous dashboard</a><br>
 <a href="dashboard/licenses.txt">Software and font licenses</a></section></div>`
  return {
    setHistory(rows) {
      sources({ dates, meetups: m, gatherpress }, rows)
    },
  }
}
