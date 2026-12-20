# 검사 결과 기록 형식

독립 기준을 확정한 다음 실행한 결과를 단계별 UTF-8 JSON 한 파일에 모읍니다. 같은 파일에 서로 다른 단계의 결과를 섞지 않습니다. 아래 값은 형식 예시입니다.

```json
{
  "version": 1,
  "route": "plan/export",
  "stage": "records",
  "revision": "build-1",
  "fingerprint": "<실행 전 단계 지문>",
  "results": [
    {"id":"count","target":"report","kind":"normal","level":"execution","status":"PASS","actual":2},
    {"id":"short","target":"report","kind":"mutation","level":"execution","status":"REJECT","actual":"too-few"},
    {"id":"restore-short","target":"report","kind":"recovery","level":"execution","status":"PASS","actual":2},
    {"id":"long","target":"report","kind":"mutation","level":"execution","status":"REJECT","actual":"too-many"},
    {"id":"restore-long","target":"report","kind":"recovery","level":"execution","status":"PASS","actual":2},
    {"id":"sequence","target":"report","kind":"normal","level":"execution","status":"PASS","actual":"ab"},
    {"id":"swap","target":"report","kind":"mutation","level":"execution","status":"REJECT","actual":"wrong-order"},
    {"id":"restore-swap","target":"report","kind":"recovery","level":"execution","status":"PASS","actual":"ab"}
  ],
  "review": {
    "probe": "첫 행을 두 번 넣어 검사",
    "observed": "wrong-order로 거부",
    "outcome": "clear"
  }
}
```

- [검수 범위](coverage.md)를 지정한 경우에만 각 결과에 실제로 확인한 `level`을, 파일에 [독립 검토](blind-spots.md) 결과 `review`를 포함합니다. `probe`는 시도한 반례, `observed`는 실제 관찰, `outcome`은 허점이 없으면 `clear`, 발견하면 `gap`, 미확인은 `unknown`입니다. `clear`만 완료할 수 있습니다.
- `route`와 `fingerprint`는 해당 요청의 출력과 일치해야 합니다. `actual`에는 검사기의 실제 관찰값을 문자열·숫자·불리언으로 기록합니다. 기대값을 결과로 복사하지 않습니다.
- 정상·복구는 PASS, 거부 사례는 REJECT와 예상 거부 코드가 일치해야 합니다. 오류 종료·시간 초과·미실행·다른 오류는 성공이 아닙니다. 누락·추가·중복 행이 있으면 재사용하지 않습니다.
- 기준에 `artifacts`를 지정했다면 결과 JSON에도 `artifacts` 객체를 추가합니다. 키는 증거 폴더 기준 원본 경로, 값은 해당 파일의 소문자 SHA-256입니다. 빈 파일과 결과 JSON 자체는 원본으로 쓸 수 없습니다.
- `completed`의 예시는 다음과 같습니다. `proof.hash`는 저장한 결과 JSON의 원본 바이트 기준 소문자 SHA-256입니다.

```json
{"revision":"build-1","completed":{"records":{"fingerprint":"<실행 전 단계 지문>","proof":{"file":"records.json","hash":"<결과 파일 SHA-256>"}}}}
```

이 도구는 제출 자료와 기준을 대조합니다. 시험 수행 사실과 판정 근거의 독립성은 신뢰할 수 있는 실행 로그·원본과 별도로 확인합니다. 기존 텍스트 파일이나 PASS 문구만 있는 결과는 재사용하지 않습니다.
