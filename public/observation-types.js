export const goalLabels = {objectivity:'객관도 높이기',depth:'관찰 수준 높이기',type:'관찰 유형 시도하기'}

export const observationTypes = {
  descriptive: {
    label:'단순, 정성 관찰', media:'either', steps:['단순','정성'],
    goal:'직접 볼 수 있는 특징 하나와 그것이 보이는 위치를 구체적으로 기록합니다.',
    criterion:'기록에 직접 확인 가능한 색, 모양, 배열 또는 성질이 하나 이상 있고, 관찰 대상에서 그 특징이 보이는 위치가 구체적이다.'
  },
  part: {
    label:'전체, 부분 관찰', media:'either', steps:['전체','부분'],
    goal:'전체 모습이나 특정 부분의 특징을 한 가지씩 관찰합니다.',
    criterion:'여러 제출에 걸쳐 생물 전체의 특징과 특정 부분의 특징을 각각 기록할 수 있다. 부분이 어디인지 알아볼 수 있어야 한다.'
  },
  comparison: {
    label:'비교 관찰', media:'either', steps:['비교'],
    goal:'두 대상이나 두 부분을 살펴 각각에서 확인한 특징의 공통점이나 차이점을 기록합니다.',
    criterion:'두 대상이나 부분이 명시되고 각각에서 직접 본 특징이 비교되거나 나란히 기술되어 있다. 같은 속성으로 비교하면 차이를 더 구체적으로 설명할 수 있다.'
  },
  count: {
    label:'정량 관찰', media:'either', steps:['정량'],
    goal:'화면에서 확인할 수 있는 수량을 세거나 공통 기준에 대한 비율로 표현합니다.',
    criterion:'수량의 대상과 범위, 계수 기준 또는 비율의 기준이 분명하고 자료에서 그 수치를 뒷받침할 수 있다. 추정한 실측 길이나 단위 없는 숫자만으로 달성 처리하지 않는다.'
  },
  time: {
    label:'시간 의존적 관찰', media:'video', steps:['시간의존적'],
    goal:'서로 다른 두 시점의 모습을 같은 기준으로 비교하기',
    criterion:'직접 고른 서로 다른 두 장면을 한 관찰 문장에 붙이고, 같은 기준으로 각 장면의 모습을 비교해 공통점이나 차이점을 기록합니다.'
  }
}
export const typeStepLabel=step=>step==='시간의존적' ? '시간 의존적 관찰' : `${step} 관찰`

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
