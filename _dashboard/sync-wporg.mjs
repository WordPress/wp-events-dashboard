// Run explicitly when updating the pinned WordPress.org theme. Normal builds work offline.
import { JSDOM } from 'jsdom'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

assert(process.env.WC, 'Set WC to the WordCamp checkout’s wp-content directory')
const vendor = 'src/wporg'
const origin = 'https://events.wordpress.org/'
const sources = {}
const parent = 'themes/wporg-parent-2021'
const parentSource = parent + '/source/wp-content/' + parent
mkdirSync(join(vendor, 'assets'), { recursive: true })
function get(name, url) {
  assert.equal(new URL(url).origin, new URL(origin).origin)
  sources[name] = url
  return process.argv[2]
    ? readFileSync(join(process.argv[2], name), 'utf8')
    : execFileSync('curl', ['-fsS', url], { encoding: 'utf8' })
}
const save = (name, data) => writeFileSync(join(vendor, name), data)
const page = (name, path) => new JSDOM(get(name, origin + path)).window.document
const archive = page('upcoming.html', 'upcoming-events/')
const home = page('events.html', '')
const site = archive.querySelector('.wp-site-blocks')
const title = site.querySelector('.page-upcoming-title-past-wrapper')
const search = site.querySelector('.wporg-events__filters__search form')
const stats = home.querySelector('.wporg-events__stats')
const column = stats.querySelector('.wp-block-column')

// Keep both responsive menus, the template parts, and the archive's wide content group.
const links = site.querySelectorAll('a[aria-current="page"]')
assert.equal(links.length, 2)
for (const a of links) {
  assert.equal(a.href, origin + 'upcoming-events/')
  const item = a.closest('li')
  const current = item.cloneNode(true)
  current.querySelector('a').href = '#/pulse'
  current.querySelector('span').textContent = 'Dashboard'
  item.parentNode.append(current)
  item.classList.remove('current-menu-item')
  a.removeAttribute('aria-current')
}
title.innerHTML =
  '<h1 id="page-title" class="wp-block-post-title" style="margin:0">Community overview</h1><a href="#/about" class="stamp" hidden></a>'
const wide = site.querySelector('main > .alignwide')
wide.replaceChildren(title, '{{dashboard}}')
assert(!site.querySelector('script, iframe, embed, object, img, style, link, [nonce]'))
assert(!/\son\w+=|javascript:|api[_-]?key|_wpnonce/i.test(site.outerHTML))
save(
  'archive.html',
  `<body class="${archive.body.className
    .replace(/page-id-\d+ /, '')
    .replace('page-slug-upcoming-events', 'page-slug-dashboard')}">
<a class="skip skip-link screen-reader-text" href="#main">Skip to content</a>
${site.outerHTML}
</body>`,
)

// Adapt the search block to filter the local directory without submitting to the archive.
search.removeAttribute('action')
search.setAttribute('aria-label', 'Community groups')
search.querySelector('label').htmlFor = 'q'
search.querySelector('label').textContent = 'Search groups, places, or organizers'
const input = search.querySelector('input')
input.id = 'q'
input.placeholder = 'Search groups'
input.required = false
save('search.html', search.outerHTML)

// Keep the front-cover pattern's group, typography, spacing, and border inside each control.
const group = column.querySelector('.wp-block-group')
const text = group.querySelector('p')
stats.removeAttribute('style')
stats.classList.add('metrics')
const columns = stats.querySelector('.wp-block-columns')
columns.replaceChildren()
const button = home.createElement('button')
button.className = column.className + ' ' + group.className
button.classList.replace('has-eb-garamond-font-family', 'has-inter-font-family')
button.setAttribute('style', group.getAttribute('style'))
button.innerHTML = `<span class="${text.className}"></span><b></b>`
columns.append(button)
save('stats.html', stats.outerHTML)

const css = []
const allowed = new Set([
  'wp-block-navigation-css',
  'wporg-local-navigation-bar-style-css',
  'wporg-global-fonts-css',
  'wporg-parent-block-styles-css',
  'wporg-parent-2021-style-css',
  'wporg-events-2023-style-css',
  'wporg-parent-2021-print-css',
  'wporg-global-header-footer-css',
])
for (const el of archive.querySelectorAll('style, link[rel="stylesheet"]')) {
  if (el.tagName === 'STYLE') {
    if (/^(wp-block-|global-styles-|core-block-supports-)/.test(el.id)) css.push(el.textContent)
    continue
  }
  if (!allowed.delete(el.id)) continue
  let code = get(el.id + '.css', el.href)
  if (el.id === 'wporg-global-fonts-css') {
    code = code.match(/@font-face\s*\{[^}]*(?:Inter|EBGaramond)-latin\.woff2[^}]*\}/g).join('\n')
    css.push(home.querySelector('#wp-block-columns-inline-css').textContent)
  }
  code = code.replace(/url\((\.\.?\/[^)]+)\)/g, (_, relative) => {
    const url = new URL(relative, el.href)
    assert(url.pathname.startsWith('/wp-content/'))
    const file = url.pathname.slice('/wp-content/'.length)
    assert(/\.(woff2|svg)$/.test(file))
    const bytes = readFileSync(join(process.env.WC, file.replace(parent, parentSource)))
    const name = file.split('/').pop()
    const asset = 'assets/' + (file.includes('global-header-footer') ? 'header-' : '') + name
    save(asset, bytes)
    return `url(${asset})`
  })
  css.push(el.media === 'print' ? `@media print {${code}}` : code)
}
assert.equal(allowed.size, 0)
save('theme.css', css.join('\n'))
for (const [id, name] of [
  ['wporg-local-navigation-bar-view-script-js', 'local'],
  ['wporg-global-header-script-js', 'global'],
  ['@wordpress/block-library/navigation/view-js-module', 'navigation'],
])
  save(name + '.js', get(id.replaceAll('/', '_') + '.js', archive.getElementById(id).src))
const imports = JSON.parse(archive.querySelector('script[type=importmap]').textContent).imports
save('interactivity.js', get('interactivity.js', imports['@wordpress/interactivity']))
save('sources.json', JSON.stringify(sources, null, 2) + '\n')
const licenses = ['Inter/LICENSE.txt', 'EB-Garamond/OFL.txt'].map((file) =>
  readFileSync(
    join(process.env.WC, 'mu-plugins-private/wporg-mu-plugins/pub-sync/global-fonts', file),
    'utf8',
  ),
)
save(
  'licenses.txt',
  [
    'WordPress, Gutenberg, wporg-mu-plugins, wporg-parent-2021, and wporg-events-2023. GPL-2.0-or-later. https://wordpress.org/about/license/',
    ...licenses,
  ].join('\n'),
)
