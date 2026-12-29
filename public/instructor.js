import { availableTypeSteps, goalLabels, observationTypes, typeStepLabel } from './observation-types.js?v=observation-pairs'
import { organisms } from './organisms.js'

const el = id => document.getElementById(id)
const lessonFields = ['detail','comparison','change','pattern','reflection']
const origin = {openai:'관찰 AI Agent',independent:'학생 기록',practice:'연습 모드',rag:'AnythingLLM · 검색 근거 있음','no-source':'AnythingLLM · 검색 근거 없음',error:'생성 실패'}

const logView=location.pathname==='/agent-logs'
if (logView) {
  el('pilot-export').hidden=false
  document.title='Agent 실행 로그 | 관찰 학습'
  el('teacher-title').textContent='Agent 실행 로그'
  el('teacher-intro').textContent='선생님 key로 최근 5,000건의 실행 단계, AI 입력 및 판정 근거를 조회합니다.'
  el('agent-log-link').textContent='선생님 로그인'
  el('agent-log-link').href='/instructor'
}

function append(parent,tag,text) {
  const node = document.createElement(tag)
  node.textContent = text
  parent.append(node)
  return node
}
const decisionLabels={pending:'판정 대기',deferred:'판정 보류',met:'이번에 달성',retained:'이전 달성 유지',unmet:'이번에는 미달성'}
const stageLabels={ready:'첫 발문',partial:'진행 중',met:'목표 달성',deferred:'판정 보류'}
const modeLabels={'revision-guidance':'수정 안내','revision-help':'수정 중 질문','revision-review':'객관도·수준 검토','revision-error':'검토 실패',guide:'유형별 첫 발문',coach:'재관찰',help:'질문·도움 요청',report:'보고서',initial:'첫 관찰',error:'처리 실패'}
const axisLabels={objectivity:'객관도',depth:'관찰 수준'}
const unrecorded='저장된 정보 없음'

function table(parent,label,columns,style) {
  const wrapper=append(parent,'div','')
  wrapper.className='teacher-table-scroll'
  wrapper.tabIndex=0
  wrapper.setAttribute('role','region')
  wrapper.setAttribute('aria-label',label)
  const grid=append(wrapper,'table','')
  grid.className=style
  grid.setAttribute('aria-label',label)
  const head=append(append(grid,'thead',''),'tr','')
  for (const column of columns) append(head,'th',column).scope='col'
  return append(grid,'tbody','')
}

