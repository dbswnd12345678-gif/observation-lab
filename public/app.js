import { availableTypeSteps, observationTypes, practiceTypeIds, typeStepLabel } from './observation-types.js?v=observation-pairs'
import { createMeasurementTool, formatMeasurementTime } from './measurement-tool.js?v=measurement-scroll'
import { chapterAt, defaultOrganism, organisms } from './organisms.js'

const el = id => document.getElementById(id)
const measurementTool = createMeasurementTool(el,renderMeasurementAttachment,attachable=>{
  for (const button of document.querySelectorAll('.measurement-attach')) {
    button.disabled=!attachable || button.closest('.scene-tools').parentElement.querySelector('textarea').readOnly
  }
})
const measurementPreviewUrls=[]
let firstMeasurementField

function renderMeasurementAttachment(attachments) {
  measurementPreviewUrls.splice(0).forEach(url=>URL.revokeObjectURL(url))
  for (const kind of ['first','notes','revision']) {
    const preview=el(kind+'-measurement')
    preview.hidden=true
    preview.replaceChildren()
  }
  if (!attachments.length) {
    firstMeasurementField=undefined
    return
  }
  const preview=el(state.step===3 ? 'revision-measurement' : state.step===1 ? 'first-measurement' : 'notes-measurement')
  if (state.step===1) {
    if (!firstMeasurementField?.isConnected) firstMeasurementField=el('first-entries').querySelector('textarea')
    firstMeasurementField?.parentElement.append(preview)
  }
  for (const [index,attachment] of attachments.entries()) {
    const figure=append(preview,'figure','')
    figure.className='measurement-attachment'
    const image=append(figure,'img','')
    image.alt='확정한 측정값이 표시된 관찰 장면'
    const bytes=Uint8Array.from(atob(attachment.jpeg),character=>character.charCodeAt(0))
    image.src=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}))
    measurementPreviewUrls.push(image.src)
    const caption=append(figure,'figcaption',attachment.second===null
      ? '측정 사진' : `${index===0 ? '첫 번째' : '두 번째'} 측정 장면 · ${formatMeasurementTime(attachment.second)}`)
    const remove=append(caption,'button','기록에서 빼기')
    remove.type='button'
    remove.className='quiet'
    remove.setAttribute('aria-label',caption.firstChild.textContent+' 기록에서 빼기')
    remove.onclick=()=>measurementTool.removeAttachment(attachment.second)
  }
  append(preview,'p','관찰을 제출하면 위 장면도 AI에게 함께 보내집니다.').className='muted'
  preview.hidden=false
}
const steps = [...document.querySelectorAll('[data-step]')]
const panels = [...document.querySelectorAll('[data-panel]')]
const drafts = new Map()
const attachments = new WeakMap()
const attachSceneLabel = '현재 장면 첨부하기'
const firstType=practiceTypeIds[0]
const typeButtons = practiceTypeIds.map(id=>{
  const button = append(el('type-menu'),'button',observationTypes[id].label)
  button.type='button'
  button.onclick=()=>perform(()=>enterPractice(id))
  return [id,button]
})
let organism = defaultOrganism
let state
let busy = false
let connected = false
let learner

let lastInteraction=performance.now()
let lastSample=lastInteraction
let timingBatch
function flushTiming() {
  if (!timingBatch?.samples.length) return
  const batch=timingBatch
  timingBatch=undefined
  fetch('/api/pilot-timing',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(batch),keepalive:true}).catch(()=>{})
}
for (const event of ['pointerdown','keydown','input','wheel']) {
  document.addEventListener(event,()=>{lastInteraction=performance.now()},{passive:true})
}
document.addEventListener('visibilitychange',()=>{
  lastSample=performance.now()
  if (document.hidden) flushTiming()
  else lastInteraction=lastSample
})
window.addEventListener('pagehide',flushTiming)
setInterval(()=>{
  const now=performance.now()
  const ms=Math.round(now-lastSample)
  lastSample=now
  if (!learner || !state || document.hidden || document.querySelector('.lesson-shell').hidden ||
      !document.hasFocus() || ms<1 || ms>2000) return
  state.timingRun ??= crypto.randomUUID()
  if (timingBatch && (timingBatch.run!==state.timingRun || timingBatch.activity!==state.id)) flushTiming()
  timingBatch ??= {run:state.timingRun,activity:state.id,organism,samples:[]}
  const video=el('video')
  const recent=now-lastInteraction
  const kind=busy ? 'waiting' : !video.hidden && !video.paused && !video.ended && !video.seeking ? 'video'
    : recent>=60000 ? 'idle' : document.activeElement?.matches('textarea') && recent<15000 ? 'writing' : 'reading'
  timingBatch.samples.push({id:crypto.randomUUID(),step:state.step,kind,ms})
  if (timingBatch.samples.length>=15) flushTiming()
},1000)


function append(parent,tag,text) {
  const node = document.createElement(tag)
  node.textContent = text
  parent.append(node)
  return node
}
async function api(path,data) {
  const response = await fetch(path,data ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  } : undefined)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
function storage(action,key,value) {
  try {return sessionStorage[action]('observation-activity-'+learner?.login+'-'+key,value)} catch {return null}
}
const recordLimit = {first:1500,notes:2500}

