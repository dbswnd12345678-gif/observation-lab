const prompts={
  area:['재고 싶은 부분의 가장자리를 따라 점을 3개 이상 찍으세요.'],
  length:['길이를 잴 첫 번째 끝점을 선택하세요.','마지막 끝점을 선택하세요.'],
  angle:['첫 번째 끝점을 선택하세요.','두 번째 점으로 꼭짓점을 선택하세요.','마지막 끝점을 선택하세요.']
}
const maxMeasurements=32

const maxPolygonPoints=128

function polygonCrosses(points) {
  const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
  const overlaps=(a,b,c,d)=>Math.max(Math.min(a,b),Math.min(c,d))<=Math.min(Math.max(a,b),Math.max(c,d))
  for (let i=0;i<points.length-2;i++) {
    const a=points[i], b=points[i+1]
    for (let j=i+2;j<points.length;j++) {
      if (i===0 && j===points.length-1) continue
      const c=points[j], d=points[(j+1)%points.length]
      if (overlaps(a.x,b.x,c.x,d.x) && overlaps(a.y,b.y,c.y,d.y) &&
          side(a,b,c)*side(a,b,d)<=0 && side(c,d,a)*side(c,d,b)<=0) return true
    }
  }
  return false
}

export function formatMeasurementTime(second) {
  const whole=Math.floor(second)
  return `${Math.floor(whole/60)}분 ${String(whole%60).padStart(2,'0')}초`
}

