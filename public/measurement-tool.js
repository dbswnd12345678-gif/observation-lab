export function createMeasurementTool(el) {
  const canvas=el('angle-canvas')
  const frame=document.createElement('canvas')
  const context=canvas.getContext('2d')
  const status=el('angle-status')
  const attach=el('angle-attach')
  const clearButton=el('angle-clear')
  const points=[]
  let second=null
  let value=null
  let mode='angle'
  let sourceWidth
  let sourceHeight
  let attachment

  function clear() {
    points.length=0
    value=null
    attachment=undefined
    canvas.hidden=attach.hidden=clearButton.hidden=status.hidden=true
    attach.disabled=true
  }

  function start(tool) {
    clear()
    mode=tool
    const video=el('video')
    const source=video.hidden ? el('photo') : video
    const width=source.videoWidth ?? source.naturalWidth
    const height=source.videoHeight ?? source.naturalHeight
    status.hidden=false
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
    context.drawImage(frame,0,0)
    canvas.hidden=attach.hidden=clearButton.hidden=false
    status.textContent=mode==='length' ? '길이를 잴 두 끝점을 차례로 선택하세요.'
      : '측정 장면에서 첫 끝점, 꼭짓점, 두 번째 끝점을 차례로 선택하세요.'
  }

  el('ruler-start').onclick=()=>start('length')
  el('angle-start').onclick=()=>start('angle')

  canvas.onclick=event=>{
    const required=mode==='length' ? 2 : 3
    if (points.length===required) return
    const rect=canvas.getBoundingClientRect()
    const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
    const x=(event.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale
    const y=(event.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale
    if (x<0 || x>canvas.width || y<0 || y>canvas.height) return
    const vertex=points[1] ?? points[0]
    if (vertex && Math.hypot(x-vertex.x,y-vertex.y)<4) {
      status.textContent='바로 앞에 선택한 점과 조금 떨어진 곳을 선택하세요.'
      return
    }
    points.push({x,y})
    context.drawImage(frame,0,0)
    context.lineWidth=4
    context.strokeStyle='#ffdd57'
    context.fillStyle='#ffdd57'
    context.beginPath()
    points.forEach((point,index)=>index ? context.lineTo(point.x,point.y) : context.moveTo(point.x,point.y))
    context.stroke()
    for (const point of points) {
      context.beginPath()
      context.arc(point.x,point.y,5,0,2*Math.PI)
      context.fill()
    }
    if (points.length<required) {
      status.textContent=mode==='angle' && points.length===1 ? '두 번째 점으로 꼭짓점을 선택하세요.'
        : '마지막 끝점을 선택하세요.'
      return
    }
    const [a,b,c]=points
    let label
    if (mode==='length') {
      value=Math.round(Math.hypot((a.x-b.x)*sourceWidth/canvas.width,(a.y-b.y)*sourceHeight/canvas.height))
      label=`${value} px`
      status.textContent=`이미지에서 잰 길이는 ${label}입니다.`
    } else {
      const from=Math.atan2(a.y-b.y,a.x-b.x)
      const to=Math.atan2(c.y-b.y,c.x-b.x)
      const sweep=Math.atan2(Math.sin(to-from),Math.cos(to-from))
      value=Math.round(Math.abs(sweep)*1800/Math.PI)/10
      const radius=Math.min(42,Math.hypot(a.x-b.x,a.y-b.y)/2,Math.hypot(c.x-b.x,c.y-b.y)/2)
      context.beginPath()
      context.arc(b.x,b.y,radius,from,from+sweep,sweep<0)
      context.stroke()
      label=`${value}°`
      status.textContent=`화면에서 잰 각도는 ${label}입니다.`
    }
    context.font='bold 24px sans-serif'
    context.lineWidth=5
    context.strokeStyle='#17211c'
    context.strokeText(label,12,32)
    context.fillText(label,12,32)
    attach.disabled=false
  }

  attach.onclick=()=>{
    if (value===null) return
    const jpeg=canvas.toDataURL('image/jpeg',.75).split(',')[1]
    if (!jpeg || jpeg.length>480000) {
      status.textContent='측정 장면을 첨부할 수 없습니다.'
      return
    }
    attachment={jpeg,kind:mode,value,second}
    status.textContent=`측정 장면을 첨부했어요. 관찰 문장을 제출하면 함께 전달됩니다.`
    attach.disabled=true
  }
  clearButton.onclick=clear
  return {clear,get attachment() {return attachment}}
}
