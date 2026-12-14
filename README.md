# HAICoLab Project Peer Review

수업 팀 프로젝트를 학생들이 서로 익명으로 리뷰하는 사이트입니다. 정적 페이지(GitHub Pages)와
각 수업의 Supabase 프로젝트에 설치하는 DB 함수로 동작합니다. 서버와 비밀 키가 없습니다.

## 구성

| 위치 | 내용 |
|---|---|
| `site/app/` | 모든 수업이 함께 쓰는 화면 코드 |
| `site/<수업>/` | 수업별 진입 페이지와 설정(`config.js`: Supabase 주소, 루브릭) |
| `courses/<수업>.json` | 수업별 DB 설정(스키마 이름, 항목 수, 글자 수 규칙) |
| `sql/template.sql` | 설치 SQL 원본. `npm run sql`이 `sql/<수업>.sql`을 만듭니다 |
| `dev/` | 로컬 테스트 서버(메모리 DB). 실제 Supabase에 접속하지 않습니다 |
| `test/` | DB 함수 테스트 |

학생 명단, 평가 자료 파일, `.env.local`은 저장소에 올리지 않습니다(`.gitignore`).

## 동작 방식

- 학생은 팀빌딩 사이트의 기존 계정으로 로그인합니다.
- 브라우저는 `<수업>_pr_read`, `<수업>_pr_action` 두 함수만 호출합니다. 테이블은 직접 읽을 수 없습니다.
- 리뷰를 받는 팀에는 리뷰어 번호만 전달됩니다. 누가 썼는지는 교수자 계정만 볼 수 있습니다.
- 학생은 자기 팀의 번호, 제목, 팀원 이름을 볼 수 있습니다. 이를 위해 팀에 속한 학생의 이름만 DB에 저장하며, 같은 팀 학생에게만 전달됩니다. 그 밖의 이름은 교수자가 명단 CSV를 불러온 브라우저에만 남습니다.

## 운영 순서 (교수자)

1. Supabase SQL Editor에서 `sql/<수업>.sql`을 한 번 실행합니다. 다시 실행해도 데이터는 유지됩니다.
2. 사이트에 교수자 계정으로 로그인해 관리자 화면에서
   1. 명단 CSV를 불러와 배정을 확인하고 저장합니다.
   2. 평가 자료 CSV(`team_no, youtube_url, report_url, slides_url, code_url`)를 불러옵니다.
   3. 마감 일시를 정하고 "리뷰 시작"을 켭니다.
3. 리뷰 마감 뒤 무효 리뷰를 정리하고 "반박 시작"을 켜면 각 팀이 받은 리뷰를 봅니다.
4. "팀원 평가 시작"을 켜면 2인 이상 팀의 학생이 팀원과 본인의 기여도를 1~5점으로 평가합니다. 결과는 관리자 화면에만 나오고 학생에게는 공개되지 않습니다.
5. Finalist 리뷰를 하려면 관리자 화면의 "Finalist 리뷰"에 Finalist 팀 번호를 발표 순서대로 넣고 "Finalist 리뷰 시작"을 켭니다. 수강생 전원이 자기 팀을 뺀 Finalist 팀마다 항목별 점수(1~5점)만 줍니다. 항목은 과목 설정 파일의 `finalCriteria`에 적습니다. 누가 몇 점을 줬는지는 관리자 화면에만 나옵니다.

## 수업 추가

1. `courses/<수업>.json`을 만들고 `npm run sql`을 실행합니다.
2. `site/eng2112/`를 복사해 `config.js`의 Supabase 주소, 키, 함수 이름, 루브릭을 바꿉니다.
3. `site/index.html`에 수업 링크를 추가합니다.

그 수업의 Supabase 프로젝트에 팀빌딩의 `roster`, `profiles` 테이블이 있어야 합니다.

## 로컬에서 보기

```sh
npm install
npm test                 # DB 함수 테스트
npm run dev              # http://localhost:8787/eng2112/  (가상의 학생 24명)
node dev/server.mjs --roster path/to/roster.csv   # 실제 명단의 학번으로 계정 생성
```
