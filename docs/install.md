# 로컬 설치와 제거

저장소를 복제한 뒤 루트에서 PowerShell을 실행합니다. `node --version`으로 Node.js를 확인하세요. 아래 명령은 개인 스킬 폴더에 정션만 만듭니다. 브랜치를 바꾸면 연결된 스킬도 바뀝니다.

## 로컬 스킬 연결

`$name`에 `jbro-harness`, `jbro-idea`, `jbro-plan`, `jbro-reference`, `jbro-youtube`, `jbro-code-manager`, `jbro-blog` 중 하나를 지정합니다. 두 환경에 연결하려면 `$client`를 바꿔 각각 실행하세요.

```powershell
$client = 'codex'  # 또는 'claude'
$name = 'jbro-harness'
if ($client -eq 'codex') {
    $base = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
} elseif ($client -eq 'claude') {
    $base = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
} else { throw '설치 대상을 확인하세요.' }
$source = (Resolve-Path -LiteralPath "skills/$name" -ErrorAction Stop).Path
$dest = Join-Path $base 'skills'
$link = Join-Path $dest $name
if (!(Test-Path -LiteralPath $dest)) { New-Item -ItemType Directory -Path $dest -ErrorAction Stop }
New-Item -ItemType Junction -Path $link -Target $source -ErrorAction Stop
```

새 세션에서 Codex는 `$jbro-harness`, Claude Code는 `/jbro-harness`를 사용합니다. 블로그를 개별 연결했다면 각각 `$jbro-blog`와 `/jbro-blog`입니다. 이미 연결된 경우 덮어쓰지 말고 기존 대상을 확인하세요.

## Claude Code 플러그인

개발본은 저장소 루트에서 `claude --plugin-dir ./jbro`로 시작합니다. 일곱 스킬을 `/jbro:harness`, `/jbro:idea`, `/jbro:plan`, `/jbro:reference`, `/jbro:youtube`, `/jbro:code-manager`, `/jbro:blog`로 호출할 수 있습니다. 게임 발상 스킬을 개별 연결했다면 Codex에서는 `$jbro-idea`, Claude Code에서는 `/jbro-idea`를 사용합니다.

통합 버전이 게시된 뒤에는 `/plugin marketplace add taku7664/jbro-skills`를 실행하고 `/plugin install jbro@jbro-skills`로 설치합니다. [경로 문제 해결](troubleshooting.md)

## 정션 제거

설치 때 사용한 `$link`와 `$source`가 맞는지 살펴보세요. 다른 대상이거나 일반 폴더라면 중지합니다.

```powershell
$item = Get-Item -LiteralPath $link -Force -ErrorAction Stop
if ($item.Name -notin @('jbro-harness','jbro-idea','jbro-plan','jbro-reference','jbro-youtube','jbro-code-manager','jbro-blog') -or
    $item.LinkType -ne 'Junction' -or @($item.Target).Count -ne 1 -or
    @($item.Target)[0] -ne $source) { throw '연결 대상을 확인하세요.' }
[System.IO.Directory]::Delete($item.FullName, $false)
Test-Path -LiteralPath $link
Test-Path -LiteralPath (Join-Path $source 'SKILL.md')
```

차례로 `False`와 `True`가 나오면 원본은 유지되고 정션만 제거된 상태입니다.
