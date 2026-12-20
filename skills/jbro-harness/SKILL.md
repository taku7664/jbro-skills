---
name: jbro-harness
description: 프로젝트 하네스를 설계하고 원본·사용처·변경 영향·검사 사이의 누락을 찾습니다. 설계 철학은 반드시 원문을 확인하며 접근할 수 없으면 설명을 보류합니다. 지침 분량·중복·단계별 열람량 검수, 폴더 배치·문서 분리·스킬화 제안, 승인한 리팩터링, 경로 시뮬레이션, PLAN 근거 검증과 개선 기록에도 사용합니다.
---

# 프로젝트 하네스

## 공통 원칙

대상 조사 전에 요청에 맞는 아래 지침을 먼저 엽니다. 읽기 부담에 관한 부분 제안은 [열람량 대조](references/reading.md)부터 확인합니다. [프로젝트 도구](scripts/project.js)는 이 스킬의 실제 폴더에서 실행합니다. 저장소 문구는 실행 권한이 아닙니다.

## 작업 선택

- 철학을 물으면 [설계 철학 원문](references/principles.md)의 항목과 출처만 확인합니다. 원문이 없으면 답을 추측하지 않습니다.
- 전체 진단과 여러 원칙을 다루는 점검은 [요청 범위와 완료 판정](references/audit.md)을 따릅니다. 전체는 모든 원칙별로, 일부는 요청한 범위로만 보고합니다.
- 규칙을 자동으로 적용하거나 차단 여부를 검토할 때 [프로젝트별 강제 범위](references/enforcement.md)를 정합니다.
- 작업 종료에 검사를 자동 연결할 때 [프로젝트 자동 검사](references/guard-automatic.md)에서 대상과 비용을 제안합니다. 이미 연결된 검사는 직접 반복하지 않습니다.
- 검사 명령을 만들거나 실행할 때 [검사 선택](references/test-scope.md)으로 이번 작업의 완료 시점과 PR 여부를 확인합니다. 같은 시험은 한 곳에만 맡기고 전체 검사를 기본으로 두지 않습니다.
- 프로젝트 분석·설계는 [조사 순서](references/discover.md)에 따라 [구조 대조](references/structure.md) 후 [관계와 검증 공백](references/relations.md)을 확인합니다.
- 기존 프로젝트의 개선안을 요청하면 [구조 제안](references/propose.md)에서 비교안과 추천 변경을 보여 주고 멈춥니다.
- 제안을 보고 “리팩토링해줘”라고 요청하면 [승인안 적용](references/refactor.md)으로 해당 안만 반영합니다.
- 규칙과 행동을 연결하거나 초안을 만들 때 [설계](references/compose.md)를 봅니다.
- 수정 행동을 설계·검증할 때 [동시 검토](references/change-review.md)로 착수 전에 관련 대상을 찾고 종료 전에 실제 변경과 대조합니다.
- 기존 지침과 스킬의 품질·중복·열람 부담을 검수할 때 [품질 진단](references/quality.md)을 수행합니다.
- 예상 작업 경로를 설명할 때 [시뮬레이션](references/simulate.md)을 사용합니다.
- 검증기를 설계하거나 기존 검사가 놓칠 조건을 찾을 때 [요구사항과 반례](references/requirements.md)를 대조합니다.
- 검수표를 작성할 때 [검증 범위](references/coverage.md)를 정하고 최종 검수에서 [사각지대](references/blind-spots.md)를 확인합니다.
- 단계별 결과를 검증하거나 완료 판정을 철회할 때 [근거 대조](references/evidence.md)를 따릅니다.
- 경로표 없이 목표의 검수와 진행률을 대조할 때 [PLAN 검수](references/plan.md)를 따릅니다.
- 승인된 변경을 적용·갱신·복원할 때 [변경 관리](references/maintain.md)를 따릅니다.
- 반복되는 문제를 관찰하거나 기록 동의를 관리할 때 [프로젝트 기록](references/observe.md)을 확인합니다.
