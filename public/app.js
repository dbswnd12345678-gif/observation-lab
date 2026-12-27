import { availableTypeSteps, observationTypes, practiceTypeIds, typeStepLabel } from './observation-types.js?v=observation-pairs'
import { createMeasurementTool, formatMeasurementTime } from './measurement-tool.js?v=polygon-area'
import { chapterAt, defaultOrganism, organisms } from './organisms.js'

const el = id => document.getElementById(id)
const measurementTool = createMeasurementTool(el,renderMeasurementAttachment,attachable=>{
  for (const button of document.querySelectorAll('.measurement-attach')) {
    button.disabled=!attachable || button.closest('.scene-tools').parentElement.querySelector('textarea').readOnly
  }
})
const measurementPreviewUrls=[]

function renderMeasurementAttachment(attachments) {
  measurementPreviewUrls.splice(0).forEach(url=>URL.revokeObjectURL(url))
  for (const kind of ['first','notes']) {
    const preview=el(kind+'-measurement')
    preview.hidden=true
    preview.replaceChildren()
  }
  if (!attachments.length) return
  const preview=el(state.step===1 ? 'first-measurement' : 'notes-measurement')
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
const sceneAttachmentGuide = `‘${attachSceneLabel}’ 버튼으로 첨부가 가능합니다. 관찰 문장마다 최대 2장 첨부할 수 있습니다. 첨부하지 않으면 제출할 때 보이는 장면 한 장을 자동으로 확인합니다.`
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

function recordRows(kind) {
  const fields = [...el(kind+'-entries').querySelectorAll('textarea')]
  return fields.map(field=>({text:field.value.trim().replace(/\s*\r?\n\s*/g,' '),seconds:[...(attachments.get(field) ?? [])]}))
}
function observationSubmission(kind) {
  const records=recordRows(kind).filter(row=>row.text)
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
    attach.onclick=()=>measurementTool.attachCompleted()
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
    label.textContent=kind==='notes' && state.type==='part' ? '전체 또는 부분 관찰' : `관찰 ${number}`
    if (kind==='notes' && state.type!=='part' && rows.length===1) label.textContent='관찰 기록'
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
  el(kind+'-entries').replaceChildren()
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
}
const goalNames={type:'관찰 유형',objectivity:'객관도',depth:'관찰 수준'}

function renderGoalProgress(turn) {
  const list=el('goal-progress')
  list.replaceChildren()
  const achieved=turn?.achievedGoals ?? []
  const goals=['type','objectivity','depth']
  const active=turn?.nextGoal ?? (turn?.status==='met' ? null : goals.find(goal=>!achieved.includes(goal)))
  const stage=turn?.goalStages?.[active]
  const range=stage?.from!=null && stage?.to!=null
    ? stage.from===stage.to ? ` ${stage.to}단계 유지` : ` ${stage.from} → ${stage.to}`
    : ''
  const label=active==='choice' ? '다음 목표 선택'
    : goalNames[active] ? goalNames[active]+range : turn?.status==='met' ? '완료' : ''
  el('goal-progress-title').textContent=label ? `현재 관찰 목표 · ${label}` : '현재 관찰 목표'
  for (const [index,goal] of goals.entries()) {
    const done=achieved.includes(goal) && !(goal==='objectivity' && turn?.extraObjectivity)
    const current=active===goal
    const step=append(list,'li','')
    step.dataset.state=done ? 'done' : current ? 'current' : 'pending'
    if (current) step.setAttribute('aria-current','step')
    append(step,'span',done ? '✓' : String(index+1)).className='progress-marker'
    const content=append(step,'div','')
    const heading=append(content,'div','')
    heading.className='goal-stage-heading'
    append(heading,'strong',goalNames[goal])
    const {from,to,reached}=turn?.goalStages?.[goal] ?? {}
    if (from!=null && to!=null && (!done || reached==null || reached===to)) {
      const label=from===to ? `${to}단계 유지` : `${from} → ${to}`
      append(heading,'span',label).className='goal-stage-badge'
    } else if (done && reached!=null) {
      append(heading,'span',`${reached}단계 달성`).className='goal-stage-badge'
    }
    const progressLabel=current && goal!=='type' && from==null ? '기준 기록 확인 중'
      : done ? '완료' : current ? '진행 중' : '대기'
    append(content,'small',progressLabel)
    if (goal==='type') {
      const steps=append(content,'ul','')
      const available=availableTypeSteps(state.type,state.media,!organisms[organism].youtubeId)
      for (const label of observationTypes[state.type].steps) {
        const confirmed=done || Boolean(turn?.typeProgress?.[label])
        const status=!available.includes(label) ? ' · 자료 없음' : confirmed ? ' ✓' : ''
        append(steps,'li',typeStepLabel(label)+status)
      }
    }
  }
  const choices=el('goal-options')
  choices.replaceChildren()
  const waiting=turn?.nextGoal==='choice'
  choices.hidden=state.finished || !(waiting || turn?.extraObjectivity)
  if (choices.hidden) return
  const reached=turn.goalStages.objectivity.reached
  const options=waiting ? [
    ['objectivity',`객관도 한 단계 더 높이기 · ${reached} → ${reached+1}`],
    ['depth','관찰 수준 높이기']
  ] : [['depth','관찰 수준 높이기로 이동']]
  for (const [choice,label] of options) {
    const button=append(choices,'button',label)
    button.type='button'
    button.disabled=busy || !connected
    button.onclick=()=>perform(()=>requestPractice('',undefined,undefined,choice))
  }

}

function renderSceneRegions(agent,regions=[]) {
  const svgNamespace='http://www.w3.org/2000/svg'
  for (const [second,boxes] of Map.groupBy(regions,region=>region.second)) {
    const figure=append(agent,'figure','')
    figure.className='scene-grounding'
    const frame=append(figure,'div','')
    frame.className='scene-grounding-frame'
    const image=append(frame,'img','')
    image.alt='AI가 확인한 위치가 표시된 관찰 장면'
    image.loading='lazy'
    image.addEventListener('error',()=>figure.remove())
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
    image.src=second===null ? `/${organism}.jpg` : '/api/scene-frame?'+new URLSearchParams({organism,second})
    const time=second===null ? '' : ` · ${Math.floor(second/60)}분 ${String(second%60).padStart(2,'0')}초`
    append(figure,'figcaption',`관찰 위치 확인${time}`)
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
  const scroll=el('practice-scroll')
  const previousTop=scroll.scrollTop
  const wasAtBottom=scroll.scrollHeight-scroll.clientHeight-previousTop<=24
  const latest=state.practiceHistory[state.type]?.at(-1)?.id ?? ''
  const changedThread=panel.dataset.thread!==`${organism}:${state.type}`
  const newTurn=panel.dataset.latest!==latest
  panel.dataset.thread=`${organism}:${state.type}`
  panel.dataset.latest=latest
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
      append(milestone,'h3','✓ '+titles.join(' · '))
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
      if (nextType) {
        append(agent,'p',`다음으로 ‘${observationTypes[nextType].label}’을 해 볼까요?`)
      } else {
        const message='관찰 보고서에서 첫 기록과 지금의 기록이 어떻게 달라졌는지 확인해 볼까요?'
        append(agent,'p',allTypesMet ? `이 주제의 유형별 관찰을 모두 마쳤어요. ${message}` : message)
        const reportButton=append(agent,'button','관찰 보고서 보기')
        reportButton.type='button'
        reportButton.disabled=busy
        reportButton.onclick=()=>el('next').click()
      }
    }
  }
  if (state.pendingObservation) renderStudentObservation(panel,state.pendingObservation,attempt+1)
  scroll.scrollTop=changedThread || newTurn || state.pendingObservation || wasAtBottom
    ? scroll.scrollHeight : previousTop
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
    let firstMatch
    for (const {item,row} of entries) {
      item.hidden=!clear && !match(row)
      item.open=false
      if (!item.hidden) firstMatch ??= item
    }
    for (const group of records.children) group.hidden=!group.querySelector('details:not([hidden])')
    if (firstMatch) {
      firstMatch.open=true
      firstMatch.scrollIntoView({block:'nearest'})
    }
    empty.hidden=Boolean(firstMatch)
    if (!firstMatch) empty.scrollIntoView({block:'nearest'})
  }
  function filterButton(parent,label,match) {
    const button=append(parent,'button',label)
    button.type='button'
    button.setAttribute('aria-pressed','false')
    button.onclick=()=>showRecords(button,match)
    filters.push(button)
    return button
  }
  append(panel,'h4','첫 관찰과 이후 기록 비교')
  const chart=append(panel,'div','')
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
  append(panel,'p','○ 첫 관찰   ● 이후 기록').className='report-legend'
  for (const {title,key,categories,eligible,highlight} of [
    {
      title:'관찰의 객관도 · 직접 확인할 수 있게 쓴 문장',
      key:'objectivity',
      categories:objectiveLabels,
      eligible:()=>true,
      highlight:score=>score>=2
    },
    {
      title:'관찰의 수준 · 2차 정보까지 쓴 문장',
      key:'depth',
      categories:[null,'1차 정보','2차 정보'],
      eligible:row=>row.objectivity===2 || row.objectivity===3,
      highlight:score=>score===2
    }
  ]) {
    const section=append(panel,'section','')
    section.className=`report-distribution report-distribution-${key}`
    append(section,'h4',title)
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
  append(panel,'h4','관찰 유형')
  const matrix=append(panel,'div','')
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
  append(panel,'h4','문장별로 확인하기')
  append(panel,'p','비교 항목이나 관찰 유형을 선택하면 관련 문장을 볼 수 있어요. 다시 선택하면 전체 문장이 표시됩니다.').className='muted'
  const records=append(panel,'div','')
  const empty=append(panel,'p','해당하는 관찰 문장이 없습니다.')
  empty.hidden=first.length+later.length>0
  for (const [title,rows] of groups) {
    if (!rows.length) continue
    const group=append(records,'section','')
    group.className='report-submission'
    rows.forEach((row,index)=>{
      const item=append(group,'details','')
      entries.push({item,row})
      const summary=append(item,'summary','')
      append(summary,'span',rows.length===1 ? title : `${title} · 문장 ${index+1}`)
      for (const label of [objectiveLabels[row.objectivity],row.depth ? `${row.depth}차 정보` : null].filter(Boolean)) {
        append(summary,'span',label).className='report-score'
      }
      append(item,'blockquote',row.text)
      if (row.types?.length) append(item,'p',row.types.join(' · ')).className='muted'
      for (const change of report.changes.filter(change=>change.after===row.text && change.explanation)) {
        append(item,'p',change.explanation)
      }
    })
  }
  if (report.limits) append(panel,'p',report.limits).className='muted'
}

