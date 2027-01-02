// Generate only the fields the public UI reads. The original JSON remains available to existing consumers.
import { readFile, writeFile } from 'node:fs/promises'
import { eventFormats, project, validDate, withGatherPress } from './src/model.js'

const read = async (path) => JSON.parse(await readFile(path, 'utf8'))
const output = 'dashboard-report.json'
const raw = await read('dashboard_data.json')
const gpOnly = process.env.GROUP_SOURCE === 'gatherpress'
const snapshot = process.argv[2] && (await read(process.argv[2]).catch(() => null))
let gp = snapshot
if (!gp?.groups?.length || !validDate(gp.asOf) || gp.errors?.length) {
  // Never replace a complete GatherPress directory with a failed or partial pull.
  const previous = await read(output)
  gp = {
    asOf: previous.dates.gatherpress,
    groups: previous.meetups.allGroups.filter((g) => g.source === 'gatherpress'),
  }
  console.warn('Keeping GatherPress groups from', gp.asOf)
}
if (!validDate(gp.asOf) || !gp.groups.length) throw Error('No usable GatherPress data')
// Switching providers is deliberate. An outage must never look like a migration.
if (gpOnly) {
  raw.meetups = { allGroups: [], gatherpressOnly: true }
  delete raw.dates.meetups
  raw.dates.gatherpress = gp.asOf
}
const report = project(raw)
if (!gpOnly && !report.meetups.allGroups.length) throw Error('Missing Meetup data')
const data = withGatherPress(report, gp)
if (gpOnly) {
  data.meetups.groups = gp.groups.length
  data.meetups.countries = new Set(gp.groups.map((g) => g.country).filter(Boolean)).size
}
const network = gpOnly ? null : await read('meetup_schedule.json').catch(() => null)

const now = Date.now()
function scheduleFields(g) {
  const fromGP = g.source === 'gatherpress'
  const slug = g.url?.match(/^https?:\/\/(?:www\.)?meetup\.com\/([^/?#]+)/i)?.[1]?.toLowerCase()
  const entries = fromGP ? (gp === snapshot ? g.schedule : undefined)
    : network?.asOf === data.dates.meetups && slug ? network.groups?.[slug] : undefined
  // Unknown coverage is different from a confirmed empty list.
  if (!Array.isArray(entries)) return fromGP && g.next ? { next: g.next } : {}
  const schedule = []
  for (const event of entries) {
    const { date, start, format, title } = event || {}
    const url = typeof event?.url === 'string' && event.url.split(/[?#]/)[0]
    const publicPage = fromGP ? /^https:\/\/events\.wordpress\.org\/group\//i
      : /^https:\/\/(?:www\.)?meetup\.com\//i
    if (!validDate(date) || !Number.isSafeInteger(start) || !publicPage.test(url) || !Object.hasOwn(eventFormats, format) ||
        typeof title !== 'string' || !title.trim()) return {}
    if (start * 1000 > now) schedule.push({ date, start, format, title, url })
  }
  schedule.sort((a, b) => a.start - b.start)
  return { schedule, next: schedule[0]?.date || '' }
}
if (data.gatherpress.groups !== gp.groups.length) throw Error('Unexpected GatherPress group IDs')
// Old baseline reports have the same list names, but cannot prove a break.
const rx = raw.meetups.reactivation
const changes = new Map()
if (rx?.method === 'consecutive-v1' && rx.to === data.dates.meetups && validDate(rx.from)) {
  data.meetups.changeStart = rx.from
  for (const { url, met, previous } of rx.reactivated)
    changes.set(url, { change: 'reactivated', met, previous })
  for (const { url, since } of rx.newlyQuiet) changes.set(url, { change: 'newlyQuiet', since })
}
data.meetups.allGroups = data.meetups.allGroups.map((g) => ({
  ...(g.source !== 'gatherpress' && changes.get(g.url)),
  id: g.id,
  group: g.group,
  city: g.city,
  country: g.country,
  url: g.url,
  members: g.members,
  cat: g.cat,
  last: g.last,
  lastInPerson: g.lastInPerson,
  inPerson365: g.inPerson365,
  online365: g.online365,
  leaders: g.leaders?.map(({ n, u }) => ({ n, u })) ?? null,
  source: g.source,
  reportDate: g.source === 'gatherpress' ? gp.asOf : undefined,
  ...scheduleFields(g),
  recurringSeries: g.recurringSeries,
  unknownFormat365: g.unknownFormat365,
}))
await writeFile(output, JSON.stringify(data) + '\n')
