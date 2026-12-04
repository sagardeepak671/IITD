import type { Campus, Point } from './data.ts'
import { contains, projection } from './geo.ts'
import type { CampusView } from './map/view.ts'
import { correctionCoordinates, validateCorrections, type Correction, type CorrectionFile } from './terrain/corrections.ts'
import { formatGround, groundReading, type Heightfield } from './terrain/heightfield.ts'
import { get, on, show, text } from './ui.ts'

const storage = 'iitd-atlas:corrections-v1'
const enabled = (id:string) => get<HTMLInputElement>(id).checked

export class AccuracyControls {
  private view?: CampusView
  private campus?: Campus
  private terrain?: Heightfield
  private point?: Point
  private active = false
  private notes: CorrectionFile = {type:'FeatureCollection',version:1,features:[]}
  private dialog = get<HTMLDialogElement>('data-dialog')
  private form = get<HTMLFormElement>('correction-form')
  constructor() {
    on('inspect-elevation',()=>this.toggle())
    on('inspect-center',()=>{ if(this.view) this.read(this.view.center(),true) })
    for (const id of ['accuracy-2d','accuracy-mapped','accuracy-vegetation','accuracy-barriers']) {
      get(id).addEventListener('change',()=>{
        this.applyLayers()
        if (id==='accuracy-2d' && enabled(id) && this.view?.has3D) {
          get('map-2d').click()
          this.dialog.close()
        }
      })
    }
    this.form.addEventListener('change',()=>{
      const kind = new FormData(this.form).get('kind')
      show('correction-height',kind==='elevation' || kind==='step')
      text('correction-height-label',kind==='step' ? 'Relative rise or drop (m)' : 'EGM2008 ground elevation (m)')
    })
    on('correction-use-point',()=>{
      const point = this.point ?? this.view?.center()
      if (point) this.form.querySelector<HTMLTextAreaElement>('[name=coordinates]')!.value = point.map(n=>n.toFixed(7)).join(', ')
    })
    on('correction-preview',()=>{
      const points = correctionCoordinates(String(new FormData(this.form).get('coordinates') ?? ''))
      if (!points.length || points.length>100 || points.some(p=>!this.inCampus(p))) {
        text('correction-status','Provide one or more lon,lat coordinates inside the campus.')
        return
      }
      this.view?.setAccuracyMark(points)
      this.view?.focus(points[0],130,false)
      text('correction-status','Previewing a local draft.')
      this.dialog.close()
    })
    this.form.addEventListener('submit',e=>{
      e.preventDefault()
      try {
        this.save(this.validate({...this.notes,features:[...this.notes.features,this.fromForm()]}))
      } catch (error) { this.error(error) }
    })
    on('correction-export',()=>this.export())
    get<HTMLInputElement>('correction-import').addEventListener('change',async e=>{
      const input=e.currentTarget as HTMLInputElement
      const file=input.files?.[0]
      if (!file) return
      try {
        if(file.size>1_000_000) throw new Error('Correction files must be under 1 MB.')
        const incoming=this.validate(JSON.parse(await file.text()))
        const merged=new Map(this.notes.features.map(r=>[r.id,r]))
        for(const record of incoming.features) {
          const old=merged.get(record.id)
          if (old && JSON.stringify(old)!==JSON.stringify(record)) throw new Error(`Correction ID conflict: ${record.id}`)
          merged.set(record.id,record)
        }
        this.save(this.validate({...this.notes,features:[...merged.values()]}))
      } catch(error) { this.error(error) }
      finally { input.value='' }
    })
  }
  load(view:CampusView,campus:Campus,terrain:Heightfield|undefined) {
    this.view=view
    this.campus=campus
    this.terrain=terrain
    this.applyLayers()
    get<HTMLInputElement>('accuracy-2d').disabled=!terrain || !view.has3D
    try { this.notes=this.validate(JSON.parse(localStorage.getItem(storage) ?? JSON.stringify(this.notes))) }
    catch { this.notes={type:'FeatureCollection',version:1,features:[]} }
    this.updateNoteStatus()
  }
  get inspecting() { return this.active }
  escape() { if (this.active) { this.toggle(false); return true }; return false }
  private toggle(next=!this.active) {
    this.active=next
    get('inspect-elevation').setAttribute('aria-pressed',String(next))
    get('inspect-elevation').textContent=next ? 'Stop inspecting' : 'Inspect elevation'
    get('map').classList.toggle('inspecting',next)
    if (next && this.view) {
      this.read(this.view.center(),true)
      this.dialog.close()
    } else {
      show('elevation-reading',false)
      show('play-elevation',false)
      this.view?.setAccuracyMark([])
    }
  }
  read(point:Point, mark=false) {
    if (!this.campus) return
    this.point=point
    const info=groundReading(this.terrain,projection(this.campus.origin).toLocal(point))
    const locality=info ? ` · relative ${Math.round(info.relative)} m · modeled ground` : ' · no valid source sample here'
    const message=formatGround(info)+locality
    text('accuracy-result', message + ' · ' + point.map(n=>n.toFixed(5)).join(', '))
    text('elevation-reading',message)
    show('elevation-reading',true)
    if(mark) this.view?.setAccuracyMark([point])
  }
  street(local:Point,active:boolean) {
    show('play-elevation',this.active && active)
    show('elevation-reading',!active && this.active && Boolean(this.point))
    if(this.active && active) {
      const message='Ground '+formatGround(groundReading(this.terrain,local))
      if (get('play-elevation').textContent!==message) text('play-elevation',message)
    }
  }
  private applyLayers() {
    this.view?.setReview({ mapped:enabled('accuracy-mapped'),vegetation:enabled('accuracy-vegetation'),
      barriers:enabled('accuracy-barriers'),relief:enabled('accuracy-2d') })
  }
  private inCampus(point:Point) { return Boolean(this.campus && Number.isFinite(point[0]) && Number.isFinite(point[1]) && contains(this.campus.campusBoundary,point)) }
  private validate(raw:unknown) { return validateCorrections(raw,point=>this.inCampus(point)) }
  private fromForm(): Correction {
    const form=new FormData(this.form)
    const field=(name:string)=>String(form.get(name) ?? '').trim()
    const points=correctionCoordinates(field('coordinates'))
    const kind=field('kind') as Correction['properties']['kind']
    const props:Correction['properties']={kind,date:field('date'),accuracyM:Number(field('accuracy')),method:field('method'),
      evidence:field('evidence'),notes:field('notes'),confidence:field('confidence') as Correction['properties']['confidence'] }
    if(field('featureId')) props.featureId=field('featureId')
    if(kind==='elevation'||kind==='step') {
      props.elevationM=field('elevation') ? Number(field('elevation')) : NaN
      props.datum=kind==='step' ? 'relative' : 'EPSG:3855'
    }
    return {type:'Feature',id:'observation-'+crypto.randomUUID(),properties:props,geometry:points.length===1
      ? {type:'Point',coordinates:points[0]} : {type:'LineString',coordinates:points}}
  }
  private save(file:CorrectionFile) {
    this.notes=file
    try { localStorage.setItem(storage,JSON.stringify(file)); this.updateNoteStatus() }
    catch { text('correction-status','Browser storage unavailable. Export this session’s notes to keep them.') }
  }
  private updateNoteStatus() {
    text('correction-status',this.notes.features.length ? `${this.notes.features.length} local survey records. Ready to export.` : '')
  }
  private error(error:unknown) {text('correction-status', error instanceof Error ? error.message : 'Could not read correction.')}
  private export() {
    const url=URL.createObjectURL(new Blob([JSON.stringify(this.notes,null,2)],{type:'application/geo+json'}))
    const link=document.createElement('a')
    link.href=url
    link.download='iitd-local-corrections.geojson'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
}