function goalTable(parent,output,input) {
  const type=input.practiceType
  const goals=Object.entries(output.goals ?? {})
  const legacy=output.learningGoal
  if (!goals.length && !legacy) return
  append(parent,'h2','목표별 판정')
  const body=table(parent,'목표별 판정',['목표','이번 판정','채택한 문장','목표 달성 이유','목표 미달성·보류 이유'],'teacher-goals')
  if (output.typeProgress && observationTypes[type]) {
    const entry=organisms[input.organism]
    const available=availableTypeSteps(type,input.media ?? entry?.media,!entry?.youtubeId)
    for (const step of observationTypes[type].steps) {
      const tr=append(body,'tr','')
      const evidence=output.typeProgress[step]
      const decision=output.typeDecision?.step===step ? output.typeDecision : null
      append(tr,'th',typeStepLabel(step)).scope='row'
      append(tr,'td',decision ? decisionLabels[decision.status] : evidence ? '이전 완료'
        : available.includes(step) ? '—' : '자료 없음')
      append(tr,'td',decision?.evidence ?? evidence?.text ?? '—')
      append(tr,'td',decision?.status==='met' ? decision.reason : '—')
      append(tr,'td',decision && decision.status!=='met' ? decision.reason : '—')
    }
  } else if (Object.hasOwn(output,'typeAchievement')) {
    const tr=append(body,'tr','')
    const achieved=output.typeAchievement
    append(tr,'th','관찰 유형 시도').scope='row'
    append(tr,'td',achieved ? '유형 확인' : '유형 시도 대기')
    append(tr,'td',achieved?.text ?? '—')
    append(tr,'td',achieved ? achieved.summary || '학생 기록에서 해당 관찰 유형이 확인됐습니다.' : '—')
    append(tr,'td',achieved ? '—' : output.assessment?.type?.detail || '학생의 관찰을 기다립니다.')
  }
  if (!goals.length) {
    const tr=append(body,'tr','')
    append(tr,'th',[goalLabels[legacy.dimension],legacy.title,legacy.criterion].filter(Boolean).join('\n')).scope='row'
    append(tr,'td',[stageLabels[output.status],output.goalScore!=null ? `${output.goalScore}단계` : ''].filter(Boolean).join(' · ') || unrecorded)
    append(tr,'td',output.status==='met' && output.evidence ? output.evidence : unrecorded)
    append(tr,'td',output.status==='met' ? unrecorded : '—')
    append(tr,'td',output.status==='met' ? '—' : unrecorded)
    return
  }
  for (const [axis,progress] of goals) {
    const tr=append(body,'tr','')
    const {baseline,target,current,decision,achieved,detail}=progress
    if (!decision || decision.status==='pending' && decision.reason?.includes('앞 목표')) {
      append(tr,'th',axisLabels[axis] ?? axis).scope='row'
      append(tr,'td',achieved ? '이전 완료' : '—')
      append(tr,'td',achieved?.text ?? '—')
      append(tr,'td','—')
      append(tr,'td','—')
      continue
    }
    const targetText=baseline
      ? `${baseline.score} → ${target}단계${baseline.score===target ? ' 유지' : ''}\n기준 기록 · “${baseline.text}”`
      : '출발 단계 확인 대기'
    append(tr,'th',`${axisLabels[axis] ?? axis}\n${targetText}`).scope='row'
    const outcome=decisionLabels[decision?.status] ?? (current!=null ? '진단 기록' : unrecorded)
    append(tr,'td',[outcome,current!=null ? `이번 ${current}단계` : ''].filter(Boolean).join(' · '))
    const adopted=decision?.evidence ?? (!decision && achieved?.text)
    const prior=decision?.status==='retained' || (!decision && achieved)
    append(tr,'td',adopted ? `${prior ? '이전 달성 근거\n' : ''}“${adopted}”` : decision ? '이번에 채택한 문장 없음' : unrecorded)
    const passed=decision?.status==='met' || decision?.status==='retained'
    const reason=decision ? [decision.reason,decision.status!=='retained' ? detail : ''].filter(Boolean).join('\n') : unrecorded
    append(tr,'td',decision?.status==='met' ? reason : achieved ? achieved.reason ?? unrecorded : '—')
    append(tr,'td',passed || (!decision && achieved) ? '—' : reason)
  }
}

function detailTable(parent,title,columns,entries,style='teacher-detail-table') {
  if (!entries.length) return
  append(parent,'h2',title)
  const body=table(parent,title,columns,style)
  for (const [label,...values] of entries) {
    const tr=append(body,'tr','')
    append(tr,'th',label).scope='row'
    for (const value of values) append(tr,'td',value ?? '—')
  }
}

function submittedObservation(input) {
  return input.notes?.trim() || input.records?.map(row=>row.text).filter(Boolean).join('\n') || input.response || ''
}

