# 변경 양식

프로젝트 루트 기준 상대 경로와 슬래시를 사용합니다. [예시 JSON](../templates/refactor.json)은 문서 한 절을 분리하고 그 절을 호출하는 스킬을 제안하는 경우입니다.

- `activities`는 [전환 판단](classify.md)용 근거입니다. `operations`에 실제로 적용할 항목만 넣습니다. 필요한 경우 `draft`에 [전체 모듈 설계](compose.md)를 추가합니다.
- `move`는 `from` 원본을 `to` 새 위치로 옮깁니다. 관리 모듈은 기능별 또는 루트의 `.jbro-harness` 안에 둡니다.
- `split`은 `from`의 중복되지 않은 `##` 절을 분리합니다. `parts`에 `heading`과 `to`를 지정합니다. 기존 위치에는 링크를 남깁니다. 루트 AGENTS.md의 수동 절을 분리하면 원문과 정확히 같던 CLAUDE.md도 `@AGENTS.md`로 바뀝니다. 이 차이도 제안에 포함합니다.
- `merge`는 `from` 경로 배열을 지정한 순서로 새 `to`에 합칩니다. 절 이름 충돌과 문서 메타데이터는 먼저 검토합니다.
- `dedupe`는 내용이 정확히 같고 상대 참조 의미도 같은 경우에만 `from`을 제거하고 `to`를 유지합니다. 고유한 내용 삭제는 자동화하지 않습니다.
- `skill`은 `name`, 한 줄 `description`, 최종 문서 `source`, `clients`를 지정합니다. codex는 `.agents/skills`, claude는 `.claude/skills`에 해당 원본만 가리키는 SKILL.md를 만듭니다. 기존 스킬을 덮어쓰지 않습니다.

관리 중인 문서를 분리하면 필수 문서로 연결합니다. `parts`의 `id`와 `kind`로 새 모듈을 지정할 수 있습니다. 검수 외의 조건부 문서는 `condition`에 조건 이름을 넣습니다. `comparison`의 전후 경로에서 필수 검수가 남았는지 확인합니다. `skillReview`에 기존 호출이나 근거 부족이 있으면 자동 추천에서 제외합니다.

일반 Markdown 상대 링크·이미지·절·참조 정의는 자동 조정합니다. 위키 링크, HTML, 가져오기 지시문, 소스 코드에서 경로를 사용하는지도 별도로 검색합니다. 해결되지 않은 참조가 있으면 해당 이동을 보류합니다.
