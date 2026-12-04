import type { Point } from './data.ts'

export interface Fix { point: Point; accuracy: number; time: number }
export const staleAfterMs = 25_000
export const usableAccuracy = 40

export function trackLocation(
  geo: Geolocation | undefined,
  update: (fix: Fix) => void,
  report: (message: string) => void,
  now = Date.now,
) {
  let active = true
  let latest = 0
  let expiry: ReturnType<typeof setTimeout> | undefined
  if (!geo) {
    report('Location is unavailable. Open the map on HTTPS or localhost.')
    return () => {}
  }
  report('Waiting for location permission…')
  let id: number
  try {
    id = geo.watchPosition(position => {
      if (!active || position.timestamp < latest) return
      if (now() - position.timestamp > staleAfterMs) {
        report('Location is stale. Waiting for a fresh fix.')
        return
      }
      const { latitude, longitude, accuracy } = position.coords
      if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy < 0 || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        report('Location coordinates are unavailable.')
        return
      }
      latest = position.timestamp
      clearTimeout(expiry)
      expiry = setTimeout(() => {
        if (active) report('Location is stale. Waiting for a fresh fix.')
      }, Math.max(0, staleAfterMs - (now() - position.timestamp)))
      update({ point: [longitude, latitude], accuracy, time: position.timestamp })
    }, error => {
      if (!active) return
      const messages: Record<number, string> = {
        1: 'Location permission denied. You can still choose a starting place.',
        2: 'Location is unavailable. Try again outdoors.',
        3: 'Location timed out. Waiting for a new fix.',
      }
      report(messages[error.code] ?? 'Location is unavailable.')
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 })
  } catch {
    report('Location is unavailable. Check your browser permissions.')
    return () => {}
  }
  return () => {
    active = false
    clearTimeout(expiry)
    geo.clearWatch(id)
  }
}
