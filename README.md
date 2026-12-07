# jbro-harness

Codex의 공통 작업 지침을 배포하고, 기존 사용자의 전역 지침을 검토하며 이전하기 위한 플러그인입니다. 이후 선택형 훅을 추가할 수 있도록 플러그인 형식으로 시작합니다.

## 현재 범위

- `plugin.json`: 플러그인 식별 정보와 셋업 스킬 연결
- `skills/setup/SKILL.md`: 기존 전역 지침을 검토하고 이전하는 절차
- `templates/AGENTS.md`: 공통 지침과 빈 사용자 설정·개선 지침
- `templates/MISTAKES.template.md`: 전역에 설치하고 프로젝트 기록에도 쓰는 실수 기록 양식
- `.githooks/commit-msg`: 이 저장소의 커밋 제목 형식 검사
- `.github/ISSUE_TEMPLATE/`: 버그 신고와 기능 요청 양식
- `.github/pull_request_template.md`: What·Why·How·Opinion PR 본문 양식
- `skills/jbro-harness-pr/`: 변경 규모와 위험에 따라 간소·일반·전체 검증을 적용하는 PR 스킬
- `skills/jbro-harness-issue/`: 이슈 제목·필수 본문·중복 여부를 확인하는 게시 전 스킬
- `claude/`: 같은 기능의 Claude Code 플러그인 (아래 「Claude Code」 참고)
- `.claude-plugin/marketplace.json`: Claude Code에서 이 저장소를 마켓플레이스로 추가할 때 읽는 목록

현재 셋업 스킬은 절차 안내입니다. 자동 마이그레이션 명령과 MCP 서버는 아직 없습니다. 플러그인을 설치해도 전역 `AGENTS.md`가 자동으로 바뀌지 않습니다.

## 실수 기록 기준과 위치

당시 지침과 근거로 확인된 AI의 판단·실행·보고 오류만 기록 대상으로 삼습니다. 지시의 누락·모호함·충돌만으로 생긴 결과는 기록하지 않습니다. 기존 지침과 대화로도 해소되지 않고 결과에 영향을 주는 부분은 먼저 질문합니다. 당시 질문이 필요하다는 것을 알 수 있었는데도 AI가 임의로 결정했다면 그 판단 오류만 기록 대상으로 삼습니다.

프로젝트의 코드·자료·도구·절차에 묶인 사건은 해당 작업 트리의 Git 루트 `MISTAKES.md`에, 여러 프로젝트에 적용되는 판단·소통·권한 오류는 전역 지침 폴더의 `MISTAKES.md`에 기록합니다. 프로젝트 파일이 없으면 첫 기록을 승인받은 뒤 만듭니다. 기존 기록은 자동으로 옮기거나 덮어쓰지 않습니다.

같은 문제가 반복되면 기록과 실행 근거를 대조해 원인이 같은지 확인합니다. 방지책은 코드·테스트·문서·훅·지침 중에서 고릅니다. 프로젝트 지침이나 전역 개선 지침은 기록 승인만으로 수정하지 않고, 사용자가 별도로 지침 수정을 요청할 때 반영합니다.

## Git 훅

커밋 훅은 제목이 `feat`, `fix`, `refactor`, `chore`, `docs` 중 하나의 접두어와 `: `로 시작하고, 내용이 비어 있지 않으며, 마침표로 끝나지 않는지 확인합니다. 무엇을 왜 바꿨는지, 비밀값 포함 여부, 빌드·테스트 결과는 자동 판정하지 않으므로 커밋 전에 직접 확인하세요.

이 저장소에서 훅을 사용하려면 `git config --local core.hooksPath .githooks`를 실행하세요. 기존에 `core.hooksPath`를 설정했다면 덮어쓰기 전에 현재 훅을 확인하세요. 이 설정은 로컬 저장소에만 적용되며, 플러그인 설치 시 다른 저장소의 훅을 바꾸지 않습니다.

## 이슈 양식

버그 신고와 기능 요청을 분리했습니다. 제목은 커밋처럼 `종류: 내용`으로 적습니다. 버그는 `bug: 잘못된 접두어로 커밋이 통과함`, 기능 요청은 `feat: 전역 지침 이전 결과를 미리 보여 줌`처럼 씁니다. 양식을 선택하면 접두어가 미리 채워지지만, GitHub 양식만으로 제목 형식을 강제하지는 않습니다. 버그에는 실제·기대 동작과 재현 방법을, 기능 요청에는 해결할 문제·원하는 결과·완료 기준을 필수로 받습니다.

