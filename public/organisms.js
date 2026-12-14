export const defaultOrganism = 'peacock'

export const organisms = {
  peacock: {
    name: '공작나비',
    title: '날개를 펼친 공작나비',
    media: 'photo',
    description: '날개를 펼친 공작나비의 전체와 각 부분을 사진으로 살펴보세요.',
    opening: '공작나비 사진을 살펴볼까요?',
    alt: '날개를 펼친 공작나비를 위에서 본 사진',
    credit: 'Helmmet · Wikimedia Commons · CC BY 4.0 · 크기 조정',
    source: 'https://commons.wikimedia.org/wiki/File:10_Peacock_eye_(Aglais_io).jpg'
  },
  monarch: {
    name: '제왕나비',
    media: 'video',
    title: '제왕나비의 변태',
    description: '애벌레가 번데기가 되고 성충이 나오는 과정에서 몸의 형태와 움직임이 어떻게 달라지는지 살펴보세요.',
    opening: '변태 과정에서 어떤 변화를 직접 확인할 수 있나요?',
    credit: '플로리다 자연사박물관 · A monarch metamorphosis',
    source: 'https://www.floridamuseum.ufl.edu/exhibits/blog/monarch-metamorphosis-video/',
    youtubeId: 'o-5es2gjfvU',
    maxSecond: 3599
  },
  bee: {
    name: '벌',
    media: 'video',
    title: '꽃 위의 벌',
    description: '꽃 위의 벌이 어떤 모습을 보이는지 영상으로 살펴보세요.',
    opening: '꽃 위의 벌을 살펴볼까요?',
    alt: '보라색 꽃 위의 벌을 가까이에서 본 사진',
    credit: 'J. M. Pearson · Wikimedia Commons · CC0',
    source: 'https://commons.wikimedia.org/wiki/File:Bees_on_flowers.webm',
    audio: true,
    maxSecond: 17
  },
  snail: {
    name: '달팽이',
    title: '달팽이의 한 끼',
    description: '잎 위에 있는 달팽이의 모습과 움직임을 살펴보세요.',
    opening: '달팽이는 잎에서 무엇을 하고 있을까요?',
    alt: '잎을 먹는 달팽이의 모습',
    credit: 'Miguel Tremblay · Wikimedia Commons · CC0',
    source: 'https://commons.wikimedia.org/wiki/File:Snail_eating_a_leaf.ogg',
    maxSecond: 42
  },
  butterfly: {
    name: '나비',
    title: '꽃에 내려앉은 나비',
    description: '꽃에 앉아 있는 나비의 몸과 날개 움직임을 살펴보세요.',
    opening: '나비가 꽃에 앉아 있을 때 어느 부분이 움직일까요?',
    alt: '꽃에 내려앉은 나비의 모습',
    credit: 'AerobicFox · Wikimedia Commons · CC0',
    source: 'https://commons.wikimedia.org/wiki/File:Pipevine_Swallowtail_feeding_and_resting.ogv',
    audio: true,
    maxSecond: 25
  },
  jellyfish: {
    name: '해파리',
    media: 'video',
    title: '물속을 움직이는 해파리',
    description: '해파리가 이동할 때 몸의 모양이 어떻게 달라지는지 살펴보세요.',
    opening: '해파리가 움직일 때 어느 부분의 모양이 달라질까요?',
    alt: '물속을 헤엄치는 해파리의 모습',
    credit: 'Gh5046 · Wikimedia Commons · 퍼블릭 도메인',
    source: 'https://commons.wikimedia.org/wiki/File:Chrysaora_quinquecirrha-Sea_nettle_(jellyfish).ogv',
    maxSecond: 27
  }
}
