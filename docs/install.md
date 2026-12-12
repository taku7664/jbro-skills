# 설치와 제거

## 준비

터미널에서 `node --version`으로 Node.js 버전을 확인하세요. 이 저장소의 테스트 환경은 Node.js 24입니다. Claude Code 마켓플레이스로 설치한다면 아래 저장소 복제 단계는 건너뛰세요.

로컬에서 사용할 때는 Git이 설치된 환경에서 다음 명령으로 저장소를 내려받으세요. 이미 복제했다면 기존 저장소의 루트로 이동하세요.

```powershell
git clone https://github.com/taku7664/jbro-harness.git
Set-Location -LiteralPath .\jbro-harness
```

## Codex에서 로컬 스킬 연결

Windows PowerShell에서 저장소 루트로 이동하세요. 아래 예시는 스킬 다섯 개를 모두 연결합니다. 필요한 항목만 연결하려면 `$names` 배열에서 사용하지 않을 이름을 빼세요.

| 배열에 넣을 이름 | 새 세션에 표시되는 이름 | 용도 |
| --- | --- | --- |
| jbro-plan | jbro-plan | 사전 조사와 계획 수립 |
| jbro-reference | jbro-reference | 자료 검색과 시각 비교 |
| jbro-goal | jbro-goal | 목표 지침과 단계별 문서 작성 |
| jbro-harness-issue | jbro-harness-issue | 이슈 게시 전 점검 |
| setup | jbro-harness-setup | 전역 설정 관리 |

계획 기능을 쓰려면 `jbro-plan`과 `jbro-reference`를 함께 연결하세요. 단계별 문서까지 만들려면 `jbro-goal`도 연결하세요. 작업 원칙을 켜고 이슈를 게시하려면 이슈 스킬도 연결하세요.

```powershell
$base = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$dest = Join-Path $base 'skills'
if (!(Test-Path -LiteralPath $dest)) { New-Item -ItemType Directory -Path $dest -ErrorAction Stop }
$names = @('jbro-plan', 'jbro-reference', 'jbro-goal', 'jbro-harness-issue', 'setup')
foreach ($name in $names) {
    $source = (Resolve-Path -LiteralPath "skills/$name" -ErrorAction Stop).Path
    $alias = if ($name -eq 'setup') { 'jbro-harness-setup' } else { $name }
    $link = Join-Path $dest $alias
    if (Test-Path -LiteralPath $link) { Write-Warning "$link 이미 존재함"; continue }
    New-Item -ItemType Junction -Path $link -Target $source -ErrorAction Stop
}
```

정션은 다른 디렉터리를 가리키는 연결입니다. 새 세션에서 표에 나온 이름을 확인하세요. 로컬 스킬은 현재 체크아웃한 브랜치의 파일을 사용합니다. 브랜치를 바꾸거나 파일을 수정하면 적용되는 스킬도 달라질 수 있습니다.

## Codex 연결 확인과 제거

전역 설정도 해제하려면 먼저 설정 스킬로 해제하고 상태를 확인하세요. 연결만 제거하면 전역 지침에 복사한 내용은 남습니다.

저장소 루트에서 아래 명령을 실행하세요. 한 번에 하나만 확인합니다. `$name`은 위 표의 첫 번째 열에서 선택하세요.

```powershell
$name = 'setup'
$base = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$alias = if ($name -eq 'setup') { 'jbro-harness-setup' } else { $name }
$link = Join-Path (Join-Path $base 'skills') $alias
$source = (Resolve-Path -LiteralPath "skills/$name" -ErrorAction Stop).Path
Get-Item -LiteralPath $link -Force -ErrorAction Stop | Select-Object FullName, LinkType, Target
$source
```

`LinkType`이 `Junction`이고 `Target`이 마지막에 출력된 원본 경로와 일치할 때만 같은 창에서 다음 명령을 실행하세요. 일반 폴더이거나 다른 곳을 가리키면 중단하세요. 원본 폴더나 그 안의 파일을 삭제하지 마세요.

```powershell
$item = Get-Item -LiteralPath $link -Force -ErrorAction Stop
if ($name -notin @('jbro-plan', 'jbro-reference', 'jbro-goal', 'jbro-harness-issue', 'setup') -or
    $item.LinkType -ne 'Junction' -or @($item.Target).Count -ne 1 -or
    @($item.Target)[0] -ne $source) { throw '이 저장소의 정션인지 확인할 수 없습니다.' }
[System.IO.Directory]::Delete($item.FullName, $false)
Test-Path -LiteralPath $link
Test-Path -LiteralPath (Join-Path $source 'SKILL.md')
```

결과가 차례로 `False`, `True`이면 연결이 사라지고 원본 스킬은 남아 있습니다. 다른 항목도 제거하려면 이름을 바꿔 확인 단계부터 반복하세요. 새 세션에서 제거한 이름이 사라졌는지 확인하세요.

## Claude Code

마켓플레이스 설치 명령은 [시작 안내](../README.md)에 있습니다. 계획·조사 명령은 `jbro@jbro-harness`, 설정·이슈 명령은 `jbro-harness@jbro-harness`에 있습니다. 두 플러그인을 독립적으로 설치하거나 제거할 수 있습니다.

배포 전에는 저장소 루트에서 아래 명령으로 해당 세션에만 로컬 플러그인을 불러올 수 있습니다.

- 계획과 조사 — `claude --plugin-dir ./jbro`로 시작해 `/jbro:plan 편집기 자동 저장 계획을 짜 줘`를 입력하세요.
- 설정과 이슈 — `claude --plugin-dir ./claude`로 시작해 `/jbro-harness:setup 지금 켜진 항목을 보여줘`를 입력하세요.

마켓플레이스 설치본은 캐시된 사본을 사용합니다. 새 버전이 게시되면 플러그인 관리 화면에서 업데이트하세요. 전역 설정까지 해제하려면 설정 스킬에서 먼저 해제한 뒤 같은 관리 화면에서 jbro-harness를 제거하세요.

## 기존 사용자

설정 상태에는 하네스가 관리하는 항목만 표시됩니다. 관리 구간은 전역 지침에서 하네스의 시작 표시와 끝 표시 사이에 있는 내용입니다. 직접 작성한 지침은 비교를 요청한 뒤 정리할 수 있습니다. 관리 구간을 직접 수정했거나 백업이 필요하면 [문제 해결 안내](troubleshooting.md)를 확인하세요.
