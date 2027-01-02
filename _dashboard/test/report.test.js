import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('daily updates preserve the last complete directory and exclude application details', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'events-report-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const save = (file, value) => writeFile(join(cwd, file), JSON.stringify(value))
  const run = async () => {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('../report.mjs', import.meta.url)), 'groups.json'],
      { cwd, stdio: 'pipe' },
    )
    return JSON.parse(await readFile(join(cwd, 'dashboard-report.json'), 'utf8'))
  }
  const source = {
    dates: { meetups: '2026-12-18' },
    events: {},
    meetups: {
      allGroups: [{ id: 1, url: 'test', leaders: [{ n: 'Organizer', email: 'omit' }] }],
      reactivation: { reactivated: [{ url: 'test', group: 'omit' }] },
    },
    pipeline: { funnelOrder: [], funnelCounts: {}, records: [{ title: 'omit' }] },
  }
  await save('dashboard_data.json', source)
  const groups = [{ id: 'gp:test', source: 'gatherpress', leaders: null, location: 'omit' }]
  await save('groups.json', { asOf: source.dates.meetups, groups })
  const report = await run()
  assert.equal(report.meetups.allGroups.length, 2)
  assert.equal(report.meetups.changeStart, undefined)
  assert.equal(report.meetups.allGroups[0].change, undefined)
  assert.ok(!JSON.stringify(report).includes('omit'))
  source.dates.meetups = '2026-12-19'
  await save('dashboard_data.json', source)
  await save('groups.json', { asOf: source.dates.meetups, groups, errors: [{ slug: 'missing' }] })
  const fallback = await run()
  assert.equal(fallback.dates.meetups, '2026-12-19')
  assert.equal(fallback.dates.gatherpress, '2026-12-18')
  assert.deepEqual(fallback.meetups.allGroups, report.meetups.allGroups)
  source.meetups.reactivation = {
    method: 'consecutive-v1', from: '2026-09-21', to: source.dates.meetups,
    reactivated: [{ url: 'test', previous: '2026-08-10', met: '2026-12-01', extra: 'omit' }],
    newlyQuiet: [],
  }
  await save('dashboard_data.json', source)
  const updated = await run()
  assert.equal(updated.meetups.changeStart, '2026-09-21')
  assert.equal(updated.meetups.allGroups[0].change, 'reactivated')
  assert.equal(updated.meetups.allGroups[0].previous, '2026-08-10')
  assert.equal(updated.meetups.allGroups[1].change, undefined)
  assert.ok(!JSON.stringify(updated).includes('omit'))
})

test('matched schedules preserve the group fields and GatherPress can run on its own', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'events-schedules-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const save = (name, value) => writeFile(join(cwd, name), JSON.stringify(value))
  const run = async (mode = '') => {
    execFileSync(process.execPath, [fileURLToPath(new URL('../report.mjs', import.meta.url)), 'gp.json'],
      { cwd, env: { ...process.env, GROUP_SOURCE: mode }, stdio: 'pipe' })
    return JSON.parse(await readFile(join(cwd, 'dashboard-report.json'), 'utf8'))
  }
  const asOf = '2027-01-01'
  const meetup = { id: 1, url: 'https://www.meetup.com/Test/', group: 'Test', city: 'One', country: 'Two', last: '2026-12-20' }
  const source = { dates: { meetups: asOf }, events: {}, pipeline: { funnelOrder: [], funnelCounts: {} },
    meetups: { allGroups: [meetup], map: { points: [[1, 1, 'a', 1]] } } }
  const event = { start: 4102444800, date: '2100-01-01', format: 'online', title: 'Test', url: 'https://www.meetup.com/test/events/123/?private=omit', token: 'omit' }
  const gp = { id: 'gp:test', source: 'gatherpress', group: 'Example', schedule: [] }
  await save('gp.json', { groups: [gp], asOf })
  await save('dashboard_data.json', source)
  await save('meetup_schedule.json', { groups: { test: [event] }, asOf })
  const report = await run()
  const first = report.meetups.allGroups[0]
  for (const k of Object.keys(meetup)) assert.equal(first[k], meetup[k])
  assert.equal(first.next, event.date)
  assert.equal(first.schedule[0].token, undefined)
  assert.equal(first.schedule[0].url, 'https://www.meetup.com/test/events/123/')
  await save('gp.json', { groups: [gp], asOf, errors: [{ slug: 'missing' }] })
  assert.equal((await run()).meetups.allGroups[1].schedule, undefined)
  await save('gp.json', { groups: [gp], asOf })
  assert.deepEqual(report.meetups.allGroups[1].schedule, [])
  await save('meetup_schedule.json', { groups: { test: [] }, asOf: '2026-12-29' })
  assert.equal((await run()).meetups.allGroups[0].schedule, undefined)
  delete source.meetups
  delete source.dates.meetups
  await save('dashboard_data.json', source)
  const single = await run('gatherpress')
  assert.equal(single.meetups.gatherpressOnly, true)
  assert.equal(single.meetups.groups, 1)
  assert.equal(single.meetups.map.points, undefined)
  assert.deepEqual(single.meetups.allGroups.map(g => g.source), ['gatherpress'])
})