function renderDetails(card,{input,output,mode}) {
  goalTable(card,output,input)
  const observationRows=[
    ['첫 관찰 기록',input.first],
    ['학생 관찰 제출',['coach','error'].includes(mode) ? submittedObservation(input) : null],
    ['학생 질문',input.help],
    ['도움이 필요한 점',output.difficulty],
    ['앞 발문',input.previous?.question],
    ['Agent 답변',output.studentText ?? output.text],
    ['근거 확인',input.checks?.evidence],
    ['공통점과 변화',input.checks?.pattern]
  ]
  if (input.lesson) {
    const labels=['전체와 부분','비교와 수량','시간에 따른 변화','규칙성','다음 관찰 목표']
    lessonFields.forEach((field,index)=>observationRows.push([labels[index],input.lesson[field]]))
  }
  detailTable(card,'관찰 기록과 답변',['항목','내용'],observationRows.filter(([,value])=>value))

  const legacy=mode==='coach' && output.goal ? output : null
  if (legacy) {
    const statuses={started:'목표 시작',met:'앞 목표 달성',partial:'앞 목표 일부 충족',unmet:'앞 목표 보완 필요',deferred:'앞 목표 판단 보류'}
    detailTable(card,'이전 지도 목표',['항목','내용'],[
      ['지도 목표',[legacy.goal,legacy.goalTitle].filter(Boolean).join(' · ')],
      ['진행 상태',statuses[legacy.progress]],['지원 강도',legacy.strength],
      ['도달 조건',legacy.goalCondition],['판정 근거',legacy.evidence]
    ].filter(([,value])=>value!=null && value!==''))
  }
  const diagnosis=output.ratings ?? legacy?.diagnosis ?? []
  const axes=['sense','manipulation','measurement','space','quantity','time','comparison']
  detailTable(card,'문장별 진단',['관찰 문장','객관도','관찰 수준','관찰 유형','진단 근거'],diagnosis.map(item=>[
    item.text ?? item.evidence ?? unrecorded,
    item.objectivity ?? '보류',
    item.depth ?? '보류',
    (item.types ?? axes.map(axis=>item[axis]).filter(Boolean)).join(' / ') || '보류',
    item.reason ?? '—'
  ]),'teacher-diagnosis-table')

  const sceneLabels={supported:'장면에서 확인됨',unclear:'확인하기 어려움','needs-scenes':'추가 장면 필요',
    unavailable:'AI 확인 결과 없음',unattached:'첨부한 장면 없음'}
  detailTable(card,'문장별 장면 확인',['관찰 문장','영상 시점','판정','확인 내용'],(output.sceneChecks ?? []).map(check=>[
    check.text,check.seconds?.length ? (check.automaticScene ? '자동 첨부 · ' : '')+check.seconds.map(second=>second+'초').join(', ') : '미표시',sceneLabels[check.status] ?? '—',check.detail || '—'
  ]))

  detailTable(card,'참고 자료와 발문 근거',['항목','내용'],[
    ['응답 방식',origin[output.origin] ?? output.origin],
    ['모델',output.model],
    ['발문 기준',output.questionRule && `OBS-02.${output.questionRule}`],
    ['발문에 활용한 학생 기록',output.questionEvidence],
    ['판정 근거',!legacy && output.evidence],
    ['관찰 유형 진단 근거',output.assessment?.type?.detail],
    ['AI가 설명한 적용 이유',output.guidanceBasis],
    ['AI가 참고한 자료',output.visualEvidence?.join(' / ') || input.visualEvidence?.join(' / ')],
    ['영상 시점',input.marks && `${input.marks.a ?? '미표시'} / ${input.marks.b ?? '미표시'} (초)`],
    ['MCP 학생 이력 조회',typeof output.historyUsed==='boolean' ? (output.historyUsed ? '조회함' : '조회하지 않음') : null]
  ].filter(([,value])=>value!=null && value!==false && value!==''))

  const trace=output.debugTrace
  if (logView && trace?.steps?.length) {
    detailTable(card,'실행 기록 정보',['항목','내용'],[
      ['요청 종류',modeLabels[trace.requestType] ?? trace.requestType],
      ['직전 응답 ID',trace.previousId],['배포 커밋',trace.build]
    ])
    const stepLabels={goal_selection:'목표 선택',scene_check:'장면 검토',media:'자료 준비',baseline:'출발 기록',
      document_selection:'문서 선택',evaluation:'관찰 진단',goal_decision:'목표 판정',coaching:'후속 발문 생성',
      help_response:'도움 답변 생성',response_selection:'최종 응답 선택',setup:'Agent 준비',request:'요청 처리'}
    const stepStatuses={started:'시작',completed:'완료',failed:'실패'}
    detailTable(card,'Agent 실행 순서',['단계','코드 경로','상태','시간(ms)','분기와 근거'],
      trace.steps.map(({stage,operation,status,durationMs,...details},index)=>[
        `${index+1}. ${stepLabels[stage] ?? stage}`,operation,stepStatuses[status] ?? status,
        durationMs,JSON.stringify(details,null,2)
      ]))
  }

  const documents=(output.documentReferences ?? []).map(({id,title,version})=>[id,title,version])
  if (legacy?.versions && !documents.length) {
    documents.push(...Object.entries(legacy.versions).map(([id,version])=>[id,null,version]))
  }
  detailTable(card,'AI가 조회한 교육 문서',['문서 ID','제목','버전'],documents)
  detailTable(card,'검색 근거',['출처','인용 내용'],(output.sources ?? []).map(item=>[item.title,item.excerpt]))
}

