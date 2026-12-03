# Initializr zip 조달 템플릿 설계 (v0.27.0)

## 배경

v0.26.0의 통합 카탈로그(`catalog/templates.json`)는 공식 프로젝트 22종 가운데 MCP가 9종만 다룬다는 것을 계산값으로 보여 주었습니다. 남은 13종 가운데 12종은 단독 GitHub 저장소가 없고, eGovFrame VSCode Initializr 저장소 안에 zip으로만 배포됩니다.

- 위치: `eGovFramework/egovframe-vscode-initializr` 의 `templates/projects/examples/*.zip`
- 저장 방식: Git LFS. 저장소에는 `oid sha256:…`·`size …` 를 담은 포인터만 있고, 본문은 `media.githubusercontent.com` 에서 받습니다.
- 구조: zip 루트가 곧 프로젝트 루트입니다(codeload 아카이브와 달리 `<repo>-<ref>/` 최상위 폴더가 없음).
- 좌표: `pom.xml` 의 groupId·artifactId·name·version·url 이 `###GROUP_ID###` 같은 자리표시자입니다. Initializr 는 같은 내용의 pom 템플릿으로 덮어쓰는데, zip 안의 `pom.xml` 과 그 템플릿이 동일함을 확인했으므로 MCP 는 zip 의 `pom.xml` 에서 자리표시자만 채웁니다.

## 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| 조달 단위 | `TEMPLATES` 항목에 선택 필드 `archive` 추가 | 기존 10종(저장소 조달)의 동작과 타입을 그대로 둔다 |
| 고정 방식 | Initializr **commit** + LFS 포인터의 **sha256·bytes** | 브랜치는 움직인다. commit 으로 URL 을 고정하고 바이트까지 검증해 조사 시점과 같은 산출물임을 보장한다(공통컴포넌트 카탈로그의 v5.0.6 고정과 같은 원칙) |
| 검증 실패 | 아무 파일도 쓰지 않고 거부 | 검증은 압축 해제·transaction 시작 전에 끝난다 |
| `ref` 직접 지정 | 허용하되 지문 검증을 건너뛰고 결과에 `archiveVerified: false` 와 경고를 남긴다 | 최신 zip 을 시험해 볼 길은 열어 두되, 검증되지 않았음을 숨기지 않는다 |
| 멀티 프로젝트 | `msa-portal-backend`·`msa-portal-frontend` 는 `multiProject: true` | 하위 모듈 좌표를 건드리지 않는 기존 규칙과 동일 |
| DbType | `src/main/resources/**/globals.properties` 중 `Globals.DbType` 줄이 있는 파일에 적용 | 배치 템플릿은 `egovframework/batch/properties/`, 웹 템플릿은 `egovframework/egovProps/` 로 경로가 다르다 |
| 제외 | `egov-template-common-components`(23MB 올인원) | MCP 는 공통컴포넌트를 `add_egovframe_components` 로 선택 조립한다는 기존 큐레이션 결정을 유지 |

추가된 템플릿 id: `web`, `boot-web`, `batch-file-scheduler`, `batch-file-commandline`, `batch-file-web`, `batch-db-scheduler`, `batch-db-commandline`, `batch-db-web`, `mobile-web`, `mobile-common-components`, `msa-portal-backend`, `msa-portal-frontend`. 커버리지는 22종 중 9 → 21종입니다.

## upstream 변화 감지

`sync_egovframe_templates` 가 zip 본문을 받지 않고 **LFS 포인터(약 130바이트)** 만 `raw.githubusercontent.com` 에서 읽어 고정 지문과 대조합니다.

- 결과 필드: `archivesChecked`, `archiveDrift[]`(template·path·pinned/upstream sha256·bytes·error)
- 지문이 달라져도 **생성은 계속 동작**합니다. 다운로드 URL 이 고정 commit 을 가리키기 때문입니다. drift 는 "새 zip 이 나왔으니 검토하라"는 신호입니다.
- 포인터 하나를 읽지 못해도 동기화 전체가 실패하지 않고 항목별 `error` 로 보고합니다.

## 고정값 갱신 절차

1. `sync_egovframe_templates()` 를 실행해 `archiveDrift` 에 나온 템플릿과 upstream sha256·bytes 를 확인합니다.
2. 새 zip 을 검토합니다(구조 변화, 자리표시자, `globals.properties` 경로).
3. `src/project.ts` 의 `INITIALIZR_COMMIT` 을 새 commit 으로, 해당 항목의 `sha256`·`bytes` 를 포인터 값으로 바꿉니다. commit 은 전 항목이 공유하므로, 바뀌지 않은 zip 의 지문은 그대로 두면 됩니다(같은 객체).
4. `npm run build && npm run generate:template-catalog` 로 `catalog/templates.json` 을 다시 만듭니다.
5. `npm run test:pom && npm run test:template-catalog && npm run test:templates` 로 확인합니다.

