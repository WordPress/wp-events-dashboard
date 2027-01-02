import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit } from 'playwright'
import { filterGroups } from '../src/model.js'

const base = 'https://wordpress.github.io/wp-events-dashboard/'
const url = pathToFileURL(resolve(process.argv[2] || '..', 'index.html')).href
const read = async (file) => JSON.parse(await readFile(resolve(process.argv[3] || '..', file), 'utf8'))
const source = await read('dashboard-report.json'),
  hist = await read('history.json')
const type = process.env.ENGINE === 'webkit' ? webkit : chromium
const browser = await type.launch({ executablePath: process.env.BROWSER })
const errors = []
async function page(mode = {}, options = {}) {
  const p = await browser.newPage({ viewport: { width: 1320, height: 900 }, ...options })
  p.setDefaultTimeout(4000)
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  await p.route(base + '*', async (r) => {
    const daily = r.request().url().endsWith('history.json')
    if (daily && mode.wait) await mode.wait
    const failed = daily ? mode.history : mode.main
    await r.fulfill({
      status: failed ? 503 : 200,
      json: failed ? null : daily ? hist : mode.data || source,
      headers: { 'access-control-allow-origin': '*' },
    })
  })

  if (mode.fonts) {
    await p.route('**/*.woff*', async (route) => {
      await mode.fonts
      await route.continue()
    })
  }
  await p.goto(url, { waitUntil: mode.fonts ? 'domcontentloaded' : 'load' })
  return p
}
const tab = (k) => '#tab-' + k
async function audit(p, name) {
  if (!process.env.AXE) return
  if (!(await p.evaluate(() => !!window.axe)))
    await p.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
  const violations = await p.evaluate(async () =>
    (
      await window.axe.run({
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })
    ).violations.map((v) => [v.id, v.nodes.length, v.nodes[0].target, v.nodes[0].failureSummary]),
  )
  console.log(name, JSON.stringify(violations))
  if (violations.length) errors.push(violations)
}
async function checkSchedules() {
  const stamp = new Date().toISOString().slice(0, 10)
  const sample = { id: 'gp:test', group: 'Example group', source: 'gatherpress', country: 'Spain',
    reportDate: stamp, last: '2020-01-01', cat: 'Inactive', url: 'https://events.wordpress.org/group/test/' }
  const first = { date: '2100-01-01', format: 'online', start: 4102444800, title: 'Workshop', url: sample.url + 'event/workshop/' }
  const second = { ...first, format: 'hybrid', title: 'Open discussion', start: first.start + 3600 }
  const data = { ...source, dates: { ...source.dates, gatherpress: stamp }, gatherpress: { groups: 3, asOf: stamp },
    meetups: { gatherpressOnly: true, groups: 3, allGroups: [
      { ...sample, schedule: [first, second] },
      { ...sample, id: 'gp:empty', cat: 'Active', last: stamp, schedule: [] },
      { ...sample, id: 'gp:missing', cat: 'Active', last: stamp },
    ] } }
  delete data.dates.meetups
  const only = await page({ data, history: true }, { viewport: { width: 375, height: 812 } })
  await only.waitForSelector('.schedule')
  assert.equal(await only.locator('.scoreboard, .metrics').count(), 0)
  assert.equal(await only.innerText('.schedule-links a[href*="unscheduled"] strong'), '1')
  await only.locator('.schedule-links a[href*="returning"]').press('Enter')
  await only.waitForSelector('tbody')
  assert.equal(await only.locator('#source, [data-view=map], #sort option[value=members]').count(), 0)
  assert.equal(await only.locator('.event a').first().getAttribute('href'), first.url)
  await only.locator('summary').press('Enter')
  assert.equal(await only.locator('.event:visible').count(), 2)
  assert.ok(await only.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await audit(only, 'Upcoming events')
  await only.click('#moreFilters')
  await only.selectOption('#need', 'next-hybrid')
  assert.match(await only.innerText('tbody'), /Open discussion/)
  assert.doesNotMatch(await only.innerText('tbody'), /Workshop/)
  await only.reload()
  await only.waitForSelector('tbody')
  assert.equal(await only.inputValue('#need'), 'next-hybrid')
  await only.click('#clearFilters')
  assert.equal(await only.inputValue('#sort'), 'name')
  await only.close()
}
async function checkSectionMenu() {
  // On a cold load the section menu caches the measured title width until reload.
  let release
  const fonts = new Promise((resolve) => { release = resolve })
  const p = await page({ fonts }, { viewport: { width: 667, height: 620 }, reducedMotion: 'reduce' })
  const bar = p.locator('.wp-block-wporg-local-navigation-bar')
  const trigger = bar.locator('.wp-block-navigation__responsive-container-open:visible')
  const current = bar.locator('a[aria-current=page]:visible')
  try {
    assert.equal(await trigger.count(), 1, 'Use the compact menu before fonts load')
    assert.equal(await current.count(), 0)
  } finally {
    release()
  }
  await p.waitForLoadState('load')
  await p.evaluate(() => document.fonts.ready)
  await trigger.press('Enter')
  await current.waitFor()
  await p.keyboard.press('Escape')
  await current.waitFor({ state: 'hidden' })
  assert.ok(await trigger.evaluate((button) => document.activeElement === button))
  for (const width of [667, 768, 710, 704, 690, 600, 599, 375, 900, 667]) {
    await p.setViewportSize({ width, height: 620 })
    await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const fits = await bar.evaluate((el) => {
      const { top, bottom } = el.getBoundingClientRect()
      const items = [...el.querySelectorAll('a,button')].filter((item) => item.offsetWidth)
      return items.every((item) => {
        const box = item.getBoundingClientRect()
        return box.top >= top - 1 && box.bottom <= bottom + 1 && box.right <= innerWidth + 1
      })
    })
    assert.ok(fits, 'Section menu should fit on one line at ' + width + 'px')
    assert.equal((await trigger.count()) + (await current.count()), 1)
  }
  await p.close()
}
try {
  await checkSectionMenu()
  await checkSchedules()
  const p = await page()
  await p.waitForSelector('#chart')
  assert.equal(await p.locator('.bucket').count(), 4)
  const meetup = filterGroups(source.meetups.allGroups, { source: 'meetup' }).counts
  assert.equal(await p.innerText('[data-metric=groups] b'), String(meetup.active))
  await p.evaluate(() => document.fonts.ready)
  assert.equal(await p.locator('.wp-block-wporg-global-footer').count(), 1)
  assert.equal(await p.locator('.wporg-events__stats .wp-block-column').count(), 4)
  assert.equal(
    await p.locator('.wp-block-post-title').evaluate((el) => getComputedStyle(el).fontSize),
    '50px',
  )
  assert.match(
    await p.locator('.wp-block-post-title').evaluate((el) => getComputedStyle(el).fontFamily),
    /EB Garamond/,
  )
  const localNav = '.wp-block-wporg-local-navigation-bar'
  const current = localNav + ' a[aria-current=page]:visible'
  assert.equal(await p.innerText(current), 'Dashboard')
  for (const selector of ['.metrics b', '.metrics span', '#main h2', '.figure']) {
    assert.match(await p.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily), /Inter/)
  }
  if (source.meetups.changeStart) {
    for (const need of ['reactivated', 'newlyQuiet']) {
      const rows = source.meetups.allGroups.filter((g) => g.change === need)
      const link = p.locator(`.scoreboard a[href*="${need}"]`)
      assert.equal(await link.locator('strong').innerText(), String(rows.length))
      await link.press('Enter')
      await p.waitForSelector('#need')
      assert.equal(await p.inputValue('#need'), need)
      assert.equal(await p.inputValue('#source'), 'meetup')
      assert.equal(parseInt(await p.innerText('#resultsMeta')), rows.length)
      if (rows.length) {
        assert.match(
          await p.locator('tbody th').first().innerText(),
          need === 'reactivated' ? /Previous meeting/ : /Quiet since/,
        )
        await p.reload()
        await p.waitForSelector('tbody')
        assert.equal(await p.inputValue('#need'), need)
      }
      await p.selectOption('#source', 'gatherpress')
      assert.equal(await p.inputValue('#need'), 'all')
      await p.click('#clearFilters')
      assert.equal(await p.inputValue('#need'), 'all')
      await p.click(tab('pulse'))
      await p.waitForSelector('#chart')
    }
  }
  const metricRow = await p.locator('.metrics').boundingBox()
  await audit(p, 'Overview')
  await p.click('[data-days="90"]')
  await p.click('[data-metric="members"]')
  assert.match(p.url(), /metric=members&days=90/)
  assert.deepEqual(await p.locator('.metrics').boundingBox(), metricRow)
  assert.equal(await p.innerText(current), 'Dashboard')
  await p.focus('#inspect')
  const before = await p.getAttribute('#inspect', 'aria-valuetext')
  await p.keyboard.press('ArrowLeft')
  assert.notEqual(await p.getAttribute('#inspect', 'aria-valuetext'), before)
  await p.click('.bucket[href*="fading"]')
  assert.equal(await p.getAttribute('[data-status=fading]', 'aria-pressed'), 'true')
  assert.equal(await p.inputValue('#source'), 'meetup')
  const fading = filterGroups(source.meetups.allGroups, { source: 'meetup', status: 'fading' }).rows
    .length
  assert.equal(await p.innerText('#resultsMeta'), fading + ' groups')
  await p.click('#clearFilters')
  await p.selectOption('#format', 'online-only')
  const groups = source.meetups.allGroups
  const expected = filterGroups(groups, { format: 'online-only' }, source.dates.meetups).counts.all
  assert.equal(await p.innerText('[data-status=all] span'), String(expected))
  assert.equal(await p.innerText('#resultsMeta'), expected + ' groups')
  const baseline = await p.locator('#statusPills').boundingBox()
  await p.focus('[data-status=active]')
  await p.keyboard.press('Space')
  assert.equal(await p.evaluate(() => document.activeElement.dataset.status), 'active')
  assert.deepEqual(await p.locator('#statusPills').boundingBox(), baseline)
  await p.fill('#q', 'London')
  await p.press('#q', 'Enter')
  assert.equal(await p.inputValue('#q'), 'London')
  assert.equal(await p.innerText(current), 'Dashboard')
  await p.click(tab('about'))
  await p.waitForTimeout(250)
  assert.ok(p.url().endsWith('#/about'))
  await audit(p, 'Sources')
  await p.goBack()
  await p.waitForSelector('#q')
  assert.equal(await p.inputValue('#q'), 'London')
  await p.click('#clearFilters')
  await p.fill('#q', 'zzzz-no-matches')
  await p.click('#emptyClear')
  assert.equal(await p.inputValue('#q'), '')
  await p.click('[data-page="1"]')
  assert.match(p.url(), /page=2/)
  await p.click('#clearFilters')
  if (source.gatherpress) {
    await p.selectOption('#need', 'no-organizer')
    const need = filterGroups(groups, { need: 'no-organizer' }, source.dates.meetups)
    assert.equal(await p.innerText('#resultsMeta'), need.rows.length + ' groups')
    assert.match(
      await p.innerText('#needNote'),
      new RegExp(`^${need.unknownOrganizers} GatherPress groups are not included`),
    )
    assert.match(p.url(), /need=no-organizer/)
    await p.selectOption('#need', 'quiet')
    await p.selectOption('#source', 'gatherpress')
    const quiet = filterGroups(groups, { need: 'quiet', source: 'gatherpress' }, source.dates.meetups)
    assert.equal(await p.innerText('#resultsMeta'), quiet.rows.length + ' groups')
    assert.equal(
      await p.locator('tbody .people:has-text("Not public")').count(),
      Math.min(25, quiet.rows.length),
    )
    await audit(p, 'GatherPress')
    assert.match(await p.innerText('#needNote'), /missing history/)
    await p.click('#clearFilters')
    assert.equal(await p.inputValue('#source'), 'all')
  }
  await audit(p, 'Meetups')
  const trigger = p.locator('[data-org]').first()
  await trigger.focus()
  const triggerRect = await trigger.boundingBox()
  await p.keyboard.press('Enter')
  await p.waitForSelector('[role=dialog]')
  await p.waitForFunction(() => document.activeElement.matches('ui-dialog-close button'))
  await p.keyboard.press(type === webkit ? 'Alt+Tab' : 'Tab')
  assert.ok(await p.evaluate(() => document.activeElement.matches('ui-dialog-content a')))
  await audit(p, 'Organizers')
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => document.activeElement.matches('[data-org]'))
  assert.deepEqual(await trigger.boundingBox(), triggerRect)
  assert.equal(await p.locator('script[src$="atlas.js"]').count(), 0)
  await p.click('[data-view=map]')
  await p.waitForSelector('.leaflet-container')
  await p.waitForSelector('.cluster')
  const countries = p.locator('#map path.country')
  const states = p.locator('#map path.state-lines')
  assert.ok((await countries.count()) > 200)
  assert.equal(await states.count(), 1)
  assert.ok((await states.first().getAttribute('d')).length > 100)
  assert.equal(await states.first().evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  assert.notEqual(await states.first().getAttribute('stroke'), await countries.first().getAttribute('stroke'))
  assert.ok(
    Number(await countries.first().getAttribute('stroke-width')) >
      Number(await states.first().getAttribute('stroke-width')),
  )
  await p.click('.leaflet-control-zoom-in')
  await p.waitForFunction(() => document.querySelectorAll('#map .state-lines').length > 1)
  await p.click('.leaflet-control-zoom-out')
  await p.waitForFunction(() => document.querySelectorAll('#map .state-lines').length === 1)
  await p.fill('#q', 'Sydney')
  await p.waitForSelector('.marker')
  await p.locator('.marker').first().focus()
  await p.keyboard.press('Enter')
  await p.waitForSelector('.leaflet-popup')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.leaflet-popup', { state: 'detached' })
  assert.ok(await p.evaluate(() => document.activeElement.matches('.marker')))
  await p.click('[data-view=list]')
  await p.click(tab('wordcamps'))
  await p.selectOption('#year', '3')
  assert.match(p.url(), /year=3/)
  await p.reload()
  await p.waitForSelector('#year')
  assert.equal(await p.inputValue('#year'), '3')
  assert.ok(
    !(await p
      .locator('main')
      .innerText()
      .then((s) => s.includes(source.pipeline.records?.[0]?.title))),
  )
  await audit(p, 'Events')
  await p.evaluate(() => {
    let start
    window.timings = []
    addEventListener(
      'pointerdown',
      (e) => {
        start = e.target.closest('nav a') ? performance.now() : null
      },
      true,
    )
    new MutationObserver(() => {
      if (start) {
        window.timings.push(performance.now() - start)
        start = 0
      }
    }).observe(document.querySelector('main'), { childList: true, subtree: true })
  })
  for (const width of [320, 375, 390, 580, 768, 981, 1024, 1320]) {
    await p.setViewportSize({ width, height: 820 })
    for (const k of ['pulse', 'about', 'wordcamps', 'meetups']) {
      await p.click(tab(k))
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        width + ' ' + k,
      )
      assert.equal(await p.evaluate(() => document.activeElement.id), 'main')
      if (width === 375 && k === 'meetups') {
        assert.ok((await p.locator('tbody tr').first().boundingBox()).y < 480)
        await audit(p, 'Mobile Meetups')
        await p.click('#moreFilters')
        const current = await p.locator('#country').boundingBox()
        await p.selectOption('#country', 'India')
        assert.deepEqual(await p.locator('#country').boundingBox(), current)
        await p.click('#moreFilters')
        assert.ok((await p.locator('tbody tr').count()) > 0)
      }
    }
  }
  const times = await p.evaluate(() => window.timings)
  console.log(
    'View timings in ms',
    times.length,
    'median',
    times.sort((a, b) => a - b)[Math.floor(times.length / 2)],
    'max',
    Math.max(...times),
  )
  assert.equal(times.length, 32)
  assert.ok(Math.max(...times) < 100)
  await p.click(tab('pulse'))
  const first = await p.locator(tab('meetups')).boundingBox()
  const second = await p.locator(tab('wordcamps')).boundingBox()
  await p.evaluate(() => {
    window.presses = []
    addEventListener('pointerdown', () => window.presses.push(performance.now()), true)
  })
  await p.mouse.click(first.x + 5, first.y + 10)
  await p.mouse.click(second.x + 5, second.y + 10)
  assert.ok(p.url().endsWith('#/wordcamps'))
  const ms = await p.evaluate(() => window.presses[1] - window.presses[0])
  console.log('Second click accepted after', ms, 'ms')
  assert.ok(ms < 200)
  await p.close()

  let release
  const slow = await page({
    wait: new Promise((resolve) => {
      release = resolve
    }),
  })
  await slow.waitForSelector('.activity')
  await slow.click(tab('meetups'))
  await slow.fill('#q', 'Berlin')
  release()
  await slow.waitForFunction(() => !!localStorage.getItem('wp-events:report-v3'))
  assert.equal(await slow.inputValue('#q'), 'Berlin')
  await slow.click(tab('pulse'))
  await slow.waitForSelector('#chart')
  await slow.close()
  const mode = { history: true }
  const touch = await page(mode, {
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    viewport: { width: 375, height: 812 },
  })
  await touch.waitForSelector('.activity')
  await touch.waitForFunction(() =>
    document.querySelector('#notice').textContent.includes('history unavailable'),
  )
  const menu = '.wp-block-navigation__responsive-container-open'
  const globalMenu = touch.locator('header .global-header__navigation ' + menu)
  assert.ok((await globalMenu.boundingBox()).x > 300)
  await globalMenu.tap()
  await touch.waitForFunction(() => document.activeElement.matches('header .is-menu-open a'))
  await touch.keyboard.press('Escape')
  await touch.waitForSelector('.is-menu-open', { state: 'hidden' })
  await touch.tap('header .global-header__search ' + menu)
  await touch.waitForFunction(() =>
    document.activeElement.matches('header .is-menu-open input[type=search]'),
  )
  await touch.keyboard.press('Escape')
  await touch.waitForSelector('.is-menu-open', { state: 'hidden' })
  await touch.tap(tab('about'))
  await touch.tap(localNav + ' ' + menu + ':visible')
  await touch.tap(localNav + ' .is-menu-open a[href="#/pulse"]')
  await touch.waitForSelector('.is-menu-open', { state: 'hidden' })
  assert.equal(await touch.locator('html.has-modal-open').count(), 0)
  assert.equal(await touch.locator('.activity').count(), 1)
  if (source.meetups.changeStart) {
    await touch.tap('.scoreboard a[href*="newlyQuiet"]')
    assert.equal(await touch.inputValue('#need'), 'newlyQuiet')
    assert.match(await touch.innerText('#needNote'), /91 to 180 days/)
    await touch.tap('#clearFilters')
  }
  await touch.tap(tab('meetups'))
  await touch.locator('[data-org]').first().tap()
  await touch.waitForSelector('[role=dialog]')
  assert.equal(
    await touch.locator('[role=dialog]').evaluate((el) => getComputedStyle(el).transform),
    'none',
  )
  await touch.tap('ui-dialog-close button')
  await touch.tap('[data-view=map]')
  await touch.waitForSelector('.cluster')
  assert.equal(await touch.getAttribute('#pan', 'aria-pressed'), 'false')
  await touch.waitForSelector('#map path.state-lines')
  await touch.tap('.leaflet-control-zoom-in')
  await touch.waitForSelector('#map path.state-lines')
  await touch.tap('[data-view=list]')
  mode.main = true
  await touch.reload()
  await touch.waitForFunction(() =>
    document.querySelector('#notice').textContent.includes('saved report'),
  )
  await touch.waitForSelector('tbody')
  await touch.close()
  const down = { main: true }
  const offline = await page(down)
  await offline.waitForSelector('#notice button')
  down.main = false
  await offline.click('#notice button')
  await offline.waitForSelector('#chart')
  await offline.close()
  assert.deepEqual(errors, [])
  console.log('All browser checks passed')
} finally {
  await browser.close()
}