function recordRows(kind,includeMeasurements=false) {
  const fields = [...el(kind+'-entries').querySelectorAll('textarea')]
  return fields.map(field=>{
    const seconds=attachments.get(field) ?? []
    const measured=includeMeasurements && kind==='first' && field===firstMeasurementField
      ? measurementTool.attachments.filter(scene=>scene.second!==null)
        .map(scene=>Math.min(Math.floor(scene.second),organisms[organism].maxSecond))
      : []
    return {text:field.value.trim().replace(/\s*\r?\n\s*/g,' '),
      seconds:[...new Set([...measured,...seconds])].slice(0,2)}
  })
}
function observationSubmission(kind) {
  const records=recordRows(kind,true).filter(row=>row.text)
  const measurement=measurementTool.attachments
  if (records.length===1 && !records[0].seconds.length) {
    records[0].seconds=[...new Set(measurement.filter(scene=>scene.second!==null)
      .map(scene=>Math.min(Math.floor(scene.second),organisms[organism].maxSecond)))]
  }
  return {records,measurement}
}
function recordText(kind) {
  return recordRows(kind).map(row=>row.text).filter(Boolean).join('\n')
}
function saveRecordDraft(kind) {
  const rows=recordRows(kind)
  if (kind==='first') {
    state.first=recordText(kind)
    state.firstRecords=rows
  } else state.typeDrafts[state.type]=rows
}
function sceneLabel(second) {
  const chapter=chapterAt(organisms[organism],second)
  return chapter ? `${chapter.title} ${formatTime(second)}` : formatTime(second)
}
function showSceneTools(field,kind,seconds=[]) {
  attachments.set(field,[...seconds])
  const parent=field.parentElement
  let tools=parent.querySelector('.scene-tools')
  if (!tools) {
    tools=append(parent,'div','')
    tools.className='scene-tools'
    const add=append(tools,'button',attachSceneLabel)
    add.type='button'
    add.className='quiet scene-add'
    const attach=append(tools,'button','측정 장면 첨부하기')
    attach.type='button'
    attach.className='quiet measurement-attach'
    attach.onclick=()=>{
      if (kind!=='first') return measurementTool.attachCompleted()
      const previousField=firstMeasurementField
      const previousAttachments=measurementTool.attachments
      firstMeasurementField=field
      measurementTool.attachCompleted()
      if (measurementTool.attachments[0]===previousAttachments[0]) firstMeasurementField=previousField
    }
    const status=append(tools,'span','')
    status.setAttribute('role','status')
    status.className='muted'
    const list=append(tools,'div','')
    list.className='attached-scenes'
    add.onclick=()=>{
      const video=el('video')
      if (video.readyState<1 || video.seeking) {
        status.textContent='영상이 준비되면 다시 눌러 주세요.'
        return
      }
      const second=Math.min(Math.floor(video.currentTime),organisms[organism].maxSecond)
      const frames=attachments.get(field)
      if (frames.includes(second)) {
        status.textContent='이미 붙인 장면입니다.'
        return
      }
      if (frames.length>=2) return
      video.pause()
      frames.push(second)
      status.textContent=''
      saveRecordDraft(kind)
      renderSceneTools(field,kind)
    }
  }
  tools.querySelector('[role="status"]').textContent=''
  renderSceneTools(field,kind)
}
function renderSceneTools(field,kind) {
  const tools=field.parentElement.querySelector('.scene-tools')
  const enabled=organisms[organism].media==='video' && !organisms[organism].youtubeId
  tools.hidden=Boolean(organisms[organism].youtubeId)
  const seconds=attachments.get(field)
  const list=tools.querySelector('.attached-scenes')
  const add=tools.querySelector('.scene-add')
  add.hidden=field.readOnly || !enabled
  const attach=tools.querySelector('.measurement-attach')
  attach.hidden=field.readOnly
  attach.disabled=field.readOnly || !measurementTool.canAttach()
  add.textContent=seconds.length ? '두 번째 장면 첨부하기' : attachSceneLabel
  add.disabled=seconds.length>=2
  list.replaceChildren()
  for (const second of seconds) {
    const item=append(list,'div','')
    item.className='attached-scene'
    const seek=append(item,'button','')
    seek.type='button'
    seek.className='quiet scene-preview'
    seek.onclick=()=>{
      el('video').pause()
      el('video').currentTime=second
    }
    const image=append(seek,'img','')
    image.src='/api/scene-frame?'+new URLSearchParams({organism,second})
    image.alt=''
    image.loading='lazy'
    append(seek,'span',sceneLabel(second))
    if (field.readOnly) continue
    const remove=append(item,'button','삭제')
    remove.type='button'
    remove.className='quiet scene-remove'
    remove.setAttribute('aria-label',sceneLabel(second)+' 장면 삭제')
    remove.onclick=()=>{
      attachments.set(field,seconds.filter(time=>time!==second))
      saveRecordDraft(kind)
      renderSceneTools(field,kind)
      add.focus()
    }
  }
}
function updateEntryLabels(kind) {
  const rows = [...el(kind+'-entries').children]
  rows.forEach((row,index)=>{
    const field=row.querySelector('textarea')
    const label=row.querySelector('label')
    const remove=row.querySelector('button')
    const number=index+1
    field.id=`${kind}-observation-${number}`
    label.htmlFor=field.id
    label.textContent=kind==='notes' && rows.length===1 ? '관찰 기록' : `관찰 ${number}`
    remove.setAttribute('aria-label',`관찰 ${number} 삭제`)
    remove.hidden=rows.length===1 || field.readOnly
  })
}
function addEntry(kind,value='',seconds=[]) {
  const container=el(kind+'-entries')
  const row=append(container,'div','')
  row.className='record-entry'
  const header=append(row,'div','')
  header.className='record-entry-header'
  append(header,'label','')
  const remove=append(header,'button','삭제')
  remove.type='button'
  remove.className='quiet remove-record'
  const field=append(row,'textarea','')
  field.rows=2
  field.maxLength=recordLimit[kind]
  field.value=value
  showSceneTools(field,kind,seconds)
  field.oninput=()=>{
    container.querySelectorAll('textarea').forEach(input=>input.setCustomValidity(''))
    saveRecordDraft(kind)
  }
  remove.onclick=()=>{
    const focusTo=row.nextElementSibling?.querySelector('textarea') || row.previousElementSibling?.querySelector('textarea')
    if (field===firstMeasurementField) {
      for (const scene of measurementTool.attachments) measurementTool.removeAttachment(scene.second)
      el('first-entries').after(el('first-measurement'))
    }
    row.remove()
    container.querySelectorAll('textarea').forEach(input=>input.setCustomValidity(''))
    updateEntryLabels(kind)
    saveRecordDraft(kind)
    focusTo?.focus()
  }
  updateEntryLabels(kind)
  return field
}
function loadEntries(kind,value) {
  const container=el(kind+'-entries')
  if (kind==='first') container.after(el('first-measurement'))
  container.replaceChildren()
  const rows=Array.isArray(value) && value.length ? value : String(value ?? '').split(/\r?\n/).map(text=>({text,seconds:[]}))
  for (const row of rows) addEntry(kind,row.text,row.seconds)
}
function lockEntries(kind,locked) {
  if (kind==='first') el('first-add').hidden=locked
  el(kind+'-entries').querySelectorAll('textarea').forEach(field=>{
    const changed=field.readOnly!==locked
    field.readOnly=locked
    if (changed) renderSceneTools(field,kind)
  })
  updateEntryLabels(kind)
}
function validatedRecords(kind) {
  const text = recordText(kind)
  const field = el(kind+'-entries').querySelector('textarea')
  field.setCustomValidity(!text ? '관찰한 내용을 하나 이상 적어 주세요.'
    : text.length>recordLimit[kind] ? `관찰 기록 전체를 ${recordLimit[kind]}자 이내로 줄여 주세요.` : '')
  return field.reportValidity() ? text : null
}

function nextPracticeType() {
  const ids=practiceTypeIds
  const index = ids.indexOf(state.type)
  return [...ids.slice(index+1),...ids.slice(0,index)].find(id=>{
    const turn=state.practices[id]
    return turn?.status!=='met' && !turn?.canContinue
  })
}
function fillPracticeFields(type) {
  loadEntries('notes',state.typeDrafts[type] ?? '')
  el('help-question').value=state.typeHelpDrafts?.[type] ?? ''
}
const goalNames={type:'관찰 유형',objectivity:'객관도',depth:'관찰 수준'}

function renderGoalProgress(turn) {
  const list=el('goal-progress')
  list.replaceChildren()
  const done=turn?.achievedGoals?.includes('type')
  const available=availableTypeSteps(state.type,state.media,!organisms[organism].youtubeId)
  const current=done ? null : available.find(step=>!turn?.typeProgress?.[step])
  const label=done ? '완료' : current ? typeStepLabel(current) : '관찰 유형'
  el('goal-progress-title').textContent=`현재 관찰 목표 · ${label}`
  for (const step of observationTypes[state.type].steps) {
    const unavailable=!available.includes(step)
    const confirmed=!unavailable && (done || turn?.typeProgress?.[step])
    const stateLabel=unavailable ? '자료 없음' : confirmed ? '완료 ✓' : step===current ? '진행 중' : '대기'
    const item=append(list,'li',`${typeStepLabel(step)} · ${stateLabel}`)
    item.dataset.state=confirmed ? 'done' : step===current ? 'current' : 'pending'
    if (step===current) item.setAttribute('aria-current','step')
  }
}

function renderSceneOverlay(frame,boxes) {
  const svgNamespace='http://www.w3.org/2000/svg'
  const overlay=document.createElementNS(svgNamespace,'svg')
  overlay.setAttribute('viewBox','0 0 100 100')
  overlay.setAttribute('preserveAspectRatio','none')
  overlay.setAttribute('aria-hidden','true')
  for (const {x,y,width,height} of boxes) {
    const rect=document.createElementNS(svgNamespace,'rect')
    for (const [name,value] of Object.entries({x,y,width,height})) rect.setAttribute(name,value)
    overlay.append(rect)
  }
  frame.append(overlay)
}

function renderSceneRegions(agent,regions=[]) {
  for (const [second,boxes] of Map.groupBy(regions,region=>region.second)) {
    const figure=append(agent,'figure','')
    figure.className='scene-grounding'
    const frame=append(figure,'div','')
    frame.className='scene-grounding-frame'
    const image=append(frame,'img','')
    image.alt='AI가 확인한 위치가 표시된 관찰 장면'
    image.loading='lazy'
    image.addEventListener('error',()=>figure.remove())
    renderSceneOverlay(frame,boxes)
    image.src=second===null ? `/${organism}.jpg` : '/api/scene-frame?'+new URLSearchParams({organism,second})
    const quotes=[...new Set(boxes.map(box=>box.quote).filter(Boolean))]
    const time=second===null ? '' : ` · ${Math.floor(second/60)}분 ${String(second%60).padStart(2,'0')}초`
    const caption=append(figure,'figcaption',`관찰 위치 확인${time}`)
    if (quotes.length) append(caption,'div',quotes.map(quote=>`“${quote}”`).join(' · '))
  }
}

function renderAgentMessage(agent,turn) {
  const message=append(agent,'div','')
  message.className='turn-message'
  if (state.animateTurn!==turn.id || busy) {
    message.textContent=turn.text
    return
  }
  delete state.animateTurn
  message.setAttribute('role','status')
  const accessible=append(message,'span',turn.text)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  accessible.className='visually-hidden'
  const visible=append(message,'span','')
  visible.setAttribute('aria-hidden','true')
  const characters=typeof Intl.Segmenter==='function'
    ? Array.from(new Intl.Segmenter('ko').segment(turn.text),part=>part.segment)
    : Array.from(turn.text)
  const duration=Math.min(2700,characters.length*24)
  let started
  function showCharacters(now) {
    if (!message.isConnected) return
    started ??= now
    const count=Math.min(characters.length,1+Math.floor((now-started)*characters.length/duration))
    visible.textContent=characters.slice(0,count).join('')
    if (count<characters.length) requestAnimationFrame(showCharacters)
  }
  if (characters.length) requestAnimationFrame(showCharacters)
}