export function createMeasurementTool(el,onAttachmentChange=()=>{},onAttachAvailability=()=>{}) {
  const surfaces=[el('angle-canvas'),el('second-measurement-canvas')]
  const status=el('angle-status')
  const toolButtons={length:el('ruler-start'),angle:el('angle-start'),area:el('area-start')}
  const attachButtons=[el('angle-attach'),el('second-measurement-attach')]
  const newScene=el('measurement-new-scene')
  const picker=el('measurement-scene-picker')
  const pickerGuide=el('measurement-scene-guide')
  const scenes=[]
  const labelBoxes=[]
  let active
  let mode='angle'
  const attachedScenes=new Map()
  const attachments=()=>[...attachedScenes.values()]

  function canAttach() {
    return picker.hidden && scenes.some(scene=>scene.measurements.length && !attachedScenes.has(scene.second))
  }

  function updateControls() {
    for (const [tool,button] of Object.entries(toolButtons)) {
      button.setAttribute('aria-pressed',String(Boolean(active) && mode===tool))
    }
    for (const surface of surfaces) {
      const scene=scenes.find(item=>item.canvas===surface)
      const editing=mode==='area' && Boolean(scene) && picker.hidden
      const undo=el(surface.id+'-undo-point')
      const finish=el(surface.id+'-finish-area')
      undo.hidden=finish.hidden=!editing
      undo.disabled=!editing || !scene.points.length
      finish.disabled=!editing || scene.points.length<3
    }
    for (const [index,scene] of scenes.entries()) {
      const number=index===0 ? '첫 번째' : '두 번째'
      el(scene.canvas.id+'-title').textContent=`${number} 장면${scene.second===null ? '' : ` · ${formatMeasurementTime(scene.second)}`}`
      scene.canvas.setAttribute('aria-label',`${number} 측정 장면`)
    }
    const completed=scenes.filter(scene=>scene.measurements.length)
    const attachable=canAttach()
    for (const [index,button] of attachButtons.entries()) {
      button.hidden=!picker.hidden || !completed.length || scenes[0]?.canvas!==surfaces[index]
      button.disabled=button.hidden || !attachable
    }
    onAttachAvailability(attachable)
    newScene.hidden=!picker.hidden || scenes.length!==1 || scenes[0].second===null || !completed.length
  }

  let scrollFrame
  function revealMeasurement(card) {
    const view=card.ownerDocument?.defaultView
    if (!view) return
    view.cancelAnimationFrame(scrollFrame)
    if (view.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card.scrollIntoView({block:'start',inline:'nearest'})
      return
    }
    const column=card.closest('.media-column')
    const nested=column && /^(auto|scroll)$/.test(view.getComputedStyle(column).overflowY)
    const scroller=nested ? column : card.ownerDocument.scrollingElement
    if (!scroller) return
    const start=scroller.scrollTop
    const top=nested ? scroller.getBoundingClientRect().top+scroller.clientTop : 0
    const target=Math.max(0,Math.min(scroller.scrollHeight-scroller.clientHeight,
      start+card.getBoundingClientRect().top-top))
    if (Math.abs(target-start)<1) return
    const started=view.performance.now()
    function scroll(now) {
      if (!card.getClientRects().length) return
      const progress=Math.min(1,(now-started)/1500)
      const eased=progress*progress*(3-2*progress)
      scroller.scrollTop=start+(target-start)*eased
      if (progress<1) scrollFrame=view.requestAnimationFrame(scroll)
    }
    scrollFrame=view.requestAnimationFrame(scroll)
  }

  function clear() {
    surfaces[0].ownerDocument?.defaultView?.cancelAnimationFrame(scrollFrame)
    for (const scene of scenes) scene.canvas.parentElement.hidden=true
    scenes.length=0
    active=undefined
    picker.hidden=status.hidden=true
    attachedScenes.clear()
    onAttachmentChange([])
    updateControls()
  }

  function capture() {
    const video=el('video')
    const source=video.hidden ? el('photo') : video
    const width=source.videoWidth ?? source.naturalWidth
    const height=source.videoHeight ?? source.naturalHeight
    if (!width || !height || (source===video && (video.seeking || video.readyState<2))) {
      status.hidden=false
      status.textContent='장면이 준비되면 다시 눌러 주세요.'
      return
    }
    if (source===video) video.pause()
    const canvas=surfaces.find(surface=>!scenes.some(scene=>scene.canvas===surface))
    const frame=document.createElement('canvas')
    const scale=Math.min(1,1024/Math.max(width,height))
    canvas.width=frame.width=Math.max(1,Math.round(width*scale))
    canvas.height=frame.height=Math.max(1,Math.round(height*scale))
    frame.getContext('2d').drawImage(source,0,0,frame.width,frame.height)
    const card=canvas.parentElement
    card.parentElement.append(card)
    card.hidden=false
    const scene={canvas,frame,context:canvas.getContext('2d'),points:[],measurements:[],
      second:source===video ? Math.floor(video.currentTime) : null,sourceWidth:width,sourceHeight:height}
    scenes.push(scene)
    updateControls()
    return scene
  }

  function activate(scene) {
    if (active && active!==scene) redraw(active,undefined,false)
    active=scene
    updateControls()
    status.hidden=false
    status.textContent=prompts[mode][scene.points.length] ?? prompts[mode][0]
    redraw(scene)
  }

  function start(tool) {
    if (!picker.hidden) return
    mode=tool
    for (const scene of scenes) scene.points.length=0
    const scene=active ?? capture()
    if (scene) {
      activate(scene)
      revealMeasurement(scene.canvas.parentElement)
    }
  }

  function pointAt(canvas,event) {
    const rect=canvas.getBoundingClientRect()
    const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
    const x=(event.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale
    const y=(event.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale
    if (x>=0 && x<=canvas.width && y>=0 && y<=canvas.height) return {x,y}
  }

  function distinct(points,point) {
    const previous=points.at(-1)
    return !previous || Math.hypot(point.x-previous.x,point.y-previous.y)>=4
  }

  function measure({sourceWidth,sourceHeight,canvas},kind,selected) {
    const [a,b,c]=selected
    if (kind==='area') {
      const doubleArea=selected.reduce((sum,point,index)=>{
        const next=selected[(index+1)%selected.length]
        return sum+point.x*next.y-next.x*point.y
      },0)
      const value=Math.round(Math.abs(doubleArea)/2*sourceWidth/canvas.width*sourceHeight/canvas.height)
      return {kind:'polygon-area',points:selected,value}
    }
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
    return kind==='polygon-area' ? `${value} px²` : kind==='length' ? `${value} px` : `${value}°`
  }

  function drawLine(context,selected,color,dashed=false) {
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

  function drawMeasurement({context,canvas},result,label,preview=false) {
    const [a,b,c]=result.points
    const color=preview ? '#fff' : result.kind==='angle' ? '#79e7ff' : '#ffdd57'
    if (result.kind==='polygon-area') {
      context.beginPath()
      context.moveTo(a.x,a.y)
      for (const point of result.points.slice(1)) context.lineTo(point.x,point.y)
      context.closePath()
      context.fillStyle='#a4efb54a'
      context.fill()
      context.strokeStyle=preview ? '#fff' : '#a4efb5'
      context.lineWidth=3
      context.stroke()
      context.fillStyle=context.strokeStyle
      if (preview) drawLine(context,result.points,color,true)
    } else drawLine(context,result.points,color,preview)
    let anchor={x:(a.x+b.x)/2,y:(a.y+b.y)/2}
    if (result.kind==='polygon-area') anchor=result.points.reduce((center,point)=>({
      x:center.x+point.x/result.points.length,y:center.y+point.y/result.points.length
    }),{x:0,y:0})
    else if (c) {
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

  function redraw(scene,hover,showDraft=true) {
    const {context,frame,points,measurements}=scene
    context.drawImage(frame,0,0)
    labelBoxes.length=0
    measurements.forEach(result=>drawMeasurement(scene,result,valueLabel(result)))
    if (!showDraft) return
    if (mode==='area') {
      const outline=hover && points.length && points.length<maxPolygonPoints && distinct(points,hover)
        ? [...points,hover] : points
      if (outline.length>=3 && !polygonCrosses(outline)) {
        const preview=measure(scene,'area',outline)
        drawMeasurement(scene,preview,valueLabel(preview),true)
      } else if (outline.length) drawLine(context,outline,'#fff',true)
      return
    }
    if (hover && points.length===prompts[mode].length-1 && distinct(points,hover)) {
      const preview=measure(scene,mode,[...points,hover])
      drawMeasurement(scene,preview,valueLabel(preview),true)
    } else if (points.length) drawLine(context,points,'#fff')
  }

  function captureAttachment(scene) {
    redraw(scene,undefined,false)
    const jpeg=scene.canvas.toDataURL('image/jpeg',.75).split(',')[1]
    redraw(scene,undefined,scene===active)
    if (!jpeg || jpeg.length>480000) return null
    return {jpeg,second:scene.second,measurements:scene.measurements.map(({kind,value})=>({kind,value}))}
  }

  newScene.onclick=()=>{
    pickerGuide.textContent='첫 장면의 측정값을 보관했어요. 영상 재생 막대를 움직여 비교할 장면을 고른 뒤 아래 버튼을 누르세요.'
    picker.hidden=false
    updateControls()
    picker.scrollIntoView?.({block:'nearest'})
    el('measurement-confirm-scene').focus?.()
  }
  el('measurement-cancel-scene').onclick=()=>{
    picker.hidden=true
    updateControls()
    newScene.focus?.()
  }
  el('measurement-confirm-scene').onclick=()=>{
    const video=el('video')
    if (scenes.length!==1 || video.seeking || video.readyState<2 || Math.floor(video.currentTime)===scenes[0].second) {
      pickerGuide.textContent='영상 재생 막대를 움직여 첫 장면과 다른 시점을 고른 뒤 다시 눌러 주세요.'
      return
    }
    const scene=capture()
    if (!scene) return
    picker.hidden=true
    activate(scene)
    revealMeasurement(scene.canvas.parentElement)
  }
  for (const [tool,button] of Object.entries(toolButtons)) button.onclick=()=>start(tool)

  function selectPoint(scene,event) {
    if (!picker.hidden || scene.measurements.length===maxMeasurements) return
    const point=pointAt(scene.canvas,event)
    if (!point) return
    if (scene!==active) activate(scene)
    const {points,measurements}=scene
    if (!distinct(points,point)) {
      status.textContent='바로 앞에 선택한 점과 조금 떨어진 곳을 선택하세요.'
      return
    }
    if (mode==='area' && points.length>=maxPolygonPoints) {
      status.textContent='점은 최대 128개까지 찍을 수 있어요. 면적을 확정하거나 마지막 점을 취소해 주세요.'
      return
    }
    points.push(point)
    if (mode==='area') {
      updateControls()
      status.textContent=points.length<3 ? prompts.area[0] : '점을 더 찍거나 면적을 확정해 주세요.'
      redraw(scene)
      return
    }
    if (points.length===prompts[mode].length) {
      const result=measure(scene,mode,[...points])
      measurements.push(result)
      points.length=0
      removeAttachment(scene.second)
      const next=measurements.length<maxMeasurements ? ' 계속 측정하려면 다음 첫 점을 선택하세요.' : ''
      status.textContent=`${valueLabel(result)}를 기록했어요.${next}`
    } else status.textContent=prompts[mode][points.length]
    redraw(scene)
  }

  for (const surface of surfaces) {
    el(surface.id+'-undo-point').onclick=()=>{
      const scene=scenes.find(item=>item.canvas===surface)
      if (mode!=='area' || !picker.hidden || !scene?.points.length) return
      scene.points.pop()
      activate(scene)
    }
    el(surface.id+'-finish-area').onclick=()=>{
      const scene=scenes.find(item=>item.canvas===surface)
      if (mode!=='area' || !picker.hidden || !scene || scene.points.length<3 || scene.measurements.length>=maxMeasurements) return
      const result=measure(scene,'area',[...scene.points])
      if (!result.value || polygonCrosses(scene.points)) {
        status.textContent='선이 서로 교차하지 않게 가장자리를 따라 점을 찍어 주세요.'
        return
      }
      scene.points.length=0
      scene.measurements.push(result)
      activate(scene)
      removeAttachment(scene.second)
      status.textContent=`${valueLabel(result)}를 기록했어요.`
    }
    surface.onpointermove=event=>{
      if (active?.canvas===surface && picker.hidden) redraw(active,pointAt(surface,event))
    }
    surface.onpointerleave=()=>{
      if (active?.canvas===surface && picker.hidden) redraw(active)
    }
    surface.onclick=event=>{
      const scene=scenes.find(item=>item.canvas===surface)
      if (scene) selectPoint(scene,event)
    }
    el(surface.id+'-reset').onclick=()=>{
      const scene=scenes.find(item=>item.canvas===surface)
      if (!scene) return
      picker.hidden=true
      scene.points.length=scene.measurements.length=0
      activate(scene)
      removeAttachment(scene.second)
    }
    el(surface.id+'-remove').onclick=()=>{
      const index=scenes.findIndex(item=>item.canvas===surface)
      if (index<0) return
      const [scene]=scenes.splice(index,1)
      surface.parentElement.hidden=true
      picker.hidden=true
      if (active===scene) {
        active=scenes[0]
        if (active) activate(active)
        else status.hidden=true
      }
      removeAttachment(scene.second)
    }
  }

  function attachCompleted() {
    if (!canAttach()) return
    const captured=scenes.filter(scene=>scene.measurements.length).map(captureAttachment)
    if (!captured.length || captured.includes(null)) {
      status.textContent='측정 장면을 기록에 넣을 수 없습니다.'
      return
    }
    attachedScenes.clear()
    for (const scene of captured) attachedScenes.set(scene.second,scene)
    onAttachmentChange(attachments())
    status.textContent=captured.length===2 ? '두 장면을 관찰 기록에 넣었어요.' : '이 장면을 관찰 기록에 넣었어요.'
    updateControls()
  }

  for (const button of attachButtons) button.onclick=attachCompleted

  function removeAttachment(second) {
    if (attachedScenes.delete(second)) onAttachmentChange(attachments())
    updateControls()
  }

  return {clear,removeAttachment,attachCompleted,canAttach,get attachments() {return attachments()}}
}
