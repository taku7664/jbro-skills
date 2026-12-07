---
name: jbro-harness-pr
description: PR 게시 전 점검, 독립 코드 리뷰, 보안 검토, 엣지·실사용 테스트에 사용합니다. 단순 PR 문구 작성은 제외합니다.
---

# 변경 검토

## 공통 원칙

저장소 지침과 요청 범위를 먼저 확인합니다. 검토만 요청받았다면 코드와 테스트 파일을 수정하지 않고 결과와 개선안을 보고합니다. 사용자가 금지한 시험은 실행하지 않으며, 확인하지 못한 범위를 밝힙니다.

## 작업 선택

- PR 점검·게시 요청은 [검증 수준](references/levels.md)에서 시작합니다. [분류 도구](scripts/verify-status.js)는 입력한 범위의 최고 수준을 계산합니다.
- 전체 검증은 [진행 순서](references/full.md)와 [보고 양식](templates/report.md)을 사용합니다. [검사 도구](scripts/verify-status.js)로 보고서 구조와 검증 대상을 확인합니다.
- 코드 리뷰만 요청하면 [코드 리뷰](references/code-review.md)를, 보안 검토 요청이나 관련 변경에는 [보안 지침](references/security.md)을 읽습니다.
- 예외 상황과 잘못된 입력은 [엣지 테스트](references/edge-test.md)를, 실제 사용 과정은 [실사용 테스트](references/usage-test.md)를 따릅니다.
- 독립 검토는 해당 기준만 적용하고 PR용 변경 목록과 보고서는 생략합니다. 게시할 때는 모든 수준에서 [게시 기준](references/publish.md)을 확인합니다.
