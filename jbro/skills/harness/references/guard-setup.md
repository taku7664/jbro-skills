# 필요한 연결만 제안하고 복원하기

`TOOL`은 스킬의 `scripts/project.js`입니다. `ROOT`는 프로젝트 절대 경로, `STATE`는 미리 준비한 프로젝트 외부 전용 보관 폴더입니다. 정책은 UTF-8 JSON으로 표준 입력에 전달합니다.

## 조사와 제안

1. `node TOOL guard-plan ROOT`에 `{}`를 넣습니다. 설정·문서 후보·별칭·호출 위치를 확인합니다. `manual`은 정적 호출부를 찾지 못했다는 뜻입니다. `referenced`도 실제 실행 횟수를 보장하지 않습니다. 미확인·잘린 범위는 원문과 실행 기록을 대조합니다.
2. 규칙별로 원문 위치 `"source":{"file":"AGENTS.md","line":3}` 또는 사용자 결정 `"source":{"decision":"이 프로젝트에서 필요한 이유"}`을 연결합니다. 위반 시 손해, 실제 사용처, 기존 장치, 사람이 판단할 부분을 설명합니다. 원문 줄이 있다는 사실만으로 채택하지 않습니다.
3. 필요한 [커밋](guard-commit.md)·[호스트](guard-agent.md)·[PR](guard-ci.md) 규칙을 `{"rules":[],"selected":[]}`의 `rules`에 넣습니다. 선택한 ID만 `selected`에 넣어 다시 제안합니다. 한 실행 주체에 한 규칙을 사용합니다. 기존 장치가 충분하면 유지하고 새 연결은 제외합니다.
4. `rows`의 조건·실패 처리·예외·한계, `change`의 파일과 지문을 보여주고 멈춥니다. `inactive`는 새 연결 없음, `reuse`는 같은 파일 확인, `review`는 근거 부족·충돌입니다. 선택한 항목이 충돌하면 해당 안을 보류하고 남은 범위를 다시 제안합니다.

## 승인한 경우만

- 같은 입력으로 `node TOOL guard-apply ROOT DIGEST STATE --approved`를 실행합니다. `DIGEST`는 검토한 제안의 지문입니다. 플래그와 지문은 승인 자체를 증명하지 않습니다. 기존 설정이 들어간 백업은 공유하지 않습니다.
- 결과의 `backup`과 `backupHash`를 따로 보관합니다. 적용 뒤 `guard-plan`을 다시 확인하고 [독립 관찰 대조](guard-review.md)를 따릅니다. 선택 해제만으로 기존 설치를 지우지 않습니다.
- 해제는 `node TOOL guard-restore ROOT STATE BACKUP BACKUPHASH`로 먼저 대조하고 끝에 반환된 `digest`를 붙여 실행합니다. 최신 연결부터 되돌립니다. 후속 편집·미종료 세션이 있으면 보존하고 조정합니다. 부분 실패 시 복구 보류 파일을 확인합니다.
