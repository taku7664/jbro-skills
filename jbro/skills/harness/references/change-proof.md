# 동시 검토 근거 판정

[동시 검토](change-review.md)를 채택한 수정 단계의 독립 `evidence`에 `changeReview`를 넣습니다. 빈 배열은 자동 탐색만 사용합니다. 프로젝트가 확인한 추가 관계는 다음 형태로 등록합니다.

`"changeReview":[{"when":"raw/","also":["docs/operator.md","external:partner"]}]`

`when`은 파일 또는 끝에 /를 붙인 폴더입니다. `also`에는 관련 파일과 수동 확인할 외부 대상 ID를 넣습니다. 예시를 공통 규칙으로 복사하지 않습니다.

1. 비교 대상 밖에 근거 폴더를 둡니다. `simulate ROOT PROOF_DIR BEFORE` 또는 `verify-plan ROOT PLAN_DIR PROOF_DIR BEFORE`에서 해당 단계의 `changes.targets`와 `fingerprint`를 확인합니다. 실제 변경이 없거나 독립된 기준 사본이 없으면 해당 단계는 미확인입니다.
2. 기존 [단계 근거](evidence.md) JSON의 `results`와 같은 수준에 `changes` 배열을 둡니다. 대상마다 `target`, `decision`, 비어 있지 않은 `reason`, 근거 폴더 상대 경로 `file`, 원본 바이트의 SHA-256 `hash`를 기록합니다.
3. 실제 변경은 `changed`, 대조한 대상은 `reviewed`입니다. `unrelated`는 자동으로 발견한 후보에만 근거와 함께 허용합니다. 직접 등록한 필수 대상은 무관하다고 제외할 수 없습니다. 확인할 수 없거나 필요한 반영이 끝나지 않았으면 보류합니다.
4. `verify ROOT PROOF_DIR BEFORE` 또는 같은 `verify-plan`로 재검사합니다. 누락·중복·미해결·근거 교체·변경 범위 차이를 확인합니다. 지문은 근거의 동일성을 확인합니다. 문장의 타당성, 외부 원본의 최신성과 실반영 여부는 원본을 대조해야 합니다.

이 기준이 없는 기존 작업의 통과 기록은 동시 검토를 입증하지 않습니다. 변경 목록이나 비교 사본을 명시했는데 해당 기준이 없으면 완료 검증을 보류합니다.
