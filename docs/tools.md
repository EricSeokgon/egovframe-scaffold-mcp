# 도구 레퍼런스 (v1.5)

도구 46종의 파라미터·동작·예시입니다. 처음 쓰는 분은 [README 사용 시나리오](../README.md#사용-시나리오)부터 보세요. 응답은 기본 한국어이고 `EGOVFRAME_LANG=en`(CLI `--lang en`)이면 영문입니다(v1.2, [설계](design-i18n.md)); 장시간 도구는 `progressToken` 을 주면 진행 알림을 보내고 `notifications/cancelled` 로 취소됩니다. 공개 API 의 범위와 호환 규칙은 [버전 정책](versioning.md)에 있습니다. 본문이 가리키는 설계 문서(`design-*.md`)는 [저장소의 docs/](https://github.com/EricSeokgon/egovframe-scaffold-mcp/tree/main/docs) 에 있습니다(v1.24 부터 npm 패키지에는 넣지 않음).

## 도구 목록

| 도구 | 설명 |
|---|---|
| `create_egovframe_project` | 공식 템플릿을 내려받아 projectName(artifactId)·groupId·DB 타입을 적용한 새 프로젝트 생성 |
| `list_egovframe_templates` | 사용 가능한 공식 템플릿 목록 |
| `sync_egovframe_catalog` | 공식 common-components 태그·commit·archive SHA-256/크기/파일 수 검증, `sec.security`와 미매핑 upstream 경로 탐지 |
| `list_egovframe_components` | 선택 설치 가능한 공통컴포넌트 카탈로그 (공식 v5.0.7 고정, **리프 176종 + 그룹 14종** — 리프는 서비스 단위, 그룹 id는 하위 일괄 설치) |
| `add_egovframe_components` | 공통컴포넌트 완전 조립 — 소스·매퍼·JSP와 message·IDGN·scheduling·정적 자산·Spring/web fragment 복사, Maven 좌표 탐지, **컴포넌트별 선별 DDL·DML 생성**(`database`), archive 검증·충돌 전체 거부·쓰기 실패 롤백·`dryRun` |
| `search_egovframe_components` | 키워드로 컴포넌트 검색 (id·이름·설명, 점수순 상위 10건) |
| `remove_egovframe_components` | 설치 매니페스트 기반 트랜잭션 제거 — 의존 컴포넌트·사용자 수정 hash 보호, `dryRun` 분류, `force` 시 `remove-backup/` 백업 후 제거 |
| `validate_egovframe_project` | 조립 프로젝트 무결성 진단 — 파일 존재·DbType↔DB 스크립트 일치·**매퍼·DAO 정합성**(v1.19: 없는 문장·DB 별 차이·include/resultMap·id 중복, 비슷한 이름 후보) **v1.25**: 화면–쿼리–DB 정합성(`consistency`) — 목록·건수 쿼리의 조건 차이, `maxlength`·`@Size`·DDL 길이 불일치 |
| `get_egovframe_guide` | 컴포넌트의 공식 가이드 문서 조회 (egovframe-docs, 연계 199건·고유 문서 156종) |
| `add_ai_components` | **v1.20: Boot parent 5.1.0 이상이면 5.1.0 실행환경 AI 모듈 기준 조립**(`base=auto`) — `egovframe-rte-ai-core` + Spring AI/LangChain4j 어댑터로 문서 추출(HWP·HWPX·DOCX·PDF·Markdown)·한국어 문장 청킹·개인정보 마스킹·PGVector 재색인·프롬프트 인젝션 가드·OpenAI 호환 모델 응답을 프로젝트 패키지에 생성(환경 변수 `EGOV_AI_*`, [아래](#ai-조립--510-ai-모듈-기준-add_ai_components-v120)). 그 밖에는 공식 [egovframe-ai-rag](https://github.com/eGovFramework/egovframe-ai-rag) 샘플 기반 AI RAG 챗봇 조립 — Spring AI(Redis Stack)·LangChain4j(PGVector) 스택 선택(상호 배타), 소스·설정(`application-ai.yml` 프로필)·UI·인프라 복사, **pom 누락 의존성만 마커 구간 삽입**(백업 생성, 제거 시 원복), 충돌 시 전체 거부, `dryRun` 미리보기 (설계: [docs/design-ai-components.md](design-ai-components.md)) **v1.22**: `search="hybrid"`(벡터 + pg_trgm 어휘 순위 RRF 융합), `/ai/**` 접근 통제 조각, 추출 실패 400, 배포 산출물이 조립물을 감지해 PGVector·`EGOV_AI_*` |
| `list_egovframe_recipes` | 큐레이션된 레시피(템플릿+컴포넌트 번들) 목록 |
| `apply_egovframe_recipe` | 레시피 하나로 생성→컴포넌트(→AI 계층)까지 조립하고 전체 성공 시에만 최종 경로로 atomic commit. 공식 템플릿이 제공하는 공통기반은 확인·보존하고 추가 컴포넌트만 설치 (`dryRun` 지원) |
| `diagnose_egovframe_project` | 기존/레거시 프로젝트를 스캔해 빌드시스템·RTE 버전·DbType·설치 공통컴포넌트(pathPrefixes 지문)·설정 문제 진단 (읽기 전용) |
| `search_egovframe_docs` | 공식 가이드 문서(egovframe-docs) 인덱스를 키워드로 검색 — 제목·경로·연계 컴포넌트, 문서 URL·조립용 id 반환 (오프라인) |
| `generate_egovframe_report` | 프로젝트 리포트 — `sections=["components"]`(기본) 설치 컴포넌트·참조 테이블·가이드 링크·이슈, `sections=["assessment"]` 5.x 전환 준비도 평가서(개요·전환 범위·의존성 조치·보안·SBOM·A–D 등급과 산식). Markdown/json, `outputPath` 로 새 파일 저장(선택) |
| `reassemble_egovframe_components` | 3.x/4.x 프로젝트에 복사된 공통컴포넌트 소스를 v5.0.7 로 재조립 — 원본 태그 식별(git blob id 대조), 원본·현재·목표 3-way 판정, 사용자 수정은 패치·작업 목록으로 보존(`reapply=true` 면 충돌 없는 파일은 3-way 병합으로 자동 재적용), 5.x 에서 없어진 파일은 백업 후 삭제, 매니페스트 생성, dryRun 기본·transaction·verify(compile) |
| `rehearse_egovframe_migration` | **전환 리허설** — 프로젝트 사본에서 재조립 → 전환 적용 → 컴파일 → pom 맞춤(공식 공통컴포넌트 v5.0.7 기준 parent·좌표·버전·scope) → 컴파일. 두 시점의 오류 수(javac 상한 없이), 누락 패키지·후보 좌표·연쇄 오류, 남는 수동 항목·파일, 사라지는 오류 순 작업 목록, 사본 pom 패치. 원본 불변(지문 비교), 최근 결과는 평가서에 실측으로 |
| `upgrade_egovframe_project` | 설치 컴포넌트를 upstream과 3-way 비교해 갱신 — 사용자 수정 보존(`reapply=true` 면 충돌 파일을 기준 태그·목표 태그로 3-way 병합, 합치지 못한 것만 거부), dryRun 기본, 적용 직전 재검증, 파일·백업·매니페스트 단일 transaction (파괴적, 게이트) |
| `explain_egovframe_component` | 컴포넌트 하나의 상세(설명·직접/전이 의존성·역의존·참조 테이블·가이드 링크·설치 명령)를 한 번에 반환 (읽기 전용) |
| `generate_egovframe_ci` | CI 설정 생성 — `platform` 으로 GitHub Actions(기본)·GitLab CI(`.gitlab-ci.yml`)·Jenkins(`Jenkinsfile`, Declarative), maven/gradle 자동 감지, dryRun, 기존 파일 보호. `supplyChain=true` 면 SBOM → 최소 요소 점검 → 전환 준비도 평가서 게이트(`failOn` 기준 초과 시 실패, 보고서·SBOM 보관), `npmRegistry`·`offlineBundle` 환경 변수. Maven 빌드 단계는 원격 저장소 일시 장애(5xx·연결 끊김)일 때만 `-U` 로 최대 3회 다시 실행하고, `mavenMirror` 로 사내 미러를 씁니다(v1.6) |
| `build_egovframe_project` | 생성한 프로젝트를 실제로 빌드(compile·test·package) — maven/gradle·mvnw/gradlew 자동 감지, 타임아웃·로그 상한, 컴파일 오류 파일/라인 구조화, 원격 저장소 일시 장애 구분(`failureKind: "repository-unavailable"`·`repository`·`failureHint`)과 다시 실행(`retryTransient`, v1.6), dryRun |
| `test_egovframe_project` | 테스트 실행 + JUnit XML 리포트(surefire·gradle) 구조화 — 스위트별 통과/실패/오류/건너뜀, 실패 케이스 메시지·예외 타입·테스트 파일/라인, `testFilter`, 이전 실행 리포트 제외, 원격 저장소 일시 장애 구분·다시 실행(v1.6), dryRun |
| `generate_egovframe_crud` | 공식 Development CRUD wizard 입력 체계 기반 코드 생성 — VO·Mapper(XML)·Service·Controller·JSP(선택)·JUnit 5(선택), Classic/Boot 분기, 전체 충돌 사전 검사 |
| `sync_egovframe_templates` | 공식 프로젝트 템플릿 통합 카탈로그(Initializr·MCP·Development) upstream 대조 — 추가/삭제/변경 항목과 MCP 커버리지 격차, zip 조달 템플릿의 고정 지문(sha256·크기)과 동봉 설정 템플릿의 변화 보고, 동봉 5.x 전환 규칙·의존성 기준 카탈로그의 drift(새 RTE·공통컴포넌트 태그와 옮겨진 태그, 새 parent 버전, 고정 pom sha256 변화)와 갱신 절차 보고, 저장소 템플릿 10종의 고정 커밋 뒤 upstream 변화(v1.27 — 움직였는지·새 커밋 수·표준프레임워크 버전, Initializr 고정 커밋을 받을 수 있는지; 알림일 뿐 생성은 고정 커밋으로 계속 같음), 네트워크 필요 |
| `generate_egovframe_config` | 공식 Initializr 설정 템플릿 21종으로 Spring 설정 파일 생성(오프라인 동봉) — datasource(DBCP/C3P0/JDBC·JNDI)·transaction(datasource/JPA/JTA)·cache·logging(log4j2 5종)·scheduling(Quartz 5종)·idGeneration(3종)·property, xml/javaConfig/yaml/properties, Initializr 폼과 같은 필드·기본값, 기존 파일 거부, dryRun |
| `migrate_egovframe_project` | 3.x/4.x 프로젝트의 5.x(Jakarta EE 9+·Spring 6·Java 17) 전환 — **진단**(기본, 읽기 전용): RTE Maven 좌표(`egovframework.rte:egovframework.rte.*`·`org.egovframe.rte:org.egovframe.rte.*` → `org.egovframe.rte:egovframe-rte-*`)·RTE 버전·저장소 URL·5.x parent, 패키지 접두어·이름 변경·제거 클래스(대체 안내), `javax→jakarta` 패키지·의존성 좌표, web.xml 스키마, 제거된 `egov-security/access/crypto` 네임스페이스, 교체 필요 라이브러리를 파일·라인 단위 `auto`/`manual` 항목으로 보고. **적용**(`apply=true`): auto 항목을 transaction 으로 치환, dryRun 기본, 원본 `migration-backup/` 보관·`migration-plan.json`, 실패 시 복구, 적용 후 재진단. **검증**(`verify=true`): compile 실행 후 컴파일 오류를 수동 항목과 연결한 작업 목록(해결될 오류 수 순). 공통컴포넌트 3.x→5.x 대응표(제거·이동 클래스)와 컴포넌트 단위 재조립 권고, `skipComponents` |
| `check_egovframe_dependencies` | 의존성 점검(읽기 전용) — 선언된 의존성(`resolve=true` 면 Maven `dependency:tree`·Gradle `dependencies` 로 해석한 전이 의존성까지, 트리 경로·선언/해석 버전 차이 포함)을 공식 5.x parent 기준(관리 좌표 139종 + Spring/Security/Boot 등 BOM 계열) + Spring Boot BOM 전체(1,473종) + RTE 모듈 전이 의존성(58종)과 대조해 기준 충족/기준 미만/parent 관리/전환 대상(3.x·4.x RTE·javax)/교체 필요(DBCP 1.x·Log4j 1.x·Jackson 1·Ehcache 2 등)/벤더 배포(국내 DBMS·GPKI)/기준 없음 분류(항목마다 기준 출처 표시), 5.x parent·Java 버전 판정, 보안 설정 존재 점검(sec.security·CSRF·XSS 필터·보안 헤더·HTTPS 저장소, 파일·라인 근거). 기본 오프라인, `offline=false` 면 OSV 취약점 조회 |
| `diagnose_egovframe_network` | 도구가 내려받는 호스트 7종(codeload·raw·media.githubusercontent, maven.egovframe.go.kr, repo1.maven.org, registry.npmjs.org, api.osv.dev)에 DNS 조회·HEAD 요청을 보내 도달 여부·소요 시간·실패 종류(DNS·타임아웃·TLS·프록시 인증·거부)를 보고하고, 환경에 맞는 처방(`HTTPS_PROXY`+`NODE_USE_ENV_PROXY=1`, `NODE_OPTIONS=--dns-result-order=ipv4first`, `NODE_EXTRA_CA_CERTS`)을 bash/cmd/PowerShell 명령으로 안내. 프로젝트 디렉터리 불필요, 파일 무기록 |
| `prepare_egovframe_offline_bundle` | **폐쇄망 오프라인 번들** — 인터넷 PC 에서 OSV Maven 덤프·고정 공통컴포넌트 아카이브·Initializr zip 템플릿·공통컴포넌트 태그 미러(·`include=["otel"]` 면 OpenTelemetry Java 에이전트 jar, v1.16)를 sha256 manifest 와 함께 새 디렉터리에 담음(dryRun 기본). 폐쇄망에서는 `EGOVFRAME_OFFLINE_BUNDLE` 로 다운로드·OSV·재조립 원본을 번들로 대체 |
| `generate_egovframe_sbom` | **SBOM 생성** — Maven/Gradle 프로젝트의 CycloneDX 1.6 JSON(기본) 또는 SPDX 2.3 JSON(`bomFormat="spdx-json"`)을 빌드 파일 변경 없이 생성(Maven: cyclonedx-maven-plugin makeAggregateBom, 해시·라이선스 포함 / Gradle: 해석된 의존성 트리로 구성). `enrich` 로 component 마다 기준 판정(`egovframe:status·basis·baseline`) 속성, `offline=false` 로 OSV 취약점을 `vulnerabilities[]` 에 포함. 출력은 프로젝트 안 경로(기본 `sbom/bom.cdx.json`, SPDX 는 `sbom/bom.spdx.json`), 기존 파일은 `overwrite` 없이는 거부, `dryRun`(기본)은 계획만 |
| `check_egovframe_sbom` | **SBOM 점검** — 기존 CycloneDX·SPDX 2.x SBOM(형식 자동 판별)의 최소 요소 7종(공급자·구성요소명·버전·고유식별자·의존관계·작성자·생성 시각) 충족 여부와 빠진 component, 빌드 도구 없이 purl 로 기준 재판정·OSV 재조회(생성 이후 새 취약점), `baselinePath` 와 비교(추가·제거·버전·판정·취약점), `vex=true` 면 CycloneDX VEX 초안(`in_triage`, BOM-Link, 사람의 판단 보존, CycloneDX 입력만). SBOM 파일은 바꾸지 않음 |
| `check_egovframe_secure_coding` | **보안약점 점검** — 행안부·KISA 개발보안 가이드(2021) 구현단계 보안약점 중 정적 패턴 14개 항목(규칙 20종 + v1.20 AI 규칙 3종 — 추출 한도 해제·가드 없는 프롬프트·모델 API 키 리터럴: SQL 삽입·XSS·경로 조작·URL 자동접속·OS 명령·XXE·약한 암호·난수·하드코드 정보·쿠키·오류 노출·빈 catch·역직렬화·디버그 코드)을 파일·라인·CWE·등급·조치·출처(공통컴포넌트 원본/수정본/매니페스트 없음·프로젝트·테스트)로. 예외 파일(사유·검토자), `baselinePath` 비교(새 항목), SARIF 2.1.0(`format=sarif`·`sarifPath`). 진단 보조이며 공인 진단을 대체하지 않음 |
| `fix_egovframe_dependencies` | **취약 의존성 자동 조치**(v1.9) — pom.xml(멀티 모듈 포함)에서 parent 상향 → parent·Boot BOM 보다 낮게 고정한 버전 제거 → 패키지가 같은 좌표 교체 → OSV 에 걸린 직접 적은 버전을 모든 권고를 피하는 가장 낮은 같은 major 릴리스로(저장소 maven-metadata 확인). major 변경·수정 버전 없음·parent 관리 버전·전이 의존성은 수동. 전·후 권고 수, 기본 dryRun, 적용은 transaction + compile 확인(실패 시 되돌림). [자세히](#취약-의존성-자동-조치-fix_egovframe_dependencies-v19) |
| `fix_egovframe_secure_coding` | **보안약점 자동 조치**(v1.7) — 고친 결과를 규칙으로 정할 수 있는 항목만 고치고 나머지는 사유와 함께 수동 항목으로. `<c:out escapeXml="false">`(줄바꿈 → `<br/>` 값은 `fn:escapeXml` 로 먼저 감싸고 단순 값은 `escapeXml` 제거, 본문 필드·HTMLTagFilter 등록 프로젝트는 수동), `printStackTrace()`·`System.out.println` → 클래스 로거, 쿠키 플래그는 제안만. 기본 dryRun, 적용은 백업·트랜잭션이며 재점검이 계획과 다르면 거부. CLI `fix`(`--write` 로 적용) |
| `verify_egovframe_startup` | **기동 검증**(v1.11) — 프로젝트를 바꾸지 않고 실제로 띄움: Boot 는 `spring-boot:run`·`bootRun`(빈 포트), Classic war 는 캐시의 고정 Tomcat 10.1/11.0(sha256 검증, `tomcatHome`)에 ROOT 로. 완료 문구 + HTTP(5xx 아님)로 판정, 실패면 원인 종류(포트·드라이버·DB 접속·테이블 없음·매퍼 XML 파일·줄·설정 누락·javax·실제로 실패한 빈과 정의 파일·GUI 빈·시간 초과·빌드)와 처방. [자세히](#기동-검증-verify_egovframe_startup-v111) |
| `summarize_egovframe_portfolio` | **포트폴리오(기관 단위) 현황**(v1.17) — 여러 프로젝트의 평가서를 한 표로: 입력은 프로젝트 디렉터리(평가서 실행, 병렬)·납품 패키지(`assessment/assessment.json` 읽기)·CI 아티팩트(`assess --json-out` 의 `egovframe-assessment.json` 또는 `egovframe-delivery/`) 자동 판별, `dir/*` 펼치기. 행(RTE·세대·전환/공급망/운영 등급·수동 항목·취약/노후 의존성·보안약점·컴포넌트·담당)·분포·먼저 손댈 것·이전 대비 변화·정렬·필터, Markdown·CSV(엑셀)·JSON, `outputDir`(새 디렉터리). CLI `portfolio` |
| `check_egovframe_access` | **접근 통제 점검**(v1.24, 읽기 전용) — 컨트롤러 핸들러마다 URL·HTTP·하는 일(C·R·U·D)·검증 수준(없음 < 로그인 < 역할 < 소유권, 호출 사전 `catalog/access-rules.json`)을 **URL 권한 표**(CSV)로, 전역 보호(Spring Security·인증 인터셉터·표준프레임워크 보호자원)를 읽고, 누락 의심을 근거와 함께: 검증 없는 변경 · 형제 핸들러보다 낮은 검증 · 소유권 비교 없는 수정·삭제(CWE-639) · 형제보다 낮은 상세 조회. `.egovframe-access-ignore.json`, 규칙 팩 `access` 절, 평가서 「접근 통제」절, 납품 항목 `access`. CLI `access`(`--fail-on high>0`). 호출 이름 기반 진단 보조 |
| `list_egovframe_rules` | **적용 중인 규칙·규칙 팩 검증**(v1.23, 읽기 전용) — 점검 규칙과 출처(동봉/기관 규칙 팩)·끈 규칙 목록, 팩 검증(틀리면 사유 전부). **규칙 팩**은 동봉 규칙 위에 얹는 기관 기준(데이터만): 보안약점(규칙 추가·등급·끄기)·운영(규칙 추가·임계값·끄기)·의존성(금지 좌표·최소 버전)·개인정보(컬럼 사전·암호화 호출). `EGOVFRAME_RULE_PACKS` 또는 `rulePacks` 파라미터, 여러 개면 뒤가 이김. CLI `rules` |
| `check_egovframe_privacy` | **개인정보 흐름·보호조치 점검**(v1.21, 읽기 전용) — 컬럼 이름 사전(`catalog/privacy-rules.json`, 항목 14종·등급 4종)으로 DDL·매퍼에서 개인정보 컬럼을 찾아 개인정보 파일(테이블 × 항목 × 등급, CSV)과 흐름표(테이블 → 매퍼 문장 읽기/쓰기 → Service → Controller → URL → 화면)를 만들고, 보호조치 누락을 근거와 함께: 고유식별정보·비밀번호·금융정보 평문 저장(높음)·화면 노출(중간)·로그 노출(중간). `.egovframe-privacy-ignore.json`, 평가서 「개인정보」절, 납품 항목 `privacy`. CLI `privacy`(`--fail-on high>0`). 이름·호출 패턴 기반 진단 보조 |
| `check_egovframe_operations` | **운영 준비 점검**(v1.15, 읽기 전용) — "기동은 되는데 운영에서 터지는" 설정을 규칙 데이터 21종(`catalog/operations-rules.json`, 출처 명시)으로 점검: SQL 로깅 드라이버·DEBUG 로그·콘솔 전용 로그·devtools·내장 DB·풀 크기/타임아웃·세션/쿠키·업로드 상한/경로·오류 노출·error-page·actuator·개발 플래그·운영 프로파일·비밀값·eGov Boot 보안 스타터(v1.18). 운영 설정 세트(Boot: application + prod 프로파일, Classic: globals·context-*.xml·web.xml·log4j2). 점검표·미달 항목(파일·줄·제안·근거)·등급 A–D, `.egovframe-ops-ignore.json`, 평가서 「운영 준비」절. CLI `ops`(`--fail-on ops:C`) |
| `map_egovframe_project` | **프로젝트 구조 지도·변경 영향**(v1.14, 읽기 전용) — 테이블 → 매퍼 XML(네임스페이스) → DAO/Mapper → Service → Controller → URL → 화면의 그래프를 정적 해석으로. `impactTable`·`impactUrl`·`impactClass`·`impactView` 로 영향 노드를 거리순으로, 인수인계 표 3종(화면 목록·프로그램 목록·DB 접근 표), 고아(호출 없는 매퍼·문장, URL 없는 Controller, 미참조 컴포넌트 테이블), 해석 실패율. `format` markdown·json(전체 그래프)·mermaid(범위 한정). CLI `map` |
| `externalize_egovframe_config` | **설정·비밀값 외부화**(v1.13) — 설정 파일의 DB 비밀번호·비밀 값을 저장소 밖으로: 판정은 보안약점 점검의 `hardcoded-config-password` 규칙·화이트리스트 그대로(+ XML `<property name="password" value="리터럴"/>`, 주석 제외). Spring 자리표시자로 읽는 키는 `${EGOV_…_PASSWORD}` 로(env), 표준프레임워크 암호화 값은 그대로 두고 복호화 키를 `egov-crypto-config.properties` 에서 빼 `Globals.CryptoConfigPath=${EGOV_CRYPTO_CONFIG:}` 로 외부 파일에서(crypto-path, runtime 5.x), 파일을 직접 읽는 키(`EgovProperties.getProperty`)·4.x `context-crypto.xml` 의 키는 수동 항목. `deploy/` 산출물 갱신, dryRun 기본, 트랜잭션(원본은 `migration-backup/`), 보안약점 전·후, `verify=true` 면 원래 값을 환경 변수로 주고 기동해 `config-missing` 이면 되돌림. CLI `externalize` (파괴적, 게이트) |
| `prepare_egovframe_database` | **DB 준비·적재 확인**(v1.10) — 조립 선별본·공통컴포넌트 전체·지정 스크립트를 문장 단위로 나눠 외래키·뷰 순서로 정렬하고 중복을 지우며, 선별본이 빠뜨린 참조 테이블을 통합 스크립트에서 보완. MySQL·MariaDB 는 테이블 문자셋 `utf8mb4_unicode_ci`·`SET NAMES utf8mb4`(upstream #1386·#1387). `scripts/egovframe-db/<db>/01-schema.sql·02-data.sql`·`docker-compose.db.yml`·적재 명령, `run=true` 면 Docker 로 적재해 테이블 수·필수 행·한글 왕복 확인. [자세히](#db-준비적재-확인-prepare_egovframe_database-v110) |
| `generate_egovframe_deploy` | **컨테이너·배포 산출물** — Dockerfile(멀티 스테이지·Classic war → Tomcat 10.1(Servlet 6.1+ 는 11.0) ROOT, Boot jar → Temurin JRE, 비루트·HEALTHCHECK, `buildInImage=false` 면 미리 빌드한 산출물)·`.dockerignore`·`deploy/docker-compose.yml`(DbType 별 DB 컨테이너·초기화 SQL)·`deploy/k8s/<app>.yaml`(Deployment·Service·ConfigMap·Secret·선택 Ingress). DB 설정은 Boot 환경 변수·Classic 설정 파일 덮어쓰기, `imageRegistry`(폐쇄망), `dockerfilePath`(템플릿 자체 Dockerfile 과 공존), `observability="otel"`(v1.16 — OpenTelemetry Java 에이전트·수집기·환경 변수). 새 파일만, `dryRun` 기본 v1.22: AI 조립물(rte-ai)이 있으면 compose 에 PGVector 서비스·`EGOV_AI_*`, Kubernetes 에 ConfigMap·Secret 자리 |
| `prepare_egovframe_delivery` | **납품 패키지**(v1.1) — 평가서·의존성 조치 목록·SBOM(CycloneDX·SPDX)·SBOM 점검과 VEX 초안·보안약점(SARIF)·배포 산출물(·구조 지도·빌드)을 새 디렉터리 하나에 모으고 `delivery-manifest.json`(파일별 sha256·입력 지문·rootHash)과 목차 `index.md` 를 씀. 실패 항목은 이유와 함께 목차에 남김. `previousDelivery` 로 이전 차수 비교(diff.md)와 VEX 판단 보존, `verify=true` 로 받은 패키지 재검증, `zip`, dryRun 기본. 프로젝트는 읽기만 |
| `generate_agents_md` | 프로젝트 진단 결과로 AI 코딩 도구용 `AGENTS.md` 생성 — 빌드·테스트 명령(래퍼 감지), RTE·5.x 전환 상태, DbType, 기본 패키지·설정 디렉터리, 설치 컴포넌트(매니페스트 여부), 규칙(좌표·백업 디렉터리·비밀 정보·의존성 기준), MCP 도구 목록. 기존 파일은 `overwrite` 없이는 거부, `dryRun`, ko/en, 파일명 변경(`CLAUDE.md` 등) |

## create_egovframe_project 파라미터

- `projectName` — 프로젝트명(artifactId). 소문자·숫자·하이픈 (예: `my-egov-app`)
- `groupId` — 자바 groupId (예: `egovframework.example`)
- `database` — `hsql`(기본) | `mysql` | `oracle` | `altibase` | `tibero` (템플릿 `Globals.DbType` 지원 값)
- `template` — `simple-backend`(기본, Spring Boot REST) | `simple-react` | `simple-homepage` | `portal-site` | `enterprise-business` | `web-sample` | `msa-edu` | `msa-common-components` | `mobile-device-api` | `ai-rag` | `web` | `boot-web` | `batch-file-scheduler` | `batch-file-commandline` | `batch-file-web` | `batch-db-scheduler` | `batch-db-commandline` | `batch-db-web` | `mobile-web` | `mobile-common-components` | `modulith-common-components` | `msa-portal-backend` | `msa-portal-frontend` (전체 23종, `list_egovframe_templates`로 확인)
  - 템플릿은 이 서버 버전이 고정한 커밋·지문으로 받습니다(v1.27: 응답에 커밋·표준프레임워크 버전·조사일 표시). 지금의 고정 지점은 5.1.0 입니다. `rteVersion` 으로 5.0.x 를 주면 저장소 템플릿(simple-react 제외 9종)은 5.1.0 갱신 직전의 고정 커밋을 받아 그 버전까지 pom 을 올리고, 5.1.0 판만 있는 zip 템플릿은 오류로 알립니다. `ref` 를 주면 고정을 쓰지 않고 그 ref 를 받습니다.
  - 레거시 템플릿(simple-homepage·portal-site·enterprise-business·web-sample)은 `egovProps/globals.properties`의 `Globals.DbType`에 DB 타입을 적용합니다.
  - `msa-edu`·`msa-common-components`·`mobile-device-api`·`ai-rag`는 멀티 프로젝트라 좌표·DB 자동 적용 없이 원본 그대로 생성하고 README 안내를 반환합니다.
  - `web`부터 `msa-portal-frontend`까지 13종은 **Initializr zip 조달** 템플릿입니다. 고정 commit 의 zip 을 받아 sha256·크기를 검증한 뒤 `pom.xml` 의 `###GROUP_ID###` 등 자리표시자를 채우고, `globals.properties`(배치는 `egovframework/batch/properties/`)에 DB 타입을 적용합니다. `msa-portal-*` 2종은 멀티 프로젝트라 자동 적용이 없습니다.
- `outputDir` — 생성 위치 상위 디렉터리
- `ref` — (선택) 내려받을 브랜치/태그/커밋. 미지정 시 **이 서버 버전이 고정한 커밋**(저장소 템플릿 10종, v1.26.2 — 각 템플릿의 5.1.0 갱신 커밋)·고정 지문(zip 템플릿)을 받아 같은 버전은 항상 같은 프로젝트를 만듭니다. upstream 최신은 `ref="main"`. 예: `main`, `v4.3.0`. zip 조달 템플릿에 `ref`를 주면 고정 지문 검증을 건너뛰며 결과에 그 사실이 표시됩니다.
- `dryRun` — (선택, 기본 `false`) `true`면 디스크에 쓰지 않고 생성 예정 파일 수·적용 설정만 미리보기
- `rteVersion` — (선택, v1.18) 생성 직후 pom 의 5.x parent·RTE 버전을 이 버전으로(`5.0.0`·`5.0.1`·`5.0.2`·`5.1.0`, alignParent 함의). `5.1.0` 은 태그 전 버전이라 안내를 남기고, 5.1.0 parent 가 올리는 JUnit 6 때문에 생기는 테스트의 `MediaType` 모호성(와일드카드 import 겹침)도 고칩니다(공식 simple-backend). 기본값은 5.0.x 그대로
- `alignParent` — (선택, 기본 `false`) `true`면 생성 직후 pom 의 5.x parent·RTE 버전을 최신 5.0.x 로 맞춤(v0.46). 공식 Initializr 템플릿은 parent 5.0.0(web·boot-web)·5.0.1(그 밖)로 만들어집니다

동작: 공식 템플릿 zip 다운로드 → 압축 해제(zip-slip 방지) → `pom.xml`의 groupId/artifactId/name 적용(부모 POM 좌표는 유지) → `application.properties`의 `Globals.DbType` 설정, 프론트엔드 템플릿은 `package.json`의 `name` 설정. 기존 디렉터리가 있으면 거부합니다. 다운로드에는 30초 타임아웃이 적용되어 무응답 시 무한 대기하지 않습니다. `dryRun`으로 먼저 안전하게 미리볼 수 있습니다.

## generate_egovframe_crud 핵심 파라미터

- `projectDir` — 대상 Maven/Gradle 프로젝트
- `tableName`, `entityName` — DB 테이블과 생성할 클래스명 (`entityName` 생략 시 테이블명에서 변환). `ddl` 을 주면 `tableName` 은 생략 가능(주면 DDL 의 테이블명과 같아야 함)
- `basePackage` — 기본 패키지. mapper·VO·service·impl·controller 패키지를 개별 재정의할 수도 있습니다.
- `fields` — `columnName`, `javaType`, `jdbcType`, `primaryKey`, `generated`, `nullable`, `label` 컬럼 스펙. 안전한 update/delete 생성을 위해 기본키가 최소 1개 필요합니다.
- `ddl`(v1.4) — `fields` 대신 `CREATE TABLE` 문. 컬럼·타입·`PRIMARY KEY`(인라인·테이블 제약)·`NOT NULL`·자동 증가(`AUTO_INCREMENT`·`IDENTITY`·`SERIAL`)·`COMMENT`(또는 `COMMENT ON COLUMN … IS`)를 읽어 필드를 만듭니다. COMMENT·DEFAULT 안의 콤마·괄호, COMMENT 의 "primary key" 문구, `'C:\'` 같은 끝 백슬래시와 `\'` 이스케이프에 속지 않습니다(공식 Initializr v5.0.7 DDL 파서 테스트와 같은 결과). `dialect` 가 `oracle`·`tibero` 면 `DATE` 를 `LocalDateTime` 으로 봅니다. 알 수 없는 타입은 String 으로 만들고 경고합니다.
- `search`(v1.4) — 목록 검색 대상 문자열 컬럼(최대 10). Mapper 목록·건수에 `<bind>` 로 만든 LIKE 패턴(방언 중립 — `||`·`CONCAT` 을 쓰지 않음)과 `searchCondition` 분기(없으면 전체 OR), classic 화면에 검색 조건 select 와 등록 화면의 `form:hidden` 검색 필드(이스케이프)를 넣습니다. 생략하면 v1.3 까지와 같은 출력입니다.
- `paging`(v1.8)·`pageUnit`(1–100, 기본 10)·`pageSize`(1–20, 기본 10) — 목록 페이징. Mapper 목록은 방언별로 MySQL·MariaDB·PostgreSQL·HSQL 이 `LIMIT #{recordCountPerPage} OFFSET #{firstIndex}`, Oracle·Tibero·Altibase·CUBRID 가 공통컴포넌트 매퍼와 같은 `ROWNUM` 감싸기(정렬 안쪽)이고 건수 쿼리는 같은 검색 조건 그대로입니다. classic 은 컨트롤러가 `PaginationInfo` 로 `firstIndex` 를 정하고(요청 값의 페이지 번호·크기는 1–100·1–20 으로 제한) 목록 화면에 `<ui:pagination type="text">`(렌더러 빈이 없어도 RTE 기본 텍스트 렌더러)와 `pageIndex` hidden 을 넣고, boot 는 `GET ?page=&size=`(size 1–100)에 `{content, totalCount, page, size}` 를 돌려줍니다. 방언은 `dialect` → 프로젝트의 `Globals.DbType` → 설정 파일의 JDBC URL·Spring 내장 HSQL(한 방언일 때) 순서로 정하고, 못 정하면 거부합니다. 생략하면 v1.7 까지와 같은 출력입니다.
- `profile` — `classic`(Spring MVC+JSP) 또는 `boot`(REST Controller)
- `checkDataAccess`, `checkService`, `checkWeb` — 공식 `wizard.xml`의 생성 그룹과 대응
- `includeJsp`, `withTest`, `dryRun` — JSP·JUnit 5 테스트 선택 생성 및 무기록 미리보기

```text
generate_egovframe_crud(
  projectDir="/work/my-egov-app",
  tableName="SAMPLE_BOARD",
  entityName="Board",
  basePackage="egovframework.example.board",
  profile="classic",
  fields=[
    { columnName: "BOARD_ID", javaType: "Long", jdbcType: "BIGINT", primaryKey: true, generated: true },
    { columnName: "TITLE", javaType: "String", jdbcType: "VARCHAR", nullable: false }
  ],
  withTest=true,
  dryRun=true
)
```

```text
generate_egovframe_crud(
  projectDir="/work/my-egov-app",
  basePackage="egovframework.example.notice",
  ddl="CREATE TABLE SAMPLE_NOTICE (NOTICE_ID BIGINT NOT NULL AUTO_INCREMENT COMMENT '공지 ID', SUBJECT VARCHAR(200) NOT NULL COMMENT '제목', WRITER VARCHAR(50), PRIMARY KEY (NOTICE_ID))",
  search=["SUBJECT", "WRITER"]
)
```

```text
generate_egovframe_crud(projectDir="/work/my-egov-app", basePackage="egovframework.example.notice", ddl="…", search=["SUBJECT"], paging=true, pageUnit=20)   # 방언은 Globals.DbType
```

생성 전 모든 대상 경로를 검사하며 기존 파일이 하나라도 있으면 아무 파일도 쓰지 않습니다. 지원 타입과 출력 계약은 [CRUD 생성 설계](design-crud-generation.md)를 참고하세요.

## generate_egovframe_config 핵심 파라미터

- `projectDir` — 대상 프로젝트
- `configId` — 설정 템플릿 id. `datasource` `datasource-jndi` `transaction-datasource` `transaction-jpa` `transaction-jta` `cache-ehcache-default` `cache-spring` `logging-console` `logging-file` `logging-rolling-file` `logging-time-rolling-file` `logging-jdbc` `scheduling-bean-job` `scheduling-method-job` `scheduling-simple-trigger` `scheduling-cron-trigger` `scheduling-scheduler` `idgen-sequence` `idgen-table` `idgen-uuid` `property`
- `format` — `xml`(기본) | `javaConfig` | `yaml` | `properties` (yaml·properties 는 logging 계열만)
- `fields` — 템플릿 변수 덮어쓰기. 필드명과 기본값은 Initializr 웹뷰 폼과 같습니다(예: `txtDatasourceName`, `rdoType`(DBCP|C3P0|JDBC), `txtDriver`, `txtUrl`, `txtUser`, `txtPasswd`, `txtConfigPackage`). 템플릿에 없는 필드나 선택지 밖 값은 거부합니다. 전체 목록은 리소스 `egovframe://catalog/config-templates` 참조
- `fileName` — 파일명(확장자 제외) 또는 JavaConfig 클래스명. 미지정 시 Initializr 기본값(`context-datasource`, `EgovDataSourceConfig` 등)
- `outputDir` — 프로젝트 상대 경로. 미지정 시 xml → `src/main/resources/egovframework/spring`(logging 은 `src/main/resources`), javaConfig → `src/main/java/<패키지>`
- `dryRun` — 내용·경로·컨텍스트만 반환

```text
generate_egovframe_config(
  projectDir="/work/my-egov-app",
  configId="datasource",
  format="javaConfig",
  fields={ txtConfigPackage: "kr.go.sample.config", rdoType: "C3P0", txtUrl: "jdbc:mysql://db:3306/app", txtUser: "app", txtPasswd: "…" }
)
```

기존 파일이 있으면 쓰지 않고 거부하며, 결과의 컨텍스트에서 비밀번호 필드는 가려집니다. 템플릿은 [eGovFramework/egovframe-vscode-initializr](https://github.com/eGovFramework/egovframe-vscode-initializr)(Apache-2.0)의 `templates/config` 를 commit·sha256 고정으로 동봉합니다. 설계와 upstream 에서 발견한 문제는 [설정 파일 생성 설계](design-config-generation.md)를 참고하세요.

## migrate_egovframe_project 파라미터

- `projectDir` — 진단할 프로젝트(허용 root 적용). `pom.xml`(다중 모듈 포함)·`build.gradle(.kts)`·`*.java`·`*.xml`·`*.jsp`·`web.xml`·`*.properties/yml` 을 읽으며 `target/`·`build/`·`.git/`·`node_modules/` 는 건너뜁니다
- `target` — `5.x`(기본) = 3.x/4.x → 5.x 전환, `5.0.2`·`5.1.0` 같은 `5.y.z` = 이미 5.x 인 프로젝트의 갱신(v0.46, 아래 "5.x 최신 유지"). `5.1.0` 은 v1.3 부터 — GitHub 태그 없이 저장소에 배포된 버전이라 명시할 때만 쓰고, 생략 시 기본 목표는 5.0.2 입니다
- `format` — `markdown`(기본, 수동 항목 → 자동 항목 순 요약) | `json`(항목 배열 `{file, line, kind, from, to, action, reason, edits?}` 과 `summary.byKind`, `sourceEra`)
- `apply` — `true` 면 2단계(적용). `dryRun`(기본 `true`)이면 파일별 변경 미리보기만, `false` 면 실제 치환
- `verify` — `true` 면 3단계(검증): 진단 뒤 `compile` 을 실행해 컴파일 오류를 수동 항목과 연결한 작업 목록을 반환(빌드 도구 필요, 파일 무기록)
- `skipComponents` — `true` 면 3.x 공통컴포넌트 디렉터리(재조립 권고 대상)의 자동 항목을 치환하지 않고 수동으로 남김

```text
migrate_egovframe_project(projectDir="/work/legacy-3.10-app")                       # 1단계 진단
migrate_egovframe_project(projectDir="/work/legacy-3.10-app", apply=true)           # 적용 계획(미리보기)
migrate_egovframe_project(projectDir="/work/legacy-3.10-app", apply=true, dryRun=false)  # 적용
migrate_egovframe_project(projectDir="/work/legacy-3.10-app", verify=true)   # 컴파일 → 오류 ↔ 수동 항목 작업 목록
migrate_egovframe_project(projectDir="/work/my-5x-app", target="5.0.2")             # 5.x 최신 유지 진단
migrate_egovframe_project(projectDir="/work/my-5x-app", target="5.0.2", apply=true, dryRun=false)  # parent·RTE 버전 갱신
migrate_egovframe_project(projectDir="/work/my-5x-app", target="5.1.0")             # 저장소 배포 5.1.0 까지(v1.3)
```

**5.x 최신 유지(v0.46)**: `target` 이 `5.0.x` 면 parent 버전·RTE 버전 속성·`org.egovframe.rte` 의존성의 리터럴 버전과 예전 parent 기본값을 그대로 덮어쓴 속성이 auto, 프로젝트의 실효 RTE 버전 이후 바뀐 API·동작을 소스(Java·XML·JSP)가 참조하는 곳(`rte-change`)과 공통컴포넌트 최신 유지 안내(`component-update`)가 manual 입니다. 3.x/4.x 프로젝트면 먼저 `target="5.x"` 로 전환하라고 안내합니다. 백업 디렉터리에는 `update-plan.json` 이 남습니다. 규칙의 근거와 공식 템플릿 실측은 [전환 설계 6단계](design-migration.md#6단계v0460-5x-최신-유지-migrate_egovframe_projecttarget502)에 있습니다.

**5.1.0 3단계(v1.28)**: 근거를 `v5.1.0-Beta-2` 태그(`617153f`, 프리릴리스 표시)로 옮기고 재배포된 parent·BOM(11-16)으로 규칙을 다시 만들었습니다 — parent 관리 속성이 Beta 1 값(Servlet 6.0·JUnit 6.1.3·Jackson 2.22.3)에서 Beta 2 값(Servlet 5.0·JUnit 5.12.2·Jackson 2.21.8)으로 바뀌어 JUnit 6 MediaType 항목은 5.1.0 에서 더 나오지 않고, `psl-reactive-r2dbc` 는 BOM 관리로 돌아와 규칙을 `r2dbc-repository-constructor`(생성자 추가만)로 고쳤습니다. 갱신 모드는 지금 parent 가 관리하지만 목표 parent 가 관리하지 않는 버전 없는 선언을 `unmanaged-dependency`(manual, 대안 좌표 제시)로 냅니다(web 5.0.2 → 5.1.0 의 `commons-fileupload2-jakarta-servlet6`).

**5.1.0 2단계(v1.18)**: 근거에 `egovframe-runtime` `5.1.x` 브랜치(5.1.0 Beta 소스, 커밋 고정)를 더했습니다. 갱신 모드가 새로 보는 것 — (1) `egovframe-boot-starter-security`·`access`·`crypto` 의존성(5.1.0 부터 자동구성 — 의존성만 있으면 적용되고, 보안 스타터는 `Globals.Auth=security` 가 아니면 Spring Boot 기본 보안으로 모든 URL 401: `check_egovframe_operations` 의 `egov-security-*` 규칙), (2) `deprecated-api`: Spring Security 6.5 폐기 예정 `AntPathRequestMatcher`·`MvcRequestMatcher`(목표와 무관 — 리터럴 패턴만 있는 파일은 `PathPatternRequestMatcher.withDefaults().matcher(…)` 로 auto, 변수 패턴·끝이 아닌 `**` 등은 파일 단위 manual), (3) `library-change`: 5.1.0 parent 의 JUnit Jupiter 6 이 만드는 테스트의 `MediaType` 모호성(auto, 단일 import 추가). 설계: [전환 설계 6-2단계](design-migration.md#6-2단계v1180-510-대응-2단계--소스-브랜치-근거boot-스타터폐기-예정-apijunit-6).

**5.1.0(v1.3)**: 표준프레임워크 5.1.0 은 공식 Maven 저장소에 배포됐지만(2026-09-28~10-12) GitHub `v5.1.0-Final` 태그·공지가 아직 없습니다. 그래서 `target="5.1.0"` 의 변경 근거는 git 태그 비교가 아니라 저장소의 5.0.2·5.1.0 **sources jar 비교**(모듈 27종, jar 별 sha256 고정)이고, 결과 notes 에 그 사실을 적습니다. 5.1.0 단계에서 큐레이션한 변경은 배치 Writer 리소스 경로(`file:`), `EgovAbstractServiceImpl` 업무 예외 도우미, 엑셀 Content-Disposition, 리액티브 예외 응답, `psl-reactive-r2dbc` 의 BOM 제외 5건입니다. 공식 web·boot-web 템플릿은 5.0.2 → 5.1.0 갱신 뒤 JDK 17 compile 을 통과합니다(CI 통합). 기본 목표·`create_egovframe_project(alignParent=true)` 는 태그가 나올 때까지 5.0.2 그대로이며, 5.0.x 프로젝트를 진단하면 5.1.0 이 있다고 안내합니다.

`action` 이 `auto` 인 항목(좌표·RTE 버전 속성·패키지 접두어·패키지 이름 변경·`javax→jakarta` 패키지와 의존성 좌표·저장소 URL·Java 버전·web.xml 스키마)은 적용 단계가 원문 오프셋 기준으로 치환하고, `manual`(제거된 클래스·네임스페이스·교체 필요 라이브러리·Spring 버전·5.x parent 권고)은 사유와 대체 API 를 함께 남깁니다. 적용은 하나의 transaction 이며 원본을 `migration-backup/<시각>-<id>/` 에 보관하고 `migration-plan.json` 을 남깁니다. 중간에 실패하면 작업 전 상태로 되돌립니다. 규칙의 출처와 제거 클래스 38종의 대체 근거는 [전환 진단 설계](design-migration.md)를, 규칙 자체는 리소스 `egovframe://catalog/migration-rules` 를 참고하세요. 이 도구는 파일을 쓰지 않습니다.

## check_egovframe_dependencies 파라미터

- `projectDir` — 점검할 프로젝트(허용 root 적용). Maven(다중 모듈 pom, `<properties>` 해석) 또는 Gradle
- `offline` — `true`(기본) 오프라인 기준 대조만 | `false` OSV(`api.osv.dev`) 취약점 조회 추가
- `resolve` — `true` 면 빌드 도구로 의존성 트리를 해석해 전이 의존성까지 판정(Maven `maven-dependency-plugin:3.8.1:tree`, Gradle `dependencies --configuration runtimeClasspath`; 빌드 도구·저장소 접근 필요). `resolveScope` `runtime`(기본) | `all`(test·provided 포함), `resolveTimeoutMs`
- `format` — `markdown` | `json`

CSRF 보호 점검은 정적 패턴 기반입니다. Java/XML 주석과 Java import만으로는 보호 설정이 있다고 판정하지 않으며, 메서드 참조·람다·레거시 체인·XML의 명확한 비활성화 설정이 보이면 활성 후보가 함께 있어도 `missing`과 검토 안내를 반환합니다. 이는 취약점 확정이 아니며, 여러 보안 체인이나 무상태 토큰 API의 정책상 예외는 사람이 확인해야 합니다.

```text
check_egovframe_dependencies(projectDir="/work/my-egov-app", offline=false)
check_egovframe_dependencies(projectDir="/work/my-egov-app", resolve=true, offline=false)   # 실제로 실리는 artifact 전부
```

OSV 조회는 트리에서 해석한 버전(`treeVersion`)을 우선 사용하고, 없으면 선언 속성을 푼 버전(`resolvedVersion`)을 사용합니다. parent/BOM이 관리하는 무버전 의존성도 `resolve=true`로 버전이 확인되면 조회합니다. 끝내 버전을 확정하지 못한 항목은 조회에서 제외하고 건수를 `notes`에 남깁니다. 제외된 항목은 취약점이 없다는 뜻이 아닙니다.

**버전 없는 선언(v1.28)**: 공식 parent 아래에서 버전 없이 선언했는데 그 parent 가 실제로 관리하지 않는 좌표(parent 직접 관리·parent 가 import 하는 BOM 구성원·Boot BOM 에 없음)는 `unversioned` 로 판정합니다 — Maven 이 "dependencies.dependency.version is missing" 으로 프로젝트를 읽지 않습니다. 이전 계열 parent 의 관리 버전과, 끝 숫자만 다른 관리 좌표(예: 5.1.0 web parent 의 `commons-fileupload2-jakarta-servlet6` → `…-servlet5`)를 대안으로 적습니다. 프로젝트가 버전을 정한 좌표(dependencyManagement 포함)와 프로젝트·parent 가 import 하는 BOM(`spring-cloud-dependencies` 등)이 관리할 수 있는 groupId 는 판단하지 않습니다.

**로컬 Maven 저장소의 재배포 전 사본(v1.28)**: 공식 parent 가 기준 계열(5.1.0)이면 로컬 저장소(`EGOVFRAME_MAVEN_LOCAL_REPO` > `MAVEN_OPTS` 의 `-Dmaven.repo.local` > `~/.m2/settings.xml` 의 `localRepository` > `~/.m2/repository`)의 parent·`egovframe-rte-root` pom 을 기준 sha256 과 견줘 `localRepository{dir,checked,stale[]}` 로 냅니다. 5.1.0 은 Final 태그 전에 같은 버전 번호로 다시 배포됐고(11-16 Beta 2 — Servlet 6.0 → 5.0, JUnit 6 → 5.12, Jackson 2.22 → 2.21), Maven 은 이미 받은 릴리스를 다시 받지 않아(-U 로도) 먼저 받은 PC 는 옛 관리 버전으로 빌드됩니다 — 사본 디렉터리를 지우라고 안내합니다.

**멀티 모듈·MSA(v0.47)**: Maven `<modules>`·Gradle `include`·루트 빌드 파일 없는 독립 프로젝트 묶음(공식 `msa-edu` 의 `backend/*`)을 탐지해 항목마다 `module` 을 붙이고 `workspace.modules` 에 모듈별 요약을 냅니다. 모듈 pom 은 자기 parent 로 판정하고, Gradle 은 `set('x', 'v')`·`ext` 버전 변수와 공식 parent `mavenBom`(BOM 관리)을 읽습니다. `resolve=true` 는 독립 프로젝트마다 트리를 해석해 합칩니다. 5.x 최신 유지·SBOM·보안약점·평가서도 모듈별 표를 냅니다([설계](design-workspace.md)).

`resolve=true` 결과는 항목마다 `origin`(`declared`·`transitive`)과 전이 경로 `via`(예 `egovframe-rte-ptl-mvc → spring-webmvc`), 선언과 다르게 해석된 버전(`treeVersion`·`resolution.differs`)을 담고, parent 가 관리하는 좌표가 기준 미만 버전으로 해석되면 비고에 알립니다. 해석에 실패하면 선언 기준 결과에 이유를 붙여 돌려줍니다.

기준은 공식 5.x parent(`org.egovframe.web:egovframe-web-config-parent`·`org.egovframe.boot:egovframe-boot-starter-parent` 5.0.2)의 `properties`·`dependencyManagement`, Boot parent 가 상속하는 Spring Boot BOM 전체(`spring-boot-dependencies` 3.5.6 + import 한 단계), RTE 모듈 18종의 전이 의존성에서 추출한 `catalog/dependency-baseline.json`(schemaVersion 2) 이며, v1.3 부터 parent 5.1.0 을 쓰는 프로젝트는 `catalog/dependency-baseline-5.1.json`(parent 5.1.0 이 import 하는 BOM `egovframe-rte-root` 를 한 단계 풀고, Boot BOM 3.5.16 에 Boot parent 의 재정의 속성을 반영, RTE 모듈 27종 — AI 모듈 3종 포함)으로 판정합니다. `-egov.N` 재빌드 좌표(예: `spring-security 6.5.11-egov.1`)는 원 버전 이상으로 비교하고 OSV 는 원 버전으로 조회하며 note 에 재빌드라고 적습니다(SBOM 공급자는 eGovFramework). 기준은 리소스 `egovframe://catalog/dependency-baseline` 로 조회할 수 있습니다. 대조 순서는 parent 직접 → 계열 → (Boot parent 프로젝트) Boot BOM → RTE 전이, 그 밖은 RTE 전이 → Boot BOM 이고 항목마다 `basis` 로 출처를 적습니다. RTE 전이 버전보다 낮게 명시한 좌표는 "충돌 가능" 사유와 함께 기준 미만으로 봅니다. 국내 벤더·기관 배포 좌표(Altibase·Tibero·CUBRID·GPKI·mGov)는 `vendor`, 기준에 없는 좌표는 `unknown`(판단 보류)으로 두고 둘 다 조치 목록에 넣지 않습니다. 보안 점검은 설정의 존재 여부와 근거만 보고합니다(설계: [의존성 점검 설계](design-dependency-check.md)).

## generate_egovframe_sbom 파라미터

- `projectDir` — Maven 또는 Gradle 프로젝트(허용 root 적용)
- `bomFormat` — `cyclonedx-json`(기본, CycloneDX 1.6) | `spdx-json`(v0.43, SPDX 2.3 — CycloneDX 로 만든 뒤 변환)
- `outputPath` — 프로젝트 상대 경로(기본 `sbom/bom.cdx.json`, SPDX 는 `sbom/bom.spdx.json`; `..`·절대 경로·symlink 이탈 거부), `overwrite` — 기존 파일 덮어쓰기(기본 거부)
- `scope` — `runtime`(기본: compile+runtime) | `all`(test·provided 포함)
- `enrich` — `true`(기본) component 마다 `egovframe:status`·`egovframe:basis`·`egovframe:baseline` 속성 부착
- `offline` — `true`(기본) | `false` OSV 결과를 CycloneDX `vulnerabilities[]`(`affects` 로 component 참조)로 포함
- `dryRun` — `true`(기본) 실행 없이 명령·출력 경로만 | `false` 생성·기록, `timeoutMs`(기본 600000)
- v0.40: `supplier`(공급자 — 주 component 와 `metadata.supplier`, 기본 pom `<organization><name>`)·`author`(`metadata.authors`, 기본 supplier)·`componentName`·`componentVersion`(주 component 덮어쓰기), `fillSuppliers`(기본 enrich 와 같음 — 공급자가 없는 component 를 `catalog/sbom-rules.json` 공급자 표로 보완하고 `egovframe:supplierBasis=catalog` 로 표시). 응답의 `minimum` 이 최소 요소 7종 판정을 요약합니다.

```text
generate_egovframe_sbom(projectDir="/work/my-egov-app")                              # 계획만
generate_egovframe_sbom(projectDir="/work/my-egov-app", dryRun=false, offline=false)  # sbom/bom.cdx.json + OSV
generate_egovframe_sbom(projectDir="/work/my-egov-app", dryRun=false, supplier="○○기관", author="○○정보기술")  # 최소 요소까지
generate_egovframe_sbom(projectDir="/work/my-egov-app", dryRun=false, bomFormat="spdx-json", supplier="○○기관")  # sbom/bom.spdx.json (SPDX 2.3)
```

Maven 은 `org.cyclonedx:cyclonedx-maven-plugin:2.9.3:makeAggregateBom` 을 좌표를 완전히 적어 호출하므로 pom 을 바꾸지 않으며(해시·라이선스 포함, 멀티 모듈 합산), Gradle 은 해석된 트리로 이 서버가 문서를 구성합니다(해시·라이선스 없음, 빌드 파일 변경 없음). 문서의 `metadata.tools` 에 이 서버가 기록됩니다. 기준 판정은 `check_egovframe_dependencies` 와 같은 규칙입니다(설계: [의존성 점검 설계](design-dependency-check.md)).

## check_egovframe_sbom 파라미터 (SBOM 점검)

- `sbomPath` — 점검할 SBOM(기본 `sbom/bom.cdx.json`; CycloneDX JSON 또는 SPDX 2.x JSON, 형식 자동 판별), `baselinePath` — 비교할 이전 SBOM(선택, 형식이 달라도 purl 좌표로 비교)
- `offline` — `true`(기본) | `false` OSV 재조회(생성 이후 새로 알려진 취약점·지금 조회되지 않는 취약점)
- `vex` — `true` 면 VEX 초안 작성·갱신(`vexPath`, 기본 `sbom/vex.cdx.json`, CycloneDX 입력만), `dryRun` — vex 미리보기
- SBOM 파일은 바꾸지 않습니다. VEX 는 새 파일로 만들고, 다음 실행은 기존 판단을 그대로 두고 새 항목만 덧붙입니다(깨진 VEX 는 덮어쓰지 않고 중단)

## SBOM 제출 준비

2027년까지 공공 분야에 도입되는 IT 시스템·SW 제품의 SBOM 제출이 제도화됩니다(SW 공급망 보안 로드맵, 2026-06). 제출물에는 "만들었다"보다 **빠진 요소가 없고, 이전 제출본과 무엇이 달라졌으며, 알려진 취약점을 어떻게 판단했는지**가 함께 있어야 합니다.

```text
generate_egovframe_sbom(projectDir, dryRun=false, offline=false, supplier="○○기관", author="○○정보기술")   # 1. 생성(최소 요소 포함)
check_egovframe_sbom(projectDir)                                     # 2. 최소 요소 7종 — 제출 가능/보완 필요
check_egovframe_sbom(projectDir, offline=false, vex=true)            # 3. 새 취약점 확인 + VEX 초안(in_triage)
#    → 담당자가 sbom/vex.cdx.json 의 analysis.state 를 not_affected(+justification)·exploitable·resolved 등으로 기록
check_egovframe_sbom(projectDir, baselinePath="sbom/bom-2026Q3.cdx.json", offline=false, vex=true)   # 4. 다음 제출 전: 비교 + 새 취약점만 VEX 에 추가
```

| 최소 요소 | CycloneDX 위치 | SPDX 2.3 위치 (v0.43) | 비고 |
|---|---|---|---|
| 공급자 | component `supplier`·`publisher`·`manufacturer` (주 component 는 `metadata.supplier` 도) | `PackageSupplier`(없으면 `PackageOriginator`) | 플러그인은 pom `<organization>` 이 있는 라이브러리만 `publisher` 를 채움 — 공식 web 템플릿 67종 중 17종(RTE 등)이 비어 공급자 표로 보완 |
| 구성요소명 · 버전 | `name` · `version` | `PackageName` · `PackageVersion`(`versionInfo`) | |
| 고유식별자 | `purl`(또는 `cpe`·`swid`) | `externalRefs` 의 `purl`(또는 `cpe23Type`·`cpe22Type`·`swid`) | |
| 의존관계 | `dependencies[]` 에 그 component 의 `bom-ref` 항목 | 그 패키지가 주어인 `DEPENDS_ON`(또는 `*_DEPENDENCY_OF` 의 대상) | 의존이 없어도 빈 `dependsOn` / `DEPENDS_ON NONE` 이 있어야 함(`NOASSERTION` 은 모름) |
| 작성자 | `metadata.authors`(또는 `metadata.manufacturer`) | `creationInfo.creators` 의 `Person:`·`Organization:` | 생성 도구(`metadata.tools` / `Tool:`)만으로는 작성 주체가 드러나지 않음 |
| 생성 시각 | `metadata.timestamp` | `creationInfo.created` | ISO 8601 — SPDX 는 필수 항목이라 원본에 없으면 변환 시각을 넣고 알림 |

규칙은 `catalog/sbom-rules.json` 데이터입니다(출처: NTIA 최소 요소 2021, SW 공급망 보안 가이드라인 1.0) — 국내 지침이 요소를 더하면 데이터로 추가합니다. CI 에서는 `npx -y egovframe-scaffold-mcp sbom-check --offline=false --fail-on "minimum,newVulns"` 로 제출 전 점검을 게이트로 걸 수 있습니다.

제출처가 SPDX 를 요구하면(가이드라인 1.0 은 SPDX·CycloneDX 를 모두 언급) `bomFormat="spdx-json"` 으로 같은 내용을 SPDX 2.3 JSON 으로 냅니다. 체크섬·선언 라이선스(이름만 있는 라이선스는 `LicenseRef-` + `hasExtractedLicensingInfos`)·OSV 권고(`SECURITY`/`advisory` externalRefs)·기준 판정(`egovframe:*` annotations)도 옮기므로, SPDX 로 낸 뒤 `check_egovframe_sbom(sbomPath="sbom/bom.spdx.json")` 의 재판정·비교가 CycloneDX 와 같은 결과를 냅니다. SPDX 3.0, 취약점 판단 자동화(VEX 상태는 사람의 결정), 중앙 저장소 제출 API 는 범위 밖입니다.

## AI 조립 — 5.1.0 AI 모듈 기준 (`add_ai_components`, v1.20)

표준프레임워크 5.1.0 은 공공 문서에 필요한 AI 부품(HWP·HWPX 추출, 주민등록번호 마스킹, 프롬프트 인젝션 가드, 감사)을 실행환경 모듈로 제공합니다. Boot parent 가 5.1.0 이상이면 공식 샘플(Spring AI 1.0.1)을 복사하는 대신 이 모듈로 작은 RAG 조립물을 **생성**합니다.

```text
add_ai_components(projectDir, stack="spring-ai", dryRun=true)             # parent 5.1.0 이상 → 5.1.0 AI 모듈 조립 계획
add_ai_components(projectDir, stack="langchain4j", formats=["pdf","docx"]) # 넣을 문서 파서 고르기(Markdown 은 항상)
add_ai_components(projectDir, stack="spring-ai", base="sample")           # 5.1.0 이어도 예전처럼 샘플 복사
add_ai_components(projectDir, stack="spring-ai", search="hybrid")         # v1.22: 벡터 + 어휘(pg_trgm) 순위를 RRF 로 융합
remove_egovframe_components(projectDir, components=["ai-rte-spring-ai"])   # 파일 삭제 + pom 원복
```

- **생성물**(앱 패키지 아래 `.ai`, 파일 4개): `EgovAiConfig`(추출기·가드·모델 클라이언트·PGVector — 모델·저장소는 첫 사용 때 연결), `EgovAiRagService`, `EgovAiController`(`POST /ai/documents` multipart `file` · `POST /ai/ask` `{"question"}`), `EGOV-AI.md`(환경 변수·운영 전 확인 사항). pom 에는 어댑터·모델 클라이언트·`*-pgvector*`·고른 파서만 마커 구간으로(버전은 parent 가 관리).
- **색인**: 추출(추출 한도·zip 폭탄/XXE 차단) → 정규화 → 한국어 문장 경계 청킹 → 개인정보 마스킹(주민등록번호·카드·계좌·비밀값 → 토큰) → 재색인(같은 파일 이름의 이전 청크 삭제). **질의**: 프롬프트 인젝션 가드(막히면 검색·모델 호출 없음) → 벡터 검색 → 문서 조각을 시스템 프롬프트에 넣어 OpenAI 호환 모델 호출. 가드 판정·마스킹 건수는 `EGOV_AI_AUDIT` 로그.
- **설정**: 환경 변수만 — `EGOV_AI_BASE_URL`(Ollama·vLLM·사내 게이트웨이의 서버 루트)·`EGOV_AI_API_KEY`·`EGOV_AI_CHAT_MODEL`·`EGOV_AI_EMBEDDING_MODEL`·`EGOV_AI_EMBEDDING_DIMENSIONS`·`EGOV_AI_PGVECTOR_URL`/`USERNAME`/`PASSWORD`·`EGOV_AI_GUARD_POLICY`. 소스에 값이 없습니다.
- parent 가 5.1.0 미만이면 `base=auto` 는 예전 샘플 조립 그대로이고, `base="rte-ai"` 는 거부하며 `migrate_egovframe_project(target="5.1.0")` 을 안내합니다. 샘플 조립물과 함께 설치할 수 없습니다.
- 실측(2026-11-12, 공식 boot-web 5.1.0 + PGVector(pg16) + OpenAI 호환 스텁): 두 스택 모두 컴파일·기동, 한글 파일 이름 Markdown·DOCX 색인, 색인의 주민등록번호 → `[RRN]`, 재업로드 시 행 수 그대로, 질의 왕복, 인젝션 문구 차단(모델 호출 0), remove 원복.
- **하이브리드 검색**(v1.22, `search="hybrid"`, 기본 `dense`): 실행환경의 `EgovPgTrgmLexicalSearch` 와 `EgovHybridDocumentRetriever`(Spring AI)·`EgovHybridContentRetriever`(LangChain4j)를 연결해 벡터 순위와 어휘 순위를 RRF 로 융합합니다. 조문 번호·문서 번호·고유명사·약어처럼 임베딩이 놓치는 질의를 어휘 채널이 잡고, 어휘 채널에만 잡힌 조각도 본문을 조회해 결과에 넣습니다. pg_trgm 확장·GIN 색인은 첫 사용 때 만들고(`EGOV_AI_LEXICAL_INIT=false` 면 `EGOV-AI.md` 의 SQL 을 DBA 가 적용), `EGOV_AI_LEXICAL_THRESHOLD`(0.3)·`EGOV_AI_LEXICAL_WEIGHT`(1.0)로 조정합니다. 데이터베이스 `LC_CTYPE` 이 `C` 면 한글이 어휘 채널에 잡히지 않습니다.
- **접근 통제 조각**(v1.22): 조립할 때 프로젝트의 보안 방식(`SecurityFilterChain` 설정 클래스 · 표준프레임워크 보안 스타터 · 인증 인터셉터 · 없음)을 찾아 `/ai/**` 를 인증 대상에 넣는 조각을 그 파일·클래스 이름으로 `EGOV-AI.md` 에 싣습니다. 프로젝트의 보안 설정 파일은 고치지 않습니다.
- **추출 실패**(v1.22): 추출 한도 초과(쪽수·압축 해제 크기)·손상 문서는 색인하지 않고 400 과 사유(올린 파일 이름, 임시 경로 없음)로 거부합니다. v1.20 은 200 응답의 `failures` 에 임시 경로가 들어 있었습니다.
- **배포**(v1.22): `generate_egovframe_deploy` 가 이 조립물을 감지하면 compose 에 PGVector 서비스 `ai-db`(헬스체크·볼륨, `AI_PGVECTOR_IMAGE` 로 이미지 변경)와 `EGOV_AI_*` 를, Kubernetes 는 ConfigMap 에 자리표시자(`CHANGE_ME_MODEL_SERVER_URL`·`CHANGE_ME_PGVECTOR_HOST`)와 Secret 에 `EGOV_AI_PGVECTOR_PASSWORD`·`EGOV_AI_API_KEY` 를 넣습니다. 조립물이 없으면 산출물은 그대로입니다.
- 실측(2026-11-16, 공식 boot-web 5.1.0 + PGVector(pg16) + OpenAI 호환 스텁, 두 스택): 임베딩이 같은 문서 6건 사이에서 문서 번호(`KX-7731`)·한글 조문 번호(`제27조의2`) 질의의 문서가 밀집 상위 4에는 없고 어휘 채널로 결과에 들어옴, 테스트가 hwplib·hwpxlib·PDFBox 로 만든 HWP·HWPX·PDF 표본의 추출·색인, 2,001쪽 PDF·압축 폭탄(300MiB) 거부, 생성한 compose 로 앱 + `ai-db` 기동 뒤 색인·질의.
- 하지 않는 것: 모델 서빙, 채팅 UI, 재순위화(reranker) 모델, 대화 메모리, Redis Stack 저장소, 접근 통제 설정의 자동 적용, Kubernetes 의 PGVector 배포(기관 PostgreSQL 을 가리키는 자리만), PGVector 이미지의 오프라인 번들 포함(이미지는 `docker save` 로 반입). 설계: [design-ai-components.md 9절](design-ai-components.md#9-510-ai-모듈-기준-조립-v120).

## 화면–쿼리–DB 정합성 (`validate_egovframe_project`, v1.25)

컴파일·기동·기능 시험이 모두 통과하는데 운영에서 드러나는 불일치 두 가지를 찾습니다. 공통컴포넌트는 v5.0.6 → v5.0.7 사이에 이것을 컴포넌트마다 손으로 고쳤습니다(목록·건수 4쌍, 화면 maxlength 42곳). 읽기 전용, 고치지 않습니다.

```text
validate_egovframe_project(projectDir)                          # 매퍼 정합성 + 화면–쿼리–DB 정합성(기본)
validate_egovframe_project(projectDir, consistency=false)       # 정합성 검사 빼기
npx -y egovframe-scaffold-mcp validate --project . --fail-on consistencyErrors>0
```

- **목록·건수 쌍**(`count-condition-mismatch`): `selectXList` ↔ `selectXListCnt`·`TotCnt`·`Count` 를 이름으로 짝짓고 동적 조건(`<if test>`·`<when test>`)의 test 식과 거르는 컬럼을 비교합니다. 한쪽에만 있는 조건이 있으면 페이지 수가 목록과 어긋납니다(오류). test 식은 같고 컬럼만 다르면 경고. 정렬·페이징·순번(RN) 조건은 빼고, `<include refid>` 조각은 펼치고, DB 별 매퍼 사본은 한 건(`variants`)으로 묶습니다.
- **입력 길이 3자 대조**: 화면 `maxlength`(`form:form` 의 `modelAttribute` 로 VO 를 찾음) · VO `@Size(max)`/`@Length(max)` · DDL 컬럼 길이. 필드와 컬럼은 매퍼의 INSERT(같은 자리)·UPDATE(`COL = #{field}`)에서 짝짓습니다 — 이름으로 추측하지 않습니다.
  - `length-exceeds-column`(오류): `@Size` 가 컬럼보다 김, 또는 VO 제약 없이 화면 `maxlength` 가 컬럼보다 김 → 저장 때 잘리거나 오류
  - `maxlength-exceeds-size`(경고): 화면 `maxlength` 가 `@Size` 보다 김 → 입력은 되는데 서버 검증에서 거부
  - 날짜 10자(`2026-11-23`)를 `CHAR(8)` 로 저장하는 관용은 제외. 바이트 단위 컬럼(Oracle `VARCHAR2(n)`)은 한글이 넘칠 수 있다고 안내
- `ok`(조립 무결성) 판정에는 넣지 않습니다(`mapper` 와 같음). 평가서에는 문제가 있을 때만 「화면–쿼리–DB 정합성」절(구조화 출력 `consistency`).
- 실측(2026-11-23): 공통컴포넌트 목록·건수 쌍 1,408개(DB 사본 포함) — v5.0.6 에서 21쌍 보고, 그중 upstream 이 고친 4쌍(당직체크·RSS태그·DB모니터링·송수신모니터링)은 v5.0.7 에서 사라지고 새 보고 없음. `maxlength > @Size` 54 → 12건(고쳐진 42건을 수정 전에 보고). v5.0.7 에 남은 `@Size`·화면 > 컬럼 7건(예: `ServerEqpmn.hdDisk` @Size 1000 > 컬럼 18). 0.7초. 공식 템플릿: web·boot-web·simple-backend·simple-homepage 0 / portal-site 오류 3·경고 10 / enterprise-business 오류 3. 생성 CRUD(`generate_egovframe_crud`)의 산출물은 통과합니다.
- 한계: 목록·건수는 동적 조건만 봅니다(고정 WHERE·조인 차이는 보지 않음 — upstream 수정 중 행사접수·주소록 건은 이 유형이라 못 찾습니다). 길이는 매퍼가 `parameterType` 으로 VO 를 받을 때만 컬럼과 잇습니다. 하지 않는 것: 자동 수정, 실제 DB 스키마 조회, JavaScript 검증, `NOT NULL`–`@NotNull` 대조. 설계: [design-project-map.md 6절](design-project-map.md#6-화면쿼리db-정합성-v125).

## 매퍼·DAO 정합성 (`validate_egovframe_project`, v1.19)

DAO 의 문자열 ID 호출(`selectList("NS.id")`)과 Mapper 인터페이스 메서드는 가리키는 문장이 XML 에 없어도 컴파일·기동이 통과하고, 그 화면을 누를 때 `Mapped Statements collection does not contain value`(인터페이스는 `BindingException`)로 실패합니다. 정적 해석으로 미리 찾습니다. 읽기 전용, 고치지 않고 후보만.

```text
validate_egovframe_project(projectDir)                       # 매니페스트·DbType 검사 + 매퍼 정합성(기본)
validate_egovframe_project(projectDir, mapper=false)         # 매퍼 검사 빼기
npx -y egovframe-scaffold-mcp validate --project . --fail-on mapperMissing>0
```

- **오류**: 없는 문장(`missing-statement`)·없는 namespace(`missing-namespace`) — 위치(파일·줄)와 비슷한 이름의 문장 후보(글자를 끼우거나 뺀 이름 먼저, 그다음 편집 거리) · `Globals.DbType` 의 DB 매퍼에 빠진 문장(`db-variant`) · `<include refid>`·`resultMap` 대상 없음 · 같은 파일 또는 같은 namespace·같은 DB 로 함께 올라가는 파일 사이 id 중복.
- **경고**: 다른 DB 매퍼에만 빠진 문장 · 문자열을 이어 만든 ID(`"NS.prefix" + x`)의 앞부분으로 시작하는 문장이 없음 · `parameterType`·`resultType` 의 프로젝트 패키지 클래스가 소스에 없음.
- `id="namespace.id"` 처럼 namespace 를 붙여 쓴 id 는 MyBatis 와 같이 짧은 id 로 맞춥니다. 같은 namespace 를 여러 파일이 나눠 쓰는 것(공통컴포넌트 `menuManageDAO`)은 허용됩니다. 주석·CDATA 안의 태그, 테스트 소스, iBATIS `sqlMap` 은 보지 않습니다.
- 결과는 `mapper` 에 따로 담고 `ok`(조립 무결성 — 매니페스트·DbType)에는 넣지 않습니다. 공식 템플릿 4종이 이미 결함을 갖고 있어 조립 검증이 늘 실패하게 되므로, 게이트는 CLI `--fail-on mapperErrors>0` 으로. CLI `--fail-on` 지표 `mapperErrors`·`mapperMissing`·`mapperWarnings`. 평가서 4절 「매퍼·DAO 정합성」에 건수.
- 실측(2026-11-10): 공통컴포넌트 v5.0.7 없는 문장 10곳(upstream 이 10-26 에 고친 6곳 + 아직 남은 `KnoManagementDAO`·`KnoAppraisalDAO` insert·delete 4곳, 후보 1순위가 upstream 의 정답 5/5) · main 4곳 · 0.6초. 공식 템플릿: web·boot-web 0, simple-backend 9, simple-homepage 21, portal-site·enterprise-business 41 — 모두 매퍼 XML 이 아예 없는 DAO(`BBSAddedOptionsDAO`·`RestdeManageDAO` 등)·빠진 문장·HSQL 매퍼에서 주석 처리된 문장으로, 하나씩 독립 확인한 실제 결함입니다. 설계: [design-project-map.md 5절](design-project-map.md#5-매퍼dao-정합성-v119). v1.26.1 부터 카탈로그가 고정하는 v5.0.7(2026-11-25 에 옮겨진 태그 `36abd0d`)에는 upstream 이 고친 6곳이 들어 있어 4곳만 남습니다.

## 기동 검증 (`verify_egovframe_startup`, v1.11)

전환·갱신·조립 뒤 "컴파일은 되는데 뜨지 않는다"를 확인합니다. 빈 생성 실패·설정 파일 경로·DB 접속·JDBC 드라이버·MyBatis 매퍼 XML 오류는 컴파일로 잡히지 않습니다.

```text
verify_egovframe_startup(projectDir)                                      # 띄워 보고 원인 분류(프로젝트 불변)
verify_egovframe_startup(projectDir, path="/login.do")                    # 기동 뒤 확인할 화면
verify_egovframe_startup(projectDir, tomcatHome="/opt/tomcat-10.1")        # 폐쇄망: 설치된 Tomcat 사용
npx -y egovframe-scaffold-mcp startup --project . [--fail-on failed]
```

- **실행**: Spring Boot 는 `mvn -B spring-boot:run`(Gradle `bootRun`)에 빈 포트를 `--server.port` 로. Classic war 는 패키징한 war 를 캐시(`EGOVFRAME_CACHE_DIR/tomcat`)의 고정 버전 Tomcat 10.1.61(Servlet 6.1 이상이면 11.0.27)에 `ROOT` 로 두고 임시 `CATALINA_BASE` 로 띄웁니다(`127.0.0.1` 에만, 셧다운·AJP 포트 끔). Tomcat 은 사내 미러(`EGOVFRAME_MAVEN_MIRROR`) → Maven Central → archive.apache.org 에서 받아 sha256 을 확인합니다.
- v1.28: actuator 가 있어 `/actuator/health` 로 확인할 때 보안 스타터(`spring-boot-starter-security`·`egovframe-boot-starter-security`)가 있으면 안내를 붙입니다 — Spring Boot 기본 보안은 health 를 열어 두어 200 이 업무 경로의 인가 상태를 말해 주지 않습니다(5.1.0 boot-web 실측: health 200 · `/` 401). `path="/"` 로 다시 확인하세요.
- **판정**: 로그의 기동 완료 문구(`Started …`·`Server startup in`) 뒤 HTTP(기본 `/`, Boot 에 actuator 가 있으면 `/actuator/health`) — 5xx·무응답이 아니면 기동(302 로그인 이동 포함). 웹이 아니면 완료 문구만.
- **원인 종류와 처방**(`cause`): `port-in-use` · `driver-missing`(드라이버 → 좌표, 예: `com.oracle.database.jdbc:ojdbc11`) · `db-connection`(JDBC URL, `prepare_egovframe_database`) · `db-schema`(접속은 됐는데 테이블 없음) · `mapper-xml`(파일·줄) · `config-missing`(없는 XML import·placeholder) · `javax-namespace`(`migrate_egovframe_project`) · `bean-creation`(실제로 실패한 안쪽 빈과 정의 파일, GUI 를 띄우는 빈) · `http-error` · `timeout` · `build` · `repository-unavailable`. 경로는 배포 사본(`…/WEB-INF/classes/…`)이 아니라 프로젝트 원본(`src/main/resources/…`)으로 보여줍니다. 예외 사슬(`chain`)과 로그 끝 60줄(`logTail`)도 함께.
- 끝나면 프로세스 트리를 끝내고 임시 디렉터리를 지웁니다. 프로젝트에 남는 것은 빌드 결과(`target/`)뿐입니다.
- 실측(2026-10-30): 공식 템플릿 7종(web·simple-homepage·portal-site·enterprise-business·mobile-web·boot-web·simple-backend)이 내장 HSQL 로 16–29초에 기동. 포털·업무 템플릿은 `create_egovframe_project(database="hsql")` 가 `Globals.Hsql.AutoInit` 을 켜도록 고친 뒤 뜹니다(전에는 빈 DB 로 떠서 `LETTNROLES_HIERARCHY` 조회 실패 — 이 도구가 찾은 것). batch-db-web 은 `hsqlManager` 빈이 GUI 창을 띄워 화면 없는 환경에서 실패합니다(템플릿 특성).
- 하지 않는 것: 화면 기능 테스트(URL 응답까지), 성능, 운영 WAS(JEUS·WebLogic) 기동, DB 컨테이너 자동 연결([설계](design-startup.md#기획에서-미룬-것)).

## 포트폴리오(기관 단위) 현황 (`summarize_egovframe_portfolio`, v1.17)

기관·사업자는 프로젝트 수십 개의 전환 준비도·취약점·버전·운영 준비를 한 표로 봐야 합니다. 평가서·납품 패키지·생성 CI 아티팩트가 이미 구조화 JSON 이라, 새 분석 없이 모으기·비교·표로 끝납니다.

```text
summarize_egovframe_portfolio(inputs=["D:/projects/*"])                                   # 디렉터리 아래 프로젝트 전부 평가(병렬 2)
summarize_egovframe_portfolio(inputs=["…/1차납품/*"], run=false, org="○○기관")            # 납품 패키지만 읽기
summarize_egovframe_portfolio(inputs=[…], previous="…/2026-10/portfolio.json", sort="migration", only="migration:C")
summarize_egovframe_portfolio(inputs=[…], ownerMap="owners.csv", outputDir="…/2026-11")  # portfolio.md·csv·json
npx -y egovframe-scaffold-mcp portfolio --inputs "D:/projects/*,D:/delivery/b" [--offline=false] [--output-dir out --write] [--fail-on migrationD>0]
```

- **입력**(디렉터리, 자동 판별): 프로젝트(`pom.xml`·`build.gradle` — `generate_egovframe_report` 평가서를 실행, `jobs` 병렬·`offline` 기본 true) · 납품 패키지(`delivery-manifest.json` — `assessment/assessment.json` 을 읽기만) · CI 아티팩트(`egovframe-assessment.json` 또는 `egovframe-delivery/`). 생성 CI(`generate_egovframe_ci(supplyChain=true)`)는 v1.17 부터 `assess --json-out egovframe-assessment.json` 을 아티팩트에 넣습니다 — `egovframe-supply-chain` 아티팩트를 내려받은 폴더를 그대로 입력으로. 끝이 `/*` 면 그 아래 디렉터리 전부(셸이 펼치지 않게 따옴표로). 실패한 입력은 사유와 함께 행에 남습니다.
- **행**: RTE 버전(없으면 parent)·세대, 전환 난이도·공급망·운영 준비 등급, 수동 전환 항목, 취약 의존성(OSV 를 조회한 평가서만 — 아니면 —)·노후 의존성, 보안약점 높음/중간, 공통컴포넌트 수, 평가일, 담당(`ownerMap` CSV `name,owner`).
- **집계**: 세대·등급 분포, 취약 프로젝트 수·권고 ID 합계, **먼저 손댈 것** — 여러 프로젝트에 걸친 취약 좌표·보안약점 규칙·운영 미달 규칙 Top N(`topN`).
- **비교·정렬·필터**: `previous`(이전 `portfolio.json`) → 프로젝트별 등급·권고 ID 변화, 신규, 빠진 프로젝트. `sort` name·migration·supplyChain·operations(나쁜 순)·vulnerabilities(많은 순). `only` — `migration:C`(C 이하)·`supplyChain:D`·`operations:C`·`vulnerabilities>0`·`secure>0`·`manual>=10`·`era:4.x`·`failed`, 쉼표로 여러 개(모두 만족).
- **출력**: Markdown 한 장·CSV(UTF-8 BOM·CRLF — 엑셀)·JSON. `outputDir`(비어 있는 새 디렉터리)에 `portfolio.md`·`portfolio.csv`·`portfolio.json` — 다음 달 `previous` 로. CLI 는 `--write` 가 있어야 씁니다. `--fail-on` 지표: projects·failed·migrationD·supplyChainD·operationsD·vulnerableProjects·secureHigh.
- 실측(2026-11-07): 공식 템플릿 6종 + 코퍼스 3.10.0·4.3.2 = 8 프로젝트 7초(병렬 4) — 세대 5.x 6·3.x 1·4.x 1, 전환 A2·B4·D2, 공급망 B5·C1·D2, 운영 B1·C7. 같은 프로젝트를 디렉터리·납품 패키지·CI 아티팩트로 넣어도 같은 행.
- 하지 않는 것: 웹 대시보드·서버, 저장소 자동 탐색(기관 Git 서버가 다양), 프로젝트 사이 의존 그래프. 설계: [design-portfolio.md](design-portfolio.md).

## 접근 통제 점검 (`check_egovframe_access`, v1.24)

로그인하지 않거나 남의 글 번호를 넣어도 수정·삭제가 되는 결함은 "있어야 할 검증이 없다"는 것이라 패턴 한 줄로는 못 찾습니다. 공통컴포넌트는 v5.0.6 → v5.0.7 사이에 핸들러 145개의 검증을 올렸고(소유권 검증 32 → 146개), 5.0.6 이하를 조립한 프로젝트와 그 패턴을 따라 쓴 코드에 같은 결함이 남아 있습니다. 읽기 전용이고 코드를 고치지 않습니다.

```text
check_egovframe_access(projectDir)                     # 누락 의심 + URL 권한 표
check_egovframe_access(projectDir, format="csv")       # URL 권한 표(감리 제출용): URL·HTTP·하는 일·검증 수준·전역 로그인·핸들러·근거
check_egovframe_access(projectDir, format="json", topN=200)
npx -y egovframe-scaffold-mcp access --project . [--fail-on high>0]
```

- **URL 권한 표**: 핸들러마다 하는 일(본문의 서비스 호출 동사, 없으면 메서드 이름)과 검증 수준 — 없음 < 로그인(`isAuthenticated`·`assertLoginUser`) < 역할(`getAuthorities`·`assertAdmin`·`@PreAuthorize`/`@Secured`) < 소유권(`assertOwner`·등록자 ID 비교). 주석·문자열 안의 호출은 세지 않습니다.
- **전역 보호**: Spring Security URL 규칙·인증 인터셉터의 경로 패턴을 읽어 로그인으로 막힌 URL 을 표시합니다. 표준프레임워크 보안(`Globals.Auth=security`·보안 스타터)은 역할–URL 을 DB 보호자원에서 읽으므로, 검증 없는 변경을 "확인 필요"(중간)로 낮춰 보고합니다 — URL 권한 표를 보호자원 데이터와 대조하세요. v1.26.1: 5.1.0 의 실행환경 보안 Java Configuration(`EgovSecurityConfiguration` 빈·`@Import`, `egov-security-config.properties` 의 `sqlRolesAndUrl`)도 같은 방식으로 판정합니다 — 공식 템플릿이 2026-11-27 부터 이 구성입니다.
- **누락 의심**: `unprotected-write`(검증 없는 등록·수정·삭제 — 전역 보호 밖이면 높음) · `sibling-mismatch`(같은 컨트롤러의 다른 변경 핸들러는 역할·소유권을 확인 — 높음, 근거로 그 메서드) · `missing-ownership`(수정·삭제가 로그인만 확인 — 중간) · `unprotected-detail`(형제 상세는 소유권 확인 — 낮음). 예외는 `.egovframe-access-ignore.json`(운영 점검 예외 파일과 같은 형식, `rule` = 종류).
- **기관 사전**: 규칙 팩의 `access` 절(`loginCalls`·`roleCalls`·`ownerCalls`·`ownerFields`·`publicUrlPatterns`)로 자체 권한 유틸과 공개 경로를 더합니다.
- 실측(2026-11-19): 공통컴포넌트 핸들러 1,206개 — upstream 이 v5.0.6 → v5.0.7 에서 검증을 올린 변경 핸들러 93개 중 v5.0.6 에서 73개(78.5%)를 보고, v5.0.7 에서 다시 보고하는 것은 1개. v5.0.7 에 남은 높음 52건(모두 형제 근거), 0.4초. 공식 템플릿 높음: web·boot-web 3 / simple-backend 2 / simple-homepage 3 / portal-site 57 / enterprise-business 33. v1.26.1(옮겨진 v5.0.7 태그 기준, 2026-11-27): 검증을 올린 핸들러 152개(변경 96) 중 변경 76개(79.2%)를 수정 전에 보고, 남은 누락 의심 277건(높음 49).
- 평가서에 「접근 통제」절(구조화 출력 `access`), 납품 패키지는 `include` 에 `access` 를 넣으면 `access/access.md`·`access.json`·`url-permissions.csv`(기본 포함 아님).
- 한계: 핸들러 안의 호출 이름만 봅니다 — 서비스·AOP·필터의 검증은 보이지 않고, 조회는 형제 근거가 있을 때만 보고합니다. 형제 불일치는 근거이지 결론이 아닙니다(본인 탈퇴처럼 달라도 되는 경우). 하지 않는 것: 자동 수정, 침투 시험, 역할 체계 설계. 설계: [design-access.md](design-access.md).

## 점검 기준선 — 새 항목만 게이트 (`baselinePath`, v1.26)

손대지 않은 공식 공통컴포넌트만으로 접근 통제 277건(높음 49)이 나오기 때문에 `--fail-on high>0` 은 첫날부터 실패합니다. 기준선은 지금 있는 항목을 목록으로 두고 **새로 생긴 것만** 막습니다. 보안약점 점검(v0.44)에 있던 방식을 운영·개인정보·접근 통제·정합성 점검으로 넓혔습니다.

```text
npx -y egovframe-scaffold-mcp access --project . --json-out .egovframe/baseline/access.json          # 기준선 만들기(커밋)
npx -y egovframe-scaffold-mcp access --project . --baseline-path .egovframe/baseline/access.json --fail-on "new>0"
check_egovframe_access(projectDir, baselinePath=".egovframe/baseline/access.json")                    # 항목마다 isNew, 요약 new·해결
validate_egovframe_project(projectDir, baselinePath=".egovframe/baseline/validate.json", maxIssues=5000)
generate_egovframe_ci(projectDir, supplyChain=true, baselineDir=".egovframe/baseline")                # 게이트에 점검 단계 4개
generate_egovframe_report(projectDir, sections=["assessment"], baselineDir=".egovframe/baseline")    # 절마다 새 항목·해결·그대로
```

- **기준선 파일** = 그 도구의 이전 JSON 결과 그대로입니다(별도 형식 없음). 대상 도구: `check_egovframe_secure_coding`·`check_egovframe_operations`·`check_egovframe_privacy`·`check_egovframe_access`·`validate_egovframe_project`(`mapper`·`consistency`).
- **지문**은 줄 번호가 아니라 대상(컨트롤러·메서드·URL, 테이블.컬럼, 문장 ID, VO 필드, 설정 키)으로 만듭니다. 위에 줄을 끼워 넣어도 같은 항목이고, 응답 언어와도 무관합니다. 이름·경로·종류가 바뀌면 해결 1 + 새 항목 1 입니다.
- **결과**: 항목 `fingerprint`·`isNew`, 요약 `new`(기준선이 없으면 `null`), `baseline { path, findings, resolved }`. CLI 지표 `new`(`validate` 는 `mapperNew`·`consistencyNew` 도).
- 다른 도구의 결과나 v1.25 이하의 결과(지문 없음)를 기준선으로 주면 오류입니다 — 조용히 전부 새 항목이 되지 않습니다.
- 기준선은 "아직 판단하지 않은 것", 예외 파일(`.egovframe-*-ignore.json`)은 "판단한 것(사유·검토자)"입니다. 의존성 점검에는 기준선이 없습니다(새로 공개되는 취약점을 가리면 안 됨 — SBOM 비교·VEX 사용).
- 실측(2026-11-27, 옮겨진 v5.0.7 태그 기준): 공통컴포넌트 v5.0.6 결과를 기준선으로 v5.0.7 → 접근 통제 새 항목 39·해결 105, 정합성 해결 46, 매퍼 해결 7. 4,800개 파일 위에 줄을 끼워 넣은 사본은 새 항목 0. 설계: [design-baseline.md](design-baseline.md).

## 기관 규칙 팩 (`EGOVFRAME_RULE_PACKS`·`list_egovframe_rules`, v1.23)

기관·사업자의 자체 기준(금지 라이브러리, 최소 버전, 추가 보안 규칙, 세션 시간 같은 임계값, 컬럼 이름 규칙과 암호화 솔루션)을 동봉 규칙 위에 얹습니다. 팩은 `rule-pack.json` 이 있는 디렉터리이고 데이터만 담습니다 — 형식과 예시는 [design-rule-packs.md](design-rule-packs.md).

```text
EGOVFRAME_RULE_PACKS=/opt/egov/org-pack                 # 모든 점검에 적용(여러 개는 OS 경로 구분자, 뒤가 이김)
list_egovframe_rules()                                   # 적용 중인 규칙·출처, 팩 검증
check_egovframe_secure_coding(projectDir, rulePacks=["/opt/egov/org-pack"])   # 이번 호출에만
npx -y egovframe-scaffold-mcp rules --rule-packs ./org-pack                   # 팩이 유효하면 종료 코드 0, 틀리면 3 과 사유
generate_egovframe_ci(projectDir, supplyChain=true, rulePacks=".egovframe/rule-pack")
```

- **적용 대상**: `check_egovframe_secure_coding`(규칙 추가·등급 조정·끄기) · `check_egovframe_operations`(규칙 추가 `line`·`lacks`·`pom`, 세션·업로드 임계값, 끄기) · `check_egovframe_dependencies`(금지 좌표 → `replace`, 최소 버전 미만 → `outdated`) · `check_egovframe_privacy`(컬럼 사전·암호화/마스킹 호출 사전). 평가서(`generate_egovframe_report`)·포트폴리오·납품 패키지는 이 점검들을 부르므로 함께 적용됩니다.
- **결과**: 팩을 적용하면 `rulePacks`(이름·버전·sha256·절)와 항목별 `source`(팩 이름)가 붙습니다. 평가서 머리말에 팩 이름과 지문, 포트폴리오 행에 팩 이름 — 프로젝트마다 팩이 다르면 비교 전에 경고합니다. 팩이 없으면 출력은 그대로입니다.
- **검증**: 형식·알 수 없는 키·정규식·id 중복·분류·check 종류·없는 규칙을 가리키는 설정·좌표·버전을 로드할 때 보고 문제를 전부 모아 거부합니다. 잘못된 팩이면 점검 도구도 실행하지 않습니다. 팩 경로는 `EGOVFRAME_ALLOWED_ROOTS` 검사를 받습니다.
- 실측(2026-11-16, 공식 템플릿 6종 + 예시 팩): 팩 보안 규칙(포괄 예외 처리) simple-backend 4·simple-homepage 9·enterprise-business 10건, 세션 임계값 30분으로 simple-backend·portal-site·enterprise-business 가 통과 → 미달, 금지 좌표 hsqldb 6종 모두 1건. 동봉 규칙의 결과는 팩 전후가 같습니다.
- 하지 않는 것: 팩 배포·서명, 원격 URL 에서 받기, 코드 실행 규칙, 전환·갱신 규칙의 팩화, 조치 도구(`fix_*`)의 범위 변경. 운영 점검의 `rules` 파라미터는 동봉 규칙 id 만 받습니다.

## 개인정보 흐름·보호조치 점검 (`check_egovframe_privacy`, v1.21)

개인정보 영향평가·감리에 내는 "개인정보 파일"과 "처리 흐름"을 DDL 과 화면을 손으로 대조해 만드는 대신 프로젝트에서 뽑습니다. 공통컴포넌트조차 주민등록번호를 평문으로 저장하는 경로가 있어(2026-11-13 실측), 조립한 프로젝트가 물려받은 것을 함께 찾습니다 — 읽기 전용이고 코드를 고치지 않습니다.

```text
check_egovframe_privacy(projectDir)                     # 개인정보 파일·흐름표·보호조치 누락
check_egovframe_privacy(projectDir, format="csv")       # 개인정보 파일 대장(테이블·컬럼·항목·등급·출처)
check_egovframe_privacy(projectDir, format="json", topN=100)
npx -y egovframe-scaffold-mcp privacy --project . [--fail-on high>0]
```

- **개인정보 컬럼**: 규칙 데이터 `catalog/privacy-rules.json` 의 이름 사전(컬럼 이름 전체에 대조) — 고유식별정보(주민등록·여권·운전면허·외국인등록) / 인증정보(비밀번호) / 금융정보(계좌·카드) / 일반(이동전화·전화·이메일·주소·생년월일·이름·사업자번호). 출처는 DDL 의 `CREATE TABLE` 과 매퍼 문장(DB 별 사본은 한 번).
- **흐름표**: 테이블마다 읽기·쓰기 문장 수 → Service → Controller → URL → 화면(v1.14 구조 지도).
- **보호조치 누락**: `plaintext-storage`(높음 — 암호화 대상 컬럼에 `#{…}` 로 쓰는데 문장에 SQL 암호화 함수가 없고, 호출 경로의 Java 에 그 필드와 암호화·해시 호출(`EgovFileScrty`·`egovEnvCryptoService`·ARIA·`PasswordEncoder` 등)이 가까이 없음) · `screen-exposure`(중간 — 고유식별정보를 마스킹 없이 출력, 입력 필드 제외) · `log-exposure`(중간). DB 별 매퍼 사본은 한 건(`variants`). 예외는 `.egovframe-privacy-ignore.json`(운영 점검 예외 파일과 같은 형식, `rule` = 종류).
- 실측(2026-11-13): 공통컴포넌트 v5.0.7·main — 개인정보 테이블 32·컬럼 91·고유식별정보 테이블 2, 높음 7(`COMTNEMPLYRINFO`·`COMTNGNRLMBER` 의 `IHIDNUM` insert·update 4 + 게시물·댓글 비밀번호 3), 사용자 비밀번호는 통과, 3.2–3.5초. 공식 템플릿: web·boot-web 0 / simple-backend 높음 5 / simple-homepage 3 / portal-site 2 / enterprise-business 5.
- 평가서에 「개인정보」절(구조화 출력 `privacy`), 납품 패키지는 `include` 에 `privacy` 를 넣으면 `privacy/privacy.md`·`privacy.json`·`personal-data-files.csv`(기본 포함 아님).
- 한계: 이름·호출 패턴 기반입니다 — 표준 용어가 아닌 컬럼은 못 찾고, 암호화 판정은 파일 단위(같은 파일의 다른 메서드가 암호화하면 통과), DB 암호화(TDE·플러그인·TypeHandler)는 모릅니다. 하지 않는 것: 법 해석·영향평가서 작성, 실제 데이터 스캔, 자동 암호화 적용, 접근기록 연결 점검. 설계: [design-privacy.md](design-privacy.md).

## 운영 준비 점검 (`check_egovframe_operations`, v1.15)

"기동은 되는데 운영에서 터진다"는 설정은 코드 점검·기동 검증이 잡지 못합니다. 공식 템플릿으로 시작한 프로젝트는 SQL 로깅 프록시 드라이버(`log4jdbc`)·DEBUG 로그·콘솔 전용 로그·devtools·내장 HSQL·튜닝 없는 풀을 운영에 그대로 가져갑니다(2026-11-04 실측). 이 도구는 운영 투입 전 체크리스트를 규칙 데이터로 돌립니다 — 읽기 전용이고 값을 고치지 않습니다.

```text
check_egovframe_operations(projectDir)                                    # 점검표·미달 항목·등급
check_egovframe_operations(projectDir, profile="prod")                    # Boot 운영 프로파일 지정(기본: prod·production·release·ops 중 있는 것)
check_egovframe_operations(projectDir, rules=["session-timeout","cookie-flags"], format="json")
npx -y egovframe-scaffold-mcp ops --project . [--fail-on ops:C] [--fail-on high>0]
```

- **운영 설정 세트**: Boot 는 `application.*` + 운영 프로파일 파일만(dev·local·test 프로파일 제외) — 운영 프로파일이 정한 키는 기본 파일의 값을 덮으므로 기본 파일의 그 줄은 보지 않습니다(properties). Classic 은 `globals.properties`·`context-*.xml`·`WEB-INF/web.xml`·`log4j2*.xml`/`logback*.xml`. 메시지 번들·매퍼 XML·`src/test` 제외.
- **규칙 21종**(`catalog/operations-rules.json`, 규칙마다 출처·조치·근거): `sql-logging-driver`(high) · `debug-log-level`(high) · `console-only-logging` · `devtools-dependency` · `embedded-db-in-production`(high) · `pool-size-missing`(low) · `pool-timeouts-missing`(low) · `session-timeout`(없음/60분 초과) · `cookie-flags` · `upload-limits`(없음/100MB 이상/확장자 없음) · `upload-path`(상대·/tmp·웹 루트) · `error-exposure`(high: include-stacktrace·show-sql·debug) · `error-page-missing` · `actuator-exposure`(high) · `egov-dev-flags`(LocalIp 127.0.0.1·Hsql.AutoInit) · `no-production-profile` · `hardcoded-secret-config`(보안약점 규칙과 같은 판정 → `externalize_egovframe_config`) · v1.18 보안 스타터(`egovframe-boot-starter-security` 가 의존성에 있을 때만): `egov-security-default-chain`(high — `Globals.Auth` 가 `security` 가 아니고 보안 자동구성 제외·자체 `SecurityFilterChain` 도 없으면 Spring Boot 기본 보안으로 모든 URL 401) · `egov-security-matcher-type`(high — 보호자원 SQL 에 `/**` 같은 PathPattern 인데 `request-matcher-type` 이 regex(기본)면 기동 실패) · `egov-security-weak-hash`(MD5·솔트 없는 SHA) · v1.28 `egov-security-permit-all-broad`(high — permitAll 목록에 `/**`·`/*`·`\A/.*\Z` 같은 전체 경로 패턴). v1.28 부터 matcher-type·weak-hash·permit-all-broad 는 실행환경(Classic) 보안 구성 `egov-security-config.properties`(5.1.0 web 템플릿 — `requestMatcherType`·`hash`·`permitAllList`, `sqlRolesAndUrl` 이 읽는 테이블의 적재 스크립트)도 봅니다. check 종류는 `line`(줄 패턴, 주석·자리표시자 제외)·`lacks`(해당 파일에 설정이 없음)·`pom`·`session-timeout`·`upload`·`profile`·`secrets`·`egov-security`.
- **결과**: 점검표(규칙 × ✅ pass / ⚠️ fail / ➖ n/a), 미달 항목(파일·줄·현재 값(비밀은 가림)·제안·근거), 등급 — 규칙 단위로 세어 A: 높음 0·중간 ≤1 / B: 높음 ≤1·중간 ≤3 / C: 높음 ≤3 / D. 예외는 `.egovframe-ops-ignore.json`(`ignores[]`: rule·path(디렉터리 접두어 가능)·line?·reason·reviewer — 보안약점 예외 파일과 같은 형식). 평가서(`generate_egovframe_report`)에 「운영 준비 점검」절(등급 산식에는 넣지 않음).
- 실측(2026-11-04, 공식 템플릿 6종): web C(DEBUG·콘솔 전용·내장 DB·세션 없음·쿠키) · boot-web B(콘솔 전용·devtools·세션 없음·운영 프로파일 없음) · simple-backend C(log4jdbc·devtools·HSQL·풀·./files) · simple-homepage·portal-site·enterprise-business C(log4jdbc·DEBUG·HSQL·풀 타임아웃·업로드 100MB·LocalIp·비밀값). portal-site 에 제안을 적용한 사본(실제 드라이버·INFO·풀 타임아웃·세션 30·50MB)은 B 가 되고 내장 HSQL 로 여전히 기동합니다(`test:operations-live`).
- 하지 않는 것: 자동 수정(운영 값은 부하·DB 정책에 따라 다름 — 제안만), 부하 시험·용량 산정, 운영 WAS(JEUS·WebLogic) 설정, OS·DB 서버 설정. 공식 운영 기준 문서가 없어 근거는 템플릿 기본값 실측·HikariCP/Spring Boot/Tomcat 문서입니다. 설계: [design-operations.md](design-operations.md).

## 프로젝트 구조 지도·변경 영향 (`map_egovframe_project`, v1.14)

인수인계·유지보수 투입 때 "이 테이블을 바꾸면 어디가 영향받나", "이 화면은 어느 서비스·매퍼를 타나"를 코드 검색 대신 지도로 봅니다. 읽기 전용이며 정적 해석(파일·정규식·심볼 테이블)입니다.

```text
map_egovframe_project(projectDir)                                         # 요약 + 인수인계 표 3종(topN 행씩)
map_egovframe_project(projectDir, impactTable="COMTNBBS")                 # 이 테이블을 쓰는 매퍼·DAO·Service·Controller·URL·화면(거리순)
map_egovframe_project(projectDir, impactUrl="/cop/bbs/selectArticleList.do")  # 이 URL 이 타는 Controller·Service·DAO·매퍼·테이블 + 링크하는 화면
map_egovframe_project(projectDir, impactClass="EgovArticleServiceImpl")   # 클래스는 양쪽
map_egovframe_project(projectDir, components=["bbs"], format="mermaid")   # 범위를 좁힌 그림(200 노드 이하)
map_egovframe_project(projectDir, format="json")                          # nodes·edges·statements·handover 전체
npx -y egovframe-scaffold-mcp map --project . [--impact-table COMTNBBS] [--json]
```

- **노드**: `table` · `mapper`(XML 네임스페이스 — `_SQL_mysql`·`_SQL_oracle` 같은 DB 별 사본은 하나로, 문장은 id 로 합침) · `class`(역할 `controller`·`service`·`service-impl`·`dao`·`mapper-interface`) · `url` · `view`(JSP·Thymeleaf 파일, 못 찾으면 뷰 이름 그대로). 공통컴포넌트 경로 아래면 `component`, 멀티 모듈이면 `module`.
- **간선**: 매퍼 → 테이블 `reads`/`writes`(문장 id), 클래스 → 매퍼 `calls`(`EgovComAbstractDAO` 의 `"네임스페이스.id"` 문자열 또는 `@Mapper` 인터페이스 ↔ 네임스페이스 FQN), 클래스 → 클래스 `injects`(`@Resource(name)` 는 빈 이름으로 구현체에, 인터페이스 타입은 구현체가 하나면 구현체로)·`implements`, URL → Controller `maps`(HTTP 메서드), Controller → 화면 `renders`(`return "…"`·`ModelAndView`), 화면·Controller → URL `links`(`c:url`·`form action`·`th:href`·`forward:`·`redirect:`). 주석(Java·XML·JSP)과 `src/test` 는 제외.
- **영향**(`impact`): 테이블은 위로(그 테이블을 읽고 쓰는 **문장을 부르는** 클래스만 — 매퍼 전체가 아니라), URL·화면은 아래로 테이블까지(부른 문장의 테이블만) + 링크하는 화면·렌더링하는 Controller 한 단계, 클래스는 양쪽. 인터페이스 ↔ 구현체는 같은 층(거리 +1). 테이블은 끝점이라 다른 매퍼로 번지지 않습니다.
- **인수인계 표**: 화면 목록(URL·메서드·Controller·화면·컴포넌트), 프로그램 목록(Controller → Service → DAO/Mapper → 매퍼 네임스페이스), DB 접근 표(테이블 × C·R·U·D × 매퍼). `prepare_egovframe_delivery(include=[…,"map"])` 가 `map/` 에 Markdown·JSON·CSV 3종으로 담습니다. `diagnose_egovframe_project` 는 요약 한 줄(테이블·URL·화면·고아 매퍼)을 냅니다.
- **고아·해석 실패**: 호출하는 Java 가 없는 매퍼 네임스페이스, 부르는 곳 없는 문장(인터페이스 매핑 네임스페이스는 제외), URL 없는 Controller, 카탈로그는 아는데 매퍼가 참조하지 않는 컴포넌트 테이블. 해석 실패율 = (동적 SQL `${…}` 테이블 문장 + 찾지 못한 뷰) / (문장 + 뷰 참조).
- 실측(2026-11-03): 공식 공통컴포넌트 v5.0.7 전체(Java 1,097·매퍼 XML 1,224·화면 788) — 0.7초, 테이블 173(카탈로그 170 전부 참조)·매퍼 149(문장 1,260)·Controller 164·URL 1,188·화면 735, 해석 실패율 0.9%(동적 SQL 0·못 찾은 뷰 20), 고아 매퍼 2(`PrntngOutptDA`·`egovOnepassDAO`)·문장 18. `impact(COMTNBBS)` = 매퍼 3·클래스 21·URL 91·화면 50. 4.3.2 → 5.0.7 은 URL +42 −36.
- 하지 않는 것: 런타임 호출 추적, 동적 SQL(`${}` 테이블 이름)의 완전한 해석(미해석으로 표시), 프런트(React) 라우팅, 리플렉션, 코드 수정. 설계: [design-project-map.md](design-project-map.md).

## 설정·비밀값 외부화 (`externalize_egovframe_config`, v1.13)

설정 파일의 DB 비밀번호 하드코딩은 보안 점검의 단골 지적입니다(공식 portal-site 는 `Globals.Password = pst01` 평문, 공통컴포넌트는 암호화 값이지만 복호화 키 `algorithmKey = egovframe` 가 같은 저장소에). 이 도구는 값을 저장소 밖으로 옮기고, 옮긴 뒤 실제로 뜨는지까지 확인합니다.

```text
externalize_egovframe_config(projectDir)                                  # 계획(dryRun): 찾은 값(가림)·바뀔 줄·환경 변수·수동 항목
externalize_egovframe_config(projectDir, dryRun=false)                    # 적용 — 원본은 migration-backup/ 에만(비밀 값 포함)
externalize_egovframe_config(projectDir, dryRun=false, verify=true)       # 적용 뒤 원래 값을 환경 변수로 주고 기동 확인(설정 해석 실패면 되돌림)
externalize_egovframe_config(projectDir, mode="crypto")                   # 암호화 키 파일 외부화만
npx -y egovframe-scaffold-mcp externalize --project . [--write] [--verify]
```

- **찾는 것**: `check_egovframe_secure_coding` 의 `hardcoded-config-password` 규칙과 화이트리스트(`.egovframe-secure-ignore.json`)를 그대로 — properties·yml 의 `*.password`·`*.secret` 류(빈 값·`******`·`${…}` 제외). 추가로 XML 의 `<property name="password" value="리터럴"/>`(주석 안 제외), `egov-crypto-config.properties` 의 `algorithmKey`·`algorithmKeyHash`, 4.x `context-crypto.xml` 의 `algorithmKey`, `Globals.File.algorithmKey`.
- **읽는 방식에 따라**(`action`): `env` — Spring 자리표시자(PropertyPlaceholderConfigurer)·Boot Environment 로 읽는 키는 값을 지우고 `${EGOV_MYSQL_PASSWORD}` 처럼(이름은 키에서: `Globals.` 를 떼고 대문자, Boot 키는 `SPRING_DATASOURCE_PASSWORD`). `crypto-path` — 표준프레임워크 암호화 값은 그대로 두고 키 줄을 주석으로 바꾼 뒤 `globals.properties` 에 `Globals.CryptoConfigPath=${EGOV_CRYPTO_CONFIG:}` 를 넣습니다(runtime 5.x `EgovCryptoConfiguration` 이 `@Value("${Globals.CryptoConfigPath:}")` 로 `file:` 경로를 받음). `deploy/secrets/egov-crypto-config.properties.example`(키·해시 `CHANGE_ME`, 해시 = base64(sha256(키)))을 만듭니다. `encrypted` — 암호화 값은 키 외부화로 보호. `manual` — `EgovProperties.getProperty("…")` 로 파일을 직접 읽는 키(자리표시자가 풀리지 않음), 4.x 네임스페이스 키, 배포 정의 파일(compose·k8s)의 값.
- **배포 산출물**: `generate_egovframe_deploy` 가 만든 `deploy/.env.example`·`docker-compose.yml`(app `environment`, 암호화 설정 파일 볼륨)·k8s `Secret`(`stringData`)에 변수 자리를 추가하고, 이후 `generate_egovframe_deploy` 는 설정의 `${EGOV_…}` 자리표시자를 읽어 같은 자리를 만듭니다.
- **확인**: 적용 뒤 보안약점 규칙 전·후 수(`secureCoding`). `verify=true` 면 `verify_egovframe_startup` 을 원래 값을 환경 변수로 준 채 돌려 전과 같이 뜨는지 보고, 설정 해석 단계에서 실패(`config-missing`, 자리표시자 미해결)면 파일을 되돌립니다(백업은 남김). DB 접속 실패처럼 외부화와 무관한 실패는 유지합니다.
- 결과·로그·`externalize-plan.json` 에 원래 값은 적지 않습니다(앞 2자 + `***`). 원본은 `migration-backup/<시각>-externalize-*/` 에만 — 저장소에 넣지 마세요.
- 실측(2026-11-03): 공식 portal-site — `Globals.Password` 1건 자리표시자, 암호화 키 2줄 외부 파일, `Globals.File.algorithmKey` 수동; `EGOV_PASSWORD`·`EGOV_CRYPTO_CONFIG` 를 주고 내장 HSQL 로 26초에 기동. 공식 공통컴포넌트 4.3.2 는 암호화 값 8건 그대로(4.x 는 `egov-crypto` 가 파일을 직접 읽어 자리표시자 불가) + 키 수동 1 — 5.x 전환 뒤 다시 실행하면 키가 외부 파일로 갑니다.
- 하지 않는 것: Vault·KMS 연동, 소스 코드 안의 하드코드 비밀(`hardcoded-secret` 규칙 — 코드 수정은 사람이), 암호화 값의 재암호화(새 키로 바꾸면 공통컴포넌트 `EgovCryptoInfo` 화면이나 `EgovEnvCryptoService.encrypt` 로), 운영 서버의 환경 변수 설정 자체. 설계: [design-externalize.md](design-externalize.md).

## DB 준비·적재 확인 (`prepare_egovframe_database`, v1.10)

공통컴포넌트는 테이블 수백 개가 있어야 뜹니다. 조립 때 DbType 별 DDL·DML 을 선별해 두지만(`scripts/egovframe-components/<db>/`) 어떻게 넣느냐가 첫 장벽이었습니다 — upstream 의 열린 이슈 두 건이 모두 적재 문제입니다(MySQL 8 Docker 초기화의 한글 이중 인코딩 #1386, latin1 클라이언트로 넣은 뒤 로그인 조회의 `Illegal mix of collations` #1387).

```text
prepare_egovframe_database(projectDir)                                    # 계획(dryRun): 원본·테이블 수·만들 파일·적재 명령
prepare_egovframe_database(projectDir, dryRun=false)                      # scripts/egovframe-db/<db>/ 와 docker-compose.db.yml 작성
prepare_egovframe_database(projectDir, run=true)                          # Docker 로 띄워 적재·확인(파일은 dryRun 에 따름)
prepare_egovframe_database(projectDir, database="postgres", scripts=["db/schema.sql","db/data.sql"])
npx -y egovframe-scaffold-mcp db --project . [--write] [--run] [--fail-on failed]
```

- **원본 고르기**: `scripts` 를 주면 그 파일들(순서대로). 없으면 조립 선별본(`scripts/egovframe-components/<db>/ddl·dml/`, 매니페스트 설치 순서 — 의존 컴포넌트가 앞) → 공통컴포넌트 전체 프로젝트(`script/ddl·dml/<db>/`) → 경로에 DB 이름이 있고 파일 이름이 `ddl·schema·create` / `dml·data·insert` 인 `*.sql`. DB 종류는 `database` 또는 프로젝트의 `Globals.DbType`·JDBC URL.
- **정리**: 따옴표·주석·`$$` 를 지키며 문장으로 나눠 스키마·데이터로 가르고, 같은 문장은 한 번만(컴포넌트 선별본은 공유 테이블을 겹쳐 담습니다 — 공식 4종 조립에서 430여 개), 테이블·뷰는 외래키·뷰 참조 순서, 데이터도 부모 행이 먼저입니다. 원본의 `SET`·`COMMIT` 은 빼고 우리 머리말을 둡니다.
- **빠진 참조 보완**: 선별본이 참조하는데 정의가 없는 테이블(예: `bbs` 의 `COMTCCMMNDETAILCODE` → `COMTCCMMNCODE` → `COMTCCMMNCLCODE`)은 공통컴포넌트 통합 스크립트(프로젝트의 `script/` 또는 매니페스트의 고정 커밋 아카이브)에서 정의·인덱스·기본 데이터를 가져옵니다(`supplemented`). MySQL 은 외래키 검사를 끄고 넣어 이 문제가 드러나지 않지만 PostgreSQL·Oracle 은 CREATE 가 실패합니다. `offline=true` 면 내려받지 않습니다.
- **문자셋**: MySQL·MariaDB 는 테이블마다 `DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`(없으면 붙이고 utf8·latin1 이면 바꿈)와 스크립트 첫 줄 `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci` — Docker 초기화든 `--default-character-set=latin1` 클라이언트든 같은 결과가 됩니다. PostgreSQL 은 `SET client_encoding = 'UTF8'` 과 `--encoding=UTF8` DB, Oracle·Tibero 는 `NLS_LANG=KOREAN_KOREA.AL32UTF8` 안내, 데이터 끝 `COMMIT`.
- **산출물**: `scripts/egovframe-db/<db>/01-schema.sql`·`02-data.sql`(`includeComments=true` 면 `03-comment.sql`), MySQL 8.4·MariaDB 11.4·PostgreSQL 16 은 `scripts/egovframe-db/docker-compose.db.yml`(배포 산출물과 같은 이미지·문자셋 설정, DB 이름·계정·포트는 설정 파일 값, 비밀번호는 `DB_PASSWORD` 환경 변수 — 파일에 쓰지 않음, `127.0.0.1` 에만 공개). 적재 명령은 bash·cmd 로. 기존 파일은 덮어쓰지 않습니다(같은 내용이면 그대로, 다르면 거부).
- **확인(`run=true`)**: 임시 디렉터리의 준비본을 초기화 스크립트로 마운트해 공식 이미지를 띄우고(`imageRegistry` 로 사내 미러), 초기화 오류 줄, 테이블 수(= 준비한 수), 필수 행(관리자 계정·메뉴·공통코드·ID 생성·권한 — 데이터에 있는 것만), 한글 왕복(데이터의 첫 한글 값을 HEX 로 비교)을 봅니다. 컨테이너는 지우고(`keep=true` 면 남기고 포트를 알려줌) 프로젝트 파일은 `dryRun` 에 따릅니다.
- 실측(공통컴포넌트 v5.0.7 전체): 테이블 182·뷰 1·문장 407+976, MySQL 8.4 16초·PostgreSQL 16 5초에 오류 0·필수 행·한글 통과. 원본을 그대로 MySQL Docker 초기화에 넣으면 `상담답변관리` 가 이중 인코딩되고(#1386), latin1 클라이언트로 넣어도 깨집니다 — 준비본은 두 조건 모두 그대로입니다. 조립 4종(bbs·uss.umt·sec.ram·sym.mnu.mpm)의 PostgreSQL 은 빠진 공통코드 테이블 3개를 보완해 34개 테이블로 통과합니다. v1.26.1: 옮겨진 v5.0.7 은 MySQL 스크립트가 `SET NAMES utf8mb4` 로 시작해(upstream 수정) 원본도 두 조건에서 깨지지 않습니다 — 준비본은 그 위에서도 같은 결과이고, 테이블 정렬 규칙 고정·참조 보완·순서 정리는 그대로 필요합니다.
- 하지 않는 것: 운영 DB 적재, 스키마 비교·마이그레이션(Flyway 류), 데이터 이관.

## 컨테이너·배포 산출물 (`generate_egovframe_deploy`)

```text
generate_egovframe_deploy(projectDir)                                          # 미리보기(dryRun) — 파일 내용과 사용법
generate_egovframe_deploy(projectDir, dryRun=false)                            # Dockerfile·.dockerignore·deploy/docker-compose.yml·deploy/k8s/<app>.yaml
generate_egovframe_deploy(projectDir, dryRun=false, imageRegistry="harbor.example.go.kr/dockerhub", buildInImage=false)   # 폐쇄망
generate_egovframe_deploy(projectDir, dryRun=false, dockerfilePath="deploy/Dockerfile", ingressHost="egov.example.go.kr")  # 템플릿 자체 Dockerfile 과 공존
generate_egovframe_deploy(projectDir, dryRun=false, observability="otel")      # + OpenTelemetry 에이전트(이미지)·수집기(compose·k8s)·deploy/otel/
```

**관측(v1.16, `observability="otel"`)**: Dockerfile 이 OpenTelemetry Java 에이전트(고정 버전, sha256 확인)를 `/opt/otel/opentelemetry-javaagent.jar` 에 두고 — 빌드 컨텍스트 `deploy/otel/opentelemetry-javaagent.jar` 가 있으면(폐쇄망, 오프라인 번들 `include=["otel"]`) 그것을, 없으면 `OTEL_AGENT_URL`(기본 Maven Central, compose `.env`·`--build-arg`) — compose·Kubernetes 가 `JAVA_TOOL_OPTIONS`·`OTEL_SERVICE_NAME`·`OTEL_EXPORTER_OTLP_ENDPOINT`·`OTEL_RESOURCE_ATTRIBUTES` 로 붙여 OpenTelemetry Collector(core 배포판, `deploy/otel/collector.yaml`·k8s ConfigMap)로 trace·metric·log 를 보냅니다. 수집기는 기본 `debug` 출력이고 기관 백엔드(`otlp_http`·`prometheus`)는 설정 주석 예시, 저장·대시보드(Grafana·Loki·Tempo, AGPL)는 동봉하지 않습니다. 같은 이미지에서 `JAVA_TOOL_OPTIONS` 를 지우면 에이전트가 붙지 않습니다. 실측(2026-11-06): 공식 boot-web·web 에서 HTTP 1건 뒤 수집기에 span 120여·metric 30여·log 수십, 기동 5.0s/4.5s(boot-web)·5.4s/4.2s(web, 에이전트 유/무). 단일 프로젝트만(다중 서비스는 안내). [설계](design-deploy.md#6-1-관측-내보내기-v116-observabilityotel).

| 프로젝트 | 실행 이미지 | DB 설정 주입 | 헬스체크 |
|---|---|---|---|
| Classic(war) — web·template·mobile 등 | `tomcat:10.1-jdk17-temurin`(Servlet 6.1 이상 직접 선언 시 11.0), WAR 를 `webapps/ROOT` 로 풀어 둠 | `globals.properties` 사본(DB 호스트·비밀번호만 바꿈)을 compose 볼륨·Kubernetes Secret 으로 `WEB-INF/classes/…` 에 덮어씀 | `/` |
| Boot(jar) — boot-web·simple-backend·batch-web 등 | `eclipse-temurin:17-jre`, `exec java $JAVA_OPTS -jar` | Spring 환경 변수(`Globals.mysql.Url` → `GLOBALS_MYSQL_URL`, `spring.datasource.url` → `SPRING_DATASOURCE_URL`) | actuator 프로브가 있으면 `/actuator/health/liveness`·`readiness`, 아니면 `/` |
| Boot 배치(웹 없음) | 위와 같음 | 위와 같음 | 없음(포트·Service 없이, Job·CronJob 안내) |
| 멀티 모듈·MSA(v0.47) | 서비스 모듈마다 위 규칙(자체 Dockerfile 이 있으면 그대로) | 모듈 설정은 Spring 환경 변수, 설정 서버 native 저장소는 `deploy/config-repo` 사본 | 서비스마다 위와 같음, compose `depends_on: service_healthy` |
| 라이브러리 jar·빌드 파일 없음 | — | — | 만들지 않고 이유를 돌려줌 |

- **DB**: mysql 8.4·mariadb 11.4·postgres 16 은 compose 에 DB 컨테이너를 붙이고 템플릿의 DDL·DATA 를 초기화 스크립트로 마운트합니다(`--lower-case-table-names=1`, utf8mb4). 오라클·티베로·알티베이스·큐브리드는 연결 정보만 쓰고, Kubernetes 는 클러스터 밖 DB 를 가정해 `CHANGE_ME_DB_HOST`·Secret 자리표시자를 둡니다.
- **보안 기본값**: 비루트(uid 10001)·`runAsNonRoot`·`seccompProfile RuntimeDefault`·`allowPrivilegeEscalation false`·`capabilities drop ALL`·리소스 요청/제한·startup/readiness/liveness 프로브.
- **폐쇄망**: 기반 이미지는 `ARG BASE_REGISTRY`(기본 `imageRegistry`)로 사내 레지스트리에서 받고, `# syntax` 지시어를 쓰지 않아 BuildKit 프론트엔드 이미지를 받지 않습니다. 컨테이너 안에서 Maven 저장소에 닿지 않으면 `buildInImage=false` 로 호스트에서 빌드한 산출물만 담습니다. 반입할 이미지: `tomcat:10.1-jdk17-temurin`·`eclipse-temurin:17-jre`·`eclipse-temurin:17-jdk`(미리 빌드할 때)·`maven:3.9-eclipse-temurin-17`(이미지 안에서 빌드할 때)·DB 이미지(`docker save`/`docker load` 또는 사내 Harbor 프록시 캐시).
- **멀티 모듈·MSA(v0.47)**: 서비스 모듈마다 이미지와 하나의 `deploy/docker-compose.yml`(+ `.env.example`)·`deploy/k8s/<서비스>.yaml` 을 만듭니다. 설정의 `localhost:포트`·`127.0.0.1:포트` 는 포트로 대상을 찾아(서비스 `server.port`·DB 3306/5432·RabbitMQ 5672·Redis 6379) 서비스 이름으로 바꾸고, 모르는 포트는 바꾸지 않고 보고합니다. `server.port=0` 서비스는 8080 으로 고정하고, RabbitMQ 는 원격 접속이 막힌 `guest` 대신 `egov` 계정을 씁니다. v1.28: 5.1.0 구성 — 서비스가 내장한 DB 서버(`msa-common-components` 의 ConfigServer 가 띄우는 공유 HSQLDB, `hsql.port` 9001)를 대상으로 삼아 바인딩 주소를 `0.0.0.0` 으로 열고 DB 컨테이너는 두지 않으며, `host: ${RABBITMQ_HOST:localhost}` 처럼 자리표시자 기본값으로 적은 호스트도 바꾸고, Redis 비밀번호를 쓰는 서비스가 있으면 Redis 를 같은 비밀번호(`.env` 의 `REDIS_PASSWORD`)로 띄웁니다 — 5.1.0 `msa-common-components` 의 ConfigServer·Eureka·Gateway·EgovBoard·EgovLogin(+RabbitMQ·Redis)이 compose 로 떠 Eureka 에 등록되는 것을 실측(`test:workspace-live`). `modules=["egovboard"]` 처럼 일부만 고르면 먼저 띄워야 하는 서비스·인프라가 함께 들어갑니다. 공식 `msa-common-components` 는 실제 기동에서 6개 컨테이너 healthy·Eureka 등록·Gateway health UP 을 확인했습니다.
- **실측**: 공식 web(Classic)·boot-web(Boot) 템플릿은 hadolint 경고 0·kubeconform(쿠버네티스 1.31) 통과, 실제 빌드·기동에서 HTTP 200·healthy·uid 10001. 공식 simple-backend(Boot + MySQL)는 compose 로 readiness UP·`/mainPage` 가 MySQL 초기화 데이터를 돌려주고, 공식 portal-site(Classic + MySQL)는 설정 파일 덮어쓰기로 MySQL 사용자 `pst` 에 연결해 메인 페이지가 열립니다. 설계: [docs/design-deploy.md](design-deploy.md).

## 납품 전 보안약점 점검 (`check_egovframe_secure_coding`)

감리 대상 사업은 「소프트웨어 개발보안 가이드」(행정안전부·KISA, 2021)의 구현단계 보안약점 49개를 지켜야 하고, 납품 전 진단에서 지적된 항목은 재작업이 됩니다. 이 도구는 그중 정적 패턴으로 근거 있게 찾을 수 있는 항목을 먼저 찾아 진단 전에 고칠 목록을 만듭니다(데이터 흐름 분석이 아닌 패턴 기반 진단 보조 — 공인 진단을 대체하지 않습니다).

```text
check_egovframe_secure_coding(projectDir)                                            # 등급·항목·출처별 요약 + 상위 40건
check_egovframe_secure_coding(projectDir, format="json")                             # 전체(지문 포함) — 다음 비교의 baseline
check_egovframe_secure_coding(projectDir, baselinePath="reports/secure-prev.json")   # 새로 생긴 것만 🆕
check_egovframe_secure_coding(projectDir, sarifPath="egovframe-secure.sarif", overwrite=true)   # SARIF 2.1.0
check_egovframe_secure_coding(projectDir, topN=100)                                  # Markdown 상세 항목 수(기본 40)
check_egovframe_secure_coding(projectDir, dataFlow=false)                            # 데이터 흐름 없이(v1.4 까지와 같은 패턴 판정)
```

`topN` 의 옛 이름 `top` 은 1.0.0 부터 deprecated 입니다. 2.0.0 까지는 받고 응답에 경고 한 줄을 붙입니다([버전 정책](versioning.md#3-폐기deprecation-절차)).

| 가이드 항목 (규칙) | 찾는 것 | 걸러 내는 것 |
|---|---|---|
| SQL 삽입 (`sql-mybatis-dollar`·`sql-ibatis-dollar`·`sql-jdbc-concat`) | 매퍼의 `${…}`·`$…$`, JDBC 호출의 문자열 연결 | XML 주석, 스프링 설정의 `${Globals…}`, `?` 바인딩 — ORDER BY 다음의 `${}` 는 중간(허용 목록 검증 안내) |
| 크로스사이트 스크립트 (`xss-jsp-request`·`xss-jsp-el-param`·`xss-cout-unescaped`) | `<%= request.getParameter %>`, 본문·HTML 속성의 `${param.x}`, `<c:out escapeXml="false">` | `<c:out>`·`fn:escapeXml`, `<c:if test>`·`<spring:message code>` 같은 태그 속성, 상수 값, JSP 주석 |
| 경로 조작·URL 자동접속·운영체제 명령어·XML 외부개체 | 요청 파라미터로 만든 파일 경로·리다이렉트, 명령 실행(같은 줄에 요청 값이면 높음), 보호 설정 없는 XML 파서 | 고정 경로, `disallow-doctype-decl` 등 보호 설정이 있는 파일 |
| 취약한 암호·부적절한 난수·하드코드된 중요정보·쿠키 | MD5·SHA-1·DES·ECB(`"AES"` 단독), 보안 문맥의 `Random`, 코드·설정·docker-compose 의 평문 비밀번호, HttpOnly·Secure 없는 쿠키 | `ENC(…)`·`${…}`·숫자·가림·자리표시자, 파라미터 이름·경로 상수, 메시지 번들 |
| 오류 정보노출·오류상황 대응 부재·역직렬화·디버그 코드 | `printStackTrace()`, 빈 `catch`(주석만 있어도), `ObjectInputStream.readObject`, `System.out` | 로그 처리한 catch |

- **데이터 흐름(v1.5)**: 메서드 안에서 요청 값(파라미터·헤더·쿠키·Spring 바인딩 값·업로드 파일명)이 대입·결합·append 를 거쳐 JDBC·파일 경로·OS 명령·리다이렉트 인자로 들어가면 등급을 올리고 경로를 note·`flow`·SARIF `codeFlows` 에 적습니다. 상수만 결합하면 낮음으로 내리고, 패턴이 놓친 흐름(변수를 거친 요청 값)도 "데이터 흐름으로 찾음"으로 보고합니다. 검증(`startsWith`·`isSafe…`)·정화(`EgovWebUtil.filePathBlackList`·`Integer.parseInt`)·덮어쓰기를 거친 값은 판단 불가로 둡니다. 메서드 간 흐름은 보지 않습니다([설계 4-1](design-secure-coding.md#4-1-메서드-안-데이터-흐름-v15)).
- **출처**: 공통컴포넌트 매니페스트의 해시로 "원본(업그레이드·예외·upstream 보고)"과 "수정본(직접 수정)"을 나누고, 매니페스트 없이 복사된 공통컴포넌트는 재조립을 안내합니다. 같은 규칙으로 공식 공통컴포넌트 v4.3.2 는 516건(중간 314), **v5.0.7 은 38건**(중간 16)입니다.
- **예외**: `.egovframe-secure-ignore.json` 에 `{"ignores":[{"rule":"debug-code","path":"src/main/java/egovframework/com/**","reason":"upstream 원본, 업그레이드 대기","reviewer":"홍길동"}]}` — 사유·검토자가 없는 항목은 적용하지 않고 목록으로 돌려줍니다.
- **CI**: `npx -y egovframe-scaffold-mcp secure --project . --sarif-path egovframe-secure.sarif --overwrite --fail-on high`, 또는 `generate_egovframe_ci(supplyChain=true, secureCoding=true)` 게이트 단계(GitHub 는 code scanning 에 SARIF 업로드). 평가서 4절에 요약이 나오며 등급 산식에는 넣지 않습니다. 설계: [docs/design-secure-coding.md](design-secure-coding.md).

## 취약 의존성 자동 조치 (`fix_egovframe_dependencies`, v1.9)

`check_egovframe_dependencies` 가 찾기만 하던 의존성 문제를 **규칙으로 정할 수 있는 만큼** 고칩니다. 보안 점검·감리에서 지적받는 알려진 취약점(CVE)을 "어느 버전으로 올려야 parent 와 충돌하지 않는지" 하나씩 찾던 일을 대신합니다.

```text
fix_egovframe_dependencies(projectDir)                                   # 계획(dryRun): 조치·수동 항목·전·후 권고 수·변경 미리보기
fix_egovframe_dependencies(projectDir, dryRun=false)                     # 적용 + compile 확인(실패하면 모두 되돌림)
fix_egovframe_dependencies(projectDir, target="5.1.0")                   # parent 상향 목표(기본: 권장 버전)
fix_egovframe_dependencies(projectDir, kinds=["unpin","cve-bump"])        # 조치 종류 고르기
npx -y egovframe-scaffold-mcp fix-deps --project . [--write] [--fail-on "after>0"]
```

| 순서 | 종류(`kinds`) | 고치는 것 | 수동으로 두는 것 |
|---|---|---|---|
| 1 | `parent` | 공식 parent 5.x 를 `target` 으로(`migrate_egovframe_project` target 의 자동 항목: parent 버전·RTE 버전 속성·parent 기본값을 그대로 덮어쓴 속성), 같은 `<dependencies>` 안의 내용이 같은 중복 선언 제거(일부 Maven 이 "must be unique" 로 빌드를 거부 — compile 확인을 위해) | 내용이 다른 중복 선언 |
| 2 | `unpin` | parent(Boot parent 는 상속한 Boot BOM 포함)가 관리하는 좌표에 **그보다 낮게** 적은 `<version>` 을 지워 parent 에 맡김. 프로젝트 `dependencyManagement` 항목이면 그 항목을 지움 | 관리 버전과 major 가 다름(의도한 고정일 수 있음), `classifier`·`type` 이 있는 좌표, **parent 관리 버전에 권고가 있으면 풀지 않음**(취약 버전 상향이 고정 버전을 올림) |
| 3 | `coordinate` | 좌표만 바뀌고 Java 패키지가 같은 교체: `mysql:mysql-connector-java` → `com.mysql:mysql-connector-j`, `ojdbc:ojdbc` → `com.oracle.database.jdbc:ojdbc11`, `xmlbeans:xbean` → `org.apache.xmlbeans:xmlbeans`(parent 가 관리하면 버전을 지우고, 아니면 기준 버전) | 패키지가 바뀌는 교체(commons-dbcp → dbcp2, Jackson 1 → 2, Log4j 1 등), parent 관리 버전으로 major 가 바뀜 |
| 4 | `cve-bump` | OSV 에 걸린 **직접 적은 버전**(리터럴, 또는 같은 계열 좌표만 쓰는 버전 속성 — `${tomcat-embed.version}` 처럼 여러 artifact 가 쓰면 속성 하나를)을 모든 권고를 피하는 **가장 낮은 같은 major 정식 릴리스**로 | 수정 버전이 major 를 바꿈(API 변경 가능), 수정 버전이 없는 권고, 저장소에 맞는 릴리스가 없음, 다른 계열 좌표·설정이 같이 쓰는 속성, `-egov.N` 재빌드 좌표 |

- **수정 버전 고르기**: 권고마다 현재 버전을 포함한 범위의 `fixed` 중 가장 낮은 것을 구하고 그 최댓값에서 시작해, 다른 권고 범위에 들면(현재 버전과 무관했던 권고 포함) 다음 `fixed` 로 올립니다. 고른 버전으로 OSV 를 다시 조회해 새 권고가 나오면 반복합니다(최대 3회). 마지막으로 저장소(사내 미러 `EGOVFRAME_MAVEN_MIRROR` 또는 Maven Central)의 `maven-metadata.xml` 에 실제로 있는, 같은 꼬리(`-jre`·`.Final`)의 정식 릴리스 중 가장 낮은 것을 고릅니다 — OSV 의 `fixed` 문자열이 배포 버전과 다를 수 있기 때문입니다(guava `33.7.2` ↔ `33.7.2-jre`, 배포되지 않은 tomcat `10.1.58`). 속성 하나를 여러 좌표가 쓰면 모든 좌표에 공통으로 있는 버전만 봅니다.
- **고치지 않고 보고하는 것**: 버전을 적지 않은 좌표의 parent 관리 버전에 걸린 권고(`managed-vulnerable` — 같은 계열 버전이 엇갈릴 수 있어 더 새 parent 또는 계열 전체 고정을 검토), 전이 의존성의 취약점.
- **전·후 집계**: 선언 좌표(버전이 없으면 parent 기준 버전)의 취약 좌표·권고·선언 수. dryRun 이면 조치 뒤는 예측입니다.
- **적용**: pom.xml 만 원문 오프셋 편집(주석·들여쓰기·CRLF 보존), 파일 트랜잭션, 원본과 `deps-fix-plan.json` 은 `migration-backup/<시각>-deps-fix-…/`. 기본으로 루트에서 `mvn compile` 을 돌려 실패하면 **모두** 되돌립니다(어느 조치가 깨뜨렸는지 나누지 않음 — `kinds` 로 나눠 다시 적용). 원격 저장소 장애(v1.6 판정)로 실패하면 되돌리고 코드 문제가 아님을 알립니다. `verify=false` 면 compile 없이 적용합니다.
- **Gradle**: 리터럴 `'g:a:v'` 의 고정 해제(Boot 플러그인 + dependency-management 또는 공식 parent BOM)와 취약 버전 상향만. parent BOM 상향은 `migrate_egovframe_project(target)`, 좌표 교체는 직접.
- **오프라인**: `offline=true` 면 OSV·저장소를 보지 않고 1–3 만. 오프라인 번들(`EGOVFRAME_OFFLINE_BUNDLE`)이 있으면 OSV 를 번들 덤프로 판정합니다(저장소 목록은 미러가 있을 때만).
- **조치 내역**: 적용한 계획 파일은 평가서 3절 「자동 조치 내역」과 납품 패키지(`dependencies/fix-history/`, 보안약점 조치는 `secure-coding/fix-history/`)에 전·후 수치로 실립니다.
- 공식 `egovframe-msa-common-components`(11 모듈, parent 5.0.1) 실측(2026-10-29): 계획 71건(parent 11 · 고정 해제 5 · 취약 버전 상향 54)·수동 10건, 선언 기준 권고 47 → 3건(목표 5.1.0 이면 → 1건), 적용 후 루트 `mvn compile` 통과. 공식 web·boot-web 템플릿은 parent 상향 말고 조치 0건.

## 보안약점 자동 조치 (`fix_egovframe_secure_coding`, v1.7)

`check_egovframe_secure_coding` 이 찾은 항목 중 **고친 결과를 규칙으로 정할 수 있는 것만** 고칩니다. 나머지는 사유와 함께 수동 항목으로 냅니다. 감리 소명 대신 조치 결과(전·후 건수, 바뀐 줄, 백업)를 낼 수 있게 하려는 도구입니다.

```text
fix_egovframe_secure_coding(projectDir)                                   # 계획(dryRun): 고칠 줄·수동 항목·재점검
fix_egovframe_secure_coding(projectDir, dryRun=false)                     # 적용(원본은 migration-backup/<시각>-secure-fix-…/)
fix_egovframe_secure_coding(projectDir, rules=["print-stack-trace"], paths=["src/main/java/egovframework/example"])
fix_egovframe_secure_coding(projectDir, includeComponents=true)           # 공통컴포넌트 출처도(업그레이드·재조립 때 원본으로 바뀔 수 있음)
npx -y egovframe-scaffold-mcp fix --project . [--write] [--fail-on manual]
```

| 규칙 | 고치는 것 | 수동으로 두는 것 |
|---|---|---|
| `xss-cout-unescaped` | `${fn:replace(x, crlf, '<br/>')}` → `${fn:replace(fn:escapeXml(x), crlf, '<br/>')}`(`escapeXml="false"` 유지, 줄바꿈 표시 그대로), 단순 속성 값(`${vo.title}`, `${a} ~ ${b}`)은 `escapeXml="false"` 제거 | 식·함수가 든 값, 본문 필드(이름이 `…Cn`·`…Dc`·`…Cntnt`·`…Html`·`memo` 등 — HTML 편집기 값이면 태그가 글자로 보임), 한 줄에 고칠 수 없는 태그가 섞인 줄, **HTMLTagFilter 가 등록된 프로젝트의 모든 항목** |
| `print-stack-trace` | `e.printStackTrace();` → `logger.error(e.getMessage(), e);` | 로거 필드가 없는 클래스, 정적 메서드에서 인스턴스 로거, 식의 `printStackTrace()` |
| `debug-code` | `System.out.println(x);` → `logger.debug(…)`, `System.err` → `logger.error(…)`(문자열이 아니면 `String.valueOf`) | `print`·`printf`·여러 줄·인자 둘, 로거 없음, 정적 문맥 |
| `cookie-flags` | — | 전부(제안 줄 `c.setHttpOnly(true); c.setSecure(true);`) — `Secure` 는 HTTP 로 서비스하면 쿠키가 안 가고 `HttpOnly` 는 스크립트의 쿠키 읽기를 막음 |

- **로거**: 클래스의 `Logger`(SLF4J·Log4j 2·Log4j 1)·`Log`(Commons Logging) 필드, Lombok `@Slf4j`·`@Log4j2`·`@CommonsLog`·`@Log4j`. `java.util.logging` 은 `error` 가 없어 쓰지 않습니다.
- **HTMLTagFilter**: 표준프레임워크 공통컴포넌트·공식 템플릿 대부분이 등록하는 이 필터는 요청 값을 엔티티(`&lt;` 등)로 바꿔 저장합니다. 그래서 `escapeXml="false"` 는 두 번 escape 를 피하려는 설계이고, 지우면 화면에 `&amp;lt;` 처럼 보입니다. 등록돼 있으면 c:out 은 고치지 않고(필터를 걷어내고 출력 escape 로 바꿀 때만 `ignoreHtmlTagFilter=true`), `check_egovframe_secure_coding` 도 이 항목을 낮음으로 보고 사유를 적습니다.
- **기본 제외**: 공통컴포넌트 출처(매니페스트·`egovframework/com` 경로)와 `src/test` — `includeComponents`·`includeTests` 로 포함.
- **재점검**: 고친 파일만 임시 디렉터리에 전·후로 두고 같은 규칙으로 다시 점검해, 사라진 항목이 고친 항목과 같고 새 항목·다른 규칙 변화가 없는지 봅니다(`verify`). 다르면 적용하지 않습니다. 줄 끝(CRLF)은 그대로 둡니다.
- 공식 공통컴포넌트 v3.10.0·v4.3.2 실측: 둘 다 HTMLTagFilter 를 등록해 c:out 304건(4.3.2)은 수동, 3.10.0 의 `System.out.println` 16건은 고침(로거 없는 27건은 수동). 필터를 걷어낸다고 가정하면 c:out 289·291건을 고치고 본문 필드 13건이 수동입니다. 모두 재점검이 계획과 일치합니다.

## generate_egovframe_report 파라미터 (전환 준비도 평가서)

- `projectDir` — 평가할 프로젝트(허용 root 적용)
- `sections` — `["components"]`(기본, v0.16 리포트 그대로) | `["assessment"]`(평가서) | 둘 다(이어 붙임)
- `resolve`·`resolveScope`·`resolveTimeoutMs` — 평가서의 의존성 절을 빌드 도구로 해석한 전이 의존성까지 판정(기본 선언만)
- `offline` — `true`(기본) | `false` OSV 로 알려진 취약점 조회 — 공급망 등급은 취약점을 조회해야 "확정"으로 표시
- `sbomPath` — 요약할 SBOM(기본 `sbom/bom.cdx.json`; 없으면 "없음"으로 표시하고 만들지 않음), `topN` — 예상 수동 작업 상위 N(기본 20)
- `outputPath` — 프로젝트 상대 `.md` 경로. 주면 **새 파일로만** 저장(기존 파일 거부, `..`·절대·symlink 이탈 거부, transaction), `dryRun` — 쓰지 않고 내용만
- `format` — `markdown`(기본) | `json`(`outputSchema`·`structuredContent`, 평가 데이터 포함)

```text
generate_egovframe_report(projectDir="/work/legacy-app", sections=["assessment"])
generate_egovframe_report(projectDir="/work/legacy-app", sections=["assessment"], offline=false, resolve=true, outputPath="docs/assessment.md")
```

평가서 6절의 등급은 두 축입니다. **전환 난이도** = 수동 전환 항목 수(0 / 1–20 / 21–100 / 101+ → 0–3점) + 재조립 권고 공통컴포넌트 수(0 / 1–5 / 6–20 / 21+) + 제거된 API 참조 수(0 / 1–10 / 11–100 / 101+) + 현재 좌표 세대(5.x 0 · 4.x 1 · 3.x 2), **공급망 상태** = 기준 미만 의존성 수(0 / 1–3 / 4–10 / 11+) + 전환 대상·교체 필요 수(같은 구간) + 알려진 취약점이 있는 의존성 수(0 / 1–2 / 3–9 / 10+, 미조회면 0점으로 계산하고 주의) + 보안 설정 누락 수(0 / 1–2 / 3+ → 0–2점) + 5.x parent·Java 기준(각 미달 +1). 합계로 **A=0 · B≤3 · C≤7 · D>7**. 산식 전문은 리포트 안에 인쇄되며, 공식 5.x 템플릿은 전환 A, 공식 공통컴포넌트 3.10.0·4.3.2 전체 트리는 두 축 모두 D 입니다(구간을 정한 근거와 예시: [docs/design-assessment-report.md](design-assessment-report.md)). 비용·공수는 산정하지 않습니다.

평가서 발췌(공통컴포넌트 v4.3.2 전체 트리):

```markdown
- **전환 난이도 D · 공급망 상태 D** (산식은 6절)
## 2. 전환 범위
- 항목 1352건 = 자동 치환 635 + 수동 717 · 대상 파일 689개
- 재조립 권고 공통컴포넌트 155종: cmm, cop.adb, bbs, …
- 제거된 API 참조 552건 (제거된 RTE 클래스 · 제거된 공통컴포넌트 클래스 · 제거된 RTE 모듈 · 제거된 XML 네임스페이스)
## 6. 등급과 근거
### 전환 난이도: **D** (10/11점, A=0 · B≤3 · C≤7 · D>7)
| 요인 | 값 | 구간 | 점수 | 비고 |
| 수동 전환 항목 수 | 717 | 101+ | 3 |  |
| 재조립 권고 공통컴포넌트 수 | 155 | 21+ | 3 |  |
| 제거된 API 참조 수 | 552 | 101+ | 3 |  |
| 현재 좌표 세대 | 1 | 1 | 1 | sourceEra=4.x |
```

## reassemble_egovframe_components 파라미터 (공통컴포넌트 재조립)

- `projectDir` — 대상 프로젝트(허용 root 적용)
- `components` — 재조립할 컴포넌트 id(그룹 id 는 하위로 펼침). 미지정 시 `diagnose_egovframe_project` 가 감지한 컴포넌트 전부
- `sourceTag` — 원본 태그(기본 `auto`: 프로젝트 파일의 git blob id 를 좌표 세대에 맞는 공식 태그와 대조해 일치가 가장 많은 태그), 예: `v3.10.0`. v1.30: 빌드 파일의 RTE 버전이 있으면 그 major 의 태그부터 보고, 절반도 맞지 않으면 다른 major 의 태그까지 넓혀 봅니다(옛 좌표가 한 곳 남은 5.0.6 프로젝트가 v4.3.2 로 식별되던 문제)
- `database` — 지정 시 컴포넌트별 DDL·DML 을 `scripts/egovframe-components/<db>/` 에 함께 생성
- `dryRun` — `true`(기본) 분류·계획만(파일 내용을 내려받지 않음) | `false` 적용, `verify` — 적용 뒤 compile 해 오류를 작업 목록 파일에 붙임
- `reapply` — `true` 면 사용자 수정 파일을 원본(원본 태그)·현재·목표(v5.0.7) 3-way 로 `git merge-file` 병합해 **충돌 없는 파일만** 합친 결과로 씁니다(기본 `false`: 목표본 + 패치). 충돌 파일은 표식 없이 목표본을 두고 작업 목록에 충돌 hunk 수·패치 경로를 적습니다. 설정·메시지·웹 자산도 텍스트면 같은 병합(이진은 사용자본 유지). `verify=true` 와 함께면 합친 파일에서 compile 오류가 난 것만 목표본으로 되돌립니다
- `compareChecks`(v1.29) — `true` 면 **이 재조립으로 닫히는·새로 생기는 점검 항목**을 `impact` 로 냅니다(보안약점·접근 통제·개인정보·운영·정합성, v1.26 의 지문 집합 비교). `dryRun` 이면 프로젝트를 `EGOVFRAME_CACHE_DIR/impact/` 사본으로 복사해 거기에 재조립을 적용해 잰 예상이고(원본 불변, 목표 파일을 내려받음, 사본은 삭제), 적용이면 전후 비교입니다. 조치 뒤에도 남는 항목은 이유별로 셉니다 — `remains-in-target`(목표 태그에도 있음) · `user-modified`(사용자가 고친 파일·그대로 둔 설정·자산) · `out-of-scope`(프로젝트 자체 코드·`src/test`·pom 등 재조립 범위 밖). `upgrade_egovframe_project` 에도 같은 파라미터가 있습니다.
- `format` — `markdown`(기본) | `json`(`outputSchema`)

**조치 전후 비교(v1.29)** — "올리면 무엇이 닫히는가"를 승인 자료로 낼 수 있습니다. 실측(공식 공통컴포넌트 v5.0.6 전체 → v5.0.7, `test:compare-live`): 닫히는 항목 158건(높음 28 — 접근 통제 105·정합성 46·보안약점 6·운영 1), 새로 생기는 항목 40건(접근 통제 39 — 검증이 들어가며 종류가 바뀐 재분류 포함), 미리보기 17초. v5.0.7 에서 사라진 보안약점 169건(195 → 38, 새로 생긴 12건 포함) 가운데 163건은 `src/test` 의 디버그 코드라 재조립 범위 밖으로 셉니다 — 두 태그의 결과를 단순히 빼면 재조립으로 닫히는 것처럼 보이는 수치입니다. 미리보기 수치는 두 태그 트리를 따로 점검해 범위 안에서 독립 계산한 지문 집합 차와 같고, 실제 적용 결과와도 같습니다.

파일마다 판정은 목표와 같음(유지)·원본 그대로(교체)·사용자 수정(소스는 교체 + 원본 대비 패치 보존, 메시지·설정 조각·웹 자산은 사용자본 유지 + 목표본 참고 저장)·5.x 신규(추가)·5.x 에서 제거(백업 후 삭제, 사용자 수정이면 패치도)·원본 미확인(백업 후 교체)·사용자 추가(유지)입니다. 백업·패치·`reassemble-plan.json` 은 `migration-backup/<시각>-reassemble-*/` 에, 매니페스트는 `.egovframe-components.json` 에 남습니다. 원본 태그 비교에는 git 이 필요하고, blob 없는 bare 미러를 `EGOVFRAME_CACHE_DIR`(기본 `~/.cache/egovframe-scaffold-mcp`)에 태그당 수백 KB 로 캐시합니다. `reapply` 를 켜지 않으면 사용자 패치를 자동으로 다시 적용하지 않습니다(fuzz 적용 대신 v1.12 의 3-way 병합만 — 충돌이면 손대지 않음).

> **옮겨진 태그(v1.26)**: upstream 은 `v5.0.7` 태그를 두 번 옮겼습니다(2026-10-07, 2026-11-25 — 뒤의 것은 보안 패치 1 커밋·370 파일). 이 도구는 카탈로그가 고정한 커밋의 아카이브로 조립하므로, 재조립의 비교도 그 커밋의 트리로 합니다. 태그가 고정 커밋과 다르면 실패하지 않고 안내만 남깁니다(v1.25 까지는 "태그 이동" 오류로 멈췄습니다). `sync_egovframe_catalog` 도 같은 경우 경고로 알리고 고정 커밋의 아카이브 무결성을 검증합니다. v1.26.1 에서 카탈로그를 옮겨진 태그(`36abd0d`)로 다시 고정해 보안 패치(관리 화면 접근 통제, 매퍼 문장 6곳, 로그인 요청 매처, MySQL 스크립트 문자셋)가 조립·재조립 결과에 들어갑니다. v1.26.0 이하로 조립한 프로젝트는 `upgrade_egovframe_project`(dryRun 으로 미리보기)로 받습니다.

## rehearse_egovframe_migration 파라미터 (전환 리허설)

- `projectDir` — 대상 프로젝트(읽기만 함, 허용 root 적용)
- `steps` — 기본 `["reassemble","migrate","verify","align-pom"]`(순서 고정, 일부만 고를 수 있음)
- `components`·`sourceTag`·`reapply` — 재조립 단계에 그대로 전달(`reapply=true` 면 사본에서 재적용까지 해 보고 자동 N·충돌 M 을 수치로)
- `compareChecks`(v1.29, 기본 `true`) — 재조립·전환 적용을 마친 사본과 원본을 정적 점검 5종으로 견줘 `checks { durationMs, checks[{ check, before, after, resolved, new, resolvedHigh, newHigh, resolvedItems, newItems }], totals }` 를 냅니다(공식 공통컴포넌트 v4.3.2 전체 → 재조립·전환: 921 → 573건, 닫힘 460·새로 생김 112, 점검 9초). 한 점검이 실패하면 그 점검만 `error` 로 남기고 리허설 결과는 그대로입니다. 평가서의 리허설 실측 줄에 "권고대로 하면 닫히는 점검 항목 N건"으로 실립니다.
- `keepWorkspace` — `true` 면 사본(`EGOVFRAME_CACHE_DIR/rehearsal/<이름>-*`)을 남기고 경로를 돌려줌(기본: 끝나면 삭제), `timeoutMs` — 컴파일 1회(기본 900000), `topN` — 작업 목록 수

사본은 빌드 산출물·VCS·백업 디렉터리를 빼고 만듭니다. 재조립을 전환 적용보다 먼저 하는 이유는 적용이 컴포넌트 소스를 바꾸면 원본 태그 지문이 깨지기 때문입니다(공식 4.3.2 트리를 거꾸로 돌리면 v5.0.1 로 오인되고 1,489개 파일이 "사용자 수정"이 됩니다). Maven 은 `-Dmaven.compiler.fork=true` 와 `JDK_JAVAC_OPTIONS=-Xmaxerrs 100000` 으로 javac 의 오류 100개 상한 없이 셉니다. pom 맞춤은 사본에만 적용하고 패치로 돌려주므로, 검토해서 실제 pom 에 반영하면 됩니다. 실측(공식 공통컴포넌트 v4.3.2 전체): 자동 단계 후 6,003건(JDK 17)·6,335건(JDK 21) → pom 맞춤 후 1건. javac 판본마다 같은 원인을 다른 모양으로 보고하므로(JDK 17 은 없는 패키지의 import 대신 쓰는 곳마다 "cannot find symbol") 분석은 파일의 import 문·타입 선언 파일·Lombok 사용 여부로 원인을 묶습니다. pom 에 소스 인코딩이 없으면 UTF-8 로 컴파일합니다(JDK 18+ 기본값).

3.x/4.x 프로젝트 전환 흐름:

```text
generate_egovframe_report(projectDir, sections=["assessment"])        # 평가서: 재조립 권고·수동 항목·등급
rehearse_egovframe_migration(projectDir)                               # 사본에서 전 과정 실측: 남는 컴파일 오류·pom 변경안(원본 불변)
reassemble_egovframe_components(projectDir)                            # 미리보기: 원본 태그·파일별 판정
reassemble_egovframe_components(projectDir, compareChecks=true)        # + 이 재조립으로 닫히는·새로 생기는 점검 항목(사본에서 잼, v1.29)
reassemble_egovframe_components(projectDir, dryRun=false)              # 공통컴포넌트 v5.0.7 재조립 + 패치·작업 목록
reassemble_egovframe_components(projectDir, dryRun=false, reapply=true, verify=true)  # + 사용자 수정 3-way 자동 재적용(충돌은 작업 목록)
migrate_egovframe_project(projectDir, apply=true, dryRun=false)        # 나머지 좌표·패키지·Jakarta 자동 치환
migrate_egovframe_project(projectDir, verify=true)                     # compile 오류 ↔ 수동 항목 작업 목록
```

## diagnose_egovframe_network / generate_agents_md

```text
diagnose_egovframe_network()                       # 호스트 7종 전부, 호스트당 10초
diagnose_egovframe_network(hosts=["codeload.github.com"], timeoutMs=20000)
generate_agents_md(projectDir="/work/my-egov-app", dryRun=true)   # 내용만
generate_agents_md(projectDir="/work/my-egov-app", lang="en", fileName="CLAUDE.md", overwrite=true)
```

Maven 저장소(`maven.egovframe.go.kr`·`repo1.maven.org`)가 5xx·연결 끊김·타임아웃이면 `maven-mirror` 처방(`EGOVFRAME_MAVEN_MIRROR`)을 냅니다(v1.6). 빌드·테스트 도구는 같은 장애를 `failureKind: "repository-unavailable"` 로 구분해 "코드 문제가 아님"을 알리고 `retryTransient` 만큼 `-U` 로 다시 실행합니다([설계](design-cli.md#62-원격-저장소-일시-장애-v16)).

네트워크 진단은 프록시 URL 의 자격 증명을 가려서 보고하며, `NODE_TLS_REJECT_UNAUTHORIZED=0` 이 설정돼 있으면 경고합니다. 다운로드가 실패하는 다른 도구들도 오류 메시지 끝에 같은 분류와 한 줄 처방을 붙입니다(`[네트워크 timeout] … 자세한 진단: diagnose_egovframe_network`). `AGENTS.md` 의 사실 항목은 `diagnose_egovframe_project`·`migrate_egovframe_project`·빌드 도구 감지에서 오고, 규칙 항목은 이 서버의 도구가 지키는 원칙입니다.

## sync_egovframe_catalog / 컴포넌트 조립

- 카탈로그는 common-components 공식 `v5.0.7` 태그와 commit `36abd0d5…`에 고정됩니다(v0.38 에서 v5.0.6 → v5.0.7, v0.39 에서 upstream 이 태그를 옮겨 `3756ab2c…` → `7912e13c…`, v1.26.1 에서 다시 옮겨진 태그의 보안 패치를 받아 `36abd0d5…` 로 재고정).
- `sync_egovframe_catalog()`는 태그 이동, archive SHA-256·크기·파일 수 불일치, `sec.security` 누락, 미매핑 Java·Mapper·JSP를 검사합니다.
- `add_egovframe_components`는 기존 파일이 upstream과 동일하면 재사용하고 내용이 다르면 전체 조립을 거부합니다.
- 감지된 `mavenDependencies`는 결과에 반환합니다. 프로젝트별 dependency management·버전 정책을 보호하기 위해 기존 `pom.xml`과 `web.xml`은 자동 덮어쓰지 않습니다.

상세 스키마와 안전 게이트는 [카탈로그 동기화·완전 조립 설계](design-catalog-sync.md)를 참고하세요.

### 조립 호환 규칙 (v1.30)

5.1.0 용 공통컴포넌트는 아직 태그가 없습니다(upstream `5.1.x` 브랜치에서 진행 중). 그래서 5.1.0 프로젝트에도 v5.0.7 을 조립하는데, 5.1.0 parent 가 관리하는 좌표가 5.0.x 와 달라 그대로는 빌드되지 않는 곳이 있습니다. 이런 곳을 규칙 자료(`catalog/assembly-compat.json`)로 두고 `add_egovframe_components`·`reassemble_egovframe_components`·`upgrade_egovframe_project` 가 같은 규칙을 적용합니다.

| 규칙 | 조건 | 하는 일 |
|---|---|---|
| `fileupload2-servlet5` | 프로젝트 parent 가 `egovframe-web-config-parent` 5.1.x(Servlet 5.0), 조립 원본이 v5.1.0 앞, 컴포넌트 `utl.wed`·`utl.wed.filter` | `CkImageSaver.java` 의 `org.apache.commons.fileupload2.jakarta.servlet6.*` import 를 `…servlet5.*` 로 고쳐 쓰고, 필요한 Maven 좌표를 `commons-fileupload2-jakarta-servlet6` → `…-servlet5` 로 바꿔 알림 |

- 적용 내역은 결과의 `compatibility`(`projectRte`·`sourceTag`·`applied[]`(규칙·좌표·고쳐 쓴 파일·사유)·`unmanaged[]`·`notes[]`)로 나오고, 걸리는 것이 없으면 이 필드는 없습니다. `dryRun` 에서도 먼저 알립니다. `pom.xml` 은 지금처럼 고치지 않으므로 바뀐 좌표를 직접 넣습니다.
- **규칙이 없는 좌표도 조립 전에 알립니다**: 조립 원본의 parent 는 버전을 관리하는데 이 프로젝트의 parent 는 관리하지 않는 좌표를 `unmanaged[]` 로 내고 원본이 쓰던 버전을 적어 줍니다. 예: 5.1.0 **Boot** parent(Servlet 6.0)에 `utl.wed` 를 조립하면 소스는 그대로 두고 `commons-fileupload2-jakarta-servlet6` 에 `<version>2.0.0-M5</version>` 를 적으라고 알립니다.
- 매니페스트의 기준선(hash·srcHash)은 고쳐 쓴 내용입니다 — 갱신이 그 파일을 사용자 수정으로 보지 않습니다. 5.0.x 로 조립한 프로젝트의 parent 를 5.1.0 으로 올린 뒤 `upgrade_egovframe_project` 를 돌리면 규칙이 고치는 파일만 갱신 대상이 되고, 매니페스트가 없는 프로젝트는 `reassemble_egovframe_components` 가 목표 태그와 같은 파일이라도 규칙이 고치는 파일은 교체합니다.
- 실측(`npm run test:compat-live`): 공식 공통컴포넌트 v5.0.7 전체의 parent 를 5.1.0 으로 올리면 pom 을 읽지 못하고(`…-servlet6` 버전 없음), 이 규칙 하나를 적용하면 **전체가 컴파일**됩니다.
- `sync_egovframe_templates` 의 drift 절이 upstream `5.1.x` 브랜치와 `v5.1.0` 태그를 지켜봅니다(`componentsNext`). 태그가 생기면 카탈로그를 그 태그로 다시 고정하고, 규칙은 `sourceTagBefore` 조건으로 풀립니다.

## 공식 MCP 서버와 함께 쓰기 (v1.30)

표준프레임워크 5.1 과 함께 공개된 공식 MCP 서버(`egovframe-mcp-codegen`·`egovframe-mcp-check`·`egovframe-mcp-search`)와 도구 이름이 겹치지 않아 한 클라이언트에 함께 등록할 수 있습니다. 설치는 각 저장소의 설정 가이드를 따르세요. 나눠 쓰는 기준은 [README](../README.md#공식-mcp-서버와-함께-쓰기)의 표와 같습니다.

`npm run test:official-mcp-live` 가 두 서버를 고정 커밋으로 받아 빌드해 stdio 로 붙이고 서로의 결과물을 넣어 봅니다.

| 방향 | 표본 | 결과 |
|---|---|---|
| 이 서버 → 공식 점검 | `create_egovframe_project`(`boot-web`·`web`) + `generate_egovframe_crud`(DDL) | `egov_check_compliance` 준수율 100% · 실행환경 5.1.0 · 필수 라이브러리 OK · 버전 정합성 PASS, 만든 Controller·ServiceImpl·Mapper 가 점검 대상에 들어가 모두 통과 |
| 공식 생성 → 이 서버 | `egov_scaffold_project`(5.1 Boot, 엔티티 1) | 진단 5.1.0·Boot parent 인식, 의존성 5.1.0 기준 판정(모르는 좌표 0), 보안약점 높음 0, 접근 통제 처리기 8(확인 없는 쓰기 3), 운영 설정 21 규칙 판정(미충족 7), 정합성 오류 0, compile 성공 |

공식 점검은 구조 규칙(어노테이션·기반 클래스·필수 라이브러리)을, 이 서버의 점검은 납품 전 항목(권한 확인·운영 설정·보안약점 등)을 봅니다. 공식 점검 100% 가 납품 전 점검 통과를 뜻하지 않고, 그 반대도 같습니다 — 둘 다 돌리세요.

> 참고(조사일 2026-12-21, codegen `5e4c38e`): `egov_scaffold_project` 에 숫자형 기본 키(`BIGINT`) DDL 을 주면 생성된 `ServiceImpl` 이 문자열 ID 를 숫자 필드에 넣어 컴파일되지 않습니다(`String cannot be converted to Long`). 문자열 기본 키(`VARCHAR`)는 컴파일됩니다. 이 서버의 `generate_egovframe_crud` 는 기본 키 타입에 맞춰 만듭니다.

## 납품 패키지 (`prepare_egovframe_delivery`)

```text
prepare_egovframe_delivery(projectDir, outputDir="/work/delivery/2026-10-1차")                      # 계획(dryRun) — 항목·위치
prepare_egovframe_delivery(projectDir, outputDir, dryRun=false, offline=false, supplier="○○기관")    # 생성(OSV 포함)
prepare_egovframe_delivery(projectDir, outputDir="…/2차", dryRun=false, previousDelivery="…/1차")   # 이전 차수와 비교(diff.md)
prepare_egovframe_delivery(projectDir, outputDir="…/1차", verify=true)                               # 받은 패키지 재검증
```

- `include` — 기본 `assessment`·`dependencies`·`sbom`·`sbom-check`·`secure-coding`·`deploy`. `map`(v1.14, 구조 지도 Markdown·JSON + 화면 목록·프로그램 목록·DB 접근 표 CSV)은 인수인계 패키지일 때, `privacy`(v1.21, 개인정보 점검 Markdown·JSON + 개인정보 파일 대장 CSV)는 개인정보를 다루는 사업일 때, `access`(v1.24, 접근 통제 점검 Markdown·JSON + URL 권한 표 CSV)는 권한 표를 내야 할 때, `build` 는 로컬 JDK·Maven/Gradle 로 `package` 를 실제 실행하므로 지정할 때만. `sbom-check` 는 `sbom` 이 있어야 합니다.
- `outputDir` — 없거나 비어 있어야 하고 프로젝트 밖을 권합니다(CI 는 작업 디렉터리 안 `egovframe-delivery/`). 스테이징 뒤 rename 하므로 중간 실패는 흔적이 없습니다.
- `previousDelivery` — 이전 패키지 디렉터리. 등급·SBOM(추가·제거·버전·새/해소 취약점)·OSV ID·보안약점 지문을 비교하고, 이전 `sbom/vex.cdx.json` 의 사람 판단을 이어 씁니다. 같은 입력이면 "달라진 점 없음"입니다.
- `verify` — `delivery-manifest.json` 의 파일별 sha256·크기와 rootHash 를 다시 계산해 일치·불일치·누락·manifest 밖 파일을 보고합니다.
- `zip` — `<outputDir>.zip` 도 만듭니다.
- CLI: `deliver --output-dir <dir> --write [--previous-delivery <dir>] [--offline=false] [--supplier …] [--zip] [--fail-on failed]` · `deliver --output-dir <dir> --verify [--fail-on invalid]`. `generate_egovframe_ci(supplyChain=true, delivery=true)` 가 게이트 끝에 같은 단계를 넣습니다.
- 설계: [design-delivery.md](design-delivery.md).

## 리소스·프롬프트 (MCP Resources/Prompts)

도구(tools)뿐 아니라 MCP의 리소스·프롬프트도 제공합니다 (MCP 3대 프리미티브 완비).

**Resources** (읽기 전용) — 지원 클라이언트에서 도구 호출 없이 카탈로그를 탐색·인용:

모든 도구는 MCP annotations(`readOnlyHint`·`destructiveHint`·`idempotentHint`·`openWorldHint`)와 ko/en `title` 을 노출합니다 — 읽기 전용 18종(목록·검색·진단·검증·점검·upstream 대조·구조 지도·운영 점검·개인정보 점검·접근 통제 점검·규칙 목록), 파괴 가능 8종(`remove_egovframe_components`·`migrate_egovframe_project`·`reassemble_egovframe_components`·`generate_agents_md`·`fix_egovframe_secure_coding`·`fix_egovframe_dependencies`·`upgrade_egovframe_project`·`externalize_egovframe_config`), 네트워크 사용 도구는 `openWorldHint`. `outputSchema` 를 선언한 25종(접근 통제 점검·규칙 목록·진단·검증·전환·의존성·의존성 조치·DB 준비·기동 검증·설정 외부화·구조 지도·운영 점검·개인정보 점검·포트폴리오·네트워크·SBOM 생성·SBOM 점검·보안약점 점검·보안약점 수정·배포·리허설·오프라인 번들·납품·리포트·재조립)은 `structuredContent` 로 같은 결과를 구조화해 돌려줍니다(`text` 는 그대로).

- `egovframe://catalog/components` · `egovframe://catalog/components/{id}` · `egovframe://catalog/templates` · `egovframe://catalog/recipes` · `egovframe://catalog/ai-components` · `egovframe://catalog/config-templates` · `egovframe://catalog/migration-rules` · `egovframe://catalog/dependency-baseline`

**Prompts** — 가이드형 워크플로: `scaffold_board_login`, `scaffold_ai_chatbot`, `scaffold_portal`, `maintain_existing`

**레시피** — 자주 쓰는 조합을 한 번에 조립합니다. 예: `apply_egovframe_recipe(recipeId="board-login", projectName="my-egov-app", outputDir="~/work")`. 목록은 `catalog/recipes.json`에서 관리하며 기여 환영합니다.

## MCP Registry

[MCP Registry](https://registry.modelcontextprotocol.io) 용 메타데이터는 저장소의 `server.json`(이름 `io.github.EricSeokgon/egovframe-scaffold-mcp`)과 `package.json` 의 `mcpName` 이며, `npm run test:registry` 가 두 파일의 이름·버전·npm 좌표 일치를 검사합니다. 등록은 npm 배포 뒤 저장소 루트에서:

```bash
mcp-publisher login github     # GitHub device flow — io.github.EricSeokgon/ 네임스페이스 권한
mcp-publisher publish          # server.json 을 레지스트리에 게시
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.EricSeokgon/egovframe-scaffold-mcp"
```

버전을 올릴 때 `server.json` 의 `version`·`packages[0].version` 도 함께 올립니다(릴리스 절차 참조).
