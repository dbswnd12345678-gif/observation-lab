const prompts={
  length:['길이를 잴 첫 번째 끝점을 선택하세요.','마지막 끝점을 선택하세요.'],
  angle:['첫 번째 끝점을 선택하세요.','두 번째 점으로 꼭짓점을 선택하세요.','마지막 끝점을 선택하세요.']
}
const maxMeasurements=32

export function createMeasurementTool(el,onAttachmentChange=()=>{}) {
  const canvas=el('angle-canvas')
  const frame=document.createElement('canvas')
  const context=canvas.getContext('2d')
  const status=el('angle-status')
  const attach=el('angle-attach')
  const clearButton=el('angle-clear')
  const newScene=el('measurement-new-scene')
  const points=[]
  const measurements=[]
  const labelBoxes=[]
  let second=null
  let mode='angle'
  let sourceWidth
  let sourceHeight
  const attachedScenes=new Map()
  const attachments=()=>[...attachedScenes.values()].sort((a,b)=>a.second-b.second)

  function resetScene() {
    points.length=0
    measurements.length=0
    canvas.hidden=attach.hidden=clearButton.hidden=newScene.hidden=status.hidden=true
    attach.disabled=true
  }

  function clear() {
    resetScene()
    attachedScenes.clear()
    onAttachmentChange([])
  }

  function start(tool) {
    mode=tool
    points.length=0
    status.hidden=false
    if (canvas.hidden) {
      const video=el('video')
      const source=video.hidden ? el('photo') : video
      const width=source.videoWidth ?? source.naturalWidth
      const height=source.videoHeight ?? source.naturalHeight
      if (!width || !height || (source===video && (video.seeking || video.readyState<2))) {
        status.textContent='장면이 준비되면 다시 눌러 주세요.'
        return
      }
      if (source===video) video.pause()
      second=source===video ? Math.round(video.currentTime*1000)/1000 : null
      sourceWidth=width
      sourceHeight=height
      const scale=Math.min(1,1024/Math.max(width,height))
      canvas.width=frame.width=Math.max(1,Math.round(width*scale))
      canvas.height=frame.height=Math.max(1,Math.round(height*scale))
      frame.getContext('2d').drawImage(source,0,0,frame.width,frame.height)
      canvas.hidden=attach.hidden=clearButton.hidden=false
      newScene.hidden=source!==video
    }
    redraw()
    status.textContent=measurements.length===maxMeasurements
      ? '이 장면에서 측정 32개를 완료했어요.' : prompts[mode][0]
  }

  function pointAt(event) {
    const rect=canvas.getBoundingClientRect()
    const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
    const x=(event.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale
    const y=(event.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale
    if (x>=0 && x<=canvas.width && y>=0 && y<=canvas.height) return {x,y}
  }

  function distinct(point) {
    const previous=points.at(-1)
    return !previous || Math.hypot(point.x-previous.x,point.y-previous.y)>=4
  }

  function measure(kind,selected) {
    const [a,b,c]=selected
    if (kind==='length') {
      const value=Math.round(Math.hypot((a.x-b.x)*sourceWidth/canvas.width,(a.y-b.y)*sourceHeight/canvas.height))
      return {kind,points:selected,value}
    }
    const from=Math.atan2(a.y-b.y,a.x-b.x)
    const to=Math.atan2(c.y-b.y,c.x-b.x)
    const sweep=Math.atan2(Math.sin(to-from),Math.cos(to-from))
    return {kind,points:selected,value:Math.round(Math.abs(sweep)*1800/Math.PI)/10,from,sweep}
  }

  function valueLabel({kind,value}) {
    return kind==='length' ? `${value} px` : `${value}°`
  }

  function drawLine(selected,color,dashed=false) {
    context.lineWidth=3
    context.strokeStyle=color
    context.fillStyle=color
    context.setLineDash(dashed ? [7,5] : [])
    context.beginPath()
    selected.forEach((point,index)=>index ? context.lineTo(point.x,point.y) : context.moveTo(point.x,point.y))
    context.stroke()
    context.setLineDash([])
    for (const point of selected) {
      context.beginPath()
      context.arc(point.x,point.y,4,0,2*Math.PI)
      context.fill()
    }
  }

  function drawMeasurement(result,label,preview=false) {
    const [a,b,c]=result.points
    const color=preview ? '#fff' : result.kind==='angle' ? '#79e7ff' : '#ffdd57'
    drawLine(result.points,color,preview)
    let anchor={x:(a.x+b.x)/2,y:(a.y+b.y)/2}
    if (c) {
      const radius=Math.min(42,Math.hypot(a.x-b.x,a.y-b.y)/2,Math.hypot(c.x-b.x,c.y-b.y)/2)
      context.beginPath()
      context.arc(b.x,b.y,radius,result.from,result.from+result.sweep,result.sweep<0)
      context.stroke()
      const middle=result.from+result.sweep/2
      anchor={x:b.x+radius*Math.cos(middle),y:b.y+radius*Math.sin(middle)}
    }
    context.font='bold 18px sans-serif'
    const width=context.measureText(label).width
    const locations=[[8,-8],[-width-8,-8],[8,24],[-width-8,24],[8,-30],[-width-8,-30]]
      .map(([dx,dy])=>({
        x:Math.max(4,Math.min(anchor.x+dx,canvas.width-width-4)),
        y:Math.max(20,Math.min(anchor.y+dy,canvas.height-4))
      }))
    const {x,y}=locations.find(location=>labelBoxes.every(box=>
      location.x+width+4<box.x || location.x>box.x+box.width+4 || Math.abs(location.y-box.y)>22)) ?? locations[0]
    labelBoxes.push({x,y,width})
    context.beginPath()
    context.moveTo(anchor.x,anchor.y)
    context.lineTo(x>=anchor.x ? x : x+width,y-7)
    context.stroke()
    context.lineWidth=4
    context.strokeStyle='#17211c'
    context.strokeText(label,x,y)
    context.fillText(label,x,y)
  }

  function redraw(hover,showDraft=true) {
    context.drawImage(frame,0,0)
    labelBoxes.length=0
    measurements.forEach(result=>drawMeasurement(result,valueLabel(result)))
    if (!showDraft) return
    if (hover && points.length===prompts[mode].length-1 && distinct(hover)) {
      const preview=measure(mode,[...points,hover])
      drawMeasurement(preview,valueLabel(preview),true)
    } else if (points.length) drawLine(points,'#fff')
  }

  newScene.onclick=()=>{
    const video=el('video')
    if (video.seeking || video.readyState<2 || Math.round(video.currentTime*1000)/1000===second) {
      status.textContent='영상에서 다른 재생 시점을 선택한 뒤 다시 눌러 주세요.'
      return
    }
    resetScene()
    start(mode)
  }
  el('ruler-start').onclick=()=>start('length')
  el('angle-start').onclick=()=>start('angle')
  canvas.onpointermove=event=>redraw(pointAt(event))
  canvas.onpointerleave=()=>redraw()
  canvas.onclick=event=>{
    if (measurements.length===maxMeasurements) return
    const point=pointAt(event)
    if (!point) return
    if (!distinct(point)) {
      status.textContent='바로 앞에 선택한 점과 조금 떨어진 곳을 선택하세요.'
      return
    }
    points.push(point)
    if (points.length===prompts[mode].length) {
      const result=measure(mode,[...points])
      measurements.push(result)
      points.length=0
      attach.disabled=false
      const next=measurements.length<maxMeasurements ? ' 계속 측정하려면 다음 첫 점을 선택하세요.' : ''
      status.textContent=`${valueLabel(result)}를 기록했어요.${next}`
    } else status.textContent=prompts[mode][points.length]
    redraw()
  }

  attach.onclick=()=>{
    if (!measurements.length) return
    if (attachedScenes.size===2 && !attachedScenes.has(second)) {
      status.textContent='측정 장면은 두 장까지 첨부할 수 있어요. 관찰 기록 아래에서 기존 장면을 삭제할 수 있습니다.'
      return
    }
    redraw(undefined,false)
    const jpeg=canvas.toDataURL('image/jpeg',.75).split(',')[1]
    redraw()
    if (!jpeg || jpeg.length>480000) {
      status.textContent='측정 장면을 첨부할 수 없습니다.'
      return
    }
    attachedScenes.set(second,{jpeg,second,measurements:measurements.map(({kind,value})=>({kind,value}))})
    onAttachmentChange(attachments())
    status.textContent=`측정값 ${measurements.length}개가 표시된 장면을 첨부했어요.`
    attach.disabled=true
  }
  clearButton.onclick=resetScene
  return {
    clear,
    removeAttachment(second) {
      attachedScenes.delete(second)
      if (!canvas.hidden && measurements.length) attach.disabled=false
      onAttachmentChange(attachments())
    },
    get attachments() {return attachments()}
  }
}
