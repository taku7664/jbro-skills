# 검수 기준과 결과 대조

실행 경로가 맞는지와 실제로 작업을 완료했는지를 따로 판정합니다. 경로표가 없는 목표는 [GOAL 검수](goal.md)를 사용합니다.

## 먼저 정할 것

[검수표 예시](../templates/checks.json)의 단계별 `evidence`를 확인합니다. 관리 중인 프로젝트에서는 [독립 검수 기준](contracts.md)의 `expect.evidence`에 단계 ID별로 같은 형식을 넣습니다. 실행 중 전달한 `expect`로 근거 기준을 대체할 수 없습니다.

- `oracle`에는 승인한 원본·독립 계산·대조 표본을 적습니다. `inputs`는 프로젝트 루트 기준으로 대상 파일과 검사기 경로를 적습니다. `artifacts`를 지정하면 증거 폴더의 원본 이미지·실행 로그까지 지문으로 대조합니다.
- `targets`는 이번 단계에 포함한 전체 대상 ID입니다. 별도 확인은 `outside`에 ID와 합의된 제외 사유를 남깁니다. 미구현이라는 이유만으로 필수 대상을 빼지 않습니다.
- `checks`의 각 항목에 유일한 ID, 대상, 종류, 독립 기대값을 넣습니다. 일반 작업 `standard`는 대상마다 정상 대조군 `normal`을 둡니다. 고위험 `high`는 `negative` 또는 `mutation`도 필요합니다. 검증기 제작·변경은 `validator`로 정하고 모든 대상에 `mutation`을 둡니다.
- 거부 사례에는 정상 대조군 `control`과 결함 `fault`, 구체적인 거부 코드 `expected`가 필요합니다. 결함 주입마다 동일한 정상 대조군과 해당 결함 ID를 가리키는 `recovery`를 둡니다. 정상 → 결함 → 복구를 같은 버전에서 시험합니다.

## 완료와 재개

1. `node scripts/project.js simulate ROOT`에 요청, 환경과 비어 있지 않은 대상 버전 `revision`을 넣습니다. 단계별 `fingerprint`를 확보합니다. `routeVerified`는 독립 기준과 실행 경로의 일치만 표시합니다.
2. [실제 결과 형식](results.md)에 맞춰 실행 근거를 기록합니다. `node scripts/project.js verify ROOT PROOF_DIR`에 앞의 입력과 `completed`를 전달합니다. 증거 폴더를 생략하면 프로젝트 루트를 씁니다. 명령은 검수 결과를 읽기만 합니다.
3. `verified`가 참인 경우에만 모든 필수 단계의 근거 대조가 끝납니다. `reopened`와 `next`로 다시 확인할 범위를 정합니다. 새 반례는 `invalidated`에 해당 단계 ID 배열로 전달하고 이전 판정과 사유를 남깁니다. 원인이 해결될 때까지 해당 근거를 완료 목록에서 제외합니다.
