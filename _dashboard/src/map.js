import { $, esc, link, load, fmt, date } from './ui.js'
import { status, statuses } from './model.js'

export function drawMap(body, rows, coords) {
  let map
  const placed = rows.filter((g) => coords.has(g.id))
  if (!placed.length) {
    body.innerHTML = '<p class="empty">No locations recorded. Choose List to see these groups.</p>'
    return () => {}
  }
  body.innerHTML = `<div class="maptools"><button id="pan">Pan</button><button id="wheel" aria-pressed="false">Scroll zoom</button><span role="status" id="mapstatus">${fmt(placed.length)} of ${fmt(rows.length)} groups mapped</span></div>
 <div id="map" aria-label="Map of filtered groups">Loading map…</div><div class="legend">${Object.values(
   statuses,
 )
   .slice(0, 4)
   .map(([label, , color]) => `<span><i style="background:${color}"></i>${label}</span>`)
   .join('')}</div>`
  const node = $('#map')
  if (!$('#mapstyle'))
    document.head.insertAdjacentHTML('beforeend', '<link id="mapstyle" rel="stylesheet" href="dashboard/map.css">')
  Promise.all([load('map.js'), load('atlas.js')])
    .then(() => {
      // A filter change or route switch may have replaced the map during the download.
      if (!node.isConnected) return
      node.textContent = ''
      const L = window.L
      const animate = !matchMedia('(prefers-reduced-motion:reduce)').matches
      map = L.map(node, {
        scrollWheelZoom: false,
        dragging: !matchMedia('(pointer:coarse)').matches,
        zoomAnimation: animate,
        fadeAnimation: animate,
        zoomSnap: 0.25,
        minZoom: 0,
        maxZoom: 8,
        maxBounds: [
          [-85, -200],
          [85, 200],
        ],
        maxBoundsViscosity: 1,
      })
      L.geoJSON(window.countries, {
        style: {
          className: 'country',
          color: '#516580',
          weight: 1.5,
          fillColor: '#fafbfc',
          fillOpacity: 1,
        },
        onEachFeature: (country, layer) =>
          layer.bindTooltip(esc(country.properties.name), { sticky: true }),
      }).addTo(map)
      map.attributionControl.addAttribution('Natural Earth')
      const cluster = L.markerClusterGroup({
        animate,
        maxClusterRadius: 48,
        showCoverageOnHover: false,
        iconCreateFunction: (c) =>
          L.divIcon({ className: 'cluster', html: String(c.getChildCount()), iconSize: [38, 38] }),
      })
      const markers = placed.map((g) => {
        const [label, , color] = statuses[status(g)]
        const icon = L.divIcon({
          className: 'marker',
          html: `<i style="background:${color}"></i>`,
          iconSize: [32, 32],
        })
        const xy = coords.get(g.id)
        const marker = L.marker(xy, { icon, title: g.group })
          .bindTooltip(esc(g.city || g.group), { direction: 'top' })
          .bindPopup(
            () =>
              `<strong>${link(g.url, g.group)}</strong><br>${esc(g.city)}, ${esc(g.country)}<br>${label} · ${fmt(g.members)} members<br>Last met: ${g.last ? date(g.last) : 'No record'}<br><a href="https://www.openstreetmap.org/?mlat=${xy[0]}&amp;mlon=${xy[1]}#map=10/${xy.join('/')}" target="_blank" rel="noreferrer">Area map ↗</a><br><a href="#/meetups?q=${encodeURIComponent(g.group)}">Group and organizers →</a>`,
          )
        marker.on('popupopen', ({ popup }) => {
          if (document.activeElement !== marker.getElement()) return
          const element = popup.getElement()
          element.querySelector('a')?.focus({ preventScroll: true })
          element.onkeydown = (e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              marker.closePopup()
              marker.getElement()?.focus({ preventScroll: true })
            }
          }
        })
        return marker
      })
      map.fitBounds(
        placed.map((g) => coords.get(g.id)),
        { padding: [26, 26], maxZoom: 5 },
      )
      // Major state lines are visible at world scale. Smaller divisions would
      // obscure countries there, so add them as the map zooms in.
      for (const lines of window.stateLines ?? []) {
        const { zoom } = lines.properties
        let layer
        const update = () => {
          if (zoom > 2 && map.getZoom() < zoom) {
            layer?.remove()
            return
          }
          layer ??= L.geoJSON(lines, {
            interactive: false,
            style: { className: 'state-lines', color: '#788ba2', weight: 1, fill: false },
          })
          layer.addTo(map)
        }
        update()
        map.on('zoomend', update)
      }
      cluster.addLayers(markers)
      map.addLayer(cluster)
      for (const [button, control] of [
        [$('#pan'), map.dragging],
        [$('#wheel'), map.scrollWheelZoom],
      ]) {
        button.setAttribute('aria-pressed', control.enabled())
        button.onclick = () => {
          control.enabled() ? control.disable() : control.enable()
          button.setAttribute('aria-pressed', control.enabled())
        }
      }
    })
    .catch(() => {
      if (node.isConnected) node.textContent = 'Map unavailable. Choose List to see the same groups.'
    })
  return () => {
    map?.remove()
    map = null
  }
}
