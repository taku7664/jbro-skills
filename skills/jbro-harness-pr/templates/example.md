# PR 전체 검증 보고서 작성 예시

가상의 CLI 변경을 검토한 예시입니다. 경로와 결과는 설명용입니다.

## 검증 대상

- 기준 브랜치: refs/remotes/origin/main
- 기준 SHA: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
- HEAD SHA: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
- 변경 SHA256: cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc
- 하네스 버전: 0.3.0
- 검증 시각: 2026-01-01T00:00:00.000Z

## 변경 목록

| ID | 종류 | 대상 | 방식 | 근거 |
| --- | --- | --- | --- | --- |
| M1 | 사용 | 설정 조회 명령 | CLI | src/status.js:14 |

## 코드 리뷰

| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 조회 시 파일을 생성하는 호출이 없는지 확인함 | src/status.js:14~28 | - |

## 엣지 테스트

| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 빈 폴더에서 조회 후에도 파일이 0개임 | node --test test/status.js 실행, 1건 통과 | - |

## 실사용 테스트

| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 설정 파일이 없을 때 빈 목록을 출력함 | node src/status.js 실행, 출력 [], 종료 코드 0 | - |

## 지적과 검토 의견

| 위치 | 문제 | 근거 | 필수/권장 | 조치·판단 |
| --- | --- | --- | --- | --- |
| - | 없음 | - | - | - |
