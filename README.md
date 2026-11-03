# jbro-harness

Codex의 공통 작업 지침을 배포하고, 기존 사용자의 전역 지침을 검토하며 이전하기 위한 플러그인입니다. 이후 선택형 훅을 추가할 수 있도록 플러그인 형식으로 시작합니다.

## 현재 범위

- `plugin.json`: 플러그인 식별 정보와 셋업 스킬 연결
- `skills/setup/SKILL.md`: 기존 전역 지침을 검토하고 이전하는 절차
- `templates/AGENTS.md`: 공통 지침과 빈 사용자 설정·개선 지침
- `templates/MISTAKES.template.md`: 전역 지침과 함께 설치할 실수 기록 양식
- `.githooks/commit-msg`: 이 저장소의 커밋 제목 형식 검사
- `.github/ISSUE_TEMPLATE/`: 버그 신고와 기능 요청 양식
- `.github/pull_request_template.md`: What·Why·How·Opinion PR 본문 양식
- `skills/jbro-harness-pr/`: 코드 리뷰·엣지 테스트·실사용 테스트를 분리한 PR 검증 스킬
- `skills/jbro-harness-issue/`: 이슈 제목·필수 본문·중복 여부를 확인하는 게시 전 스킬
- `hooks/`: 전역 `AGENTS.md`에 대한 에이전트의 직접 수정 호출을 막는 선택형 Codex 훅
- `claude/`: 같은 기능의 Claude Code 플러그인 (아래 「Claude Code」 참고)
- `.claude-plugin/marketplace.json`: Claude Code에서 이 저장소를 마켓플레이스로 추가할 때 읽는 목록

현재 셋업 스킬은 절차 안내입니다. 자동 마이그레이션 명령과 MCP 서버는 아직 없습니다. 플러그인을 설치해도 전역 `AGENTS.md`가 자동으로 바뀌지 않습니다.

## 전역 지침 보호

`hooks/hooks.json`은 Codex의 `PreToolUse` 훅입니다. 사용자가 훅 정의를 검토하고 신뢰해 활성화하면, 지원되는 도구 호출에서 전역 `AGENTS.md`를 직접 수정하려는 입력을 거부합니다. 단순 조회는 통과시킵니다. 기록 승인만으로 개선 지침을 수정하지 못하도록 하는 보조 장치입니다.

훅은 대화 속 승인 여부를 판별하지 못합니다. 사용자가 실제로 수정하라고 요청했더라도 보호 중인 파일은 도구로 직접 바꿀 수 없습니다. 에이전트는 변경안을 보여 주고 사용자가 직접 적용하도록 하거나, 사용자가 훅 설정을 명시적으로 바꾼 뒤 작업해야 합니다. 이 훅을 끄거나 신뢰하지 않으면 보호가 적용되지 않습니다. 일부 도구 경로와 간접 파일 쓰기는 훅이 놓칠 수 있으므로 운영체제 수준의 접근 제어로 보지 마세요. 다른 파일의 작성·수정은 이 훅의 보호 대상이 아닙니다.

로컬에서 직접 쓰려면 기존 `~/.codex/hooks.json`의 `PreToolUse`에 `hooks/hooks.json`과 같은 항목을 추가하고, `commandWindows`가 이 저장소의 `hooks/protect-global-instructions.js`를 가리키게 하세요. 기존 훅 정의를 보존하고 Codex가 표시하는 신뢰 확인을 거쳐야 합니다. 플러그인 훅이 포함된 패키지는 현재 Codex 데스크톱 수동 설치 범위에서 사용합니다.

## Git 훅

커밋 훅은 제목이 `feat`, `fix`, `refactor`, `chore`, `docs` 중 하나의 접두어와 `: `로 시작하고, 내용이 비어 있지 않으며, 마침표로 끝나지 않는지 확인합니다. 무엇을 왜 바꿨는지, 비밀값 포함 여부, 빌드·테스트 결과는 자동 판정하지 않으므로 커밋 전에 직접 확인하세요.

이 저장소에서 훅을 사용하려면 `git config --local core.hooksPath .githooks`를 실행하세요. 기존에 `core.hooksPath`를 설정했다면 덮어쓰기 전에 현재 훅을 확인하세요. 이 설정은 로컬 저장소에만 적용되며, 플러그인 설치 시 다른 저장소의 훅을 바꾸지 않습니다.

## 이슈 양식

버그 신고와 기능 요청을 분리했습니다. 제목은 커밋처럼 `종류: 내용`으로 적습니다. 버그는 `bug: 잘못된 접두어로 커밋이 통과함`, 기능 요청은 `feat: 전역 지침 이전 결과를 미리 보여 줌`처럼 씁니다. 양식을 선택하면 접두어가 미리 채워지지만, GitHub 양식만으로 제목 형식을 강제하지는 않습니다. 버그에는 실제·기대 동작과 재현 방법을, 기능 요청에는 해결할 문제·원하는 결과·완료 기준을 필수로 받습니다.

