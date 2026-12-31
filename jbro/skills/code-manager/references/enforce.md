# 자동 검사 연결

`check`가 실패하는 것만으로는 아무것도 막히지 않습니다. 누가 언제 돌리는지를 정해야 합니다. 물어보기만 했으면 아래를 설명하고 멈춥니다. 설정 파일은 사용자가 연결할 자리를 골랐을 때만 바꿉니다.

| 자리 | 막는 것 | 맞는 경우 |
| --- | --- | --- |
| AI가 작업을 끝낼 때 | 어긋난 채로 “다 했다”고 하는 것 | 코드를 주로 AI가 짤 때 |
| PR을 올렸을 때 | 어긋난 코드가 합쳐지는 것 | 여럿이 함께 짤 때. git 저장소와 CI가 있어야 합니다. |
| 직접 실행 | 없음 | 혼자 하는 작은 프로젝트 |

커밋에는 연결하지 않습니다. 만들다 만 코드를 저장하지 못하게 됩니다. 프로젝트에 이미 있는 훅이나 CI를 먼저 찾고, 있으면 거기에 한 줄을 더하는 쪽을 제안합니다.

## 도구를 프로젝트에 넣기

자동으로 돌리려면 모두가 같은 도구를 써야 합니다. 이 스킬의 `scripts`와 `templates` 폴더를 프로젝트 안 한 폴더, 예를 들어 `tools/code-manager`에 그대로 복사합니다. 복사한 파일은 고치지 않습니다. 새 버전은 폴더를 지우고 통째로 다시 복사합니다.

## PR

기존 CI의 검사 단계에 한 줄을 더합니다. CI에 Python 3.10 이상이 있는지 먼저 봅니다. 실패하면 합칠 수 없게 하는 설정은 저장소 관리자가 합니다.

```sh
python tools/code-manager/scripts/code_manager.py check .
```

## AI가 작업을 끝낼 때

`jbro-harness` 스킬이 설치돼 있으면 그 스킬의 자동 검사에 등록합니다. 아래 파일을 `tools/code-manager.probe.cjs`로 두고 `runner`를 `probe`로 지정합니다. `jbro-harness`가 Node.js로 돌기 때문에 이 파일만 JavaScript입니다. 맥과 리눅스에서는 `python`을 `python3`로 바꿉니다.

```js
const {spawnSync}=require('node:child_process');
const ran=spawnSync('python',['tools/code-manager/scripts/code_manager.py','check','.'],{encoding:'utf8',windowsHide:true});
if(ran.status===0)console.log('{"id":"code-manager","status":"passed"}');
else{console.error(ran.stderr||'python을 실행하지 못했습니다');process.exitCode=1;}
```

`inputs`에는 코드 폴더, `code-manager.json`, `tools/code-manager`, 있으면 `code-manager-baseline.json`과 흐름 문서를 적습니다. 검사 한 번의 한도는 10초, 2,048파일, 16 MiB입니다. 넘으면 PR에서만 검사합니다.

`jbro-harness`가 없으면 사용 중인 AI 도구의 작업 종료 훅에 같은 명령을 넣는 안을 보여 주고 확인받습니다.

## 연결한 뒤

어긋난 코드를 하나 넣어 실제로 멈추는지, 고치면 다시 통과하는지 봅니다. 멈추는 것을 직접 본 자리만 “막는다”고 말합니다.
