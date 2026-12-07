---
name: setup
description: 사용자가 jbro-harness 설치 진단이나 전역 설정의 상태 조회·선택 적용·업데이트·해제 또는 고급 이전을 요청할 때 사용합니다. 일반 개발 작업은 제외합니다.
disable-model-invocation: true
---

# 전역 설정 관리

## 공통 원칙

설치나 일반 업무에서는 개인 지침을 변경하지 않습니다. 설정 요청의 대상과 선택한 항목을 확인합니다. 변경 내용을 먼저 보여 주고 승인받은 항목만 적용합니다.

## 작업 선택

- 설치본과 원본의 차이는 [진단 안내](references/doctor.md)를 읽고 [진단 도구](scripts/doctor.js)로 확인합니다.
- 상태 조회·선택 적용·업데이트·해제는 [설정 절차](references/manage.md)를 읽고 [관리 도구](scripts/manage.js)를 사용합니다.
- 기존 개인 지침을 비교하거나 통합해 달라고 명시한 경우에만 [고급 이전](references/migrate.md)을 사용합니다.
- 각 선택 항목의 실제 내용과 출처는 [항목 목록](references/modules.md)에서 필요한 문서만 읽습니다.
