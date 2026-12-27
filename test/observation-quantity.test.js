import assert from 'node:assert/strict'
import test from 'node:test'
import {createAgent} from '../observation-agent.js'

test('photo counts distinguish mismatches, uncertain counts and supported estimates', async ()=>{
  const agent=createAgent({key:'test',fetcher:async (_url,options)=>{
    const request=JSON.parse(options.body)
    const evaluation={
      anchor:null,observationFocus:'더듬이',specificGap:null,quantificationBlocked:false,
      typeEvidence:[0],typeDetail:'',ratings:[{index:0,types:['정량'],objectivity:3,depth:1}],
      highlights:[],objectivity:{index:0,detail:'',achievementSummary:''},depth:{index:null,detail:'',achievementSummary:''}
    }
    const result=request.text.format.name==='observation_evaluation'
      ? evaluation : {feedback:'수량을 기록했어요.',nextGoalSupport:'',question:'사진을 살펴볼까요?'}
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})}
  }})
  const first='나비가 꽃 옆에 있다.'
  const previous={typeProgress:{정성:{text:first}}}
  const submit=(quantity,status,prior=previous)=> {
    const notes=`나비의 더듬이가 ${quantity} 있다.`
    const detail='사진에서는 더듬이가 한 쌍 보여요.'
    return agent.practice({subject:'공작나비',type:'measurement',media:'photo',first,previous:prior,
      notes,rows:[{text:notes,seconds:[]}],sceneEvidence:[{
        index:0,text:notes,status:status==='supported' ? 'supported' : 'unclear',detail,
        countClaims:[{text:quantity,status,detail}]
      }],initialRatings:[],learning:{recent:[]}})
  }
  const mismatch=await submit('2 쌍','contradicted')
  assert.equal(mismatch.typeDecision.status,'unmet')
  assert.equal(mismatch.nextGoal,'type')
  assert.equal(mismatch.ratings[0].objectivity,null)
  assert.equal(mismatch.highlights[0][0].quote,'2 쌍')
  assert.equal(mismatch.highlights[0][0].kind,'contradicted')
  assert.match(mismatch.question,/개수와 단위를 맞춰/)
  assert.equal((await submit('2 쌍','unclear')).typeDecision.status,'deferred')
  const supported=await submit('약 두 개','supported')
  assert.equal(supported.typeDecision.status,'met')
  const objective=await submit('2 쌍','contradicted',{
    ...supported,goals:{objectivity:{baseline:{score:2,text:first},target:3},depth:{baseline:null}}
  })
  assert.equal(objective.goals.objectivity.decision.status,'unmet')
  assert.equal(objective.nextGoal,'objectivity')
})