function remainingTopics(from=organism) {
  const ids=[...el('organism').options].map(option=>option.value)
  const index=ids.indexOf(from)
  return [...ids.slice(index+1),...ids.slice(0,index)].filter(id=>
    !drafts.get(id)?.finished && !learner.activities[id]?.finished)
}

function render() {
  el('measurement-card').hidden = ![1,2].includes(state.step) || Boolean(organisms[organism].youtubeId)
  el('angle-start').disabled = busy
  el('ruler-start').disabled = busy
  steps.forEach((button,i)=>{
    button.disabled = busy || i>state.unlocked
    if (i===state.step) button.setAttribute('aria-current','step')
    else button.removeAttribute('aria-current')
  })
  panels.forEach((panel,i)=>{panel.hidden=i!==state.step})
  el('lesson-step-summary').textContent=state.step===2
    ? observationTypes[state.type].label : steps[state.step].textContent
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
  const stageSummary=el('lesson-stage-summary')
  stageSummary.hidden=!state.id
  stageSummary.replaceChildren()
  if (state.id) {
    for (const id of practiceTypeIds) {
      const completed=state.practices[id]?.status==='met'
      const current=state.step===2 && id===state.type
      const label=observationTypes[id].label.replace(/,\s*/g,'·')
      const marker=append(stageSummary,'li',completed ? `✓ ${label}` : label)
      if (completed) {
        marker.dataset.completed='true'
        marker.setAttribute('aria-label',`${label} 완료`)
      }
      if (current) marker.setAttribute('aria-current','true')
    }
  }
  el('practice-progress').hidden=state.step!==2
  if (state.step===2) renderGoalProgress(turn)
  const notesLocked = busy || state.finished || !turn || turn.status==='met'
  lockEntries('notes',notesLocked)
  const embedded = Boolean(organisms[organism].youtubeId)
  const canAttach = state.media==='video' && !embedded
  el('first-scene-guide').hidden=!canAttach
  el('first-scene-guide').textContent=canAttach ? sceneAttachmentGuide : ''
  el('first-review').textContent=state.first
  el('activity-layout').classList.toggle('report-layout',state.step===3)
  el('activity-layout').classList.toggle('report-with-media',state.step===3)
  if (state.step===3) renderReport()
  const questionMode=Boolean(state.helpOpen || turn?.status==='met')
  el('practice-composer').hidden=state.finished || !turn || turn.nextGoal==='choice'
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
  el('report').hidden=state.finished
  const topicAvailable=state.finished && remainingTopics().length>0
  el('next-topic').hidden=!topicAvailable
  el('next-topic').disabled=busy
  el('topics-complete').hidden=!state.finished || topicAvailable
  el('download').hidden=!state.report
  el('back').hidden=state.step===0 || state.step===3
  const nextType = state.step===2 ? nextPracticeType() : null
  const mayDefer=state.step===2 && !state.finished && turn?.canContinue
  el('next').hidden=state.step===3 || (state.step===2 && !state.finished && turn?.status!=='met' && !mayDefer)
  el('back').disabled=el('next').disabled=busy
  el('next').textContent=mayDefer ? (nextType ? '목표 보류하고 다음 유형' : '목표 보류하고 보고서 보기')
    : nextType && !state.finished ? '다음 유형 · '+observationTypes[nextType].label
    : ['관찰 시작','첫 기록 제출','관찰 보고서'][state.step] || ''
  if (state.step===2) renderConversation()
  el('coach-pending').hidden=!state.coachPending
  el('coach-pending').textContent=state.coachPending ? '관찰 AI Agent가 응답을 준비하고 있어요…' : ''
  el('activity-status').textContent=state.status || ''

}
function changeStep(step) {
  if (state.step!==step) measurementTool.clear()
  state.step=step
  state.status=''
  render()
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

function showMaterial(id,entry) {
  measurementTool.clear()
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
  el('expand-photo').hidden = isVideo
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
      el('expand-photo').href = photo.src
    }
  }
  renderChapters(entry)
  updateActiveChapter()
  render()
}
async function perform(action) {
  if (busy) return
  busy=true
  state.status='처리 중이에요…'
  render()
  try {await action();state.status=''} catch (error) {state.status=error.message}
  finally {busy=false;render()}
}
async function selectOrganism(id) {
  if (id!==organism) {
    if (state) state.helpOpen=false
    el('help-question').value=''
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
      state.step=state.finished || Object.hasOwn(state.checks ?? {},'pattern') ? 3 : 2
      if (practiceTypeIds.includes(state.practiceType)) state.type=state.practiceType
      state.unlocked=state.step===3 || Object.values(state.practiceHistory).some(history=>history.some(turn=>turn.notes)) ? 3 : 2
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
el('back').onclick=()=>state.step===3 ? perform(()=>enterPractice(state.type)) : changeStep(state.step-1)
el('next').onclick=()=> {
  if (state.step===1 && !state.id) {
    const first=validatedRecords('first')
    if (!first) return
    return perform(async()=>{
      Object.assign(state,await api('/api/start',{first,organism,...observationSubmission('first'),sceneSecond:activeVideoSecond()}))
      learner.activities[organism]={id:state.id,finished:false}
      state.unlocked = 2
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
      measurementTool.clear()
      state.unlocked=Math.max(state.unlocked,3)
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
    el('help-question').value=''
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
el('practice-composer').onsubmit=event=>{
  event.preventDefault()
  if (el('coach').disabled) return
  if (el('question-fields').hidden) {
    const notes=validatedRecords('notes')
    if (!notes) return
    return perform(()=>requestPractice(notes,observationSubmission('notes')))
  }
  const field=el('help-question')
  const help=field.value.trim()
  if (!help) {
    field.focus()
    return
  }
  return perform(async()=>{
    await requestPractice('',undefined,help)
    field.value=''
  })
}
el('report').onclick=()=>perform(async()=>{
  const report=await api('/api/report',currentInput())
  state.report=report.report
  state.finished=true
  learner.activities[organism].finished=true
})
el('download').onclick=()=>{
  const content=el('report-body').cloneNode(true)
  for (const item of content.querySelectorAll('.report-submission, .report-submission details')) {
    item.hidden=false
    if (item.tagName==='DETAILS') item.open=true
  }
  const report=`<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>AI 관찰 보고서</title>
<style>body{font:16px/1.6 system-ui,sans-serif;margin:2rem}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:.5rem;text-align:left}thead{background:#edf4ee}</style>
<h1>AI 관찰 보고서</h1>${content.innerHTML}</html>`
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
      document.querySelector('.lesson-shell').scrollIntoView({block:'start'})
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
async function openLearning() {
  const saved=storage('getItem','selected-organism') || learner.recentOrganism
  const topic=[...el('organism').options].some(option=>option.value===saved) ? saved : defaultOrganism
  busy=true
  try {
    await selectOrganism(topic)
    el('student-access').hidden=true
    el('teacher-login-link').hidden=true
    el('student-profile').hidden=false
    el('lesson-title').hidden=false
    el('current-student').textContent=learner.login
    document.querySelector('.lesson-shell').hidden=false
  } finally {busy=false}
  render()
  await coachAvailability
  if (state.id && state.step===2 && !state.finished && !state.practices[state.type]) await perform(()=>enterPractice(state.type))
}
el('student-login').onsubmit=async event=>{
  event.preventDefault()
  const form=event.currentTarget
  const submitters=[...form.querySelectorAll('button')]
  const action=event.submitter?.id==='student-register' ? 'register' : 'login'
  submitters.forEach(button=>{button.disabled=true})
  el('student-access-status').textContent=''
  try {
    const result=await api('/api/learner',{action,login:el('student-id').value})
    learner=result.learner
    await openLearning()
    form.reset()
  } catch (error) {el('student-access-status').textContent=error.message}
  finally {submitters.forEach(button=>{button.disabled=false})}
}
el('student-logout').onclick=async ()=>{
  el('student-logout').disabled=true
  try {
    await api('/api/learner',{action:'logout'})
    location.reload()
  } catch (error) {
    el('student-session-status').textContent=error.message
    el('student-logout').disabled=false
  }
}
try {
  const result=await api('/api/learner')
  learner=result.learner
  if (learner) await openLearning()
} catch (error) {el('student-access-status').textContent=error.message}
