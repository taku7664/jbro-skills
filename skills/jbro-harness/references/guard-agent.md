# 호스트별 도구 제어

[연결 절차](guard-setup.md)에서 필요한 호스트만 고릅니다. 아래는 규칙 한 건입니다.

```json
{"id":"protected-files","kind":"agent","host":"codex","source":{"decision":"생성한 원본의 직접 편집 방지"},"protect":["generated"],"exceptions":[{"path":"generated/note.md","reason":"담당자 검토","expires":"2027-01-01T00:00:00Z"}]}
```

- `codex`는 `.codex/hooks.json`, `claude`는 `.claude/settings.json`의 기존 설정을 보존하며 필요한 이벤트만 추가합니다. 호스트가 사용할 Node, 프로젝트 신뢰, 훅 승인, 중첩·개인·플러그인 설정과 실제 도구 이름을 대조합니다. 설치가 성공해도 승인·실행은 미확인입니다.
- `PreToolUse`에서 지원하는 패치와 직접 편집의 `protect` 경로를 확인합니다. 경로는 프로젝트 기준이며 예외는 명시한 파일 하나에만 만료 전 적용합니다. `denyTools`는 MCP를 포함한 정확한 도구 이름 목록입니다.
- `shell` 기본값 `observe`에서는 셸을 통한 간접 쓰기를 막지 않습니다. `denyCommands`는 공백을 정리한 명령의 선두만 비교합니다. `deny`로 설정하면 지원하는 셸 도구 전체를 거부하므로 필요한 경우에만 선택합니다.
- `review`에 지정한 파일이 있으면 전후 지문을 비교합니다. `PostToolUse`에서 바뀐 지문만 기록하고 `Stop`이 세션당 해당 변경을 한 번 알립니다. 재개 중에는 반복하지 않습니다. 질문이나 커밋을 이유로 테스트를 시작하지 않습니다.
- 실행이 필요하면 [자동 검사](guard-automatic.md)를 별도로 선택합니다. `review`만 사용하는 프로젝트에는 검사 실행기를 연결하지 않습니다.
- 미지원 도구·다른 프로세스·신뢰 누락·훅 오류와 시간 초과는 차단 미확인입니다. 종료 알림은 사전 차단에 포함하지 않습니다. [Codex 훅](https://developers.openai.com/codex/hooks/) · [Claude Code 훅](https://code.claude.com/docs/en/hooks)
