# 설치와 사용 문제 해결

## 이전 버전에서 전환할 때

- 개인 지침에 예전 관리 구간이 있다면 먼저 파일을 백업합니다. 해당 구간의 시작·끝과 개인 수정 내용을 확인하고, 유지할 규칙은 실제 대상 저장소에만 옮깁니다. 기존 기록과 개인 선호는 보존하세요.
- Claude Code에서는 이전 플러그인과 새 `jbro` 플러그인이 함께 활성화돼 있는지 확인하세요. 새 버전에서 여섯 스킬을 확인한 뒤 이전 설치만 해제하세요. 공유 마켓플레이스와 개인 기록은 보존하세요.
- Codex에서 사용하지 않는 이전 연결은 정션의 실제 대상과 원본을 대조한 뒤 정션만 해제합니다. [현재 스킬 연결](install.md) 후 새 세션에서 목록을 확인하세요.
- 0.18.0부터 `jbro-codemap`의 이름이 `jbro-code-manager`입니다. 프로젝트의 `codemap.json`과 `codemap-baseline.json`은 `code-manager.json`과 `code-manager-baseline.json`으로 바꾸고, 개별 연결은 [새 이름으로 다시 연결](install.md)하세요.
- 0.19.0부터 `jbro-code-manager`는 고도의 `##`과 C#의 `<summary>` 대신 주석의 `@class`, `@func` 같은 헤더를 읽습니다. `code-manager.json`에 `language`가 있는 프로젝트는 예전 형식이라는 안내가 나오고 검사가 멈춥니다. “예전 형식의 주석을 새 헤더로 바꿔 줘”라고 요청하거나, 바꾸기 전까지는 프로젝트에 복사해 둔 예전 도구를 그대로 쓰세요.
- 0.20.0부터 `jbro-code-manager`의 도구는 Node.js가 아니라 Python 3.10 이상으로 실행합니다. 헤더, `code-manager.json`, `code-manager-baseline.json`은 그대로 씁니다. 프로젝트에 도구를 복사해 두었다면 그 폴더를 지우고 새 `scripts`와 `templates`를 복사한 뒤, CI와 자동 검사 파일의 명령을 `python tools/code-manager/scripts/code_manager.py check .`처럼 바꾸세요.

## 스킬이 안 보이거나 참고 문서를 못 읽을 때

사용 중인 프로필의 스킬 폴더와 실제 정션 대상을 확인합니다. Claude Code의 비대화형 시험에서는 하위 작업 폴더를 열었더라도 프로젝트 루트와 스킬의 실제 원본 폴더가 필요할 수 있습니다. 두 경로가 맞으면 해당 세션에서만 `claude --add-dir "$projectRoot" "$source"`로 지정합니다. 상위 사용자 폴더 전체를 열지 마세요.

## 적용이나 복구가 멈췄을 때

초안 이후 바뀐 파일, 서로 다른 수동 지침, 깨진 참조를 먼저 대조합니다. 동시 편집은 보존하고 확인한 차이로 미리보기를 다시 만드세요. 복구할 때는 적용 당시의 백업과 지문이 필요합니다. [프로젝트 사용 안내](project.md)
