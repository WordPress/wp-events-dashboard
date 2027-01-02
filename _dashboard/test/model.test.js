import test from 'node:test'
import assert from 'node:assert/strict'
import {
  filterGroups,
  positions,
  series,
  validDate,
  age,
  project,
  withGatherPress,
  needsOrganizer,
  quiet,
} from '../src/model.js'

const groups = [
  {
    id: 5,
    group: 'São Paulo',
    members: 200,
    cat: 'Fading',
    country: 'Brazil',
    inPerson365: 0,
    online365: 6,
  },
  { id: 1, group: 'B', members: 42, cat: 'Never', inPerson365: null, online365: 0 },
  {
    id: 7,
    group: 'C',
    members: 4,
    cat: 'Active',
    country: 'Brazil',
    inPerson365: 3,
    online365: 0,
    leaders: [{ n: 'Test Organizer' }],
  },
]
test('activity totals apply format and country first', () => {
  const r = filterGroups(groups, { country: 'Brazil', format: 'online-only', status: 'active' })
  assert.deepEqual(r.counts, { all: 1, fading: 1 })
  assert.equal(r.rows.length, 0)
  assert.equal(filterGroups(groups, { format: 'no-in-person' }).counts.all, 1)
})
test('accent insensitive and organizer searches', () => {
  assert.equal(filterGroups(groups, { q: ' sao paulo ' }).rows[0].id, 5)
  assert.equal(filterGroups(groups, { q: 'organizer' }).rows[0].id, 7)
})
test('coordinates use source id, irrespective of order', () => {
  const map = positions({
    w: 360,
    h: 180,
    points: [
      [106, 49, 'a', 7],
      [133, 113, 'f', 5],
      [null, null, 'n', 1],
    ],
  })
  assert.deepEqual(map.get(groups[0].id), [-23, -47])
  assert.equal(map.size, 2)
})
test('UTC dates reject rollover and span clock changes', () => {
  assert.equal(validDate('2026-02-29'), false)
  assert.equal(age('2026-03-07', '2026-03-09'), 2)
})
test('missing dates, zero and future rows do not fabricate trends', () => {
  const h = [
    { date: '2026-01-01', n: 0 },
    { date: '2026-01-04', n: null },
    { date: '2026-02-01', n: 2 },
  ]
  const trend = series(h, (r) => r.n, '2026-01-31', 30, 12)
  assert.equal(trend.delta, 12)
  assert.deepEqual(
    trend.points.map((p) => p.day),
    [0, 30],
  )
  assert.equal(series(h, (r) => r.n, '2026-02-01', 30).delta, null)
  assert.equal(series(h, (r) => r.n, '2026-01-31', 30).delta, null)
})
test('only aggregates survive from applications', () => {
  const data = {
    dates: { meetups: '2026-01-01' },
    meetups: { allGroups: groups },
    events: {},
    pipeline: { funnelOrder: [], funnelCounts: {}, records: [{ title: 'omit me' }] },
  }
  assert.equal(JSON.stringify(project(data)).includes('omit me'), false)
  assert.throws(() => project({}))
})

