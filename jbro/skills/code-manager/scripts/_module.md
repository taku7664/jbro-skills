@module 구조도 도구: 주석의 헤더를 읽어 구조도와 위키를 만들고 어긋난 곳을 찾는다
하지 않는 일: 프로젝트의 코드를 고치지 않는다. 언어별 문법은 모른다.

명령은 code-manager.js가 받는다. 그다음 project.js가 폴더를 읽고, check.js가 어긋난 곳을 찾고, wiki.js가 HTML 한 장을 만든다.

@uses checkers
