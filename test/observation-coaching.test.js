import assert from 'node:assert/strict'
import test from 'node:test'
import { choosePracticeGoal, createAgent, isRephraseRequest, practiceProgressReply, rephraseObservation, restoreObjectiveBaseline, studentVideoText } from '../observation-agent.js'

test('separates video count classification, verification and the next coaching goal', async () => {
  const requests = []
  const imageLog=[]
  const text = '떡잎 사이에 새잎이 두 장 보인다.'
  const wingNote='날개 안쪽에 주황색 무늬가 있다.'
  const monarchDepth='검은 색은 성체의 몸에, 주황색은 성체의 날개에 보인다.'
  const question = '떡잎에서 보이는 모습을 숫자 없이 설명해 한 문장으로 남겨 볼까요?'
  const agent = createAgent({key:'test',onCall:({stage},images)=>{if (images.length) imageLog.push({stage,images})},fetcher:async (_url, options)=>{
    const request = JSON.parse(options.body)
    const name = request.text.format.name
    const input = JSON.parse(request.input[0].content[0].text)
    requests.push({name,input,instructions:request.instructions})
    let result
    if (name==='observation_evaluation') {
      const verifiedDepth=input.activeGoal==='depth' && (input.sceneEvidence?.[0]?.measurementStatus==='supported' || input.notes===monarchDepth)
      const types=input.activeType==='시간의존적' ? ['시간의존적'] : input.notes.startsWith('떡잎은') ? ['정성'] : ['정량']
      result = {
        anchor:input.notes ? null : 0,observationFocus:'떡잎',specificGap:null,quantificationBlocked:false,
        typeEvidence:input.notes && input.notes!==monarchDepth && !input.notes.includes('180px') && !input.notes.startsWith('번데기') ? [0] : [],typeDetail:'',
        ratings:input.notes ? [{index:0,types,objectivity:input.activeGoal==='objectivity' ? (input.notes.startsWith('떡잎은') ? 2 : 3) : null,depth:verifiedDepth ? 2 : null}] : [],
        highlights:input.notes===wingNote ? [
          {index:0,quote:'주황색 무늬',kind:'observed',explanation:'날개에서 주황색 무늬가 보여요.'},
          {index:0,quote:'날개 안쪽',kind:'unverified',explanation:'날개가 접혀 있어 안쪽 면인지 확인하기 어려워요.'}
        ] : input.notes===text ? [
          {index:0,quote:'두 장',kind:'observed',explanation:'화면에서 잎의 수를 확인할 수 있어요.'},
          {index:0,quote:'새잎이 두 장',kind:'vague',explanation:'겹치는 구절'},
          {index:0,quote:'세 장',kind:'observed',explanation:'원문에 없는 구절'}
        ] : [],
        objectivity:{index:input.notes && !input.notes.startsWith('번데기') ? 0 : null,detail:'',achievementSummary:''},
        depth:{index:verifiedDepth ? 0 : null,detail:'',achievementSummary:'',
          ...(input.notes===monarchDepth ? {
            baseFeature:'성충의 두 색',additionalInformation:'몸과 날개의 색 차이',
            connection:'부위별 색 차이',verifiedScope:'몸과 접힌 날개에서 확인'
          } : verifiedDepth ? {baseFeature:'흰색',additionalInformation:'약 17 px',connection:'흰 구간의 범위',
            verifiedScope:'측정 표시에서 확인됨'} : {})}
      }
    } else {
      assert.equal(name,'observation_coaching')
      result = {feedback:'떡잎을 다른 부분과 구분해 관찰했어요.',nextGoalSupport:'기록에 보이는 점을 구체적으로 밝혀 주세요.',question}
    }
    return {ok:true,json:async()=>({status:'completed',output:[
      {content:[{type:'output_text',text:JSON.stringify(result)}]}
    ]})}
  }})
  const base = {subject:'리마콩',type:'measurement',media:'video',visuals:[],
    first:text,initialRatings:[{text}],learning:{recent:[]}}
  const submit = (notes,previous,status,trace=[]) => agent.practice({...base,notes,previous,trace,
    rows:notes ? [{text:notes,seconds:status==='supported' ? [75] : []}] : [],
    sceneEvidence:notes ? [{index:0,text:notes,status}] : []})

  const bytes=Buffer.from([255,216,255,217])
  const guide=await agent.practice({...base,notes:'',previous:null,rows:[],
    visuals:[{label:'측정 장면',bytes}]})
  assert.deepEqual(imageLog,[
    {stage:'observation_evaluation',images:[{label:'측정 장면',jpeg:bytes.toString('base64'),detail:'auto'}]}
  ])
  assert.match(guide.question,/영상에서 잘 보이는 장면 하나를 골라.*숫자 없이/)
  assert.ok(guide.text.startsWith(`자유 관찰에서 “${text}”라고 기록하셨어요.\n\n이번 관찰에서는 정성 관찰을 해 볼 거예요.`))
  for (const [type,step] of [['measurement','정성'],['manipulation','단순'],['part','전체'],
    ['quantity','단일'],['temporal','시간독립적']]) {
    const firstGuide=await agent.practice({...base,type,notes:'',previous:null,rows:[],
      initialRatings:[{text,types:step==='단순' ? [step,'정량'] : [step]}]})
    assert.match(firstGuide.question,/^이번에도/)
    assert.match(firstGuide.text,new RegExp(`이번 관찰에서는 ${step==='시간독립적' ? '시간 독립' : step} 관찰`))
    assert.equal(requests.at(-1).name,'observation_evaluation')
    if (step==='단일') assert.match(firstGuide.text,/개체가 하나만 보이면 그 개체를 그대로/)
    if (step==='전체') assert.match(firstGuide.question,/대상 전체가 잘 보이는 장면/)
    if (step==='단순') {
      assert.match(firstGuide.text,/대상을 조작하여서 변형하거나 상태를 바꾸지 않고/)
      assert.doesNotMatch(firstGuide.text,/개수를 세어 기록/)
    }
  }
  const wingCount='날개가 두쌍 있다.'
  const wholeGuide=await agent.practice({...base,type:'part',media:'photo',notes:'',previous:null,rows:[],
    initialRatings:[{text:wingCount,types:['정량']}]})
  assert.ok(wholeGuide.text.includes(wingCount))
  assert.equal(wholeGuide.feedback,'개수를 세어 기록하셨네요.')
  assert.match(wholeGuide.question,/전체 모습/)
  assert.match(guide.question,/^이번에는/)
  const qualitative = await submit('떡잎은 연한 초록색이다.',guide,'supported')
  assert.equal(qualitative.typeDecision.status,'met')
  assert.equal(requests.at(-1).input.nextType,'정량')
  assert.match(qualitative.transition,/이번 관찰에서는 정량 관찰.*숫자와 단위/)
  assert.ok(qualitative.text.indexOf(qualitative.transition)<qualitative.text.indexOf(qualitative.nextGoalSupport))
  assert.ok(qualitative.text.indexOf(qualitative.nextGoalSupport)<qualitative.text.indexOf(qualitative.question))
  assert.match(qualitative.question,/영상에서 잘 보이는 장면 하나를 골라.*직접 세거나 잴/)
  assert.doesNotMatch(qualitative.text,/관찰의 객관도를 높여/)

  const trace=[]
  const unverified = await submit(text,qualitative,'unattached',trace)
  assert.deepEqual(trace.map(step=>step.stage),['goal_selection','evaluation','goal_decision','response_selection'])
  assert.equal(trace.at(-1).source,'server_fallback')
  assert.equal(trace.at(-1).reason,'quantity_not_verified')
  assert.ok(unverified.ratings[0].types.includes('정량'))
  assert.equal(unverified.typeDecision.status,'deferred')
  assert.match(unverified.question,/장면.*첨부/)

  const typeOnly=await agent.practice({...base,typeOnly:true,notes:text,previous:unverified,
    rows:[{text,seconds:[75]}],sceneEvidence:[{index:0,text,status:'supported'}]})
  assert.equal(typeOnly.status,'met')
  assert.equal(typeOnly.nextGoal,null)
  assert.equal(typeOnly.question,null)

  const quantitative = await submit(text,unverified,'supported')
  assert.ok(unverified.highlights.flat().every(span=>span.kind!=='observed'))
  assert.deepEqual(quantitative.highlights[0].map(({quote,kind})=>({quote,kind})),[{quote:'두 장',kind:'observed'}])
  assert.equal(quantitative.typeDecision.status,'met')
  assert.equal(quantitative.nextGoal,'objectivity')
  assert.equal(quantitative.questionRule,null)
  assert.match(quantitative.transition,/관찰의 객관도를 높여/)
  assert.ok(quantitative.text.indexOf(quantitative.transition)<quantitative.text.indexOf(quantitative.question))
  assert.doesNotMatch(requests.at(-1).instructions,/그렇게 느끼거나 생각하게 한 모습/)
  const monarchNotes='번데기 2개가 있고, 왼쪽 번데기는 초록색이다.'
  const monarchRow={text:monarchNotes,seconds:[82]}
  const monarchCheck={...monarchRow,index:0,status:'supported',
    countClaims:[{text:'번데기 2개',status:'supported'}]}
  const monarchTurn=(check,priorPracticeRatings=[])=>agent.practice({...base,
    subject:'제왕나비',notes:monarchNotes,previous:quantitative,priorPracticeRatings,
    rows:[monarchRow],sceneEvidence:[check]})
  const confirmed=await monarchTurn(monarchCheck)
  assert.equal(confirmed.goals.objectivity.baseline,null)
  assert.equal(confirmed.goals.objectivity.decision.status,'met')
  assert.match(confirmed.transition,/객관도 목표를 달성했어요.*관찰 수준/)
  assert.match(confirmed.feedback,/번데기 2개.*다른 사람도 같은 장면에서 확인/)
  assert.doesNotMatch(confirmed.text,/관찰 근거로 인정|가장 높은 단계/)
  assert.equal(confirmed.nextGoal,'depth')

  const restored=await monarchTurn(monarchCheck,[{text,objectivity:2}])
  assert.deepEqual(restored.goals.objectivity.baseline,{text,score:2})
  assert.equal(restored.goals.objectivity.decision.status,'met')
  const unconfirmed=await monarchTurn({...monarchCheck,status:'unclear',
    countClaims:[{text:'번데기 2개',status:'unclear'}]})
  assert.equal(unconfirmed.goals.objectivity.decision.status,'deferred')
  assert.equal(unconfirmed.nextGoal,'objectivity')
  const objectiveOne={...quantitative,goals:{...quantitative.goals,objectivity:{
    baseline:{score:1,text:'떡잎이 알록달록하다.'}
  }}}
  const offered=await submit('떡잎은 연한 초록색이다.',objectiveOne,'supported')
  assert.equal(offered.nextGoal,'choice')
  assert.equal(offered.goals.objectivity.achieved.score,2)
  assert.equal(offered.question,'')
  const additional=choosePracticeGoal(offered,'objectivity')
  assert.equal(additional.goals.objectivity.baseline.score,2)
  assert.equal(additional.goals.objectivity.target,3)
  const retry=await submit('떡잎은 짙은 초록색이다.',additional,'supported')
  assert.equal(retry.nextGoal,'objectivity')
  assert.equal(retry.goals.objectivity.achieved.score,2)
  assert.equal(choosePracticeGoal(retry,'depth').nextGoal,'depth')
  const completed=await submit(text,retry,'supported')
  assert.equal(completed.nextGoal,'depth')
  assert.equal(completed.goals.objectivity.achieved.score,3)
  assert.equal(choosePracticeGoal(completed,'objectivity'),null)
  const measuredTrace=[]
  const measuredNotes='같은 잔뿌리가 77px에서 97px로 길어졌다.'
  const measured=await agent.practice({...base,notes:measuredNotes,previous:quantitative,trace:measuredTrace,
    rows:[{text:measuredNotes,seconds:[36,42]}],
    sceneEvidence:[{index:0,text:measuredNotes,seconds:[36,42],status:'unclear',
      measurementStatus:'supported',changeStatus:'unclear'}]})
  assert.match(measured.text,/표시한 측정값은 확인했어요/)
  assert.equal(measured.goals.objectivity.baseline.score,3)
  const withBaseline={...quantitative,goals:{...quantitative.goals,objectivity:{
    ...quantitative.goals.objectivity,baseline:{score:2,text:'잔뿌리가 보인다.'}
  }}}
  for (const changeStatus of ['unclear','supported']) {
    const comparison=await agent.practice({...base,notes:measuredNotes,previous:withBaseline,
      rows:[{text:measuredNotes,seconds:[36,42]}],
      sceneEvidence:[{index:0,text:measuredNotes,seconds:[36,42],
        status:changeStatus,measurementStatus:'supported',changeStatus}]})
    assert.equal(comparison.goals.objectivity.decision.status,'met')
    assert.equal(comparison.nextGoal,'depth')
    assert.match(comparison.text,changeStatus==='supported' ? /같은 부분에서 나타난 변화를 확인/ : /변했는지는.*확인하기 어려워요/)
  }
  assert.equal(measured.nextGoal,'objectivity')
  const clarification='같은 부분을 표시했고, 같은 위치임을 확인했습니다.'
  const linkedNotes=`${measuredNotes} ${clarification}`
  const followupWithOldEvidence=await agent.practice({...base,notes:linkedNotes,previous:measured,
    measurementFollowup:clarification,rows:[{text:linkedNotes,seconds:[36,42]}],
    sceneEvidence:[{index:0,text:linkedNotes,seconds:[36,42],status:'unclear'}]})
  assert.match(followupWithOldEvidence.text,/앞서 측정한 두 장면을 이어서/)
  assert.doesNotMatch(followupWithOldEvidence.text,/측정값은 확인했어요/)
  assert.match(followupWithOldEvidence.question,/직접 잰 값을 새 관찰 문장/)
  const mixedCount='굵은 뿌리가 하나 있고, 잔뿌리가 7개 이상 있다.'
  const partialCount=await agent.practice({...base,notes:mixedCount,previous:withBaseline,
    rows:[{text:mixedCount,seconds:[34]}],sceneEvidence:[{index:0,text:mixedCount,seconds:[34],status:'unclear',
      countClaims:[{text:'굵은 뿌리가 하나',status:'supported'},{text:'잔뿌리가 7개 이상',status:'unclear'}]}]})
  assert.equal(partialCount.goals.objectivity.decision.status,'met')
  assert.match(partialCount.feedback,/굵은 뿌리가 하나/)
  assert.match(partialCount.nextGoalSupport,/잔뿌리가 7개 이상.*확인하기 어려워요/)
  const singleFrame='번데기 껍질은 180px, 성충의 더듬이는 92 px이다.'
  const temporalPrevious={...withBaseline,typeProgress:{시간독립적:{text:'껍질이 보인다.'},시간의존적:{text:'성충이 껍질 밖으로 나왔다.'}}}
  const oneFrame=(measurementStatus,status)=>agent.practice({...base,type:'temporal',
    notes:singleFrame,previous:temporalPrevious,rows:[{text:singleFrame,seconds:[120]}],
    sceneEvidence:[{index:0,text:singleFrame,seconds:[120],status,measurementStatus}]})
  const singleFrameAchieved=await oneFrame('supported','supported')
  assert.equal(singleFrameAchieved.goals.objectivity.decision.status,'met')
  assert.equal(singleFrameAchieved.nextGoal,'depth')
  assert.match(singleFrameAchieved.feedback,/측정값을 기록해/)
  assert.equal((await oneFrame('unclear','unclear')).goals.objectivity.decision.status,'deferred')
  const countingHelp=await agent.help({help:'성충에서 세기 어려운 것 같아요',latestAttempt:{nextGoal:'objectivity'}})
  assert.match(countingHelp.text,/자로 잴 수 있는 부분을 직접 골라/)
  assert.doesNotMatch(countingHelp.text,/번데기|몇 배|2분/)
  const approximate = await submit('잎의 노란 부분은 대략 삼분의 이 정도다.',quantitative,'unclear')
  assert.match(approximate.question,/전체에서 어느 정도를 차지하는지 한 문장으로/)
  assert.doesNotMatch(approximate.text,/확인하기 어려운 이유를.*적어/)
  assert.equal(approximate.goals.objectivity.achieved,null)
  const baseline = await submit(text,quantitative,'supported')
  assert.equal(baseline.transition,'')
  assert.equal(baseline.goals.objectivity.baseline.score,3)
  assert.equal(baseline.goals.objectivity.decision.status,'pending')
  assert.equal(baseline.goals.objectivity.achieved,null)
  const achieved = await submit(text,baseline,'supported')
  assert.equal(achieved.nextGoal,'depth')
  assert.match(achieved.transition,/객관도 목표를 달성했어요.*관찰 수준을 높여/)
  const followUp = await submit(text,achieved,'supported')
  assert.equal(followUp.transition,'')
  const depthTrace=[]
  const depthNotes='줄기 아래쪽은 희고 흰 구간의 길이는 약 17 px이다.'
  const depth=await agent.practice({...base,notes:depthNotes,
    previous:{...achieved,goals:{...achieved.goals,depth:{baseline:{score:1,text:'줄기 아래쪽은 희다.'}}}},
    rows:[{text:depthNotes,seconds:[36]}],trace:depthTrace,
    sceneEvidence:[{index:0,text:depthNotes,seconds:[36],status:'supported',measurementStatus:'supported'}]})
  assert.equal(depth.goals.depth.decision.status,'met')
  assert.equal(depthTrace.find(step=>step.stage==='evaluation').depthEvidence.connection,'흰 구간의 범위')
  assert.match(requests.findLast(call=>call.name==='observation_evaluation').instructions,/한 관찰 문장 안에/)
  const depthGoal={...achieved,goals:{...achieved.goals,depth:{baseline:{score:1,text:'번데기의 아래쪽이 열린다.'}}}}
  const monarchDepthTurn=async status=>agent.practice({...base,subject:'제왕나비',notes:monarchDepth,
    previous:depthGoal,rows:[{text:monarchDepth,seconds:[102]}],
    sceneEvidence:[{index:0,text:monarchDepth,seconds:[102],status}]})
  const supportedDepth=await monarchDepthTurn('supported')
  assert.equal(supportedDepth.goals.depth.decision.status,'met')
  assert.equal(supportedDepth.goals.depth.decision.evidence,monarchDepth)
  assert.match(supportedDepth.text,/관찰 수준 목표를 달성했어요/)
  assert.equal(supportedDepth.question,null)
  const unclearDepth=await monarchDepthTurn('unclear')
  assert.equal(unclearDepth.goals.depth.decision.status,'deferred')
  assert.match(unclearDepth.question,/더 잘 보이는 부분에서 특징 하나를 골라.*한 문장에 함께/)
  assert.equal(achieved.question,'직접 본 특징 하나를 골라, 그 특징에 대해 구체적으로 확인한 모습까지 한 문장에 함께 적어 볼까요?')
  const wing=await agent.practice({...base,notes:wingNote,previous:depthGoal,rows:[{text:wingNote,seconds:[110]}],
    sceneEvidence:[{index:0,text:wingNote,status:'unclear',seconds:[110],
      detail:'주황색 무늬는 보이지만 날개가 접혀 있어 안쪽 면인지는 확인하기 어렵습니다.'}]})
  assert.deepEqual(wing.highlights[0].map(({quote,kind})=>[quote,kind]),[
    ['날개 안쪽','unverified'],['주황색 무늬','observed']
  ])
  assert.match(wing.highlights[0][0].explanation,/날개가 접혀/)
  const timeRecord={text:'12초에서는 콩의 모양이 그대로였지만 36초에서는 뿌리와 줄기가 보인다.',seconds:[12,36]}
  const timeTurn=await agent.practice({...base,type:'temporal',notes:timeRecord.text,
    previous:{typeProgress:{시간독립적:{text:'콩의 가장자리는 둥글다.'}}},
    rows:[timeRecord],pairedRecords:[timeRecord],
    sceneEvidence:[{index:0,...timeRecord,status:'supported'}]})
  assert.equal(timeTurn.typeDecision.status,'met')
  assert.equal(timeTurn.nextGoal,'objectivity')
  assert.match(timeTurn.question,/앞서 고른 두 장면에서 직접 확인한 차이나 공통점 한 가지/)
  assert.doesNotMatch(timeTurn.question,/뿌리|줄기|콩|화면 속 위치/)
  assert.equal(timeTurn.nextGoalSupport,'')
  assert.ok(timeTurn.text.indexOf(timeTurn.transition)<timeTurn.text.indexOf(timeTurn.question))
  const legacyTime={...timeTurn,ratings:[{text:timeRecord.text,objectivity:2}]}
  const restoredTime=restoreObjectiveBaseline(legacyTime)
  assert.equal(restoredTime.goals.objectivity.target,3)
  assert.match(practiceProgressReply('지금 단계는 무엇인가요?',restoredTime),/객관도 2 → 3/)
  assert.equal(practiceProgressReply('지금 영상은 어떤 단계인가요?',restoredTime),null)
  assert.match(rephraseObservation({type:'temporal',media:'video',previous:restoredTime}),
    /앞서 고른 두 장면에서 직접 확인할 수 있는 수치/)
  assert.ok(requests.every(call=>['observation_evaluation','observation_coaching'].includes(call.name)))
})

