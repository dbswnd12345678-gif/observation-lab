import assert from 'node:assert/strict'
import test from 'node:test'
import { createAgent } from '../observation-agent.js'

test('separates video count classification, verification and the next coaching goal', async () => {
  const requests = []
  const imageLog=[]
  const text = '떡잎 사이에 새잎이 두 장 보인다.'
  const question = '떡잎에서 보이는 모습을 숫자 없이 설명해 한 문장으로 남겨 볼까요?'
  const agent = createAgent({key:'test',onCall:({stage},images)=>{if (images.length) imageLog.push({stage,images})},fetcher:async (_url, options)=>{
    const request = JSON.parse(options.body)
    const name = request.text.format.name
    const input = JSON.parse(request.input[0].content[0].text)
    requests.push({name,input,instructions:request.instructions})
    let result
    if (name==='observation_evaluation') {
      const verifiedDepth=input.activeGoal==='depth' && input.sceneEvidence?.[0]?.measurementStatus==='supported'
      const types=input.notes.startsWith('떡잎은') ? ['정성'] : ['정량']
      result = {
        anchor:input.notes ? null : 0,observationFocus:'떡잎',specificGap:null,quantificationBlocked:false,
        typeEvidence:input.notes ? [0] : [],typeDetail:'',
        ratings:input.notes ? [{index:0,types,objectivity:input.activeGoal==='objectivity' ? 3 : null,depth:verifiedDepth ? 2 : null}] : [],
        objectivity:{index:input.notes ? 0 : null,detail:'',achievementSummary:''},
        depth:{index:verifiedDepth ? 0 : null,detail:'',achievementSummary:'',
          ...(verifiedDepth ? {baseFeature:'흰색',additionalInformation:'약 17 px',connection:'흰 구간의 범위',
            verifiedScope:'측정 표시에서 확인됨'} : {})}
      }
    } else {
      assert.equal(name,'observation_coaching')
      result = {feedback:'떡잎을 다른 부분과 구분해 관찰했어요.',question}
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
    {stage:'observation_evaluation',images:[{label:'측정 장면',jpeg:bytes.toString('base64'),detail:'auto'}]},
    {stage:'observation_coaching',images:[{label:'측정 장면',jpeg:bytes.toString('base64'),detail:'auto'}]}
  ])
  assert.match(guide.question,/영상에서 잘 보이는 장면 하나를 골라.*숫자 없이/)
  assert.ok(guide.text.startsWith(`자유 관찰에서 “${text}”라고 기록하셨어요.\n\n이번에는 직접 본 모습을 숫자 없이`))
  const qualitative = await submit('떡잎은 연한 초록색이다.',guide,'supported')
  assert.equal(qualitative.typeDecision.status,'met')
  assert.equal(requests.at(-1).input.nextType,'정량')
  assert.match(qualitative.transition,/숫자로 나타내/)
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

  const quantitative = await submit(text,unverified,'supported')
  assert.equal(quantitative.typeDecision.status,'met')
  assert.equal(quantitative.nextGoal,'objectivity')
  assert.equal(quantitative.questionRule,null)
  assert.match(quantitative.transition,/관찰의 객관도를 높여/)
  assert.ok(quantitative.text.indexOf(quantitative.transition)<quantitative.text.indexOf(quantitative.question))
  assert.doesNotMatch(requests.at(-1).instructions,/그렇게 느끼거나 생각하게 한 모습/)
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
    assert.match(comparison.feedback,changeStatus==='supported' ? /같은 부분에서 나타난 변화를 확인/ : /변했는지는.*확인하기 어려워요/)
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
  const approximate = await submit('잎의 노란 부분은 대략 삼분의 이 정도다.',quantitative,'unclear')
  assert.match(approximate.question,/대략적인 비율을 관찰 문장으로/)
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
  assert.ok(requests.every(call=>['observation_evaluation','observation_coaching'].includes(call.name)))
})
