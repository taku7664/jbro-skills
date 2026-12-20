# 필수 검사 분담과 PR 결과 집계

PR을 쓰면서 필수 결과를 모아야 하는 프로젝트만 [연결](guard-setup.md)합니다. `kind`는 `checks`입니다. `id`, `source`, 보호할 `branch`, 필수 상태 이름 `status`와 독립적으로 정한 `required` 목록을 입력합니다.

- 검사마다 `id`, `environment`, `issuer`, 발행자의 Ed25519 공개키 `publicKey`(PEM), 검사 파일 `tool`과 의존성을 포함한 경로 배열 `inputs`를 둡니다. [실행 시점](test-timing.md)을 정한 뒤 장치가 필요한 검사는 PC, 공통 검사는 CI에서 각각 한 번 담당합니다. 같은 ID를 여러 환경에 중복 배정하지 않습니다.
- 기존 명령 분담과 대조할 때만 [검사 선택](test-scope.md)의 입력을 `testScope`에 넣습니다. 발행자는 승인된 환경에서 실제 실행 결과를 확인한 뒤에만 서명합니다. 개인 키는 정책과 PR 코드에 제공하지 않습니다.

## 신뢰할 집계 작업에 제안할 순서

1. 보호된 기준본의 `.jbro-harness/guard/checks.cjs`를 `CHECK`로 사용합니다. 신뢰할 이벤트에서 실제 PR 커밋 ID `HEAD_ID`를 얻습니다. 해당 객체가 있는 저장소에서 `node CHECK HEAD_ID --plan`으로 요구 목록과 입력 지문을 구합니다.
2. 기존 결과 배열을 표준 입력으로 `node CHECK HEAD_ID --pending`에 전달합니다. 남은 `requested`만 각 환경에 맡깁니다. 위조·중복·오래된 결과가 있으면 원인을 확인합니다.
3. 결과는 요청 객체에 `status`, 증거 SHA-256 `proof`, Base64 `signature`를 추가합니다. 서명 대상은 `[policy,environment+"/"+id,issuer,revision,inputs,"passed",proof]`를 `JSON.stringify`한 UTF-8 바이트입니다.
4. 집계 작업은 항상 실행합니다. `node CHECK HEAD_ID`에 결과 배열을 전달하고 종료 코드 0과 `verified`를 모두 요구합니다. 계획과 집계는 검사를 실행하지 않습니다. 필수 결과가 누락되거나 건너뛰면 실패합니다.
5. 필수 상태와 발행 앱을 브랜치에 연결하고 우회 권한을 대조합니다. 집계기 교체·집계 자체 건너뜀·직접 푸시도 확인합니다. 이 도구는 원격 설정을 변경하지 않습니다. 실제 병합 거부를 관찰하기 전까지 서버는 미확인입니다.