test('rephrases the current task while leaving the video scene and feature to the learner', ()=>{
  assert.equal(isRephraseRequest('다시 질문해주세요'),true)
  assert.equal(isRephraseRequest('질문을 다시 설명해 주실래요?'),true)
  assert.equal(isRephraseRequest('콩이 다시 위를 향한다.'),false)
  const base={type:'temporal',media:'video',canAttachScenes:true}
  const independent=rephraseObservation({...base,previous:{nextGoal:'type'}})
  assert.match(independent,/잘 보이는 장면을 골라 무엇을 살펴볼지 직접 정해/)
  assert.doesNotMatch(independent,/콩|윤곽|0초/)
  const dependent=rephraseObservation({...base,previous:{nextGoal:'type',typeProgress:{시간독립적:{}}}})
  assert.match(dependent,/두 장면과 살펴볼 부분을 직접 골라/)
})

test('formats video times and hides internal tile references in student feedback', ()=>{
  assert.equal(studentVideoText('159초(좌하 타일)에서 무늬가 보입니다.'),'2분 39초에서 무늬가 보입니다.')
  assert.equal(studentVideoText('1:50(110초) 좌하단 타일에서 날개가 보입니다.'),'1분 50초 장면에서 날개가 보입니다.')
  assert.equal(studentVideoText('0:06(왼쪽 아래)에서 왼쪽 아래 무늬를 보세요.'),'0분 06초에서 왼쪽 아래 무늬를 보세요.')
  assert.equal(studentVideoText('0분 03초에서 2초 동안 보입니다.'),'0분 03초에서 2초 동안 보입니다.')
})
