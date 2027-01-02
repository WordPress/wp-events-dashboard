// Generate only the fields the public UI reads. The original JSON remains available to existing consumers.
import { readFile, writeFile } from 'node:fs/promises'
import { project, validDate, withGatherPress } from './src/model.js'

const read = async (path) => JSON.parse(await readFile(path, 'utf8'))
const output = 'dashboard-report.json'
const raw = await read('dashboard_data.json')
const report = project(raw)
if (!report.meetups.allGroups.length) throw Error('Missing Meetup data')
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
const data = withGatherPress(report, gp)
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
  next: g.next,
  recurringSeries: g.recurringSeries,
  unknownFormat365: g.unknownFormat365,
}))
await writeFile(output, JSON.stringify(data) + '\n')
