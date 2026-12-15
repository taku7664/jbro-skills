# 작업별 열람량

기존 자료를 무조건 짧게 자르지 않습니다. 진입점에서 현재 작업 때문에 추가로 필요한 부분을 찾아 비교합니다.

## 부분 제안

해당 경로의 파일과 필수 조건만 확인하고 제안에서 멈춥니다. 이 지침과 대상 위치를 밝힙니다. 제목과 중간 빈 줄도 셉니다. 파일별 줄 수 합계와 예상 전후 차이를 대조합니다. 값을 확인하지 못했다면 파일 목록만 비교합니다. 조건부로 바꿀 때 다른 요청에 필요한 정보가 유지되는지 확인합니다.

`node scripts/project.js audit ROOT`에 `{"intent":"proposal","focus":"skills/demo","principles":["P3"]}`을 전달합니다. `diagnostics.paths`의 `requiredFiles`를 실제 요청과 대조합니다. `conditional`에 `{"from":"skills/demo/WORKFLOW.md","to":"skills/demo/form.md","when":"저장할 때"}` 같은 항목을 배열로 넣으면 그 조건이 성립하지 않는 경우의 예상치가 `projection`에 나옵니다. 읽기 도구만 가능하면 파일별로 직접 대조합니다.

## 경로 검수

- SKILL.md·진입점·색인은 40줄 또는 2,000자, 일반 지침은 80줄 또는 4,000자를 넘으면 검토합니다. 프로젝트 자체의 더 구체적인 기준도 확인합니다. 제한을 넘는 문서마다 유지·분리·참조 전환의 이유를 남깁니다.
- `diagnostics.paths`의 `inferred`는 파일명과 링크로 추정합니다. SKILL.md와 WORKFLOW.md, 번호가 있는 단계, forms와 버전 자료의 실제 사용 조건을 본문에서 확인합니다. 순서대로 진행하는 경우와 이전 결과를 받아 한 단계만 여는 경우를 따로 비교합니다.
- 한 번에 모두 읽으라는 문구, 본문 속 파일명, 동적 경로 등 자동 추정이 놓친 부분은 `readPaths`로 명시합니다. 아래 예시는 한 단계만 진행하며 양식을 함께 여는 경우입니다.

```json
{"readPaths":[{"id":"검수","initial":["SKILL.md","WORKFLOW.md"],"steps":[{"files":["steps/02-check.md","forms/common.md"]}]}]}
```

`entryLines`는 최초 열람, `addedLines`는 해당 단계 신규분, `freshStartLines`는 진입점과 해당 단계만 읽는 추정치입니다. `uniqueLines`는 전체 중복 제외 분량입니다. `optional`과 `separate`에 나온 문서가 실제로 필수라면 입력에 추가합니다. `reusedLines`는 다시 참조하는 분량입니다.

실제 파일을 연 순서를 확인한 경우에만 `observed` 경로 배열을 각 입력에 넣습니다. 예상 밖 문서·재열람의 이유와 누락을 확인합니다. 추정치를 실측 토큰이나 절감 시간으로 표현하지 않습니다. 별도 경로 탐색용 `afterReadPaths`는 절감 달성 근거로 쓸 수 없습니다. [승인할 변경안](propose.md)은 동일 요청으로 비교합니다.
