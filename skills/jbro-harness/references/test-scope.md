# 검사 선택

검사 지침을 정리하거나 시험을 실행하기 전에 적용합니다. 이유만 묻는 질문은 지침과 이력만 조사합니다. 시험을 실행하지 않습니다.

검사를 배정하기 전에 [완료와 PR 시점](test-timing.md)을 결정합니다. 커밋 단계는 [비밀정보 검사 범위](enforcement.md)만 따릅니다. 테스트를 커밋 훅이나 커밋 직전·직후의 별도 명령으로 배정하지 않습니다.

전체 진단의 `tests.matches`는 지침의 인라인 명령과 GitHub Actions의 단일 행 실행에서 같은 파일을 호출하는 후보입니다. `unknown`은 직접 추적합니다. 예시·조건·버전이 다를 수 있으므로 일치만으로 기존 검사를 제거하지 않습니다. 다른 CI, 여러 줄 실행, 작업 폴더 변경은 원문에서 확인합니다.

1. 요청·변경 영역·현재 단계의 원문에서 필수 검사, 담당 환경과 순서를 먼저 적습니다. 기존 지침이 승인 범위를 넓혔다면 이력과 차이를 밝힙니다. 변경 전후 명령과 CI의 실제 설정, 건너뛰는 조건을 각각 확인합니다.
2. `node scripts/project.js test-scope ROOT`에 아래처럼 JSON을 보냅니다. `required`는 독립 기준, `lanes`는 실제 명령입니다. 프로젝트 코드는 실행하지 않습니다. `question`은 두 목록 모두 비웁니다. `targeted`는 관련 검사만, `acceptance`는 해당 단계에 정한 전수 대상만 담습니다.
3. `calls`에서 실제 파일, 별칭, 전후 훅과 앞 작업 성공 조건을 대조합니다. 순서 의존이 있다면 필수 행에 `afterSuccess`로 직전 ID를 적습니다. 독립 실행을 강제하려면 `null`입니다. 동적·실패 무시·알 수 없는 명령은 미확인입니다. 확인 목적으로 전체 묶음을 실행하지 않습니다.
4. `issues`가 있으면 좁은 명령을 제안하고 멈춥니다. 같은 검사는 한 곳에서만 맡습니다. PR 이후에는 해당 변경의 CI 결과를 확인합니다. CI 전용 검사를 PC에 복제하지 않습니다.
5. 같은 입력·환경·기준의 기존 결과는 `observed`에 `id, environment, revision, digest, status, evidence`로 연결합니다. `passed`와 원본 근거를 확인합니다. `skipped`는 통과가 아닙니다. `pending`과 `blocked`를 구분합니다. `schedule`은 환경별 남은 대상이며 실행 권한을 부여하지 않습니다. 별칭 재실행이 다른 시험까지 반복하면 개별 명령을 사용합니다.

```json
{
  "intent":"targeted","revision":"변경 지문","timing":"pr-now",
  "required":[
    {"id":"desktop","environment":"pc","command":"node desktop.js"},
    {"id":"docs","environment":"portable","command":"node docs.js"}
  ],
  "lanes":[
    {"environment":"pc","commands":["node desktop.js"]},
    {"environment":"ci","commands":["npm run docs"]}
  ]
}
```

실행 폴더는 `directory`로 지정하고 필수 명령은 루트 기준 파일을 적습니다. 검사 결과는 실행 기록의 대조입니다. 실제 검증은 [근거 원본](evidence.md)에서 확인합니다. 제안 시 같은 입력을 `testScope`로 포함합니다.