const highlightLabels={observed:'직접 본 사실',vague:'더 구체화할 표현',inference:'추론·예상',unverified:'장면에서 확인 어려움',contradicted:'장면과 다름'}

function renderStudentObservation(panel,turn,attempt) {
  const student=append(panel,'section','')
  student.className='student-turn'
  append(student,'h3',`나의 관찰 · ${attempt}번째 제출`)
  const rows=turn.records ?? turn.notes.split('\n').map(text=>({text,seconds:[]}))
  for (const {text} of rows) append(student,'p',text)
}

function renderObservationFeedback(panel,turn) {
  if (!turn.notes || turn.help) return
  const feedback=turn.observationFeedback
  const rows=turn.records ?? turn.notes.split('\n').map(text=>({text,seconds:[]}))
  const paragraphs=new Set((turn.text ?? '').split('\n').map(text=>text.trim()))
  const details=rows.map((row,index)=>({
    row,index,
    spans:feedback?.highlights?.[index] ?? [],
    sceneLimit:feedback?.sceneLimits?.[index]?.trim()
  }))
  if (!details.length) return

  const review=append(panel,'section','')
  append(review,'h4','문장 피드백')
  const usedKinds=new Set()
  for (const {row,index,spans,sceneLimit} of details) {
    const label=turn.parts ? (index===0 ? '전체 · ' : '부분 · ') : ''
    const sentence=append(review,'p',label)
    let offset=0
    const buttons=[]
    for (const {start,end,quote,kind,explanation} of spans) {
      if (!highlightLabels[kind] || start<offset || !quote || end<=start || row.text.slice(start,end)!==quote) continue
      sentence.append(row.text.slice(offset,start))
      const marker=append(sentence,'button',quote)
      marker.type='button'
      marker.className=`observation-highlight ${kind}`
      marker.setAttribute('aria-label',`${quote} · ${highlightLabels[kind]}`)
      marker.setAttribute('aria-expanded','false')
      buttons.push({marker,kind,explanation})
      usedKinds.add(kind)
      offset=end
    }
    sentence.append(row.text.slice(offset))
    if (buttons.length) {
      const detail=append(review,'p','')
      detail.className='observation-highlight-detail'
      detail.hidden=true
      detail.setAttribute('role','status')
      for (const {marker,kind,explanation} of buttons) {
        marker.onclick=()=>{
          const open=marker.getAttribute('aria-expanded')==='false'
          for (const button of buttons) button.marker.setAttribute('aria-expanded',String(open && button.marker===marker))
          detail.textContent=open ? `${highlightLabels[kind]} · ${explanation}` : ''
          detail.hidden=!open
        }
      }
      buttons[0].marker.onclick()
    }
    if (sceneLimit && !paragraphs.has(sceneLimit)) {
      append(review,'p',`장면 확인 · ${sceneLimit}`).className='observation-highlight-detail'
    }
  }
  if (usedKinds.size) {
    const legend=append(review,'div','')
    legend.className='observation-highlight-legend'
    for (const kind of usedKinds) append(legend,'small',highlightLabels[kind]).className=`observation-highlight ${kind}`
  }
}

function renderConversation() {
  const panel=el('practice-history')
  panel.replaceChildren()
  let attempt=0
  const shownGoals=new Set()
  const shownTypes=new Set()
  const history=state.practiceHistory[state.type] ?? []
  const completedTurn=history.findLast(turn=>turn.status==='met')
  for (const turn of history) {
    if (turn.help) {
      const student=append(panel,'section','')
      student.className='student-turn'
      append(student,'h3','나의 질문')
      append(student,'p',turn.help)
      if (turn.scene?.videoSecond!=null) append(student,'small',sceneLabel(turn.scene.videoSecond))
    } else if (turn.notes) {
      renderStudentObservation(panel,turn,++attempt)
    }
    const newTypes=Object.keys(turn.typeProgress ?? {}).filter(step=>!shownTypes.has(step))
    const achieved=(turn.achievedGoals ?? []).filter(axis=>!shownGoals.has(axis) && goalNames[axis])
    const titles=newTypes.map(step=>`${typeStepLabel(step)} 완료`)
    titles.push(...achieved.filter(axis=>axis!=='type').map(axis=>`${goalNames[axis]} 목표 달성`))
    if (achieved.includes('type') && !newTypes.length && !shownTypes.size) {
      titles.push(observationTypes[state.type].label+' 완료')
    }
    if (titles.length) {
      const milestone=append(panel,'section','')
      milestone.className='goal-notice'
      if (turn.id===state.animateTurn && !busy) milestone.setAttribute('role','status')
      const heading=append(milestone,'h3','')
      const typeCompleted=newTypes.length>0 || achieved.includes('type')
      append(heading,'span',typeCompleted ? '🎉' : '✓').setAttribute('aria-hidden','true')
      heading.append(' '+titles.join(' · '))
      const evidenceRows=newTypes.map(step=>turn.typeProgress[step])
      evidenceRows.push(...achieved.filter(axis=>axis!=='type' || !shownTypes.size && !newTypes.length).map(axis=>turn.goalEvidence?.[axis]))
      for (const evidence of evidenceRows) {
        if (evidence?.summary) append(milestone,'p',evidence.summary)
        else if (evidence?.text) append(milestone,'p',`달성한 관찰 · “${evidence.text}”`)
      }
    }
    for (const step of newTypes) shownTypes.add(step)
    for (const axis of achieved) {
      shownGoals.add(axis)
    }
    const agent=append(panel,'section','')
    agent.className='coach-card'
    const title=append(agent,'h3','')
    append(title,'span',turn.status==='met' ? '🎉' : turn.notes || turn.help ? '💬' : '🔎').setAttribute('aria-hidden','true')
    title.append(turn.help ? '관찰 AI Agent · 질문 답변' : turn.notes ? '관찰 AI Agent · 기록 확인' : '관찰 AI Agent · 안내')
    renderObservationFeedback(agent,turn)
    renderSceneRegions(agent,turn.sceneRegions)
    renderAgentMessage(agent,turn)
    if (turn===completedTurn && state.practices[state.type]?.status==='met') {
      const nextType=nextPracticeType()
      const allTypesMet=practiceTypeIds.every(id=>state.practices[id]?.status==='met')
      const available=availableTypeSteps(state.type,state.media,!organisms[organism].youtubeId)
      const skipped=observationTypes[state.type].steps.filter(step=>!available.includes(step))
      for (const step of skipped) {
        const reason=step==='조작'
          ? '다음 유형인 조작 관찰은 대상을 직접 변화시켜 그 결과를 살펴보는 관찰인데, 이 자료에서는 실제 대상에 손을 댈 수 없어서 할 수 없어요.'
          : state.media==='photo'
            ? '다음 유형인 시간 의존 관찰은 서로 다른 시점의 모습을 비교하는 관찰인데, 이 사진은 한 순간만 보여 줘서 할 수 없어요.'
            : '다음 유형인 시간 의존 관찰은 서로 다른 시점의 모습을 비교하는 관찰인데, 이 영상에서는 두 장면을 첨부할 수 없어서 이번 활동에서는 건너뛰어요.'
        append(agent,'p',reason)
      }
      if (nextType) {
        append(agent,'p',`아래 ‘${observationTypes[nextType].label}하기’ 버튼을 눌러 다음 유형으로 이동해 주세요.`)
      } else {
        const message='아래 ‘객관도와 수준 높이기’ 버튼을 눌러 다음 단계로 이동해 주세요.'
        append(agent,'p',allTypesMet ? `이 주제의 유형별 관찰을 모두 마쳤어요. ${message}` : message)
      }
    }
  }
  if (state.pendingObservation) renderStudentObservation(panel,state.pendingObservation,attempt+1)
}

const depthRevisionPrompt='이미 본 특징 하나를 골라 다시 자세히 보세요. 그 특징에서 새로 발견한 점(2차 정보)을 처음 본 내용과 이어서 한 문장으로 써 볼까요?'
const revisionAxes=['objectivity','depth']
const revisionDone=result=>Boolean(result?.met || result?.skipped)
const revisionComplete=()=>Boolean(state.revision?.before || revisionDone(state.revision?.depth))
const readyToFinish=()=>revisionComplete() && practiceTypeIds.every(id=>
  state.practices[id]?.status==='met' || state.practices[id]?.canContinue)
