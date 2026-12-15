# 짧은 규칙과 행동 설계

프로젝트의 [조사 결과](discover.md)에서 확인한 행동과 공통 기준을 사용합니다. 프로젝트에 이미 있는 문서는 경로로 연결합니다. 새로 작성할 때는 독립적으로 판단하거나 검수할 일만 나눕니다. 입력은 [예시](../templates/example.json)를 참고해 전체 설계를 JSON 한 개로 작성합니다. 예시 정책을 근거 없이 이식하지 않습니다.

- [독립 검수 기준](contracts.md)에 따라 초안의 `expectations`를 먼저 정합니다. 조건부 단계와 실패 복귀도 이 기준으로 검토합니다. 검사기를 설계할 때 [요구사항별 반례](requirements.md)를 먼저 찾습니다. 완료를 자동으로 대조할 단계는 [근거 기준](evidence.md)을 추가합니다.
- `modules`의 항목은 소문자·숫자·붙임표로 된 고유 `id`, `title`, `kind`를 가집니다. 기존 파일이면 `source`에 루트 기준 Markdown 경로를 씁니다. 본문은 복사하지 않습니다.
- 새 문서에는 목적 `purpose`, 적용 범위 `scope`, 인접 업무 안내 `exclude`, 본문 `body`를 씁니다. 기준과 이유는 rule, 할 일은 action, 판정은 check, 형식은 reference입니다. reference를 제외하고 `check`에 검수나 위반 시 처리를 적습니다.
- 생성 위치는 기본적으로 `.jbro-harness/ID.md`입니다. 새 모듈의 `location`에 `.jbro-harness/rules/security.md`나 `plugins/rig/.jbro-harness/actions/inspect.md`를 지정할 수 있습니다. 기존 자료는 `source`로 연결하고 이미 관리 중인 파일은 [이동 절차](refactor.md)를 사용합니다.
- 여러 단계를 독립적으로 재개해야 하면 workflow의 `steps`에 단계 ID를 순서대로 둡니다. step에는 `input`, `output`, `recover`를 더합니다. 단계마다 검수와 다음 조건을 구분합니다.
- `need`는 지금 필수인 ID 목록, `optional`은 조건 이름별 ID 목록, `related`는 참고·복귀 목록입니다. 다음 단계나 관련 없는 행동은 필수로 연결하지 않습니다.
- `required`에는 밖으로 빼면 안 되는 공통 규칙 ID만 둡니다. `routes`에는 행동별 ID, 사용자 발화 예시 `requests`, 순서가 있는 `actions`와 종료점 `stop`을 둡니다. 복합 요청에서 승인 범위를 확대하지 않습니다.
- 수정 행동의 본문에는 [동시 검토](change-review.md)의 착수·종료 절차를 연결합니다. 실제 변경 사례에서 찾은 조건과 대상만 해당 행동에 배치하고 누락·불필요한 수정 양쪽을 시험합니다.
- `AGENTS.md`에는 짧은 선택표를 두고 `CLAUDE.md`에는 `@AGENTS.md` 한 줄만 둡니다. 두 파일에 고유한 본문이 있으면 먼저 서로 다른 부분을 보여주고 보류합니다.

`node scripts/project.js preview ROOT`에 UTF-8 표준 입력으로 초안을 넘깁니다. 경고와 [적용 범위](maintain.md)를 확인합니다. 문서 하나에 여러 목적이 섞이지 않았는지 직접 검토합니다.
