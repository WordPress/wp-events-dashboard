import { feature } from 'topojson-client'
import atlas from './boundaries.json'

window.countries = feature(atlas, atlas.objects.countries)
window.stateLines = feature(atlas, atlas.objects.states).features