function callDetails(card,id,authorization) {
  const details=append(card,'details','')
  append(details,'summary','AI 호출별 입력과 결과')
  const body=append(details,'div','')
  let loaded=false
  details.ontoggle=async()=>{
    if (!details.open || loaded) return
    loaded=true
    body.textContent='호출 기록 조회 중…'
    try {
      const response=await fetch('/api/agent-logs?id='+encodeURIComponent(id),{headers:{Authorization:authorization}})
      if (!response.ok) throw new Error('호출 기록을 불러오지 못했습니다.')
      const calls=await response.json()
      body.replaceChildren()
      if (!calls.length) body.textContent='저장된 호출 기록이 없습니다.'
      for (const {call,stage,input,output,toolResults,...metadata} of calls) {
        const item=append(body,'details','')
        append(item,'summary',`${call}. ${stage}`)
        let data=input
        if (input) {
          try {data=JSON.parse(input)} catch {}
        }
        append(item,'pre',JSON.stringify({정보:metadata,입력:data,도구로_조회한_문서:toolResults,결과:output},null,2))
      }
    } catch (error) {
      body.textContent=error.message
      loaded=false
    }
  }
}

function replyImageDetails(card,row,authorization) {
  const revisionImages=(row.mode==='revision-review' ? row.output.images ?? [] : [])
    .filter(image=>!image.label.startsWith('2×2 필름스트립'))
  const marked=revisionImages.filter(image=>image.regions?.length)
  const measured=revisionImages.some(image=>image.label.startsWith('학생이 표시한 측정'))
  const displayed=marked.length ? marked : revisionImages.filter(image=>!measured || image.label!=='관찰 사진 한 장')
  const regions=row.input.notes && row.mode==='coach'
    ? (row.output.sceneChecks ?? []).flatMap(check=>check.regions ?? []) : []
  if (!displayed.length && !regions.length) return
  const section=append(card,'section','')
  append(section,'h3','AI 답변에 표시된 관찰 위치 이미지')
  function figureFor(boxes,caption) {
    const figure=append(section,'figure','')
    figure.className='scene-grounding'
    const frame=append(figure,'div','')
    frame.className='scene-grounding-frame'
    const image=append(frame,'img','')
    image.alt=caption
    const ns='http://www.w3.org/2000/svg'
    const overlay=document.createElementNS(ns,'svg')
    overlay.setAttribute('viewBox','0 0 100 100')
    overlay.setAttribute('preserveAspectRatio','none')
    overlay.setAttribute('aria-hidden','true')
    for (const box of boxes) {
      const rect=document.createElementNS(ns,'rect')
      for (const key of ['x','y','width','height']) rect.setAttribute(key,box[key])
      overlay.append(rect)
    }
    frame.append(overlay)
    append(figure,'figcaption',caption)
    return image
  }
  for (const [second,boxes] of Map.groupBy(regions,box=>box.second)) {
    const organism=row.input.organism
    const caption=second===null ? '관찰 위치 확인' : `관찰 위치 확인 · 영상 ${second}초`
    figureFor(boxes,caption).src=second===null ? `/${organism}.jpg`
      : '/api/scene-frame?'+new URLSearchParams({organism,second})
  }
  for (const {digest,regions:boxes=[]} of displayed) {
    const image=figureFor(boxes,'관찰 위치 확인')
    const endpoint='/api/teacher/images?'+new URLSearchParams({id:row.id,image:digest})
    fetch(endpoint,{headers:{Authorization:authorization}}).then(response=>{
      if (!response.ok) throw new Error('관찰 위치 이미지를 불러오지 못했습니다.')
      return response.blob()
    }).then(blob=>{
      const url=URL.createObjectURL(blob)
      image.onload=image.onerror=()=>URL.revokeObjectURL(url)
      image.src=url
    }).catch(error=>append(image.closest('figure'),'p',error.message))
  }
}

