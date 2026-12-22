import assert from 'node:assert/strict'
import test from 'node:test'
import { createMeasurementTool } from '../public/measurement-tool.js'

test('previews and attaches multiple angles and lengths from one frozen frame', t=>{
  const fillText=t.mock.fn()
  const context=new Proxy({fillText,measureText:()=>({width:70})}, {get:(object,key)=>object[key] ?? (()=>{})})
  const canvas={hidden:true,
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
  const onAttachmentChange=t.mock.fn()
  const tool=createMeasurementTool(id=>elements[id],onAttachmentChange)
  elements['angle-start'].onclick()
  assert.equal(video.pause.mock.callCount(),1)
  const event=(clientX,clientY)=>({clientX,clientY})
  canvas.onclick(event(25,50))
  canvas.onclick(event(100,50))
  canvas.onpointermove(event(100,75))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'예상 90°')
  canvas.onclick(event(100,75))
  video.currentTime=25
  elements['ruler-start'].onclick()
  canvas.onclick(event(25,50))
  canvas.onpointermove(event(100,50))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'예상 150 px')
  canvas.onpointermove(event(110,50))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'예상 170 px')
  canvas.onclick(event(100,50))
  canvas.onclick(event(10,20))
  canvas.onclick(event(30,20))
  canvas.onclick(event(40,20))
  canvas.onpointermove(event(50,20))
  assert.equal(fillText.mock.calls.at(-1).arguments[0],'예상 20 px')
  elements['angle-attach'].onclick()
  assert.deepEqual(tool.attachment,{jpeg:'test',second:12.345,measurements:[
    {kind:'angle',value:90},{kind:'length',value:150},{kind:'length',value:40}
  ]})
  assert.equal(video.pause.mock.callCount(),1)
  assert.equal(onAttachmentChange.mock.calls.at(-1).arguments[0],tool.attachment)
  canvas.onclick(event(50,20))
  assert.equal(tool.attachment,undefined)
  assert.deepEqual(onAttachmentChange.mock.calls.at(-1).arguments,[])
  tool.clear()
  assert.equal(tool.attachment,undefined)
})