에이전트가 이슈를 게시할 때는 `jbro-harness-issue`로 같은 저장소의 기존 이슈를 검색하고, 게시할 제목·본문에 `node skills/jbro-harness-issue/scripts/verify-issue.js --title "<제목>" --body-file <본문 파일>`을 실행합니다. 스크립트는 필수 칸을 확인하며 중복 검색이나 내용의 사실성은 판정하지 않습니다.

## PR 양식과 검증

PR 제목도 커밋과 같은 `feat`, `fix`, `refactor`, `chore`, `docs`의 `종류: 내용` 형식을 사용합니다. PR 본문은 What·Why·How·Opinion으로 작성합니다. `jbro-harness-pr` 스킬은 변경 규모와 위험에 따라 검증 범위를 정합니다.

에이전트가 PR을 생성·게시할 때는 게시 직전에 [PR 검증 스킬](skills/jbro-harness-pr/SKILL.md)로 전체 diff의 영향을 확인하고 가장 높은 검증 수준과 이유를 한 줄로 알립니다.

| 수준 | 변경 범위 | 확인할 내용 |
| --- | --- | --- |
| 간소 | 동작과 무관한 오타·주석·단순 문서 | 요청과 diff 대조, 문구·링크·예시 확인 |
| 일반 | 국소 기능·버그 수정·리팩토링 | 코드와 호출부 리뷰, 관련 테스트, 실제 변경 동작 |
| 전체 | 대규모 기능·핵심 구조, 보안·재화·저장·삭제·공용 동작·운영 위험, 영향 불명, 명시적 전체 검증 요청 | 변경 지도, 코드 리뷰, 엣지 테스트, 실사용 테스트, 보고서 검사 |

간소·일반은 PR 본문 How에 근거를 남기고 별도 보고서를 만들지 않습니다. 전체 검증에는 [보고 양식](skills/jbro-harness-pr/templates/report.md)을 사용하고 `node skills/jbro-harness-pr/scripts/verify-status.js <보고서 경로>`로 구조·ID 대응·UI 캡처 경로를 확인합니다. 화면이 없으면 공개 CLI·API·라이브러리·문서 경로를 확인합니다.

`node skills/jbro-harness-pr/scripts/verify-status.js --classify text security`는 검토자가 입력한 문구 변경과 보안 변경 중 높은 수준인 전체를 반환합니다. 자동으로 diff를 읽거나 검증의 정확성을 판정하지 않습니다. 모든 수준에서 최종 diff가 달라지면 다시 분류하고 영향받은 부분을 재검증합니다. 필수 검사 실패·미확인 또는 필수 지적이 남으면 게시를 보류합니다. 사람이 GitHub에서 직접 여는 PR에는 이 스킬이 자동 실행되지 않습니다.

[보안 검토 기준](skills/jbro-harness-pr/references/code-review.md#보안-검토)에 따라 입력 처리·서버 인가·외부 전송·설치 코드·권한 변경의 영향을 살핍니다. 보안에 영향을 주면 전체 검증에서 관련 거부 경로까지 시험합니다. 실제 노출이나 무단 접근이 의심되면 관련 작업과 게시를 멈추고 민감정보 없이 보고합니다.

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

설치는 Claude Code에서 다음 순서로 합니다.

```
/plugin marketplace add taku7664/jbro-harness
/plugin install jbro-harness@jbro-harness
```

로컬 클론에서 시험할 때는 `claude --plugin-dir <클론 경로>/claude`로 띄웁니다. 플러그인을 켜도 전역 `CLAUDE.md`는 바뀌지 않습니다. 지침 이전은 `/jbro-harness:setup`을 실행했을 때만 진행합니다.

테스트는 `node --test claude/skills/*/scripts/*.test.js`로 돌립니다.

`claude/` 안의 파일을 바꾸면 `claude/.claude-plugin/plugin.json`과 `.claude-plugin/marketplace.json`의 버전을 함께 올립니다. 버전이 같으면 `claude plugin update`가 새 내용을 받지 않습니다.
