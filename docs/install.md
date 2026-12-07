# 설치와 제거

## Codex에서 로컬 스킬 연결

Windows PowerShell에서 이 저장소의 루트로 이동한 뒤 필요한 항목만 연결하세요. 예시는 기본 설정 폴더를 기준으로 하며 CODEX_HOME을 지정했다면 그 위치를 사용합니다. 이미 같은 이름이 있으면 원본을 확인하고 기존 연결을 덮어쓰지 마세요.

```powershell
$base = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$dest = Join-Path $base 'skills'
if (!(Test-Path -LiteralPath $dest)) { New-Item -ItemType Directory -Path $dest }
$names = @('jbro-harness-pr', 'jbro-harness-issue', 'setup')
foreach ($name in $names) {
    $source = (Resolve-Path -LiteralPath "skills/$name" -ErrorAction Stop).Path
    $alias = if ($name -eq 'setup') { 'jbro-harness-setup' } else { $name }
    $link = Join-Path $dest $alias
    if (Test-Path -LiteralPath $link) { Write-Warning "$link 이미 존재함"; continue }
    New-Item -ItemType Junction -Path $link -Target $source
}
```

새 세션의 스킬 목록에서 연결한 이름을 확인하세요. 로컬 연결은 체크아웃한 브랜치의 변경을 그대로 사용합니다. 제거할 때는 연결 대상이 이 저장소와 일치하는지 확인한 뒤 해당 연결만 해제하세요. 원본 폴더는 유지하세요.

## Claude Code

마켓플레이스 설치 명령은 [시작 안내](../README.md)에 있습니다. 로컬에서 시험할 때는 저장소 루트에서 `claude --plugin-dir ./claude`를 실행하세요. 설치본은 캐시된 사본을 사용하므로 새 버전이 게시된 뒤 플러그인 관리 화면에서 업데이트하세요. 제거할 때는 같은 화면에서 jbro-harness를 선택해 제거하세요.

## 기존 사용자

상태 목록에는 하네스가 관리 표시를 붙인 항목만 나옵니다. 과거에 전역 파일에 합친 문구가 있다면 먼저 비교를 요청하세요. 개인 문구까지 정리하는 고급 이전은 선택 사항입니다. 설정 변경 시 기존 파일의 백업은 같은 폴더에 남습니다. 관리 구간을 직접 고쳤다면 자동 갱신이나 해제가 중단됩니다.