const revisionAxis=()=>revisionDone(state.revision?.objectivity) ? 'depth' : 'objectivity'
function renderRevision(panel,conversation=false) {
  panel.replaceChildren()
  if (!state.revision) return
  if (state.revision.before) {
    for (const [label,key] of [['처음 문장','before'],['수정한 문장','after'],['객관도','objectivity'],['관찰 수준','depth']]) {
      append(panel,'h3',label)
      append(panel,'p',state.revision[key])
    }
    return
  }
  const entries=revisionAxes.flatMap(axis=>{
    const result=state.revision[axis]
    if (!result) return []
    const attempts=conversation ? [...(result.previousAttempts ?? []),result] : [result]
    return attempts.map(attempt=>({axis,attempt,order:attempt.order ?? 0}))
  })
  if (conversation) {
    entries.push(...(state.revision.help ?? []).map(help=>({axis:help.axis,help,order:help.order ?? 0})))
    entries.sort((a,b)=>a.order-b.order)
  }
  const shownGuidance=new Set()
  for (const {axis,attempt:result,help} of entries) {
    const guidance=(help ?? result).shownGuidance
    if (conversation && guidance) {
      const key=JSON.stringify([axis,guidance.source,guidance.index])
      if (!shownGuidance.has(key)) {
        shownGuidance.add(key)
        const agent=append(panel,'section','')
        agent.className='coach-card'
        append(agent,'h3',`관찰 AI Agent · ${goalNames[axis]} 높이기`)
        append(agent,'p',guidance.diagnosis)
        append(agent,'p',guidance.question)
      }
    }
    if (help) {
      const student=append(panel,'section','')
      student.className='student-turn'
      append(student,'h3','나의 질문')
      append(student,'p',help.question)
      const agent=append(panel,'section','')
      agent.className='coach-card'
      append(agent,'h3',`관찰 AI Agent · ${goalNames[axis]} 도움말`)
      append(agent,'p',help.reply)
      continue
    }
    if (conversation && !result.skipped) {
      const attempt=result
      const student=append(panel,'section','')
      student.className='student-turn'
      append(student,'h3','나의 관찰 · 수정한 문장')
      append(student,'p',attempt.after)
      if (attempt.met) {
        const milestone=append(panel,'section','')
        milestone.className='goal-notice'
        const heading=append(milestone,'h3','')
        append(heading,'span','🎉').setAttribute('aria-hidden','true')
        heading.append(` ${goalNames[axis]} 목표 달성`)
        append(milestone,'p',`${attempt.baseline} → ${attempt.score}단계 완료`)
      }
      const agent=append(panel,'section','')
      agent.className='coach-card'
      append(agent,'h3',`관찰 AI Agent · ${goalNames[axis]} 기록 확인`)
      if (attempt.highlights?.length) {
        renderObservationFeedback(agent,{notes:attempt.after,records:[{text:attempt.after}],
          observationFeedback:{highlights:[attempt.highlights]}})
      }
      const images=(attempt.images ?? []).filter(({label})=>!label.startsWith('2×2 필름스트립'))
      const markedImages=images.filter(({regions})=>regions?.length)
      const displayImages=markedImages.length ? markedImages : images
      const hasMeasurement=displayImages.some(({label})=>label.startsWith('학생이 표시한 측정'))
      for (const {label,digest,regions=[]} of displayImages) {
        const measured=label.startsWith('학생이 표시한 측정')
        if (hasMeasurement && label==='관찰 사진 한 장' && !regions.length) continue
        const caption=measured ? '측정 장면' : label
        const figure=append(agent,'figure','')
        figure.className='scene-grounding'
        const frame=append(figure,'div','')
        frame.className='scene-grounding-frame'
        const image=append(frame,'img','')
        if (regions.length) renderSceneOverlay(frame,regions)
        image.alt=regions.length ? 'AI가 확인한 위치 표시 · '+caption : caption
        image.loading='lazy'
        image.src='/api/revision-image?'+new URLSearchParams({activity:state.id,image:digest})
        append(figure,'figcaption','관찰 위치 확인')
      }
      const retryDepth=axis==='depth' && !attempt.met
      const feedback=retryDepth ? attempt.feedback.replace(/(?:^|(?<=[.!。])\s+)[^.!?。！？]*[?？]\s*$/u,'').trim() : attempt.feedback
      if (feedback) append(agent,'p',feedback)
      if (retryDepth) {
        append(agent,'p',depthRevisionPrompt)
      }
      continue
    }
    const card=append(panel,'section','')
    card.className='report-goal-card'
    append(card,'h5',goalNames[axis])
    const status=result.skipped ? '선택할 기록 없음' : result.met ? '목표 달성' : '진행 중'
    const score=Number.isInteger(result.baseline) && Number.isInteger(result.score)
      ? ` · ${result.baseline} → ${result.score}단계` : ''
    append(card,'p',status+score).className='report-score'
    if (result.skipped) continue
    const comparison=append(card,'dl','')
    append(comparison,'dt','처음 문장')
    append(comparison,'dd',result.before)
    append(comparison,'dt','수정한 문장')
    append(comparison,'dd',result.after)
    if (result.feedback) {
      const details=append(card,'details','')
      append(details,'summary','AI 검토 내용')
      append(details,'p',result.feedback)
    }
  }
}
function revisionRetryChoice() {
  const attempt=state.revision?.[revisionAxis()]
  if (!attempt || revisionDone(attempt)) return undefined
  return state.revisionCandidates?.find(choice=>choice.source===attempt.source && choice.index===attempt.index)
}

