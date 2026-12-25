# 붙여넣기용 본문 만들기

실제 스킬 폴더를 기준으로 Node.js 24에서 [blog.js](../scripts/blog.js)를 실행합니다. 모든 경로는 예시입니다. 스킬 안에 쓰지 말고 지정된 산출물 위치에서 [입력 예시](../templates/draft.json)를 참고해 UTF-8 JSON을 만듭니다. 입력 폴더와 공개할 결과 폴더를 구분합니다.

```sh
node scripts/blog.js check INPUT.json
node scripts/blog.js build INPUT.json NEW_OUTPUT
node scripts/blog.js verify INPUT.json NEW_OUTPUT
```

- `check`는 파일을 만들지 않고 구조, 출처 연결, 자료와 링크 형식, 문체 주의점을 확인합니다. `build`는 존재하지 않는 새 폴더만 사용하며 작성 후 입력과 대조합니다. `verify`는 원본 입력에서 다시 만든 결과와 기존 파일의 누락, 추가 및 변경을 읽기 전용으로 비교합니다. 수동 편집본은 보존하고 차이를 먼저 살핍니다.
- 모든 명령에 `--uploads MAP.json`, `--links STATUS.json`, `--ready`를 선택적으로 사용합니다. 같은 결과를 재검수할 때 같은 대응표를 씁니다. 주소 형식과 실제 도달 여부는 별개입니다. [검수](review.md) 참조.
- [본문 양식](../templates/article.html)은 글 제목 없이 [블록](../templates/components.html)을 묶습니다. [미리보기](../templates/preview.html)에만 문서와 대표 제목을 둡니다. 사용자 스타일은 우선 적용하고 기존 스킨 상속을 고려합니다. 텍스트는 자동 이스케이프하므로 태그와 엔티티를 미리 넣지 않습니다.

로컬 미리보기에서는 입력한 태그를 본문 아래에 표시합니다. 링크는 티스토리에서 생성하므로 붙여넣기용 본문에는 넣지 않습니다. [스킨 적용](tistory.md)과 본문 양식의 인용문은 위쪽 따옴표 없이 굵은 왼쪽 선과 둥근 오른쪽 모서리를 사용합니다.

## 글 입력

`title`과 순서대로 나열한 `blocks`가 필수입니다. 본문 변환만 할 때 제목이 없으면 미리보기용 임시 제목임을 알립니다. 완성 글에는 [검색 정보](seo.md)를 `alternatives`(다른 제목 두 개), `summary`, `keywords`와 `tags`(각각 문자열 배열)로 함께 넣어 [메타데이터](../templates/metadata.md)를 만듭니다. `lang`은 기본 ko, 긴 글에서만 `toc:true`로 h2 목차를 켭니다.

`sources`는 필요한 경우에만 씁니다. 각 근거는 영문으로 시작하는 `id`, `kind`(author 작성자 메모, project 구현 기록, observation 직접 확인, web 외부 자료, example 명시한 가상 예시), `title`, `note`(확인 지점·사실·한계), 공개 가능하면 `url`(web은 필수)을 가집니다. 해당 블록의 `refs` 배열에 ID를 넣습니다. 작성자의 체험은 `experience:true`를 표시하고 실제 author 근거를 연결합니다. 가상 체험 예시는 본문에도 가상임을 표시합니다. 인용과 프로젝트 수치에도 근거를 연결합니다. 쓰지 않는 근거는 뺍니다.

## 본문 디자인

기본 `layout: "standard"`는 소제목 앞에 얇은 가로선과 여백을 넣습니다. 개발일지·제작기처럼 단계가 이어지면 `layout: "journal"`을 써서 h2에 순번도 붙입니다. 번호는 제목에 직접 쓰지 않습니다. 첫 블록이 h2이면 앞에 선을 넣지 않습니다. 목차는 섹션이 많고 건너뛰어 읽을 만할 때 선택합니다.

결과를 먼저 보여 줄 글에서는 `{"type":"lead","label":"카드 제작기","text":"그림을 줄여도 표정이 보일까요?"}`처럼 첫 문장을 강조합니다. 비교와 실제 적용에는 각각 무엇을 볼지 적습니다. 같은 내용을 강조 상자나 요약으로 또 쓰지 않습니다. 선과 제목, 인용, 도입부는 본문에 직접 스타일을 담고 배경과 글자색은 스킨을 따릅니다.

## 블록 규격

모든 블록의 `type`은 아래 값 중 하나입니다. `refs`와 `experience`는 공통 선택 항목입니다.

| type | 나머지 필드 |
| --- | --- |
| p | text. 문자열 또는 아래 인라인 배열 |
| lead | label과 text. 짧은 분류와 도입 문장에 사용합니다. text는 인라인도 가능합니다. |
| divider | 추가 필드 없음. 소제목이 없는 장면 전환에 사용합니다. 뒤에 h2가 오면 선은 한 번만 넣습니다. |
| h2, h3, strong, quote, code | text 문자열. 하위 제목 앞에 h2를 둡니다. 코드 개행은 유지합니다. |
| link | text와 url. 설명적인 이름으로 관련 글을 연결합니다. |
| tip, warning | title, text(인라인 가능) |
| ul, ol, flow | items 배열. 각 항목은 문자열 또는 인라인 배열. flow는 순차 도식입니다. |
| table | caption, columns와 rows. 각 행에 열 수만큼 문자열이나 숫자를 넣습니다. |
| chart | caption에 핵심 차이, unit, rows에 [항목명, 0 이상 실제 수치] 쌍, refs에 출처 |
| media | item에 [매체](visuals.md) 한 개 |
| compare | items에 같은 기준의 전후 매체 두 개 |

인라인 배열은 문자열과 `{"type":"strong","text":"강조"}`, `{"type":"link","text":"문서 이름","url":"https://www.w3.org/"}`, `{"type":"code","text":"값"}`처럼 조합합니다. 지원하지 않는 서식은 의미를 유지할 수 있을 때만 단순화합니다. 원문 HTML의 스크립트, 이벤트, 임의 스타일을 실행하거나 복사하지 않습니다.
