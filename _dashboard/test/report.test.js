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
    meetups: { allGroups: [{ id: 1, leaders: [{ n: 'Organizer', email: 'omit' }] }] },
    pipeline: { funnelOrder: [], funnelCounts: {}, records: [{ title: 'omit' }] },
  }
  await save('dashboard_data.json', source)
  const groups = [{ id: 'gp:test', source: 'gatherpress', leaders: null, location: 'omit' }]
  await save('groups.json', { asOf: source.dates.meetups, groups })
  const report = await run()
  assert.equal(report.meetups.allGroups.length, 2)
  assert.ok(!JSON.stringify(report).includes('omit'))
  source.dates.meetups = '2026-12-19'
  await save('dashboard_data.json', source)
  await save('groups.json', { asOf: source.dates.meetups, groups, errors: [{ slug: 'missing' }] })
  const fallback = await run()
  assert.equal(fallback.dates.meetups, '2026-12-19')
  assert.equal(fallback.dates.gatherpress, '2026-12-18')
  assert.deepEqual(fallback.meetups.allGroups, report.meetups.allGroups)
})
