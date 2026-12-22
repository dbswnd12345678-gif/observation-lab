import assert from 'node:assert/strict'
import test from 'node:test'
import { createMeasurementTool } from '../public/measurement-tool.js'

test('measures at the second point and attaches the frozen video frame', t=>{
  const context=new Proxy({}, {get:(object,key)=>object[key] ?? (()=>{})})
  const canvas={
    getContext:()=>context,
    getBoundingClientRect:()=>({left:0,top:0,width:200,height:100}),
    toDataURL:()=> 'data:image/jpeg;base64,test'
  }
  const video={videoWidth:400,videoHeight:200,readyState:2,currentTime:12.345,pause:t.mock.fn()}
  const elements={'angle-canvas':canvas,'angle-status':{},'angle-start':{},'ruler-start':{},'angle-attach':{},'angle-clear':{},video}
  const previousDocument=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>context})}
  t.after(()=>{
    if (previousDocument===undefined) delete globalThis.document
    else globalThis.document=previousDocument
  })
  const tool=createMeasurementTool(id=>elements[id])
  elements['angle-start'].onclick()
  assert.equal(video.pause.mock.callCount(),1)
  for (const [clientX,clientY] of [[25,50],[100,50],[100,75]]) {
    canvas.onclick({clientX,clientY})
  }
  video.currentTime=25
  elements['angle-attach'].onclick()
  assert.deepEqual(tool.attachment,{jpeg:'test',kind:'angle',value:90,second:12.345})
  elements['ruler-start'].onclick()
  for (const clientX of [25,100]) canvas.onclick({clientX,clientY:50})
  elements['angle-attach'].onclick()
  assert.deepEqual(tool.attachment,{jpeg:'test',kind:'length',value:150,second:25})
  tool.clear()
  assert.equal(tool.attachment,undefined)
})