에이전트가 이슈를 게시할 때는 `jbro-harness-issue`로 같은 저장소의 기존 이슈를 검색하고, 게시할 제목·본문에 `node skills/jbro-harness-issue/scripts/verify-issue.js --title "<제목>" --body-file <본문 파일>`을 실행합니다. 스크립트는 필수 칸을 확인하며 중복 검색이나 내용의 사실성은 판정하지 않습니다.

## PR 양식과 검증

PR 제목도 커밋과 같은 `feat`, `fix`, `refactor`, `chore`, `docs`의 `종류: 내용` 형식을 사용합니다. PR 본문은 What·Why·How·Opinion으로 작성합니다. `jbro-harness-pr` 스킬은 변경 지도부터 코드 리뷰·엣지 테스트·실사용 테스트까지 각각의 근거와 통과 여부를 기록합니다. 화면이 없는 프로젝트는 CLI·API·라이브러리·문서의 공개 사용 경로로 실사용 단계를 진행합니다.

에이전트가 PR을 생성·게시할 때는 배포용 `AGENTS.md` 지침에 따라 게시 직전에 `jbro-harness-pr`을 실행합니다. 보고서는 `skills/jbro-harness-pr/templates/report.md`를 복사해 작성하고 `node skills/jbro-harness-pr/scripts/verify-status.js <보고서 경로>`로 구조·ID 대응·UI 캡처 경로를 검사합니다. 검사가 실패하거나 검증 뒤 diff가 바뀌면 게시 전에 다시 확인합니다. 이 검사는 실제 검증 내용의 정확성까지 판단하지 않습니다. 사람이 GitHub에서 직접 여는 PR에는 이 스킬이 자동 실행되지 않습니다.

## 배포 방향

우선 Codex 데스크톱에서 수동으로 설치하는 플러그인을 목표로 합니다. 플러그인 훅은 실제 용도가 정해진 뒤 별도로 추가하고, 사용자가 해당 정의를 검토해 신뢰하도록 합니다. 공개 플러그인 디렉터리 배포가 필요해지면 플러그인 훅 없는 구성을 따로 검토합니다.

기존 지침 이전 도구는 원본 백업, 중복·명백한 충돌의 자동 정리, 변경 미리보기, 모호한 충돌의 사용자 검토, 반복 실행 시 중복 방지를 갖춘 뒤 제공합니다.

## Claude Code

`claude/`는 Claude Code 전용 플러그인입니다. Codex용 파일은 그대로 두고 따로 둡니다. Claude Code는 플러그인을 캐시 폴더에 복사해 설치하므로, 스킬의 검사 스크립트와 템플릿도 `claude/` 안에 사본으로 들어 있습니다. 공용 스크립트를 고치면 두 사본을 함께 고칩니다.

| Codex | Claude Code |
| --- | --- |
| `plugin.json` | `claude/.claude-plugin/plugin.json` |
| `skills/setup` (전역 `AGENTS.md`) | `claude/skills/setup` (전역 `CLAUDE.md`, 사용자가 `/jbro-harness:setup`으로만 실행) |
| `skills/jbro-harness-pr`, `skills/jbro-harness-issue` | `claude/skills/` 아래 같은 이름 (`/jbro-harness:jbro-harness-pr`, `/jbro-harness:jbro-harness-issue`) |
| `templates/AGENTS.md` | `claude/templates/CLAUDE.md` |
| `hooks/hooks.json` (`~/.codex/AGENTS.md` 보호) | `claude/hooks/protect-global-instructions.settings.json` (`~/.claude/CLAUDE.md` 보호, 예시) |

설치는 Claude Code에서 다음 순서로 합니다.

```
/plugin marketplace add taku7664/jbro-harness
/plugin install jbro-harness@jbro-harness
```

로컬 클론에서 시험할 때는 `claude --plugin-dir <클론 경로>/claude`로 띄웁니다. 플러그인을 켜도 전역 `CLAUDE.md`는 바뀌지 않습니다. 지침 이전은 `/jbro-harness:setup`을 실행했을 때만 진행합니다.

보호 훅은 플러그인에 자동 등록하지 않습니다. Claude Code는 플러그인의 `hooks/hooks.json`을 켜는 즉시 적용하므로, 선택형으로 두려고 파일 이름을 바꿔 예시로만 둡니다. 쓰려면 `~/.claude/settings.json`의 `hooks.PreToolUse`에 예시 항목을 추가하고 명령 경로를 클론 경로로 바꿉니다. Codex 훅과 달리 Edit·Write 같은 파일 도구는 대상 경로만 봅니다. 그래서 전역 경로를 본문에 언급만 하는 문서는 막지 않습니다. 셸 명령은 명령 전체를 보고 단순 조회만 통과시킵니다. 스크립트를 거치는 간접 쓰기는 놓칠 수 있습니다.

테스트는 `node --test claude/hooks/*.test.js claude/skills/*/scripts/*.test.js`로 돌립니다.

`claude/` 안의 파일을 바꾸면 `claude/.claude-plugin/plugin.json`과 `.claude-plugin/marketplace.json`의 버전을 함께 올립니다. 버전이 같으면 `claude plugin update`가 새 내용을 받지 않습니다.
