import assert from 'node:assert/strict'
import test from 'node:test'
import { createMeasurementTool } from '../public/measurement-tool.js'

test('previews and attaches measurements from two frozen frames', t=>{
  const fillText=t.mock.fn()
  const context=new Proxy({fillText,measureText:()=>({width:70})}, {get:(object,key)=>object[key] ?? (()=>{})})
  const canvas={hidden:true,
    getContext:()=>context,
    getBoundingClientRect:()=>({left:0,top:0,width:200,height:100}),
    toDataURL:()=> 'data:image/jpeg;base64,test'
  }
  const secondCanvas={...canvas}
  const video={videoWidth:400,videoHeight:200,readyState:2,currentTime:12.345,pause:t.mock.fn()}
  const elements={'angle-canvas':canvas,'second-measurement-canvas':secondCanvas,'angle-status':{},'angle-start':{},'ruler-start':{},'angle-attach':{},'angle-clear':{},'measurement-new-scene':{},'measurement-scene-picker':{},'measurement-scene-guide':{},
    'measurement-confirm-scene':{},'measurement-cancel-scene':{},video}
  const previousDocument=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>context})}
  t.after(()=>{
    if (previousDocument===undefined) delete globalThis.document
    else globalThis.document=previousDocument
  })
  const onAttachmentChange=t.mock.fn()
  const tool=createMeasurementTool(id=>elements[id],onAttachmentChange)
  elements['angle-start'].onclick()
  assert.equal(video.pause.mock.callCount(),1)
  const event=(clientX,clientY)=>({clientX,clientY})
  canvas.onclick(event(25,50))
  canvas.onclick(event(100,50))
  canvas.onpointermove(event(100,75))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'90°')
  canvas.onclick(event(100,75))
  video.currentTime=25
  elements['ruler-start'].onclick()
  canvas.onclick(event(25,50))
  canvas.onpointermove(event(100,50))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'150 px')
  canvas.onpointermove(event(110,50))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'170 px')
  canvas.onclick(event(100,50))
  canvas.onclick(event(10,20))
  canvas.onclick(event(30,20))
  canvas.onclick(event(40,20))
  canvas.onpointermove(event(50,20))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'20 px')
  elements['angle-attach'].onclick()
  const first={jpeg:'test',second:12,measurements:[
    {kind:'angle',value:90},{kind:'length',value:150},{kind:'length',value:40}
  ]}
  assert.deepEqual(tool.attachments,[first])
  assert.equal(video.pause.mock.callCount(),1)

  elements['measurement-new-scene'].onclick()
  assert.equal(elements['measurement-scene-picker'].hidden,false)
  assert.equal(video.pause.mock.callCount(),1)
  elements['measurement-confirm-scene'].onclick()
  assert.equal(video.pause.mock.callCount(),2)
  assert.equal(canvas.hidden,false)
  assert.equal(secondCanvas.hidden,false)
  canvas.onclick(event(25,40))
  secondCanvas.onclick(event(10,20))
  secondCanvas.onclick(event(50,20))
  elements['angle-attach'].onclick()
  const second={jpeg:'test',second:25,measurements:[{kind:'length',value:80}]}
  assert.deepEqual(tool.attachments,[first,second])
  assert.deepEqual(onAttachmentChange.mock.calls.at(-1).arguments[0],[first,second])
  const labels=fillText.mock.calls.map(call=>call.arguments[0])
  assert.ok(labels.includes('80 px'))
  assert.ok(labels.every(label=>!/^\d+\. |예상/.test(label)))
  tool.removeAttachment(first.second)
  assert.deepEqual(tool.attachments,[second])
  tool.clear()
  assert.deepEqual(tool.attachments,[])
  assert.equal(canvas.hidden,true)
  assert.equal(secondCanvas.hidden,true)
})
