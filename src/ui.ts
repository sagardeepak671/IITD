import { categories, categoryColors, safeUrl, type Category } from './data.ts'
import { avatars } from './game/avatar.ts'
import { icon, type Icon } from './icons.ts'
import type { Result } from './search.ts'

export const app = document.querySelector<HTMLDivElement>('#app')!
export const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const text = (id: string, value: string) => { get(id).textContent = value }
export const show = (id: string, visible: boolean) => { get(id).hidden = !visible }
export const on = (id: string, click: () => void) => get(id).addEventListener('click', click)

export function iconButton(id: string, name: string, symbol: Icon, extra = '') {
  return `<button id="${id}" class="icon-button ${extra}" type="button" aria-label="${name}" title="${name}">${icon(symbol)}</button>`
}

function input(id: string, placeholder: string, lead = '', trail = '') {
  return `<div class="input-wrap">${lead}<input id="${id}" type="search" maxlength="120" placeholder="${placeholder}" autocomplete="off" spellcheck="false">${trail}</div>`
}

export function shell() {
  app.innerHTML = `
  <header class="masthead">
    <button class="brand" id="home" aria-label="IIT Delhi in 3D campus overview">
      <img src="${import.meta.env.BASE_URL}assets/atlas.svg" width="41" height="41" alt="">
      <span><strong>IIT Delhi in 3D</strong><small>Campus Atlas</small></span>
    </button>
    <nav class="top-tabs" aria-label="Campus map sections">
      <button id="explore-tab" aria-label="Explore" aria-pressed="true">${icon('map', 17)}<span>Explore</span></button>
      <button id="routes-tab" aria-label="Directions" aria-pressed="false">${icon('route', 17)}<span>Directions</span></button>
    </nav>
    <div class="top-actions">
      <button id="open-data" aria-label="Data and sources" class="quiet">${icon('info', 19)}<span>Data &amp; accuracy</span></button>
      ${iconButton('open-settings', 'Map settings', 'sun', 'settings-button')}
    </div>
  </header>
  <main id="map" aria-label="IIT Delhi campus map">
    <canvas id="flat-map" aria-hidden="true"></canvas>
    <canvas id="spatial-map" aria-hidden="true"></canvas>
    <div class="rain-layer" aria-hidden="true"></div>
    <div id="map-labels" aria-label="Visible places"></div>
    <aside class="sheet" id="sheet" data-expanded="true" aria-label="Campus explorer">
      <button id="sheet-toggle" class="sheet-grip" aria-label="Collapse explorer" aria-expanded="true" aria-controls="sheet-body"><i></i></button>
      <div class="sheet-body" id="sheet-body">
        <section id="explore-panel" class="panel explore-panel">
          <div class="panel-intro">
            <div class="location-line">${icon('other', 14)} Hauz Khas, New Delhi</div>
            <h1>Explore campus</h1>
            <p>Find buildings, hostels and faculty offices.</p>
          </div>
          <div class="search-wrap">
            <label class="sr-only" for="search">Search places and faculty</label>
            ${input('search','Search places or faculty',icon('search'),'<kbd aria-hidden="true">/</kbd>')}
          </div>
          <div class="sheet-expandable">
            <div class="filters" id="category-filters" role="group" aria-label="Filter by category"></div>
            <div id="amenity-filters" class="filters amenity-filters" role="group" aria-label="Filter by amenity" hidden></div>
            <div class="results-head"><h2 id="results-heading">Campus landmarks</h2><span id="results-count"></span></div>
            <p id="result-origin" class="result-origin" hidden></p>
            <div class="results" id="results"></div>
            <div id="more-wrap" class="more-wrap" hidden><button id="all-places" class="text-button">Browse all places ${icon('chevron', 15)}</button></div>
          </div>
        </section>
        <section id="details-panel" class="panel details-panel" hidden>
          <div class="panel-top"><button id="back-details" class="text-button back-button">${icon('chevron', 15)} Explore</button>${iconButton('close-details','Close place details','cross')}</div>
          <div id="details-content"></div>
          <div class="panel-actions">
            <button id="place-directions" class="primary">${icon('route', 18)} Directions</button>
            ${iconButton('share-place', 'Copy place link', 'share')}
          </div>
        </section>
        <section id="routes-panel" class="panel routes-panel" hidden>
          <div class="panel-intro">
            <div class="location-line">${icon('walk', 16)} Walking directions</div>
            <h1>Plan a walk</h1>
            <p>Choose a start and a destination.</p>
          </div>
          <div class="route-fields">
            <div class="route-field">
              <label class="sr-only" for="route-start">Start</label>
              ${input('route-start', 'Starting place', '<span class="endpoint-icon a">A</span>', iconButton('pick-start','Choose start on map','other'))}
              <div class="endpoint-results" id="start-results" hidden></div>
            </div>
            <div class="route-field">
              <label class="sr-only" for="route-end">Destination</label>
              ${input('route-end', 'Destination', '<span class="endpoint-icon b">B</span>', iconButton('pick-end','Choose destination on map','other'))}
              <div class="endpoint-results" id="end-results" hidden></div>
            </div>
            ${iconButton('swap-route','Swap start and destination','swap','swap-button')}
          </div>
          <div class="route-actions">
            <button class="text-button" id="gps-start">${icon('locate',16)} Use my location</button>
            <button class="text-button" id="clear-route">Clear</button>
          </div>
          <div id="route-report" class="route-report" role="status" aria-live="polite"></div>
          <div id="route-output"></div>
          <div id="share-route-wrap" hidden><button id="share-route" class="text-button">${icon('share',15)} Copy route link</button></div>
        </section>
      </div>
      <footer class="sheet-footer" id="sheet-footer"><span id="dataset-totals">Loading campus data…</span><span>Unofficial map</span></footer>
    </aside>
    <div class="map-top" aria-label="View mode">
      <div class="view-switch" role="group" aria-label="Map view">
        <button id="map-3d" aria-pressed="true">${icon('layers', 16)} 3D</button><button id="map-2d" aria-pressed="false" title="2D · directly above">2D</button>
      </div>
    </div>
    <div class="map-tools" aria-label="Map controls">
      <button id="reset-north" class="compass" title="Reset north" aria-label="Reset north"><span>N</span><span id="compass-needle"><i></i><b></b></span></button>
      <div class="tool-stack">${iconButton('zoom-in','Zoom in','plus')}${iconButton('zoom-out','Zoom out','minus')}</div>
      <div class="tool-stack">${iconButton('locate','Show my location','locate')}${iconButton('fit','Fit campus','fit')}<button id="walk" class="play-entry">${icon('walk',18)} Explore on foot</button></div>
    </div>
    <div class="map-key" id="map-key"><span><i class="key-building"></i> Buildings</span><span><i class="key-field"></i> Green space</span><span><i class="key-path"></i> Paths</span></div>
    <div class="map-foot">
      <div id="map-scale" aria-label="Map scale"><span></span><i></i></div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    </div>
    <div id="elevation-reading" class="elevation-reading" role="status" hidden></div>
    <div class="map-notice" id="map-notice" role="status" hidden></div>
    <div class="gps-status" id="gps-status" hidden>
      <div id="gps-message" role="status"></div>${iconButton('stop-gps', 'Stop location', 'cross')}
    </div>
    <section id="walk-bar" class="play-hud" aria-label="Campus exploration" hidden>
      <div class="play-heading">
        <strong id="play-area">Campus exploration</strong>
        <small>Campus simulation</small>
        <span id="play-guide"></span>
        <span id="play-weather"></span>
        <span id="play-elevation" hidden></span>
      </div>
      <div class="play-menu">
        <button id="play-camera" aria-pressed="false">First person</button>
        <button id="play-pause">Pause</button>
        <button id="exit-walk">Map</button>
      </div>
      <div class="play-hint" id="play-hint"><kbd id="play-keys">W A S D</kbd> Move <kbd>Shift</kbd> Sprint <kbd>Space</kbd> Jump · Drag to look</div>
      <div class="play-stick" id="play-stick" aria-hidden="true"><i></i></div>
      <div class="play-touch">
        <button id="play-run" aria-pressed="false">Jog</button>
        <button id="play-jump">Jump</button>
      </div>
      <canvas id="play-minimap" width="124" height="104" aria-hidden="true"></canvas>
      <button id="play-interact" hidden></button>
      <div id="play-feedback" class="play-feedback" role="status" hidden></div>
    </section>
    <div class="preview-bar" id="preview-bar" hidden>
      <div><strong id="preview-title">Route preview</strong><small id="remaining"></small></div>
      <div class="preview-actions">
        ${iconButton('pause-preview','Pause preview','pause')}
        ${iconButton('restart-preview','Restart preview','restart')}
        <label><span class="sr-only">Preview speed</span><select id="preview-speed" aria-label="Preview speed"><option value="1">1×</option><option value="4" selected>4×</option><option value="10">10×</option><option value="20">20×</option></select></label>
        <button class="quiet" id="stop-preview">Exit</button>
      </div>
    </div>
    <div class="load-layer" id="load-layer">
      <div class="load-card"><span class="spinner" id="spinner"></span><strong id="load-title">Loading campus map</strong><p id="load-message">Reading the public map snapshot.</p><button id="retry" class="primary" hidden>Retry</button></div>
    </div>
  </main>
  <dialog id="play-dialog" aria-labelledby="play-title">
    <div class="dialog-top"><h2 id="play-title">Campus exploration</h2>${iconButton('play-resume','Resume exploration','cross')}</div>
    <p>Walk around the outdoor campus as a simulated visitor.</p>
    <p class="play-keyboard-help">Use your movement keys or the arrows. J jogs, Shift sprints, Space jumps, E interacts, V changes camera, R recenters, P pauses, and M or Esc returns to the map. Drag to look and scroll to adjust camera distance.</p>
    <p class="play-touch-help">Use the left joystick to move and drag the scene to look around.</p>
    <label class="setting-row">Avatar<select id="play-avatar">${avatars.map((a,i) => `<option value="${i}">${a.name}</option>`).join('')}</select></label>
    <label class="setting-row play-keyboard-help">Movement keys<select id="play-key-layout"><option value="wasd">W A S D</option><option value="zqsd">Z Q S D</option></select></label>
    <label class="setting-row">Look sensitivity<input type="range" id="play-sensitivity" min="0.5" max="2" step="0.1" value="1"></label>
    <label class="setting-row">Invert vertical look<input type="checkbox" id="play-invert"></label>
    <label class="setting-row">Simulated students<input type="checkbox" id="play-crowds" checked></label>
    <label class="setting-row">Wildlife<input type="checkbox" id="play-wildlife" checked></label>
    <label class="setting-row">Cloud and wildlife motion<input type="checkbox" id="play-natural-motion" checked></label>
    <label class="setting-row">Outdoor spawn<select id="play-spawn"><option value="">Selected map place</option></select></label>
    <button class="quiet" id="play-reset">Go to outdoor spawn</button>
    <button class="quiet" id="play-environment">Time and weather</button>
    <button class="quiet" id="play-defaults">Reset exploration settings</button>
  </dialog>
  <dialog id="settings" aria-labelledby="settings-title">
    <div class="dialog-top"><h2 id="settings-title">Map settings</h2>${iconButton('close-settings','Close map settings','cross')}</div>
    <label class="setting-row" for="theme"><span><strong>Lighting</strong><small>Auto follows local time in Delhi.</small></span><select id="theme"><option value="auto">Auto</option><option value="day" selected>Day</option><option value="night">Night</option><option value="custom">Set time</option></select></label>
    <label class="setting-row" id="time-setting" for="scene-time" hidden><span><strong>Delhi time</strong><output id="scene-time-label"></output></span><input id="scene-time" type="range" min="0" max="1439" value="900" step="5"></label>
    <label class="setting-row" for="scene-weather"><span><strong>Weather</strong><small>Simulation</small></span><select id="scene-weather"><option value="clear">Clear</option><option value="cloudy">Cloudy</option><option value="fog">Fog</option><option value="rain">Rain</option></select></label>
    <label class="setting-row" for="scene-season"><strong>Season</strong><select id="scene-season"><option value="summer">Summer</option><option value="monsoon">Monsoon</option><option value="autumn">Autumn</option><option value="winter">Winter</option></select></label>
    <label class="setting-row" for="scene-motion"><span><strong>Environmental motion</strong><small>Simulated walkers and rain</small></span><input id="scene-motion" type="checkbox"></label>
    <label class="setting-row" for="quality"><span><strong>Rendering quality</strong><small>Higher quality uses more battery.</small></span><select id="quality"><option value="auto" selected>Auto</option><option value="high">High</option><option value="standard">Balanced</option><option value="low">Low</option></select></label>
    <label class="setting-row" for="angle-lock"><span><strong>Lock camera angle</strong></span><input id="angle-lock" type="checkbox"></label>
  </dialog>
  <dialog id="data-dialog" aria-labelledby="data-title">
    <div class="dialog-top"><h2 id="data-title">Data &amp; accuracy</h2>${iconButton('close-data','Close data and sources','cross')}</div>
    <div class="accuracy-actions">
      <button id="inspect-elevation" type="button" class="quiet" aria-pressed="false">Inspect elevation</button>
      <button id="inspect-center" type="button" class="quiet">Read map center</button>
    </div>
    <output id="accuracy-result" class="accuracy-result"></output>
    <div class="accuracy-layers">
      <label><input id="accuracy-2d" type="checkbox"> 2D hillshade and 5 m contours</label>
      <label><input id="accuracy-mapped" type="checkbox"> Mapped geometry only in map views</label>
      <label><input id="accuracy-vegetation" type="checkbox" checked> Approximate vegetation</label>
      <label><input id="accuracy-barriers" type="checkbox" checked> Mapped fences and walls in map views</label>
    </div>
    <details class="accuracy-editor">
      <summary>Local survey notes</summary>
      <p>Record public observations for review. Preview and export are local.</p>
      <form id="correction-form" class="correction-form">
        <label>Type<select name="kind"><option value="tree">Tree</option><option value="barrier">Barrier</option><option value="path">Path</option><option value="building">Building</option><option value="elevation">Ground elevation</option><option value="step">Relative step height</option></select></label>
        <label>Confidence<select name="confidence"><option value="observed">Observed</option><option value="surveyed">Surveyed</option><option value="official">Official</option></select></label>
        <label class="correction-wide">Longitude, latitude <small>One pair per line</small><textarea name="coordinates" rows="2" required></textarea></label>
        <label>Existing OSM ID <small>Optional</small><input name="featureId" placeholder="way/1234"></label>
        <label>Observation date<input name="date" type="date" required></label>
        <label class="correction-wide">Evidence URL<input name="evidence" type="url" placeholder="https://" required></label>
        <label>Measurement method<input name="method" maxlength="160" required></label>
        <label>Estimated accuracy (m)<input name="accuracy" type="number" min=".01" max="100" step="any" required></label>
        <label id="correction-height" hidden><span id="correction-height-label">Height (m)</span><input name="elevation" type="number" step="any"></label>
        <label class="correction-wide">Notes<textarea name="notes" rows="2" maxlength="1000"></textarea></label>
        <div class="accuracy-actions correction-wide">
          <button type="button" id="correction-use-point" class="quiet">Use inspected point</button>
          <button type="button" id="correction-preview" class="quiet">Preview on map</button>
          <button class="quiet" type="submit">Save local note</button>
        </div>
      </form>
      <div class="accuracy-actions">
        <button id="correction-export" class="quiet" type="button">Export GeoJSON</button>
        <label class="correction-import">Import GeoJSON<input id="correction-import" type="file" accept=".json,.geojson,application/json"></label>
      </div>
      <output id="correction-status" role="status"></output>
    </details>
    <div id="data-content"><p>Loading sources…</p></div>
  </dialog>
  <dialog id="copy-dialog" aria-labelledby="copy-title">
    <div class="dialog-top"><h2 id="copy-title">Share this map</h2>${iconButton('close-copy','Close share dialog','cross')}</div>
    <label for="copy-url">Copy this link</label><input id="copy-url" readonly>
  </dialog>
  <div class="sr-only" aria-live="polite" id="announcement"></div>`
}

