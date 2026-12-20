---
name: jbro-plan
description: /jbro:plan 또는 아이디어를 구체화하고 대안과 작업 순서를 정할 때 사용합니다. 요청에 따라 PLAN.md와 단계별 실행 문서를 작성하고, 검수 결과를 갱신하거나 이전 계획을 이어 갑니다.
---

# 아이디어에서 계획까지

## 공통 원칙

한 문장으로도 시작합니다. [설계 철학](references/principles.md)을 먼저 읽고, 요청한 결과에 필요한 절차만 따릅니다. 답변 전 일곱 원칙을 대조하되 사용자에게는 결정에 필요한 내용만 전달합니다. 철학만 물으면 원문만 확인하고, 원문이 없으면 추측하지 않습니다.

## 작업 선택

- 조사 전과 재개 시 숨은 가정부터 찾습니다. 미정인 조건은 [질문 기준](references/questions.md)으로 판단하고 답변 전에 빠뜨린 결정과 불필요한 질문을 확인합니다.
- 새 계획은 [조사 범위와 종료점](references/handoff.md)을 확인하고, 조사 생략 요청이 없으면 jbro-reference를 호출합니다.
- [요구사항과 대안](references/plan.md)을 검토하고 기본 계획은 채팅으로 전달합니다.
- 여러 조건이 있거나 검증 도구를 계획하면 [요구사항별 반례 도출](references/failure-modes.md)을 먼저 합니다.
- 완료 기준을 정할 때 [성공·실패 사례와 검수 범위](references/acceptance.md)를 구분합니다.
- 문서 작성·갱신·재개는 [실행 절차](references/workflow.md)를 따릅니다. 기존 결정과 유효한 근거를 재사용합니다.
- 문서가 필요하면 [전체 계획](templates/PLAN.md), [단계](templates/phase.md), [조사 기록](templates/RESEARCH.md) 중 필요한 양식만 씁니다.
- 단계 완료를 검토할 때 [인수와 철회](references/phase-review.md)를 확인합니다. 고위험 작업은 [검수 범위](references/coverage.md), 검증 도구는 [결함 주입](references/mutation.md)을 대조합니다.
