import { test } from 'node:test'
import assert from 'node:assert/strict'
import { feature } from 'topojson-client'
import atlas from '../src/boundaries.json' with { type: 'json' }

test('country and state paths do not draw across the date line', () => {
  // Leaflet draws straight segments. Each path must already be split at ±180°.
  for (const layer of [atlas.objects.countries, atlas.objects.states]) {
    for (const { geometry } of feature(atlas, layer).features) {
      const { type, coordinates } = geometry
      const paths = type === 'MultiPolygon' ? coordinates.flat() : coordinates
      for (const path of paths) {
        for (let i = 1; i < path.length; i++) {
          assert.ok(Math.abs(path[i][0] - path[i - 1][0]) <= 180)
        }
      }
    }
  }
})
