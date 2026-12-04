import { loadLandscape } from '../src/terrain/landscape.ts'
import { loadHeightfield } from '../src/terrain/heightfield.ts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateCampus, validateSources } from '../src/data.ts'

const folder = process.argv[2] ?? fileURLToPath(new URL('../public/data/', import.meta.url))

function read(name: string): unknown {
  return JSON.parse(readFileSync(resolve(folder, name + '.json'), 'utf8'))
}

try {
  const campus = validateCampus(read('campus'))
  validateSources(read('sources'), campus)
  loadHeightfield(read('terrain'),campus)
  const landscape = loadLandscape(read('landscape'),campus)
  if (campus.boundaryId !== 'way/283148869' || campus.boundaryReview.name !== 'Indian Institute of Technology Delhi' ||
      campus.origin[1] < 28.53 || campus.origin[1] > 28.56 || campus.origin[0] < 77.17 || campus.origin[0] > 77.21)
    throw new Error('Release data must cover the reviewed Hauz Khas campus')
  console.log(`${campus.buildings.length} buildings, ${campus.paths.length} paths and ${campus.places.length} places, ${landscape.length} landscape records · ${campus.osmTimestamp}`)
} catch (error) {
  console.error('Release data validation failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
}
