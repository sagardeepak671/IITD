import { amenities, categories, type Amenity, type Category } from './data.ts'
import type { MapMode } from './map/types.ts'
import type { Result } from './search.ts'

export type Tab = 'explore' | 'routes'
export interface SharedState { place?: string; start?: string; end?: string; mode: MapMode; filters: Set<Category>; amenity?: Amenity; tab: Tab }

export function readState(url: URL, results: Result[]): SharedState {
  const q = url.searchParams
  const id = (key: string) => {
    const value = q.get(key)
    return results.find(r => r.id === value)?.id
  }
  const filters = new Set((q.get('filters') ?? '').split(',').filter(value => Object.hasOwn(categories, value)) as Category[])
  const amenity = q.get('amenity')
  return { amenity: amenity && Object.hasOwn(amenities, amenity) ? amenity as Amenity : undefined, place: id('place'), start: id('from'), end: id('to'), mode: q.get('view') === '2d' ? '2d' : '3d',
    filters, tab: q.get('tab') === 'routes' ? 'routes' : 'explore' }
}

export function writeState(url: URL, state: SharedState) {
  const keys = ['place', 'from', 'to', 'view', 'filters', 'amenity', 'tab']
  for (const key of keys) url.searchParams.delete(key)
  if (state.place) url.searchParams.set('place', state.place)
  if (state.start) url.searchParams.set('from', state.start)
  if (state.end) url.searchParams.set('to', state.end)
  if (state.mode === '2d') url.searchParams.set('view', '2d')
  if (state.filters.size) url.searchParams.set('filters', [...state.filters].join(','))
  if (state.amenity) url.searchParams.set('amenity', state.amenity)
  if (state.tab === 'routes') url.searchParams.set('tab', 'routes')
  return url
}
