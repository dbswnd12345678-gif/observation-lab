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
  'monarch-life': {
    name: '제왕나비',
    media: 'video',
    title: '제왕나비의 변태',
    description: '부화 직후, 번데기 형성, 성충이 나오는 장면을 순서대로 살펴보세요. 같은 종의 서로 다른 개체를 촬영한 영상입니다.',
    opening: '변태의 각 단계에서 몸의 형태는 어떻게 달라지나요?',
    maxSecond: 179,
    videoNote: '세 원본을 편집한 무음 영상입니다. 표시되는 시간은 편집 영상의 재생 시점입니다.',
    chapters: [
      {start:0,title:'부화 직후',credit:'미국 어류·야생동물관리국 중서부 지역 · 퍼블릭 도메인',
        source:'https://commons.wikimedia.org/wiki/File:Recently_Hatched_Monarch_Caterpillar_(29033687816).webm'},
      {start:15,title:'번데기 형성',credit:'미국 어류·야생동물관리국 · Ryan Hagerty, Brett Billings · 영상 퍼블릭 도메인',
        source:'https://commons.wikimedia.org/wiki/File:Monarch_Caterpillar_Changing_to_Chrysalis.webm'},
      {start:71,title:'성충이 나오는 과정',credit:'Danmation · CC BY 3.0',
        source:'https://commons.wikimedia.org/wiki/File:Monarch_Butterfly_Emerging_from_Chrysalis.webm'}
    ]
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
  'lima-bean': {
    name: '리마콩',
    media: 'video',
    title: '리마콩의 발아와 생장',
    description: '흙 위와 아래를 함께 살펴보고, 리마콩의 뿌리, 줄기, 잎이 시간에 따라 어떻게 달라지는지 관찰하세요.',
    opening: '리마콩의 발아와 생장을 관찰해 보세요.',
    credit: 'David Marvin · Wikimedia Commons · CC BY 3.0 · MP4 변환 및 크기 조정',
    source: 'https://commons.wikimedia.org/wiki/File:Lima_Bean_Time_Lapse.webm',
    videoNote: '6일간 촬영한 타임랩스입니다. 재생 시각은 영상에서 장면을 찾는 기준입니다.',
    audio: true,
    maxSecond: 119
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

export function chapterAt(entry,time) {
  return Number.isFinite(time) ? entry.chapters?.findLast(chapter=>chapter.start<=time) : undefined
}

export function videoMoment(entry,time) {
  const chapter = chapterAt(entry,time)
  if (!chapter) return undefined
  const playbackTime = `${Math.floor(time/60)}:${String(time%60).padStart(2,'0')}`
  return {chapter:chapter.title,playbackTime,videoSecond:time,chapterSecond:time-chapter.start}
}