v1.4 에서 고정 commit 을 Initializr v5.0.7 태그(`2fad921`)로 옮겼습니다. 조달하는 zip 12종의 LFS 포인터(sha256·크기)는 이전 고정(`f8f5725`)과 같고, v5.0.7 에서 바뀐 zip 은 이 도구가 저장소에서 직접 받는 `egovframe-msa-common-components` 뿐입니다. 동봉 설정 템플릿도 같은 commit 으로 다시 생성했습니다(`transaction/datasource-java`·`jpa-java`·`jta-java` 의 `txAdvisor` bean 이 트랜잭션 매니저를 받도록 바뀜).

## 이력 재작성(2026-12-01)과 대응 (v1.26.3)

upstream 이 2026-12-01 에 Initializr 저장소를 커밋 하나("First Commit", `075a524`)로 다시 만들었습니다. 예전 커밋과 태그가 모두 없어져, 커밋으로 고정한 LFS 주소(`media.githubusercontent.com/media/<repo>/<commit>/…`)가 404 가 됐습니다 — 커밋 고정은 "내용이 바뀌지 않는다"는 보장이지 "언제까지나 받을 수 있다"는 보장이 아니었습니다.

- **재고정**: zip 12종을 새 커밋의 LFS 지문으로. 내용은 5.1.0 입니다(5.0.x zip 은 upstream 에 남아 있지 않음).
- **대비**: 고정 커밋이 404 면 기본 브랜치(`main`)의 같은 경로를 받아 **같은 고정 지문으로 검증**합니다. 이력만 다시 쓰고 파일은 그대로면 계속 동작하고(응답에 안내), 파일도 바뀌었으면 "이력을 다시 썼고 템플릿도 바뀌었다 — 서버를 올리거나 `ref="main"`" 오류로 멈춥니다. 검증 없이 조용히 다른 내용을 받는 일은 없습니다.
- **프로젝트 목록 형식**: `templates-projects.json` 이 배열에서 `{ repository, templates: [{ projectName, latestVersion, versions: [...] }] }` 로 바뀌었습니다. 최신 버전(`isLatest`)의 파일 이름을 쓰고 예전 형식도 읽습니다. 새 형식은 4.3.2 를 `egovframe-templates-download` 저장소의 릴리스 자산(sha256 포함)으로 가리킵니다 — 버전별 조달은 v1.27 에서 검토합니다.
- **남은 위험**: 저장소 템플릿(codeload, 커밋 고정)도 같은 일을 겪을 수 있습니다. 그때는 받을 수 있는 다른 주소가 없어 오류로 알립니다. 폐쇄망 번들을 만들어 둔 환경은 영향이 없습니다.

## 필요한 네트워크

기존 `codeload.github.com`·`raw.githubusercontent.com` 에 더해 zip 본문을 받는 `media.githubusercontent.com` 이 필요합니다.

## 검증

- 오프라인: 자리표시자 치환(5개·비자리표시자 `######` 보존·parent 보존), globals 경로 판별, URL 구성, 12종 정의 유효성(`npm run test:pom`), LFS 포인터 해석·지문 drift·포인터 오류 보고(`npm run test:template-catalog`)
- 네트워크: `batch-file-commandline` 실생성(지문 검증·좌표·DbType·zip 루트 보존), 지문 불일치 거부와 무기록, `ref` 지정 시 검증 생략 표시, `msa-portal-backend` dryRun(`npm run test:templates`)
- 수동: 12종 전부 실생성해 자리표시자 0건 확인, `batch-db-commandline`·`boot-web`·`mobile-web` 은 `mvn compile` 통과

## 13번째 zip 과 고정 지점 표시 (v1.27)

- `modulith-common-components`(Initializr 의 `egov-modulith-common-components`, 2026-12-01 추가)를 같은 방식으로 조달합니다 — 단일 모듈 Boot jar 라 자리표시자 치환·좌표 적용이 그대로 동작하고 `mvn compile` 을 통과합니다(DB 접속은 `application.yml`).
- zip 템플릿에도 `rteVersion`(전부 5.1.0)·`surveyedAt` 을 두고 응답에 표시합니다. upstream 에 5.0.x zip 이 남아 있지 않으므로 `rteVersion` 으로 5.0.x 를 요청하면 내려받기 전에 오류로 알립니다(5.0.x 를 받을 수 있는 저장소 템플릿 안내).
- `sync_egovframe_templates` 가 Initializr 기본 브랜치의 커밋과 고정 커밋을 견주고, 고정 커밋의 파일을 아직 받을 수 있는지(이력 재작성 여부) 확인합니다.
