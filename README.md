# 관찰 학습

초등학생용 생명현상 관찰 학습 웹앱. 달팽이·나비·해파리의 영상과 영상에서 추출한 사진으로 수업 열기, 자유 관찰, 전체와 부분, 비교와 수량, 시간에 따른 변화, 기록 검토, 규칙성 찾기, 정리와 보고서의 여덟 단계를 진행한다.

## 실행

Node.js 24 이상에서 `npm start` 후 http://localhost:3000 을 연다. 외부 모델 연결 없이 연습 모드로 실행할 수 있다. 로컬 교사 기록을 열려면 실행 환경에 `TEACHER_KEY`를 설정한다. 기록은 기본적으로 `data/records.sqlite`에 저장한다.

## Railway와 AnythingLLM

- 웹 서비스는 GitHub의 기본 브랜치를 배포하며 `/data`에 볼륨을 마운트한다. `TEACHER_KEY`는 Railway Variables에서 확인하거나 교체한다.
- AnythingLLM Docker 서비스에 `STORAGE_DIR=/app/server/storage`, `VECTOR_DB=lancedb`를 설정하고 같은 경로에 별도의 볼륨을 마운트한다.
- AnythingLLM 관리 화면에서 LLM 제공자 및 모델을 설정하고, 워크스페이스를 만든다. [연구 요약](research/observation-guide.md)과 사용 권한이 있는 원문을 업로드한 뒤 워크스페이스에 추가하고 임베딩한다. 벡터 DB는 LanceDB를 사용한다.
- AnythingLLM에서 API 키를 발급해 웹 서비스의 Railway Variables에 `ANYTHINGLLM_API_KEY`로 저장한다. `ANYTHINGLLM_WORKSPACE`에는 워크스페이스 slug, `ANYTHINGLLM_URL`에는 같은 Railway 환경의 내부 주소 `http://anythingllm.railway.internal:3001`을 설정한다.
- 웹앱은 AnythingLLM API의 query 모드로 요청하고 응답의 검색 근거를 표시한다. 검색 결과가 없으면 화면에 표시한다. 모델이나 데이터 연결을 확인하려면 피드백을 제출하고 검색 문서 제목과 발췌를 확인한다.

## 기록과 해석

학생 기록과 답변, 검색 발췌, 교사의 적절성 평가를 SQLite에 보관한다. 최근 20개의 피드백 요청에서 학생이 선택한 유형으로 다음 질문을 고른다. ID는 브라우저 쿠키에 연결되므로 브라우저를 바꾸거나 쿠키를 삭제하면 새 기록으로 시작한다. 공용 기기에서 학생을 구분하거나 학급 단위로 운영하려면 학생 로그인, 교사별 권한과 보존 기간을 추가해야 한다. 현재 교사 화면은 공유 교사 키로 최근 200건을 열고 평가하며, 학생은 개인 식별정보 없이 체험한다. AnythingLLM은 학생별 세션으로 검색·대화를 분리하며, 선택한 외부 모델에는 학생의 관찰 기록이 전달된다.

AI는 학생이 입력한 기록을 읽는다. 매체에서 실제로 일어난 사실은 학생과 교사가 다시 확인할 수 있다. 보고서의 관찰 유형과 객관성 설명은 수업 피드백이며 검증된 관찰력 점수가 아니다. Neo4j AuraDB는 현재 구조에 포함되지 않는다.

관찰 영상은 Miguel Tremblay의 [Snail eating a leaf](https://commons.wikimedia.org/wiki/File:Snail_eating_a_leaf.ogg)를 MP4로 변환한 것이며, 사진은 영상에서 추출한 프레임이다. 원본은 CC0로 공개되어 있다.

[관찰실 지도 지침](research/lesson-coaching.md)은 서버가 피드백과 보고서 요청마다 공통으로 전달한다. 기존 LanceDB 연구 자료는 질문과 관련된 연구 근거의 검색에 사용한다.

추가 관찰 자료는 [AerobicFox의 나비 영상(CC0)](https://commons.wikimedia.org/wiki/File:Pipevine_Swallowtail_feeding_and_resting.ogv)과 [Gh5046의 해파리 영상(퍼블릭 도메인)](https://commons.wikimedia.org/wiki/File:Chrysaora_quinquecirrha-Sea_nettle_(jellyfish).ogv)이다. 영상은 무음 MP4로 변환했고 사진은 각각 영상 프레임이다.

### 학생 이력 MCP

Railway에서 웹앱이 내부 주소의 `/mcp/observation`을 AnythingLLM에 등록한다. AnythingLLM API에서 이름은 `observation-history`로 표시된다. 연결이 준비된 경우 학생의 코칭 요청만 에이전트 모드로 보낸다. 교사 화면에서 이력 조회 여부를 확인할 수 있다. 이력 조회는 요청 중 유효한 일회용 접근 값과 서비스 간 인증을 요구하며, 해당 학생과 관찰 대상의 이전 기록만 읽는다. 활성화를 중단하려면 웹 서비스에서 `OBSERVATION_MCP_ENABLED=false`를 설정한다.