function imageDetails(card,id,authorization) {
  const details=append(card,'details','')
  append(details,'summary','학생 첨부 및 AI 입력 이미지')
  const body=append(details,'div','')
  const stages={student:'학생이 첨부한 측정 이미지',observation_scene_review:'문장별 장면 확인',
    observation_evaluation:'관찰 진단',observation_coaching:'후속 발문',document_selection:'문서 선택',
    observation_student_help:'도움 답변',observation_record_diagnosis:'문장 진단'}
  let loading=false
  details.ontoggle=async()=>{
    if (!details.open || loading) return
    loading=true
    body.textContent='이미지 기록 조회 중…'
    try {
      const endpoint='/api/teacher/images?id='+encodeURIComponent(id)
      const options={headers:{Authorization:authorization}}
      const response=await fetch(endpoint,options)
      if (!response.ok) throw new Error('이미지 기록을 불러오지 못했습니다.')
      const entries=await response.json()
      body.replaceChildren()
      if (!entries.length) {
        body.textContent='저장된 이미지 기록이 없습니다.'
      }
      let call
      let group
      const images=new Map()
      for (const entry of entries) {
        if (entry.call!==call) {
          call=entry.call
          group=append(body,'section','')
          append(group,'h4',stages[entry.stage] ?? entry.stage)
        }
        const figure=append(group,'figure','')
        figure.className='measurement-attachment'
        const image=append(figure,'img','')
        image.alt=entry.label || '관찰 이미지'
        append(figure,'figcaption',image.alt)
        if (!images.has(entry.digest)) {
          images.set(entry.digest,fetch(endpoint+'&image='+encodeURIComponent(entry.digest),options).then(async result=>{
            if (!result.ok) throw new Error('이미지를 불러오지 못했습니다.')
            return result.blob()
          }))
        }
        images.get(entry.digest).then(blob=>{
          const url=URL.createObjectURL(blob)
          const release=()=>URL.revokeObjectURL(url)
          image.onload=image.onerror=release
          image.src=url
        }).catch(error=>append(figure,'p',error.message))
      }
    } catch (error) {
      body.textContent=error.message
      loading=false
    }
  }
}

