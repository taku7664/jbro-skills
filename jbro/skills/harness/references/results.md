# 검사 결과 기록 형식

독립 기준을 확정한 다음 실행한 결과를 단계별 UTF-8 JSON 한 파일에 모읍니다. 같은 파일에 서로 다른 단계의 결과를 섞지 않습니다. 아래 값은 형식 예시입니다.

```json
{
  "version": 1,
  "route": "goal/modal",
  "stage": "roles",
  "revision": "build-1",
  "fingerprint": "<실행 전 단계 지문>",
  "results": [
    {"id":"correct","target":"item-modal","kind":"normal","status":"PASS","actual":"paper"},
    {"id":"swap","target":"item-modal","kind":"mutation","status":"REJECT","actual":"wrong-role"},
    {"id":"restore","target":"item-modal","kind":"recovery","status":"PASS","actual":"paper"}
  ]
}
```

- `route`와 `fingerprint`는 해당 요청의 출력과 일치해야 합니다. `actual`에는 검사기의 실제 관찰값을 문자열·숫자·불리언으로 기록합니다. 기대값을 결과로 복사하지 않습니다.
- 정상·복구는 PASS, 거부 사례는 REJECT와 예상 거부 코드가 일치해야 합니다. 오류 종료·시간 초과·미실행·다른 오류는 성공이 아닙니다. 누락·추가·중복 행이 있으면 재사용하지 않습니다.
- 기준에 `artifacts`를 지정했다면 결과 JSON에도 `artifacts` 객체를 추가합니다. 키는 증거 폴더 기준 원본 경로, 값은 해당 파일의 소문자 SHA-256입니다. 빈 파일과 결과 JSON 자체는 원본으로 쓸 수 없습니다.
- `completed`의 예시는 다음과 같습니다. `proof.hash`는 저장한 결과 JSON의 원본 바이트 기준 소문자 SHA-256입니다.

```json
{"revision":"build-1","completed":{"roles":{"fingerprint":"<실행 전 단계 지문>","proof":{"file":"roles.json","hash":"<결과 파일 SHA-256>"}}}}
```

이 도구는 제출 자료와 기준을 대조합니다. 시험 수행 사실과 판정 근거의 독립성은 신뢰할 수 있는 실행 로그·원본과 별도로 확인합니다. 기존 텍스트 파일이나 PASS 문구만 있는 결과는 재사용하지 않습니다.
