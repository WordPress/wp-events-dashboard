export const DAY = 86400000
export const today = () => new Date().toISOString().slice(0, 10)
export const validDate = (d) =>
  typeof d === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d
export const age = (d, asOf = today()) =>
  validDate(d) && validDate(asOf) ? (Date.parse(asOf) - Date.parse(d)) / DAY : null
export const count = (n) => Number.isSafeInteger(n) && n >= 0
export const statuses = {
  active: ['Active', 'Within 90 days', '#3858e9'],
  fading: ['Fading', '91 to 365 days', '#c07d13'],
  dormant: ['Dormant', 'Over a year ago', '#59637a'],
  never: ['No event recorded', 'No event recorded', '#c4c9d4'],
  unknown: ['Unknown', 'Missing status', '#8e829e'],
}
export function status(g) {
  return { Active: 'active', Fading: 'fading', Inactive: 'dormant', Never: 'never' }[g.cat] ?? 'unknown'
}
export const formats = {
  all: 'All formats',
  'in-person': 'In person',
  'online-only': 'Online only',
  'no-in-person': 'No in-person events',
}
export const sources = {
  all: 'All platforms',
  meetup: 'Meetup',
  gatherpress: 'GatherPress',
}
export const attention = {
  all: 'All groups',
  'no-organizer': 'Needs an organizer',
  quiet: 'Quiet 6+ months',
}
export const changes = { reactivated: 'Reactivated', newlyQuiet: 'Newly quiet' }
export const QUIET_DAYS = 183
// null means the source does not publish organizers, which is not the same as none.
export const needsOrganizer = (g) => (Array.isArray(g.leaders) ? g.leaders.length === 0 : null)
export const quiet = (g, asOf = today()) => {
  const days = age(g.last, asOf)
  return !g.recurringSeries && days !== null && days > QUIET_DAYS
}
export const sourceOf = (g) => g.source || 'meetup'
export const upcoming = {
  upcoming: 'All upcoming',
  unscheduled: 'Active, no event',
  returning: 'Possible returns',
}
export const eventFormats = {
  'in-person': 'In person',
  online: 'Online',
  hybrid: 'Hybrid',
  unknown: 'Unspecified',
}
export const upcomingFormats = Object.fromEntries(
  Object.entries(eventFormats).map(([key, label]) => ['next-' + key, label]),
)
export const isSchedule = (need) => Object.hasOwn(upcoming, need) || Object.hasOwn(upcomingFormats, need)

// Both the overview and directory use the same snapshot and eligibility rules.
// A missing, stale or partial feed cannot establish that a group has no plans.
export function scheduleFor(g, asOf, now = Date.now()) {
  if (!Array.isArray(g.schedule)) return null
  const stamp = g.reportDate || asOf
  const days = age(stamp, new Date(now).toISOString().slice(0, 10))
  if (days === null || days < 0 || days > 1) return null
  return g.schedule.filter((e) => e.start * 1000 > now)
}

export function inReport(g, events, need, asOf) {
  if (!events) return false
  if (need === 'unscheduled') return status(g) === 'active' && !events.length
  if (need === 'returning')
    return events.length > 0 && !g.recurringSeries && age(g.last, g.reportDate || asOf) > 90
  if (need === 'upcoming') return events.length > 0
  return events.some((e) => 'next-' + e.format === need)
}