async function teacherRequest(authorization,page=1,q='') {
  const path=logView ? '/api/agent-logs?'+new URLSearchParams({page,q}) : '/api/teacher'
  const response = await fetch(path,{headers:{Authorization:authorization}})
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function renderRows(records,rows,authorization) {
  if (!rows.length) return
  const columns=['상세','일시',logView ? '학생 ID' : '학생','관찰 대상·활동','학생 입력','진행 상태']
  const list=table(records,'관찰 기록 목록',columns,'teacher-records')
  for (const row of rows) {
    const type=observationTypes[row.input.practiceType]?.label
    const tr=append(list,'tr','')
    const toggle=append(append(tr,'td',''),'button','상세 보기')
    toggle.type='button'
    toggle.className='teacher-detail-button'
    toggle.setAttribute('aria-expanded','false')
    toggle.setAttribute('aria-controls',`record-${row.id}`)
    append(tr,'td',new Date(row.date).toLocaleString('ko-KR'))
    append(tr,'td',(logView && row.studentLogin) || row.student.slice(0,8))
    append(tr,'th',[organisms[row.input.organism ?? 'snail']?.name ?? '이전 관찰 자료',type ?? modeLabels[row.mode] ?? '피드백'].join('\n')).scope='row'
    if (logView && row.turn) append(tr.lastElementChild,'small',` · ${row.turn}번째 제출`)
    const studentInput=row.mode==='initial' ? row.input.first
      : ['help','error','revision-help','revision-error'].includes(row.mode) && row.input.help ? row.input.help
        : ['coach','error','revision-review','revision-guidance','revision-error'].includes(row.mode) ? submittedObservation(row.input) : ''
    append(tr,'td',studentInput || '—')
    append(tr,'td',stageLabels[row.output.status] ?? modeLabels[row.mode] ?? '—')
    const detailRow=append(list,'tr','')
    detailRow.className='teacher-record-detail'
    detailRow.hidden=true
    const cell=append(detailRow,'td','')
    cell.colSpan=columns.length
    const card=append(cell,'section','')
    card.id=`record-${row.id}`
    toggle.onclick=()=>{
      if (!card.childElementCount) {
        renderDetails(card,row)
        if (logView) {
          replyImageDetails(card,row,authorization)
          callDetails(card,row.id,authorization)
          imageDetails(card,row.id,authorization)
        }
      }
      detailRow.hidden=!detailRow.hidden
      toggle.textContent=detailRow.hidden ? '상세 보기' : '상세 닫기'
      toggle.setAttribute('aria-expanded',String(!detailRow.hidden))
    }
  }
}

let requestVersion=0
let searchTimer
const status=el('teacher-status')
const records=el('records')
const search=el('agent-log-search')
const pagination=el('agent-log-pagination')
const previousPage=el('agent-log-previous')
const nextPage=el('agent-log-next')

async function loadRecords(authorization,page=1) {
  const version=++requestVersion
  status.textContent='기록 조회 중…'
  pagination.hidden=true
  try {
    const result=await teacherRequest(authorization,page,logView ? search.value : '')
    if (version!==requestVersion) return
    records.replaceChildren()
    if (!logView) {
      status.textContent=`${result.length}건`
      renderRows(records,result,authorization)
      return
    }
    const pages=Math.max(1,Math.ceil(result.total/result.pageSize))
    status.textContent=`${result.total.toLocaleString('ko-KR')}건 · ${result.page} / ${pages}쪽`
    el('agent-log-filter').hidden=false
    renderRows(records,result.rows,authorization)
    pagination.hidden=pages<=1
    previousPage.disabled=result.page<=1
    nextPage.disabled=result.page>=pages
    previousPage.onclick=()=>loadRecords(authorization,result.page-1)
    nextPage.onclick=()=>loadRecords(authorization,result.page+1)
    search.oninput=()=>{
      clearTimeout(searchTimer)
      ++requestVersion
      pagination.hidden=true
      searchTimer=setTimeout(()=>loadRecords(authorization),250)
    }
  } catch (error) {
    if (version===requestVersion) status.textContent=error.message
  }
}

el('teacher-form').onsubmit=async event=>{
  event.preventDefault()
  const submit=event.currentTarget.querySelector('button')
  submit.disabled=true
  clearTimeout(searchTimer)
  el('agent-log-filter').hidden=true
  search.value=''
  records.replaceChildren()
  try {
    await loadRecords('Bearer '+el('teacher-key').value)
  } finally {
    submit.disabled=false
  }
}


el('pilot-export-form').onsubmit=async event=>{
  event.preventDefault()
  const button=event.currentTarget.querySelector('button')
  const status=el('pilot-export-status')
  const from=el('pilot-from').value, to=el('pilot-to').value
  button.disabled=true
  status.textContent=''
  try {
    const params=new URLSearchParams({from,to,students:el('pilot-students').value})
    const response=await fetch('/api/pilot-export?'+params,{headers:{Authorization:'Bearer '+el('teacher-key').value}})
    const data=await response.json()
    if (!response.ok) throw new Error(data.error)
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
    const link=append(document.body,'a','')
    link.href=url
    link.download=`관찰-파일럿-${from}-${to}.json`
    link.click()
    link.remove()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
    status.textContent=`실행 기록 ${data.records.length}건과 시간 기록 ${data.timing.length}건을 저장했어요.`
  } catch (error) {status.textContent=error.message}
  finally {button.disabled=false}
}
