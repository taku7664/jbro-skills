# 독립 검수 기준과 재개

실행 경로를 만들기 전에 사용자 요청과 프로젝트 근거로 예상 결과를 정합니다. 실행 결과에서 기대값을 복사하지 않습니다.

- [설계 예시](../templates/example.json)의 `expectations`에 요청별 `request`와 `expect`를 작성합니다. `include` 필수 문서 ID, `exclude` 금지 ID, `sequence` 단계 순서, `stop` 종료점을 명시합니다. 필요하면 `maxFiles`·`maxLines`·`maxChars`·`maxStageLines`로 추가 열람 상한을 지정합니다.
- 초안 적용 시 `.jbro-harness/expectations.json`을 별도로 저장합니다. 기존 기준은 실행 경로를 수정하면서 덮어쓰지 않습니다. 기준 자체를 변경할 때는 근거와 차이를 따로 검토합니다. 미등록 경로의 기본 검사는 구조 확인까지입니다.
- 검사만 요청한 경우와 수정 요청, 메시지만 작성하는 경우와 실제 커밋처럼 범위가 다른 사례를 쌍으로 둡니다. 경로가 없는 환경·조건 조합의 검증 여부를 구분합니다.
- `run`에는 먼저 실행할 워크플로 ID를 넣습니다. 문서 참고만 필요하면 `related`로 연결합니다. 단계의 `when`은 해당 조건에서 실행, `unless`는 해당 조건에서 생략, `recoverTo`는 실패 시 돌아갈 앞 단계 ID입니다. `conditions`와 실패한 단계 `failed`를 바꿔 양쪽을 확인합니다.
- 재개할 때 입력 `revision`과 완료 단계별 `completed`를 전달합니다. 각 항목에는 시뮬레이션 결과의 `fingerprint`와 `proof`를 둡니다. `proof.file`은 프로젝트 안의 비민감한 UTF-8 검수 근거 경로, `proof.hash`는 해당 파일의 SHA-256입니다. 근거가 바뀌거나 확인되지 않으면 그 단계부터 다시 확인합니다.
