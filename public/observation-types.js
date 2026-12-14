export const goalLabels = {objectivity:'객관도 높이기',depth:'관찰 수준 높이기',type:'관찰 유형 시도하기'}

export const observationTypes = {
  descriptive: {
    name:'그대로 보기', label:'단순·정성 관찰', media:'either',
    goal:'직접 볼 수 있는 특징 하나와 그것이 보이는 위치를 구체적으로 기록합니다.',
    criterion:'기록에 직접 확인 가능한 색, 모양, 배열 또는 성질이 하나 이상 있고, 관찰 대상에서 그 특징이 보이는 위치가 구체적이다.'
  },
  part: {
    name:'전체와 부분', label:'전체·부분 관찰', media:'either',
    goal:'생물의 전체 모습과 한 부분의 특징을 구분해 기록합니다.',
    criterion:'생물 전체의 특징과 특정 부분의 특징을 모두 기술하고, 어느 부분인지 알아볼 수 있다.'
  },
  comparison: {
    name:'같은 기준으로 비교', label:'비교 관찰', media:'either',
    goal:'두 대상이나 두 부분을 같은 기준으로 보고 공통점 또는 차이점을 기록합니다.',
    criterion:'비교할 두 대상이나 부분이 명시되고 하나의 공통 기준이 양쪽에 적용되며 공통점 또는 차이점이 기록되어 있다.'
  },
  count: {
    name:'세어 보고 기록', label:'정량 관찰', media:'either',
    goal:'화면에서 구분되는 것을 골라 어디에서 무엇을 몇 개 셌는지 기록합니다.',
    criterion:'센 대상, 센 범위, 실제로 확인 가능해 보이는 개수가 모두 명시된다. 추정한 실측 길이나 단위 없는 숫자만으로 달성 처리하지 않는다.'
  },
  time: {
    name:'시간에 따른 변화', label:'시간의존적 관찰', media:'video',
    goal:'영상에서 두 시점을 고르고 같은 부분을 비교해 변화와 공통점을 기록합니다.',
    criterion:'서로 다른 두 시점이 표시되어 있고, 같은 관찰 대상과 관점으로 두 시점의 모습을 각각 설명한 뒤 차이 또는 공통점을 기록했다.'
  }
}