const gpRows = [
  {
    id: 'gp:west',
    source: 'gatherpress',
    group: 'West',
    country: 'USA',
    members: null,
    leaders: null,
    last: '',
    next: '2027-01-13',
    cat: 'Never',
    inPerson365: 0,
    online365: 0,
  },
  {
    id: 'gp:huddle',
    source: 'gatherpress',
    group: 'Huddle',
    country: 'Online',
    members: null,
    leaders: null,
    last: '2026-09-04',
    cat: 'Fading',
    inPerson365: 0,
    online365: 1,
  },
]
const meetupRows = [
  { id: 1, group: 'Empty', country: 'USA', leaders: [], last: '2026-12-01', cat: 'Active' },
  { id: 2, group: 'Staffed', country: 'USA', leaders: [{ n: 'A' }], last: '2026-01-02', cat: 'Fading' },
  { id: 3, group: 'Asleep', country: 'USA', leaders: [{ n: 'B' }], last: '', cat: 'Never' },
]
const combined = withGatherPress(
  { dates: { meetups: '2026-12-18' }, meetups: { allGroups: meetupRows } },
  { asOf: '2026-12-18', groups: gpRows, unavailable: { leaders: 'login' } },
)
test('GatherPress rows join the directory with their source and date', () => {
  assert.equal(combined.meetups.allGroups.length, 5)
  assert.equal(combined.dates.gatherpress, '2026-12-18')
  assert.equal(filterGroups(combined.meetups.allGroups, { source: 'meetup' }).rows.length, 3)
  assert.equal(filterGroups(combined.meetups.allGroups, { source: 'gatherpress' }).rows.length, 2)
  const bad = { dates: {}, meetups: { allGroups: meetupRows } }
  assert.equal(withGatherPress(bad, null), bad)
  assert.equal(withGatherPress(bad, { asOf: 'nope', groups: gpRows }), bad)
})
test('needs organizer never counts a private organizer list as empty', () => {
  assert.equal(needsOrganizer(gpRows[0]), null)
  assert.equal(needsOrganizer(meetupRows[0]), true)
  const r = filterGroups(combined.meetups.allGroups, { need: 'no-organizer' }, '2026-12-18')
  assert.deepEqual(
    r.rows.map((g) => g.id),
    [1],
  )
  assert.equal(r.unknownOrganizers, 2)
  const usa = filterGroups(
    combined.meetups.allGroups,
    { need: 'no-organizer', country: 'USA' },
    '2026-12-18',
  )
  assert.equal(usa.unknownOrganizers, 1)
})
test('six quiet months covers both platforms, excluding missing history', () => {
  const r = filterGroups(combined.meetups.allGroups, { need: 'quiet', sort: 'name' }, '2026-12-18')
  assert.deepEqual(
    r.rows.map((g) => g.id),
    [2],
  )
  assert.equal(quiet({ last: '', next: '2026-12-19' }, '2026-12-18'), false)
  assert.equal(quiet({ last: '2026-06-18' }, '2026-12-18'), false)
  assert.equal(quiet({ last: '2026-06-17' }, '2026-12-18'), true)
})

test('a stale GatherPress pull does not age into inactivity on the next Meetup refresh', () => {
  const groups = [{ ...gpRows[1], reportDate: '2026-12-18', last: '2026-06-18' }]
  assert.equal(filterGroups(groups, { need: 'quiet' }, '2026-12-26').rows.length, 0)
  assert.equal(quiet({ last: '2026-01-01', recurringSeries: 1 }, '2026-12-26'), false)
})

test('format filters do not infer online-only activity from unknown venues', () => {
  const groups = [{ ...gpRows[1], unknownFormat365: 1 }, gpRows[0]]
  for (const format of ['online-only', 'no-in-person']) {
    assert.equal(filterGroups(groups, { format }).rows.length, 0)
  }
})

test('future events and outreach lists respect coverage, format and the 90-day boundary', () => {
  const now = Date.parse('2027-01-01T12:00:00Z')
  const soon = { start: now / 1000 + 600, format: 'hybrid' }
  const later = { start: now / 1000 + 3600, format: 'online' }
  const active = { cat: 'Active', last: '2026-10-03', schedule: [] }
  const quiet = { cat: 'Fading', last: '2026-10-02', schedule: [later] }
  const groups = [
    active, { ...active, schedule: undefined }, { ...active, reportDate: '2026-12-30' },
    quiet, { ...quiet, schedule: [soon, later], recurringSeries: 1 },
    { cat: 'Never', schedule: [soon] }, { ...quiet, schedule: [{ ...soon, start: 1 }] },
  ].map((g, id) => ({ ...g, group: String(id), id }))
  const find = (need) => filterGroups(groups, { need, sort: 'next' }, '2027-01-01', now)
  const ids = (need) => find(need).rows.map((g) => g.id)
  assert.deepEqual(ids('unscheduled'), [0])
  assert.equal(find('unscheduled').unknownSchedules, 2)
  assert.deepEqual(ids('returning'), [3])
  assert.deepEqual(ids('upcoming'), [4, 5, 3])
  assert.deepEqual(ids('next-hybrid'), [4, 5])
  assert.deepEqual(ids('next-online'), [3, 4])
})
