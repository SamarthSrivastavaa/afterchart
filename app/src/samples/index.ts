/**
 * The three samples on the home screen (T25). Each is a real result saved from the backend
 * and the screenshot it came from; see assets/samples/README.md for how to produce them.
 * PLACEHOLDER(T25): empty until those files exist. Add one entry per sample, e.g.
 *   { key: 'dated', json: require('../../assets/samples/dated.json'),
 *     image: require('../../assets/samples/dated.png'), imageType: 'image/png' },
 * Metro needs these literal require() calls.
 */
import { loadSamples, type SampleSource } from '../logic/samples'

export const SAMPLE_SOURCES: SampleSource[] = [
  {
    key: 'several',
    json: require('../../assets/samples/several.json'),
    image: require('../../assets/samples/several.png'),
    imageType: 'image/png',
  },
]

export const SAMPLES = loadSamples(SAMPLE_SOURCES)