function selectedRevision() {
  return revisionRetryChoice() ?? state.revisionCandidates?.[el('revision-source').value]
}
function revisionGuidanceArchived(choice,axis) {
  const result=state.revision?.[axis]
  return [result,...(result?.previousAttempts ?? []),...(state.revision?.help ?? []).filter(turn=>turn.axis===axis)]
    .some(turn=>turn?.shownGuidance?.source===choice.source && turn.shownGuidance.index===choice.index)
}
function shownRevisionGuidance(choice) {
  if (!choice?.diagnosis || revisionGuidanceArchived(choice,revisionAxis())) return undefined
  return {diagnosis:el('revision-diagnosis').textContent,question:el('revision-question').textContent}
}
function renderRevisionQuestion() {
  const choice=selectedRevision()
  el('revision-editor').hidden=!choice
  el('revision-submit').hidden=!choice
  el('revision-guidance').hidden=!choice || revisionGuidanceArchived(choice,revisionAxis())
  el('revision-original').hidden=!choice || revisionComplete()
  el('revision-original-text').textContent=choice?.text ?? ''
  if (!choice) return
  const depth=revisionAxis()==='depth'
  el('revision-guidance-title').textContent=depth
    ? '관찰 AI Agent · 관찰 수준 높이기' : '관찰 AI Agent · 객관도 높이기'
  const ready=Boolean(choice.diagnosis)
  const status=el('revision-guidance-status')
  status.hidden=ready
  status.textContent=choice.diagnosisFailed ? 'AI 안내를 받지 못했어요. 문장을 다시 선택해 주세요.' : 'AI가 관찰 기록을 확인하고 있어요…'
  el('revision-diagnosis').hidden=!ready
  el('revision-question').hidden=!ready
  if (!ready) return
  el('revision-diagnosis').textContent=`현재 ${depth ? '관찰 수준' : '객관도'} ${choice.baseline}단계 · ${choice.diagnosis}`
  const toolHint=organisms[organism].youtubeId ? '' : ' 재어 보고 싶다면 측정 도구를 사용해도 좋아요.'
  el('revision-question').textContent=depth
    ? choice.limitation
      ? `${choice.limitation} 관찰한 한 가지 부위나 위치, 특징 안에서 더 자세히 확인할 점이 있는지 살펴볼까요? 찾기 어렵다면 다른 관찰 기록을 골라도 좋아요.`
      : depthRevisionPrompt
    : choice.baseline===2
      ? `같은 장면에서 세거나 잴 수 있는 점을 직접 골라 보세요.${toolHint} 무엇을 세거나 쟀는지, 그 값이 얼마였는지 써 볼까요?`
      : choice.baseline===1
        ? '다른 사람도 같은 장면에서 찾을 수 있도록, 어디에서 무엇을 봤는지 써 볼까요?'
        : '생각이나 느낌을 직접 확인한 사실로 바꾸면 객관도를 높일 수 있어요. 같은 대상을 다시 보고, 눈으로 확인한 모습 하나를 골라 적어 볼까요?'
}
function renderRevisionStep() {
  const axis=revisionAxis()
  const select=el('revision-source')
  const candidates=state.revisionCandidates
  select.replaceChildren()
  append(select,'option','문장을 선택해 주세요').value=''
  candidates?.forEach((choice,index)=>{
    append(select,'option',`${choice.text} (${goalNames[axis]} ${choice.baseline})`).value=String(index)
  })
  select.value=state.revisionSource ?? ''
  select.disabled=busy
  el('objectivity-criteria').hidden=axis!=='objectivity'
  el('depth-criteria').hidden=axis!=='depth'
  select.setAttribute('aria-describedby',axis==='depth' ? 'depth-criteria' : 'objectivity-criteria')
  el('revision-source-label').textContent=axis==='depth' ? '관찰 수준을 높일 관찰 기록' : '객관도를 높일 관찰 기록'
  const observationDraft=state.revisionDraft ?? ''
  if (el('revision-after').value!==observationDraft) el('revision-after').value=observationDraft
  const complete=revisionComplete()
  const questionMode=Boolean(state.revisionHelpOpen)
  el('revision-choice').hidden=complete || !candidates?.length || Boolean(revisionRetryChoice())
  el('revision-composer').hidden=complete || state.finished
  el('revision-form').hidden=questionMode
  el('revision-help-form').hidden=!questionMode
  el('revision-write-tab').disabled=busy || !candidates?.length
  el('revision-help-tab').disabled=busy
  el('revision-write-tab').setAttribute('aria-pressed',String(!questionMode))
  el('revision-help-tab').setAttribute('aria-pressed',String(questionMode))
  const submit=el('revision-submit')
  submit.textContent=axis==='depth' ? '관찰 수준 검토하기' : '객관도 검토하기'
  submit.disabled=busy || !connected
  el('revision-attach').hidden=Boolean(organisms[organism].youtubeId)
  el('revision-attach').disabled=busy || !measurementTool.canAttach()
  el('revision-load').hidden=revisionComplete() || Boolean(candidates)
  el('revision-load').disabled=busy || !connected
  el('revision-skip').hidden=revisionComplete() || candidates?.length!==0
  el('revision-skip').disabled=busy
  renderRevisionQuestion()
  renderRevision(el('revision-result'),true)
  const questionDraft=state.revisionHelpDraft ?? ''
  if (el('revision-help-question').value!==questionDraft) el('revision-help-question').value=questionDraft
  el('revision-help-question').disabled=busy
  el('revision-help-form').querySelector('button').disabled=busy || !connected

  el('goal-progress-title').textContent='현재 관찰 목표 · 객관도와 수준 높이기'
  const goals=el('goal-progress')
  goals.replaceChildren()
  for (const step of revisionAxes) {
    const result=state.revision?.[step]
    const current=step===axis && !revisionComplete()
    const item=append(goals,'li',`${goalNames[step]} · ${result?.skipped ? '선택할 기록 없음' : revisionDone(result) || state.revision?.before ? '완료' : current ? '진행 중' : '대기'}`)
    item.dataset.state=revisionDone(result) || state.revision?.before ? 'done' : current ? 'current' : 'pending'
    if (current) item.setAttribute('aria-current','step')
    const choice=current ? selectedRevision() : null
    if (choice) append(item,'span',`${choice.baseline} → ${choice.baseline+1}단계`)
    else if (result?.met) append(item,'span',`${result.baseline} → ${result.score}단계`)
  }
}
async function loadRevisionChoices() {
  const result=await api('/api/revision',{activity:state.id,action:'options'})
  state.revision=result.revision
  state.revisionCandidates=result.candidates
}
function renderReport() {
  const panel=el('report-body')
  panel.replaceChildren()
  const report=state.report
  if (!report) return
  const groups=[
    ['자유 관찰',report.firstRatings ?? report.first.map(text=>({text}))],
    ...report.later.map(({label,notes,ratings},index)=>[
      `${index+1}차 제출 · ${label}`,ratings ?? notes.map(text=>({text}))
    ])
  ]
  const subject=organisms[organism]
  append(panel,'h3',`${subject.name} ${state.media==='video' ? '영상' : '사진'} 관찰 보고서`)
  const first=groups[0][1]
  const later=groups.slice(1).flatMap(([,rows])=>rows)
  const typeIds=practiceTypeIds.flatMap(id=>observationTypes[id].steps)
  const available=new Set(practiceTypeIds.flatMap(id=>availableTypeSteps(id,state.media,!subject.youtubeId)))
  const usedTypes=rows=>new Set(rows.flatMap(row=>row.types ?? []).filter(type=>typeIds.includes(type)))
  const firstTypes=usedTypes(first)
  const laterTypes=usedTypes(later)
  const objectiveLabels=['관찰 아님','모호한 관찰','정성 사실','정량 사실']
  const filters=[]
  const entries=[]
  function showRecords(button,match) {
    const clear=button.getAttribute('aria-pressed')==='true'
    for (const filter of filters) filter.setAttribute('aria-pressed',String(!clear && filter===button))
    for (const {item,row} of entries) item.hidden=!clear && !match(row)
    for (const group of records.querySelectorAll('.report-submission')) {
      group.hidden=!group.querySelector('.report-record:not([hidden])')
    }
    for (const column of records.children) {
      column.querySelector('.report-column-empty').hidden=Boolean(column.querySelector('.report-submission:not([hidden])'))
    }
    records.scrollIntoView({block:'nearest'})
  }
  function filterButton(parent,label,match) {
    const button=append(parent,'button',label)
    button.type='button'
    button.setAttribute('aria-pressed','false')
    button.onclick=()=>showRecords(button,match)
    filters.push(button)
    return button
  }
  append(panel,'h4','문장별로 확인하기')
  append(panel,'p','비교 항목이나 관찰 유형을 선택하면 관련 문장을 볼 수 있어요. 다시 선택하면 전체 문장이 표시됩니다.').className='muted report-filter-hint'
  const records=append(panel,'div','')
  records.className='report-record-columns'
  function renderRecordColumn(heading,submissions) {
    const column=append(records,'section','')
    column.className='report-record-column'
    append(column,'h5',heading)
    const empty=append(column,'p','표시할 관찰 문장이 없어요.')
    empty.className='muted report-column-empty'
    empty.hidden=submissions.some(([,rows])=>rows.length)
    for (const [title,rows] of submissions) {
      if (!rows.length) continue
      const group=append(column,'section','')
      group.className='report-submission'
      if (title!=='자유 관찰') append(group,'h6',title)
      for (const row of rows) {
        const item=append(group,'div','')
        item.className='report-record'
        entries.push({item,row})
        append(item,'blockquote',row.text)
        for (const label of [objectiveLabels[row.objectivity],row.depth ? `${row.depth}차 정보` : null].filter(Boolean)) {
          append(item,'span',label).className='report-score'
        }
        if (row.types?.length) append(item,'p',row.types.join(' · ')).className='muted'
        for (const change of report.changes.filter(change=>change.after===row.text && change.explanation)) {
          append(item,'p',change.explanation)
        }
      }
    }
  }
  renderRecordColumn('Agent 안내 전 · 자유 관찰',groups.slice(0,1))
  renderRecordColumn('Agent 안내 후 · 유형별 관찰',groups.slice(1))
  const summary=append(panel,'div','')
  summary.className='report-summary-grid'
  const comparison=append(summary,'section','')
  append(comparison,'h4','첫 관찰과 이후 기록 비교')
  const chart=append(comparison,'div','')
  chart.className='report-comparison'
  for (const [label,start,end,max,match] of [
    ['관찰 문장 수',first.length,later.length,Math.max(1,first.length,later.length),()=>true],
    ['확인한 유형 수',firstTypes.size,laterTypes.size,Math.max(available.size,firstTypes.size,laterTypes.size),row=>row.types?.some(type=>typeIds.includes(type))]
  ]) {
    const button=filterButton(chart,label,match)
    button.className='report-comparison-row'
    const track=append(button,'span','')
    track.className='report-track'
    track.setAttribute('aria-hidden','true')
    if (start!==null && end!==null) {
      track.style.setProperty('--from',`${100*Math.min(start,end)/max}%`)
      track.style.setProperty('--span',`${100*Math.abs(start-end)/max}%`)
      append(track,'span','').className='report-range'
    }
    for (const [value,kind] of [[start,'first'],[end,'later']]) {
      if (value===null) continue
      const dot=append(track,'span','')
      dot.className=`report-dot ${kind}`
      dot.style.left=`${100*value/max}%`
    }
    append(button,'strong',`${start} → ${end}`)
  }
  append(comparison,'p','○ 첫 관찰   ● 이후 기록').className='report-legend'
  const types=append(summary,'section','')
  append(types,'h4','관찰 유형')
  const matrix=append(types,'div','')
  matrix.className='report-types'
  for (const type of typeIds) {
    const label=typeStepLabel(type)
    const [kind,status]=firstTypes.has(type) ? ['first','첫 관찰에서 확인']
      : laterTypes.has(type) ? ['later','이후 새로 확인']
      : available.has(type) ? ['missing','확인된 기록 없음'] : ['unavailable','이 자료에서 수행하기 어려움']
    const tile=['first','later'].includes(kind)
      ? filterButton(matrix,label,row=>row.types?.includes(type))
      : append(matrix,'div',label)
    tile.className=`report-type ${kind}`
    append(tile,'small',status)
  }
  const distributions=append(panel,'div','')
  distributions.className='report-summary-grid report-distributions'
  for (const {title,description,key,categories,eligible,highlight} of [
    {
      title:'객관도',
      description:'직접 확인할 수 있게 쓴 문장',
      key:'objectivity',
      categories:objectiveLabels,
      eligible:()=>true,
      highlight:score=>score>=2
    },
    {
      title:'관찰 수준',
      description:'2차 정보까지 쓴 문장',
      key:'depth',
      categories:[null,'1차 정보','2차 정보'],
      eligible:row=>row.objectivity===2 || row.objectivity===3,
      highlight:score=>score===2
    }
  ]) {
    const section=append(distributions,'section','')
    section.className=`report-distribution report-distribution-${key}`
    append(section,'h4',title)
    append(section,'p',description).className='muted report-distribution-description'
    for (const [stage,rows] of [['첫 관찰',first],['이후 기록',later]]) {
      const candidates=rows.filter(eligible)
      const rated=candidates.filter(row=>categories[row[key]])
      const line=append(section,'div','')
      line.className='report-distribution-line'
      const label=append(line,'div',stage)
      append(label,'strong',rated.length ? `${rated.filter(row=>highlight(row[key])).length}/${rated.length}문장` : '집계 없음')
      const bar=append(line,'div','')
      bar.className='report-stack'
      const missing=candidates.length-rated.length
      if (!rated.length) append(bar,'span',missing ? '진단 기록 없음' : '집계할 문장 없음')
      const stageRows=new Set(rated)
      categories.forEach((category,score)=>{
        const count=rated.filter(row=>row[key]===score).length
        if (!count) return
        const segment=filterButton(bar,String(count),row=>stageRows.has(row) && row[key]===score)
        segment.className=`report-segment score-${score}`
        segment.style.flexGrow=count
        const description=`${stage} · ${category} ${count}문장`
        segment.title=description
        segment.setAttribute('aria-label',description)
      })
      if (missing && rated.length) append(line,'small',`진단 기록 없음 ${missing}문장`).className='muted'
    }
    const legend=append(section,'ul','')
    legend.className='report-stack-legend'
    categories.forEach((category,score)=>{
      if (!category) return
      const item=append(legend,'li',category)
      item.className=`score-${score}`
    })
    if (key==='depth') append(section,'small','정성·정량 사실 중 관찰 수준을 진단한 문장으로 비교합니다.').className='muted'
  }
  if (state.revision) {
    append(panel,'h4','목표 달성 결과')
    const goals=append(panel,'div','')
    goals.className='report-summary-grid report-goals'
    renderRevision(goals)
  }
}