export const sorts = {
  members: 'Most members',
  lastmet: 'Last met',
  lastinperson: 'Last in person',
  name: 'Group name',
  next: 'Next event',
}
export const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
export function filterGroups(
  groups,
  {
    q = '',
    country = '',
    status: selected = 'all',
    format = 'all',
    sort = 'members',
    source = 'all',
    need = 'all',
  },
  asOf = today(),
  now = Date.now(),
) {
  const needle = fold(q)
  const counts = { all: 0 }
  // Groups the organizer report cannot judge, because their platform keeps organizers private.
  let unknownOrganizers = 0
  let unknownSchedules = 0
  const schedule = isSchedule(need)
  const nextStarts = new Map()
  const rows = groups.filter((g) => {
    if (source !== 'all' && sourceOf(g) !== source) return false
    if (country && g.country !== country) return false
    if (format === 'in-person' && !(g.inPerson365 > 0)) return false
    if (
      ['online-only', 'no-in-person'].includes(format) &&
      (g.unknownFormat365 || g.recurringSeries || (g.source === 'gatherpress' && !g.last))
    )
      return false
    if (format === 'online-only' && !(g.inPerson365 === 0 && g.online365 > 0)) return false
    if (format === 'no-in-person' && g.inPerson365 !== 0) return false
    if (
      needle &&
      !fold([g.group, g.city, g.country, ...(g.leaders || []).map((l) => l.n)].join(' ')).includes(
        needle,
      )
    )
      return false
    if (schedule || sort === 'next') {
      const events = scheduleFor(g, asOf, now)
      if (schedule && events === null) unknownSchedules++
      if (schedule && !inReport(g, events, need, asOf)) return false
      const first = events?.find((e) => !Object.hasOwn(upcomingFormats, need) || 'next-' + e.format === need)
      nextStarts.set(g, first?.start ?? Infinity)
    }
    if (Object.hasOwn(changes, need) && (sourceOf(g) !== 'meetup' || g.change !== need)) return false
    if (need === 'no-organizer') {
      const missing = needsOrganizer(g)
      if (missing === null) unknownOrganizers++
      if (missing !== true) return false
    }
    if (need === 'quiet' && !quiet(g, g.reportDate || asOf)) return false
    const key = status(g)
    counts.all++
    counts[key] = (counts[key] || 0) + 1
    return selected === 'all' || key === selected
  })
  const day = sort === 'lastinperson' ? 'lastInPerson' : 'last'
  rows.sort((a, b) =>
    sort === 'next'
      ? nextStarts.get(a) - nextStarts.get(b) || a.group.localeCompare(b.group)
      : sort === 'name'
      ? a.group.localeCompare(b.group)
      : sort === 'members'
      ? (b.members ?? -1) - (a.members ?? -1)
      : String(b[day] || '').localeCompare(a[day] || ''),
  )
  return { counts, rows, unknownOrganizers, unknownSchedules }
}
// Adds the GatherPress pull (api/pull_gatherpress.py) beside the Meetup rows.
export function withGatherPress(data, gp) {
  if (!Array.isArray(gp?.groups) || !validDate(gp.asOf)) return data
  const ids = new Set(data.meetups.allGroups.map((g) => g.id))
  const extra = gp.groups.filter((g) => {
    if (g?.source !== 'gatherpress' || !g.id || ids.has(g.id)) return false
    ids.add(g.id)
    return true
  })
  return {
    ...data,
    dates: { ...data.dates, gatherpress: gp.asOf },
    meetups: { ...data.meetups, allGroups: [...data.meetups.allGroups, ...extra] },
    gatherpress: { asOf: gp.asOf, groups: extra.length },
  }
}
export function positions({ points = [], w, h } = {}) {
  const coords = new Map()
  if (!(w > 0 && h > 0)) return coords
  for (const [x, y, , id] of points)
    if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= w && y >= 0 && y <= h)
      coords.set(id, [90 - (y / h) * 180, (x / w) * 360 - 180])
  return coords
}
// Only compare matching endpoints. Never interpolate an absent observation.
export function series(history, read, end, days, current) {
  if (!validDate(end)) return { points: [], delta: null }
  const seen = new Map()
  for (const row of history) {
    const ago = age(row.date, end)
    if (ago !== null && ago >= 0 && ago <= days && count(read(row))) seen.set(row.date, read(row))
  }
  if (count(current)) seen.set(end, current)
  const points = [...seen]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value, day: days - age(date, end) }))
  const delta =
    points[0]?.day === 0 && points.at(-1)?.day === days ? points.at(-1).value - points[0].value : null
  return { points, delta }
}
export function project(data) {
  const { dates, meetups: m, events: e, pipeline: p } = data
  if (
    !dates ||
    !Array.isArray(m?.allGroups) ||
    !e ||
    !p ||
    !validDate(m.gatherpressOnly ? dates.gatherpress : dates.meetups) ||
    !Array.isArray(p.funnelOrder) ||
    !p.funnelCounts
  )
    throw Error('Missing source data')
  // Retain the aggregate reports only. Application records are a separate, older export.
  return {
    dates,
    ...(data.gatherpress && { gatherpress: data.gatherpress }),
    meetups: {
      ...(m.gatherpressOnly && { gatherpressOnly: true }),
      ...(validDate(m.changeStart) && { changeStart: m.changeStart }),
      groups: m.groups,
      members: m.members,
      countries: m.countries,
      organizers: m.organizers,
      allGroups: m.allGroups,
      map: { points: m.map?.points, w: m.map?.w, h: m.map?.h },
    },
    events: {
      ytd: e.ytd,
      ytdPrev: e.ytdPrev,
      calendar: e.calendar,
      byYear: e.byYear,
      byCountry: e.byCountry,
      formats: e.formats,
      bench: e.bench,
    },
    pipeline: {
      funnelOrder: p.funnelOrder,
      funnelCounts: p.funnelCounts,
      activeFunnelTotal: p.activeFunnelTotal,
      scheduledCount: p.scheduledCount,
      cancelledCount: p.cancelledCount,
      declinedCount: p.declinedCount,
      momentum: p.momentum,
    },
  }
}
