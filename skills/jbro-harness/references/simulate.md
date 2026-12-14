# 하네스 검사와 요청 시뮬레이션

작업을 실행하지 않고 선택할 문서와 종료점을 확인합니다. 루트는 절대 경로, 입력은 UTF-8 JSON 표준 입력입니다.

여러 요청은 한 번의 simulate에 `{"environment":"claude","cwd":"docs","cases":["요청 A","요청 B"]}`처럼 전달합니다. simulate와 check의 공통 environment·cwd·conditions·revision은 항목별로 재지정할 수 있습니다. 상세 문서나 전체 경로 목록을 먼저 펼치지 않습니다.

1. 실제 선택 결과를 보기 전에 요청별 필수 자료, 제외할 자료, 단계와 종료점을 작성합니다. “검사만”과 “수리 후보 제작”처럼 경계가 다른 사례를 쌍으로 둡니다.
2. `node scripts/project.js simulate ROOT`에 `{"request":"커밋 메시지만 써 줘","environment":"codex","conditions":[]}`처럼 입력합니다. 환경은 codex 또는 claude, `cwd`는 선택적인 루트 상대 폴더입니다.
3. 등록된 문장과 일치하지 않으면 동사·대상·부정·인용과 승인 범위를 해석합니다. 반환된 후보 중 명확한 경우에만 `route`와 `reason`을 덧붙입니다. 결정이 갈리면 질문합니다. 조건은 현재 확인한 것만 넣습니다.
4. `expect`에 `include`와 `exclude`로 모듈 ID 목록, `stop`으로 종료점, 필요하면 `sequence`로 단계 ID 순서와 `maxFiles`로 추가 문서 수 상한을 줍니다. `node scripts/project.js check ROOT`에는 `{"tests":[...]}`로 여러 입력을 넘깁니다. 0은 확인한 범위 통과, 1은 확인 필요, 2는 실행 중단입니다.
5. 실제 작업을 재개할 때는 같은 입력의 `revision`과 `completed`에 단계별 `fingerprint`·`proof`를 넣습니다. 실제 결과의 유효성을 대조하고 유효한 근거만 전달합니다. `next` 단계까지만 읽습니다.

예측과 실제 세션을 구분합니다. 주입·추가 문서 크기는 추정치입니다. 개인 설정과 도구별 자동 주입은 새 세션에서 따로 확인합니다. 필요 없는 자료, 중복, 깨진 참조와 검수 누락을 원본에 연결해 보고합니다.
