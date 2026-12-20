# 검수 기록 대조

전체 진단 완료를 확인하거나 기존 판정을 재검토할 때 사용합니다. 대상 밖에 보관한 원본 근거를 연결합니다. 새 파일 작성이 허용되지 않았다면 관찰과 미확인 범위만 보고합니다.

1. [진단](audit.md)의 각 원칙에 대해 아래 구조의 JSON 한 개를 만듭니다. `targets`에는 해당 행의 모든 페이지에서 직접 대조한 대상만 적습니다. `digest`는 해당 원칙의 입력과 검증기 지문입니다.
2. `node scripts/project.js accept ROOT PROOF_DIR`에 같은 진단 입력과 `"review":[{"id":"P1","file":"p1.json","hash":"실제 파일 SHA-256"}]` 형태로 모든 행을 전달합니다. 지문이 바뀐 원칙과 의존 결과만 다시 확인합니다.
3. `outcome.fullDiagnosis`는 전체 기록의 일치 여부입니다. 도구는 관찰의 진실성까지 판정하지 못합니다. 근거 원문과 반례를 대조해야 합니다. 문제 발견도 진단 결과입니다. `check`는 자동 점검, `verify`와 `verify-plan`은 지정 경로와 목표에 한정합니다.

```json
{
  "id":"P1","digest":"진단의 해당 지문","targets":["guide.md"],
  "source":"guide.md 3~18행","observation":"배포와 조회가 한 절에 섞임",
  "counterexample":"조회 요청에도 게시 단계가 선택됨",
  "status":"finding","next":"조회 종료점 분리"
}
```

`clear`는 확인 완료, `finding`은 문제와 `next`, `excluded`는 적용할 수 없는 이유 `reason`이 필요합니다. 모르는 결과를 제외로 돌리지 않습니다.