function remainingTopics(from=organism) {
  const ids=[...el('organism').options].map(option=>option.value)
  const index=ids.indexOf(from)
  return [...ids.slice(index+1),...ids.slice(0,index)].filter(id=>
    !drafts.get(id)?.finished && !learner.activities[id]?.finished)
}

function render() {
  el('measurement-card').hidden = ![1,2,3].includes(state.step) || Boolean(organisms[organism].youtubeId)
  el('angle-start').disabled = busy
  el('ruler-start').disabled = busy
  steps.forEach((button,i)=>{
    button.disabled = busy || i>state.unlocked || (i===3 && state.finished && !state.revision)
    if (i===state.step) button.setAttribute('aria-current','step')
    else button.removeAttribute('aria-current')
  })
  panels.forEach((panel,i)=>{panel.hidden=i!==state.step})
  el('organism').disabled = busy
  lockEntries('first',busy || Boolean(state.id))
  const turn = state.practices[state.type]
  el('type-menu').hidden=!state.id
  for (const [id,button] of typeButtons) {
    button.disabled=busy || (state.finished && !state.practices[id])
    button.textContent=observationTypes[id].label + (state.practices[id]?.status==='met' ? ' ✓' : '')
    if (state.step===2 && id===state.type) button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
  document.body.classList.toggle('observation-workspace',state.step>=1 && state.step<=3)
  el('next').parentElement.classList.toggle('free-observation-actions',state.step===1)
  el('practice-progress').hidden=![2,3].includes(state.step)
  if (state.step===2) renderGoalProgress(turn)
  const notesLocked = busy || state.finished || !turn || turn.status==='met'
  lockEntries('notes',notesLocked)
  const embedded = Boolean(organisms[organism].youtubeId)
  const canAttach = state.media==='video' && !embedded
  el('first-scene-guide').hidden=!canAttach
  el('practice-scene-guide').hidden=!canAttach
  el('practice-measurement-guide').hidden=embedded
  const measurementGuide=el('first-measurement-guide')
  measurementGuide.hidden=embedded
  const guideAnchor=el(state.media==='photo' ? 'first-submit-guide' : 'first-scene-guide')
  if (state.media==='photo') {
    if (measurementGuide.nextElementSibling!==guideAnchor) guideAnchor.before(measurementGuide)
  } else if (guideAnchor.nextElementSibling!==measurementGuide) {
    guideAnchor.after(measurementGuide)
  }
  el('first-review').textContent=state.first
  el('activity-layout').classList.toggle('report-layout',state.step===4)
  el('activity-layout').classList.toggle('report-with-media',state.step===4)
  if (state.step===4) renderReport()
  if (state.step===3) renderRevisionStep()
  const practiceMet=state.step===2 && turn?.status==='met'
  const questionMode=Boolean(state.helpOpen)
  el('practice-composer').hidden=state.finished || !turn || practiceMet || turn.nextGoal==='choice'
  el('observation-fields').hidden=questionMode
  el('question-fields').hidden=!questionMode
  el('choose-observation').disabled=notesLocked
  el('choose-observation').setAttribute('aria-pressed',String(!questionMode))
  el('ask-help').disabled=busy || !connected
  el('ask-help').setAttribute('aria-pressed',String(questionMode))
  el('coach').textContent=questionMode ? '질문 보내기' : '관찰 보내기'
  el('coach').disabled=busy || !connected || (!questionMode && notesLocked)
  el('help-question').disabled=busy
  el('student-logout').disabled=busy
  el('retry-guide').hidden=Boolean(turn) || busy || state.finished || !connected
  el('report').disabled=busy || !connected
  el('report').hidden=state.finished || Boolean(state.report)
  const topicAvailable=state.finished && remainingTopics().length>0
  el('next-topic').hidden=!topicAvailable
  el('next-topic').disabled=busy
  el('topics-complete').hidden=!state.finished || topicAvailable
  el('download').hidden=!state.report
  const nextType = state.step===2 ? nextPracticeType() : null
  const mayDefer=state.step===2 && !state.finished && !practiceMet && turn?.canContinue
  el('next').hidden=state.step===4 || (state.step===3 && !revisionComplete()) || (state.step===2 && !state.finished && turn?.status!=='met' && !mayDefer)
  el('next').disabled=busy
  el('next').classList.toggle('next-goal-highlight',practiceMet && !state.finished && !busy)
  el('next').textContent=mayDefer ? (nextType ? '목표 보류하고 다음 유형' : '목표 보류하고 객관도와 수준 높이기')
    : nextType && !state.finished ? `${observationTypes[nextType].label}하기`
    : ['관찰 시작','관찰 기록 최종 제출','객관도와 수준 높이기','관찰 보고서 보기'][state.step] || ''
  if (state.step===2) renderConversation()
  el('coach-pending').hidden=!state.coachPending
  el('revision-pending').hidden=!state.revisionPending
  el('activity-status').textContent=state.coachPending ? '' : state.status || ''

}
function changeStep(step) {
  if (state.step!==step) measurementTool.clear()
  state.step=step
  state.status=''
  render()
  if (step===3 && !revisionComplete() && !state.revisionCandidates) return perform(loadRevisionChoices)
}
function renderChapters(entry) {
  const bar=el('video-chapters')
  const sources=el('chapter-sources')
  bar.replaceChildren()
  sources.replaceChildren()
  bar.hidden=sources.hidden=!entry.chapters
  el('media-credit').parentElement.hidden=Boolean(entry.chapters)
  if (!entry.chapters) return
  const video=el('video')
  for (const chapter of entry.chapters) {
    const button=append(bar,'button',`${formatTime(chapter.start)} · ${chapter.title}`)
    button.type='button'
    button.dataset.start=chapter.start
    button.onclick=()=>{
      video.currentTime=chapter.start
      updateActiveChapter()
    }
    const source=append(sources,'li','')
    const link=append(source,'a',`${chapter.title} · ${chapter.credit}`)
    link.href=chapter.source
    link.target='_blank'
    link.rel='noreferrer'
  }
}
function updateActiveChapter() {
  const entry=organisms[organism]
  const chapter=chapterAt(entry,el('video').currentTime)
  for (const button of el('video-chapters').children) {
    if (chapter?.start===Number(button.dataset.start)) button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
}
el('video').addEventListener('timeupdate',updateActiveChapter)

let mediaZoom=100
function setMediaZoom(percent) {
  mediaZoom=Math.min(200,Math.max(100,percent))
  const viewport=el('media-viewport')
  viewport.style.setProperty('--media-scale',String(mediaZoom/100))
  viewport.tabIndex=mediaZoom>100 ? 0 : -1
  el('media-zoom-out').disabled=mediaZoom===100
  el('media-zoom-in').disabled=mediaZoom===200
  const reset=el('media-zoom-reset')
  reset.textContent=`${mediaZoom}%`
  reset.setAttribute('aria-label',`현재 크기 ${mediaZoom}%, 확대 초기화`)
  if (mediaZoom===100) viewport.scrollTo(0,0)
}
el('media-zoom-in').onclick=()=>setMediaZoom(mediaZoom+25)
el('media-zoom-out').onclick=()=>setMediaZoom(mediaZoom-25)
el('media-zoom-reset').onclick=()=>setMediaZoom(100)

function showMaterial(id,entry) {
  measurementTool.clear()
  setMediaZoom(100)
  const video = el('video')
  const photo = el('photo')
  const player = el('youtube-video')
  const embedded = Boolean(entry.youtubeId)
  const isVideo = entry.media === 'video'
  state.media = isVideo ? 'video' : 'photo'
  video.pause()
  video.hidden = !isVideo || embedded
  player.hidden = !embedded
  photo.hidden = isVideo
  el('media-kind').textContent = isVideo ? '관찰 영상' : '관찰 사진'
  const videoNote = entry.videoNote ?? (embedded
    ? '영상이 재생되지 않으면 아래 박물관 원문에서 시청할 수 있습니다.'
    : entry.audio ? '원본 소리가 들어 있어요. 재생기의 스피커 버튼으로 음량을 조절할 수 있어요.'
    : '이 영상의 원본에는 소리가 없어요.')
  el('video-audio').hidden = !isVideo || !videoNote
  el('video-audio').textContent = videoNote
  if (embedded) {
    photo.removeAttribute('src')
    video.removeAttribute('src')
    video.load()
    player.src = `https://www.youtube.com/embed/${entry.youtubeId}`

  } else {
    player.removeAttribute('src')
    if (isVideo) {
      photo.removeAttribute('src')
      video.src = `/${id}.mp4`
      if (entry.chapters && state.sceneSecond) video.currentTime=state.sceneSecond
    } else {
      video.removeAttribute('src')
      video.load()
      photo.src = `/${id}.jpg`
      photo.alt = entry.alt
    }
  }
  renderChapters(entry)
  updateActiveChapter()
  render()
}
async function perform(action,{reply=false}={}) {
  if (busy) return
  busy=true
  state.revisionPending=reply && state.step===3
  state.status=reply ? '' : '처리 중이에요…'
  render()
  try {await action();state.status=''} catch (error) {state.status=error.message}
  finally {state.revisionPending=false;busy=false;render()}
}
async function selectOrganism(id) {
  if (id!==organism) {
    if (state) state.helpOpen=false
  }
  organism=id
  el('organism').value=id
  storage('setItem','selected-organism',id)
  const entry=organisms[id]
  state=drafts.get(id) || {step:0,unlocked:1,first:'',type:firstType,practices:{},practiceHistory:{},typeDrafts:{},media:entry.media,finished:false}
  const saved=learner.activities[id]?.id
  if (!drafts.has(id) && saved) {
    try {
      Object.assign(state,await api('/api/activity?id='+encodeURIComponent(saved)))
      state.step=state.finished ? 4 : state.revision ? 3 : 2
      if (practiceTypeIds.includes(state.practiceType)) state.type=state.practiceType
      state.unlocked=4
    } catch (error) {drafts.delete(id);throw error}
  }
  drafts.set(id,state)
  el('lesson-title').textContent=entry.title
  el('lesson-opening').textContent=entry.opening
  el('current-topic').textContent=entry.title
  el('media-credit').textContent=entry.credit
  el('media-credit').href=entry.source
  el('first-record-details').open=true
  loadEntries('first',state.firstRecords ?? state.first)
  fillPracticeFields(state.type)
  showMaterial(id,entry)
}

el('organism').onchange=event=>perform(()=>selectOrganism(event.target.value))
steps.forEach((button,i)=>{button.onclick=()=>i===2 ? perform(()=>enterPractice(state.type)) : changeStep(i)})
el('first-add').onclick=()=>addEntry('first').focus()
el('next').onclick=()=> {
  if (state.step===1 && !state.id) {
    const first=validatedRecords('first')
    if (!first) return
    return perform(async()=>{
      Object.assign(state,await api('/api/start',{first,organism,timingRun:state.timingRun,...observationSubmission('first'),sceneSecond:activeVideoSecond()}))
      learner.activities[organism]={id:state.id,finished:false}
      state.unlocked = 4
      el('first-record-details').open=true
      await enterPractice(firstType)
    })
  }
  if (state.step===1 && state.id) return perform(()=>enterPractice(state.type))
  if (state.step===2 && !state.finished) {
    const nextType = nextPracticeType()
    if (nextType) return perform(()=>enterPractice(nextType))
  }
  const target = state.step + 1
  state.unlocked=Math.max(state.unlocked,target)
  changeStep(target)
}
function formatTime(seconds) {
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`
}
function activeVideoSecond() {
  if (state.media!=='video' || organisms[organism].youtubeId) return undefined
  const video=el('video')
  video.pause()
  state.sceneSecond=Math.min(Math.floor(video.currentTime),organisms[organism].maxSecond)
  return state.sceneSecond
}
function currentInput() {
  return {activity:state.id,media:state.media,sceneSecond:activeVideoSecond()}
}
async function requestPractice(notes='',submission,help,goalChoice) {
  state.coachPending=true
  state.pendingObservation=notes ? {notes,records:submission?.records} : null
  render()
  try {
    const previousId=state.practices[state.type]?.id
    const input=notes || help ? currentInput() : {activity:state.id,media:state.media}
    const result=await api('/api/practice',{...input,type:state.type,notes,...submission,help,goalChoice,previousId})
    if (!result.help) state.practices[state.type]=result
    const history=state.practiceHistory[state.type] ??= []
    if (!history.some(turn=>turn.id===result.id)) {
      history.push(result)
      state.animateTurn=result.id
    }
    if (notes && result.help) {
      for (const field of el('notes-entries').querySelectorAll('textarea')) field.value=''
      saveRecordDraft('notes')
    } else if (notes) {
      state.report=null
      measurementTool.clear()
      state.revisionCandidates=null
      delete state.typeDrafts[state.type]
      fillPracticeFields(state.type)
    }
  } finally {
    state.coachPending=false
    state.pendingObservation=null
  }
}
async function enterPractice(type) {
  if (state.type!==type) {
    measurementTool.clear()
    state.helpOpen=false
  }
  state.type=type
  fillPracticeFields(type)
  changeStep(2)
  await coachAvailability
  if (connected && !state.finished && !state.practices[type]) await requestPractice()
}
el('retry-guide').onclick=()=>perform(()=>requestPractice())
el('choose-observation').onclick=()=>{
  state.helpOpen=false
  render()
  el('notes-entries').querySelector('textarea')?.focus()
}
el('ask-help').onclick=()=>{
  state.helpOpen=true
  render()
  el('help-question').focus()
}
el('help-question').oninput=event=>{
  state.typeHelpDrafts ??= {}
  state.typeHelpDrafts[state.type]=event.target.value
}
el('practice-composer').onsubmit=event=>{
  event.preventDefault()
  if (el('coach').disabled) return
  if (el('question-fields').hidden) {
    const notes=validatedRecords('notes')
    if (!notes) return
    return perform(()=>requestPractice(notes,observationSubmission('notes')),{reply:true})
  }
  const field=el('help-question')
  const help=field.value.trim()
  if (!help) {
    field.focus()
    return
  }
  return perform(async()=>{
    await requestPractice('',undefined,help)
    if (state.typeHelpDrafts) delete state.typeHelpDrafts[state.type]
    field.value=''
  },{reply:true})
}
el('revision-write-tab').onclick=()=>{
  state.revisionHelpOpen=false
  renderRevisionStep()
  if (selectedRevision()) el('revision-after').focus()
}
el('revision-help-tab').onclick=()=>{
  state.revisionHelpOpen=true
  renderRevisionStep()
  el('revision-help-question').focus()
}
el('revision-help-question').oninput=event=>{state.revisionHelpDraft=event.target.value}
el('revision-help-form').onsubmit=event=>{
  event.preventDefault()
  const question=el('revision-help-question').value.trim()
  if (!question) return
  const choice=selectedRevision()
  const axis=revisionAxis()
  return perform(async()=>{
    const result=await api('/api/revision',{...currentInput(),action:'help',axis,question,measurement:measurementTool.attachments,
      ...(choice ? {source:choice.source,index:choice.index,shownGuidance:shownRevisionGuidance(choice)} : {})})
    state.revisionHelpDraft=''
    if (result.reviewed) {
      state.revisionHelpOpen=false
      await applyRevisionReview(result,axis)
    } else {
      state.revision=result.revision
      requestAnimationFrame(showLatestRevisionReply)
    }
  },{reply:true})
}
el('revision-source').onchange=event=>{
  state.revisionSource=event.target.value
  measurementTool.clear()
  const second=selectedRevision()?.second
  if (Number.isInteger(second)) {
    el('video').pause()
    el('video').currentTime=second
  }
  renderRevisionStep()
  const choice=selectedRevision()
  if (choice && choice.diagnosis===undefined) {
    const activity=state.id
    choice.diagnosis=''
    choice.diagnosisFailed=false
    renderRevisionQuestion()
    api('/api/revision',{activity,action:'guidance',axis:revisionAxis(),source:choice.source,index:choice.index})
      .then(({diagnosis,limitation})=>{
        if (!diagnosis) throw new Error('Empty guidance')
        choice.diagnosis=diagnosis
        choice.limitation=limitation
        choice.diagnosisFailed=false
      }).catch(()=>{
        delete choice.diagnosis
        choice.diagnosisFailed=true
      }).finally(()=>{
        if (state.id===activity && state.step===3 && selectedRevision()===choice) renderRevisionQuestion()
      })
  }
}
el('revision-after').oninput=event=>{state.revisionDraft=event.target.value}
el('revision-load').onclick=()=>perform(loadRevisionChoices)
el('revision-attach').onclick=()=>measurementTool.attachCompleted()
function showLatestRevisionReply() {
  if (state.step===3) el('revision-result').lastElementChild?.scrollIntoView({block:'nearest'})
}
async function submitRevision(input) {
  const axis=revisionAxis()
  const result=await api('/api/revision',{...currentInput(),axis,...input})
  await applyRevisionReview(result,axis)
}
async function applyRevisionReview(result,axis) {
  state.revision=result.revision
  state.report=null
  requestAnimationFrame(showLatestRevisionReply)
  state.revisionDraft=''
  state.revisionSource=''
  measurementTool.clear()
  if (revisionDone(state.revision[axis])) {
    state.revisionCandidates=null
    if (!revisionComplete()) await loadRevisionChoices()
  }
}
el('revision-skip').onclick=()=>perform(()=>submitRevision({action:'skip'}))
el('revision-form').onsubmit=event=>{
  event.preventDefault()
  const choice=selectedRevision()
  const notes=el('revision-after').value.trim()
  if (!choice || !notes) return
  const measurement=measurementTool.attachments
  return perform(()=>submitRevision({source:choice.source,index:choice.index,notes,measurement,shownGuidance:shownRevisionGuidance(choice)}),{reply:true})
}
el('report').onclick=()=>perform(async()=>{
  const result=await api('/api/report',{...currentInput(),preview:!readyToFinish()})
  state.report=result.report
  if (result.finished) {
    state.finished=true
    learner.activities[organism].finished=true
  }
})
el('download').onclick=()=>{
  const content=el('report-body').cloneNode(true)
  for (const item of content.querySelectorAll('.report-submission, .report-record')) item.hidden=false
  for (const column of content.querySelectorAll('.report-record-column')) {
    column.querySelector('.report-column-empty').hidden=Boolean(column.querySelector('.report-record'))
  }
  content.querySelector('.report-filter-hint')?.remove()
  for (const button of content.querySelectorAll('button[aria-pressed]')) {
    button.removeAttribute('aria-pressed')
    button.disabled=true
  }
  const styles=Array.from(el('student-styles').sheet.cssRules,rule=>rule.cssText).join('\n')
  const report=`<!DOCTYPE html>
<html lang="ko" class="student-page">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI 관찰 보고서</title>
<style>${styles}</style>
</head>
<body>
<main><article class="worksheet report-export">
<h1>AI 관찰 보고서</h1>
${content.outerHTML}
</article></main>
</body>
</html>`
  const url=URL.createObjectURL(new Blob([report],{type:'text/html;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url
  a.download=organisms[organism].name+'-관찰-보고서.html'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
el('next-topic').onclick=()=>perform(async()=>{
  const current=organism
  for (const id of remainingTopics(current)) {
    await selectOrganism(id)
    if (!state.finished) {
      window.scrollTo(0,0)
      el('lesson-title').focus({preventScroll:true})
      return
    }
  }
  if (organism!==current) await selectOrganism(current)
})
const coachAvailability = api('/api/status').then(status=>{
  connected=status.direct
  el('mode').textContent=connected ? '' : '기록은 저장할 수 있어요. AI 질문을 준비 중이에요.'
  if (state) render()
}).catch(error=>{el('mode').textContent=error.message})
el('open-activity-guide').onclick=()=>{
  const guide=el('activity-guide')
  const content=el('activity-guide-content').cloneNode(true)
  content.removeAttribute('id')
  el('activity-guide-body').replaceChildren(content)
  guide.showModal()
}
function showActivityIntro() {
  el('student-access').hidden=true
  el('teacher-login-link').hidden=true
  el('student-profile').hidden=false
  el('current-student').textContent=learner.login
  el('activity-intro-continue').textContent=Object.keys(learner.activities).length
    ? '관찰 활동 이어가기' : '관찰 활동 시작하기'
  el('activity-intro').hidden=false
  el('activity-intro-title').focus()
}
el('activity-intro-continue').onclick=async event=>{
  const button=event.currentTarget
  button.disabled=true
  el('activity-intro-status').textContent=''
  try {
    await openLearning()
    storage('setItem','activity-intro-seen','1')
  } catch (error) {
    el('activity-intro-status').textContent=error.message
  } finally {button.disabled=false}
}
async function openLearning() {
  const saved=storage('getItem','selected-organism') || learner.recentOrganism
  const topic=[...el('organism').options].some(option=>option.value===saved) ? saved : defaultOrganism
  busy=true
  try {
    await selectOrganism(topic)
    el('activity-intro').hidden=true
    el('lesson-title').hidden=false
    document.querySelector('.lesson-shell').hidden=false
    el('open-activity-guide').hidden=false
  } finally {busy=false}
  render()
  window.scrollTo(0,0)
  el('lesson-title').focus({preventScroll:true})
  await coachAvailability
  if (state.step===3 && !revisionComplete()) await perform(loadRevisionChoices)
  if (state.id && state.step===2 && !state.finished && !state.practices[state.type]) await perform(()=>enterPractice(state.type))
}
el('student-login').onsubmit=async event=>{
  event.preventDefault()
  const form=event.currentTarget
  const button=form.querySelector('button[type=submit]')
  if (button.disabled) return
  button.disabled=true
  el('student-access-status').textContent=''
  try {
    const result=await api('/api/learner',{action:'start',login:el('student-id').value})
    learner=result.learner
    showActivityIntro()
    form.reset()
  } catch (error) {el('student-access-status').textContent=error.message}
  finally {button.disabled=false}
}
el('student-logout').onclick=async ()=>{
  el('student-logout').disabled=true
  flushTiming()
  try {
    await api('/api/learner',{action:'logout'})
    storage('removeItem','activity-intro-seen')
    location.reload()
  } catch (error) {
    el('student-session-status').textContent=error.message
    el('student-logout').disabled=false
  }
}
try {
  const result=await api('/api/learner')
  learner=result.learner
  if (learner) {
    showActivityIntro()
    if (storage('getItem','activity-intro-seen')) el('activity-intro-continue').click()
  }
} catch (error) {el('student-access-status').textContent=error.message}
