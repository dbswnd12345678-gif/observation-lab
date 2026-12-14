# 관찰 학습

대학생 대상 생명과학 관찰 실습이다. 공작나비 사진, 벌 영상 또는 해파리 영상으로 자유 관찰을 시작하고, 관찰 코치의 질문을 받아 다시 본 내용을 기록한다. 유형별 관찰을 제출한 뒤 AI가 관찰 기록의 근거와 변화를 분석해 보고서를 작성한다. 보고서 화면에서는 제출한 유형별 마지막 기록을 함께 확인할 수 있다.

## 실행

Node.js 24 이상에서 `npm start`로 실행한다. 관찰 기록은 기본적으로 `data/records.sqlite`에 저장한다. Railway에서는 웹 서비스의 `/data` 볼륨을 사용한다.

- `OPENAI_API_KEY`는 웹 서비스의 서버 환경 변수로 설정한다.
- `OPENAI_MODEL`을 생략하면 `gpt-6.2-sol`를 사용한다.
- `OBSERVATION_DOCUMENTS`에는 OBS-01부터 OBS-05까지의 Markdown 내용을 `01`부터 `05`까지의 키로 담은 JSON을 gzip한 뒤 base64로 인코딩한 문자열을 넣는다. 이 변수는 웹 서비스에만 설정한다.
- AI 설정이 없으면 기록 제출과 보고서는 사용할 수 있고 AI 질문 버튼은 비활성화된다.
- 교사 화면은 `TEACHER_KEY`로 연다. 학생의 원문·진단 근거·전략·지원 강도와 문서 버전을 확인하고 답변의 적절성을 검토할 수 있다.

## 관찰 진행

첫 기록은 내용 힌트 없이 제출한다. 제출하면 다시 보기로 이동하고 첫 AI 발문을 자동 요청한다. 유형별 첫 발문과 이후 판정은 OpenAI Responses API에서 문서 조회 요청과 결과 생성으로 진행한다. 서버는 이전 목표, 달성 근거, 자료 조건을 확인하고, 정지 사진에는 시간 비교 전략을 적용하지 않는다. 이전 질문과 최신 학생 기록을 다음 요청에 직접 전달한다. 학생별 장기 기록은 기존 SQLite에 유지한다. 진행 중인 활동은 동일 브라우저 탭에서 새로 고침하면 이어갈 수 있다.

AI는 사진과, 영상에서 선택한 시점 및 대표 시점의 프레임을 학생 기록과 함께 참고한다. 서버는 FFmpeg로 영상 프레임을 추출하며 영상 전체나 오디오는 보내지 않는다. 로컬에서 영상 코칭을 사용하려면 FFmpeg를 설치한다. 보고서는 해당 활동에서 저장된 학생 문장을 근거로만 작성된다. 기록 진단은 학습용이며 연구용 최종 평가에는 교사의 검토를 사용한다.

## 관찰 자료

[달팽이 영상 · Miguel Tremblay · CC0](https://commons.wikimedia.org/wiki/File:Snail_eating_a_leaf.ogg), [나비 영상 · AerobicFox · CC0](https://commons.wikimedia.org/wiki/File:Pipevine_Swallowtail_feeding_and_resting.ogv), [해파리 영상 · Gh5046 · 퍼블릭 도메인](https://commons.wikimedia.org/wiki/File:Chrysaora_quinquecirrha-Sea_nettle_(jellyfish).ogv). 기본 과제는 [벌 영상 · J. M. Pearson · CC0](https://commons.wikimedia.org/wiki/File:Bees_on_flowers.webm)에서 관찰 대상 주변을 잘라 만든 사진과 짧은 영상이다. 달팽이 자료는 이전 기록에 대한 참조로 사용된다.

유형별 다시 보기에서는 단순·정성, 전체·부분, 비교, 정량, 시간의존적 관찰을 제공한다. Agent는 유형별 첫 발문과 후속 판정에서 학생 기록과 관찰 자료를 보고 Responses API 함수 호출로 필요한 교육 문서 절을 고른다. 서버는 선택된 절의 본문을 반환한다. 조회한 절 ID·제목·버전과 AI가 설명한 적용 이유는 교사 기록에 표시된다. 목표 달성 판정은 학생 문장의 인용 근거와 함께 저장한다. 시간에 따른 변화는 영상에서만 제공한다.

벌과 나비 영상은 원본 오디오를 재생한다. 해파리 원본에는 오디오 트랙이 없다. AI 관찰 확인은 사진 및 영상 프레임에 기반한다.

공작나비 사진은 [Helmmet의 10 Peacock eye (Aglais io)](https://commons.wikimedia.org/wiki/File:10_Peacock_eye_(Aglais_io).jpg)를 1400px 너비로 조정해 사용한다. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 공작나비는 사진, 벌과 해파리는 영상으로 해당 관찰을 진행한다.
