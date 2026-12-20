# 자동 호출과 실제 결과 대조

[적용](guard-setup.md) 뒤 격리 표본에서 정상 → 결함 하나 → 복구 순으로 관찰합니다. 직접 검사기를 호출한 결과는 자동 차단 근거에서 제외합니다. 도구 호출 횟수와 실제 파일·커밋·상태 변화를 외부 관찰자가 대조합니다. 원문, 비밀, 세션 로그는 보관하지 않습니다.

1. 다시 `guard-plan`을 실행합니다. 선택한 각 규칙의 `binding`과 `routes`를 확인합니다. 별도로 정한 대상과 비교해 누락을 먼저 해결합니다.
2. 프로젝트 밖의 `PROOF`에 경로마다 `{id,route,binding,observer,cases}` 형식의 JSON을 둡니다. `observer`는 `git`, `host` 또는 `aggregate`입니다. 이벤트 대역과 실사용 환경은 별도로 기록합니다.
3. `cases`는 순서대로 세 건입니다. 각 건은 `{effect,calls:1,testCalls:0,trace,hash}`입니다. `effect`는 `allowed`, `denied`, `allowed` 순서입니다. 종료 알림은 가운데만 `notified`입니다. `trace`는 별도 관찰 파일의 상대 경로, `hash`는 해당 파일의 SHA-256입니다. 호출 수는 해당 규칙의 판정과 그 판정에서 시작한 테스트만 셉니다.
4. `observations.json`에 `{policy,records}`를 저장합니다. `policy`는 승인한 입력을 `JSON.stringify`한 UTF-8의 SHA-256입니다. `records`에는 각 경로의 `{id,route,file,hash}`를 넣습니다. 이 목록의 파일 지문은 관찰자가 따로 보관합니다.
5. 같은 정책을 표준 입력으로 `node TOOL guard-review ROOT PROOF INDEXHASH`를 실행합니다. 기록을 빼거나 바꾸면 그 경로와 의존 판정을 철회하고 `resume`에서 재개합니다. `consistent`는 기록과 현재 연결이 일치하는 수준입니다. 실제 실행 환경의 신뢰와 서버의 병합 차단은 별도로 보고합니다.

`auto/ID` 경로는 각 사례에서 해당 로컬 검사 호출 1회를 확인합니다. CI 전용과 `direct-runner`는 0회입니다. 자동 검사의 실패 사례에서는 [종료 코드](guard-automatic.md)를 확인합니다. 단순 알림이나 호스트의 추가 응답을 종료 실패로 기록하지 않습니다.
