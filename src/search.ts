import { amenities, categories, type Campus, type Category, type Person, type Place } from './data.ts'

export interface Result { id: string; name: string; detail: string; category: Category; place: Place; person?: Person; aliases: string[] }
export const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const initialism = (name: string) => normalize(name).split(' ').map(word => word[0]).join('')

function edits(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 0; i < a.length; i++) {
    const previous = row
    row = [i + 1]
    for (let j = 0; j < b.length; j++) row.push(Math.min(row[j] + 1, previous[j + 1] + 1, previous[j] + Number(a[i] !== b[j])))
  }
  return row[b.length]
}

export function indexCampus(data: Campus): Result[] {
  const results = data.places.map(place => ({
    id: place.id, name: place.name, place, category: place.category, detail: categories[place.category],
    aliases: [...place.aliases, initialism(place.name), ...(place.amenity ? [amenities[place.amenity]] : [])],
  }))
  const places = new Map(data.places.map(p => [p.id, p]))
  return [...results, ...data.people.flatMap(person => {
    const place = places.get(person.placeId)
    if (!place) return []
    return [{ id: 'faculty/' + person.id, name: person.name,
      detail: person.publishedOfficeRoom ? `${person.department} · Room ${person.publishedOfficeRoom}` : person.department,
      category: 'academic' as const, place, person, aliases: [person.department, person.publishedOfficeRoom ?? '', place.name] }]
  })]
}

export function search(index: Result[], input: string, filters: ReadonlySet<Category> = new Set()) {
  const query = normalize(input).slice(0, 120)
  const score = (item: Result) => {
    if (!query) return item.place.featured && !item.person ? 0 : 1
    const terms = [item.name, ...item.aliases, item.detail].map(normalize).filter(Boolean)
    if (terms[0] === query) return 0
    if (terms.includes(query)) return 1
    if (terms[0].startsWith(query)) return 2
    if (terms.some(t => t.startsWith(query))) return 3
    if (terms.some(t => t.includes(query))) return 4
    const words = terms.flatMap(t => t.split(' '))
    if (query.split(' ').every(q => words.some(w => w.startsWith(q)))) return 5
    if (query.length >= 4 && words.some(w => Math.abs(w.length - query.length) <= 2 && edits(w, query) <= (query.length > 7 ? 2 : 1))) return 6
    return Infinity
  }
  return index.filter(item => !filters.size || filters.has(item.category))
    .map(item => ({ item, rank: score(item) })).filter(row => Number.isFinite(row.rank))
    .sort((a, b) => a.rank - b.rank || a.item.name.localeCompare(b.item.name) || a.item.id.localeCompare(b.item.id))
    .map(row => row.item)
}