export const element = <K extends keyof HTMLElementTagNameMap>(tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  if (value) node.textContent = value
  if (className) node.className = className
  return node
}

export function anchor(name: string, url: string) {
  const a = element('a', name)
  a.href = safeUrl(url) ?? '#'
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}

export function categoryIcon(category: Category) {
  const node = element('span', undefined, 'category-symbol')
  node.style.setProperty('--cat', categoryColors[category])
  node.innerHTML = icon(category)
  return node
}

export function placeRow(result: Result, choose: () => void, small = false, proximity?: number) {
  const button = element('button', undefined, 'place-row' + (small ? ' compact' : ''))
  button.type = 'button'
  const info = element('span', undefined, 'place-row-copy')
  const subtitle = result.person ? (result.person.publishedOfficeRoom ? 'Faculty · Room ' + result.person.publishedOfficeRoom : 'Faculty office') : categories[result.category]
  info.append(element('strong', result.name), element('small', subtitle + (proximity === undefined ? '' : ' · ' + distanceLabel(proximity))))
  const more = element('span', undefined, 'row-chevron')
  more.innerHTML = icon('chevron', 16)
  button.append(categoryIcon(result.category), info, more)
  button.addEventListener('click', choose)
  return button
}

export function keyboardResults(input: HTMLInputElement, results: HTMLElement, select: (item: HTMLButtonElement) => void) {
  let focused = -1
  const unset = () => {
    focused = -1
    input.removeAttribute('aria-activedescendant')
    results.querySelectorAll('[data-active]').forEach(el => {
      el.removeAttribute('data-active')
      if (el.getAttribute('role') === 'option') el.setAttribute('aria-selected', 'false')
    })
  }
  input.addEventListener('input', unset)
  input.addEventListener('focus', unset)
  input.addEventListener('keydown', e => {
    if (results.hidden) return
    const items = Array.from(results.querySelectorAll<HTMLButtonElement>('.place-row'))
    if (!items.length) return
    if (e.key === 'Escape' && focused >= 0) { unset(); e.preventDefault(); return }
    if (e.key === 'Enter') {
      e.preventDefault()
      select(items[focused] ?? items[0])
      unset()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      focused = e.key === 'ArrowDown' ? (focused + 1) % items.length : (focused < 1 ? items.length - 1 : focused - 1)
      const item = items[focused]
      items.forEach(e => {
        e.removeAttribute('data-active')
        if (e.getAttribute('role') === 'option') e.setAttribute('aria-selected', String(e === item))
      })
      item.dataset.active = 'true'
      item.scrollIntoView({ block: 'nearest' })
      if (!item.id) item.id = results.id + '-option-' + focused
      input.setAttribute('aria-activedescendant', item.id)
    }
  })
  return unset
}

export const distanceLabel = (meters: number) => meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(2) + ' km'
export const timeLabel = (seconds: number) => seconds < 60 ? '<1 min' : Math.round(seconds / 60) + ' min'
