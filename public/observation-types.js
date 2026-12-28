export const goalLabels = {objectivity:'객관도 높이기',depth:'관찰 수준 높이기',type:'관찰 유형 시도하기'}

export const observationTypes = {
  measurement: {
    label:'정성, 정량 관찰', steps:['정성','정량'],
    goal:'직접 본 특징을 말로 설명하거나, 자료에서 확인할 수 있는 양을 수로 나타냅니다.',
    criterion:'정성은 화면에서 직접 본 성질을 설명합니다. 정량은 자료에서 확인 가능한 개수나 비율을 그 근거와 함께 기록합니다.'
  },
  manipulation: {
    label:'단순, 조작 관찰', steps:['단순','조작'],
    goal:'자료에 나온 대상을 그대로 보며 직접 발견한 특징을 기록합니다.',
    criterion:'단순 관찰은 대상에 물리적 변화를 가하지 않고 확인한 사실입니다. 녹화 자료를 재생하거나 확대하는 동작은 조작 관찰로 분류하지 않습니다.'
  },
  part: {
    label:'전체, 부분 관찰', steps:['전체','부분'],
    goal:'전체 모습이나 특정 부분의 특징을 한 가지씩 관찰합니다.',
    criterion:'기준 대상 전체에 걸친 특징과 특정 부분에 한정된 특징을 각각 기록합니다. 전체의 색 분포, 반복 무늬, 비율, 자세, 배치나 영상 속 움직임도 자료에서 확인 가능하면 전체의 특징이 될 수 있습니다.'
  },
  quantity: {
    label:'단일, 다수 관찰', steps:['단일','다수'],
    goal:'먼저 대상 하나를 살피고, 이어서 여러 대상을 살핍니다.',
    criterion:'단일 관찰은 대상 하나를 선택해 직접 본 특징을 적는 것입니다. 다수 관찰은 구별되는 대상이나 관찰 대상을 이루는 부분을 둘 이상 살피고 각각에서 본 점을 기록하는 것입니다. 비교 여부는 직접 기록한 내용에 따라 따로 분류합니다.'
  },
  temporal: {
    label:'시간 독립, 시간 의존 관찰', steps:['시간독립적','시간의존적'],
    goal:'한 시점에서 본 특징을 관찰하고, 시점을 두 개 선택할 수 있는 자료에서는 시간에 따른 모습을 살핍니다.',
    criterion:'시간 독립 관찰은 현재 한 장면에서 확인할 수 있는 특징을 기록합니다. 시간 의존 관찰은 학생이 선택한 두 장면을 한 문장에 붙이고 각 장면에서 본 공통점이나 차이를 기록합니다.'
  },
  descriptive: {
    label:'단순, 정성 관찰', legacy:true, steps:['단순','정성'],
    goal:'직접 볼 수 있는 특징 하나와 그것이 보이는 위치를 구체적으로 기록합니다.',
    criterion:'기록에 직접 확인 가능한 색, 모양, 배열 또는 성질이 하나 이상 있고, 관찰 대상에서 그 특징이 보이는 위치가 구체적이다.'
  },
  comparison: {
    label:'비교 관찰', legacy:true, steps:['비교'],
    goal:'두 대상이나 두 부분을 살펴 각각에서 확인한 특징의 공통점이나 차이점을 기록합니다.',
    criterion:'두 대상이나 부분이 명시되고 각각에서 직접 본 특징이 비교되거나 나란히 기술되어 있다. 같은 속성으로 비교하면 차이를 더 구체적으로 설명할 수 있다.'
  },
  count: {
    label:'정량 관찰', legacy:true, steps:['정량'],
    goal:'화면에서 확인할 수 있는 수량을 세거나 공통 기준에 대한 비율로 표현합니다.',
    criterion:'수량의 대상과 범위, 계수 기준 또는 비율의 기준이 분명하고 자료에서 그 수치를 뒷받침할 수 있다. 추정한 실측 길이나 단위 없는 숫자만으로 달성 처리하지 않는다.'
  },
  time: {
    label:'시간 의존적 관찰', legacy:true, media:'video', steps:['시간의존적'],
    goal:'서로 다른 두 시점의 모습을 같은 기준으로 비교하기',
    criterion:'직접 고른 서로 다른 두 장면을 한 관찰 문장에 붙이고, 같은 기준으로 각 장면의 모습을 비교해 공통점이나 차이점을 기록합니다.'
  }
}
export const practiceTypeIds=Object.keys(observationTypes).filter(id=>!observationTypes[id].legacy)
export const typeStepLabel=step=>step==='시간의존적' ? '시간 의존 관찰'
  : step==='시간독립적' ? '시간 독립 관찰' : `${step} 관찰`
export function availableTypeSteps(type,media,canAttachScenes=true) {
  return observationTypes[type].steps.filter(step=>step!=='조작' &&
    (step!=='시간의존적' || media==='video' && canAttachScenes))
}

export function timeObservationGoal(chaptered) {
  return {
    dimension:'type',
    title:observationTypes.time.goal,
    criterion:chaptered
      ? '같은 챕터 또는 서로 다른 챕터의 두 장면을 한 관찰 문장에 붙이고, 같은 기준으로 각 장면의 모습을 비교해 공통점이나 차이점을 기록합니다.'
      : observationTypes.time.criterion,
    baseline:'',
    baselineScore:null
  }
}
