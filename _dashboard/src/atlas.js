import { feature } from 'topojson-client'
import world from 'world-atlas/countries-110m.json'
window.countries = feature(world, world.objects.countries)
// Leaflet projects longitude on a flat plane. Keep adjacent vertices together
// where a ring crosses the date line, avoiding a stroke across the whole map.
for (const { geometry } of window.countries.features) {
  const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const jump = ring[i][0] - ring[i - 1][0]
      if (Math.abs(jump) > 180) ring[i][0] -= Math.sign(jump) * 360
    }
  }
}
