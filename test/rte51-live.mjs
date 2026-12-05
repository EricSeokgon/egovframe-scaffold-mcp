// node test/rte51-live.mjs — 5.1.0 대응 2단계(v1.18) 실자산 검증 (CI 통합: 네트워크·Maven·JDK 17)
//   (1) 공식 boot-web·simple-backend 를 rteVersion="5.1.0" 으로 만들어 기동(verify_egovframe_startup) — simple-backend 테스트는 (Beta 1 parent 때) JUnit 6 MediaType 보정이 있어야 컴파일됨
//       공식 simple-backend(5.0.1)를 5.1.0 으로 갱신(applyUpdate) 뒤 기동
//   (2) boot-web 사본에 egovframe-boot-starter-security 만 추가 → 기동은 되지만 HTTP 401(Spring Boot 기본 보안) + 운영 점검 default-chain 높음 + 갱신 항목(boot-starter-autoconfig)
//       Globals.Auth=security + 보호자원 '/**'(PathPattern) + request-matcher-type 기본(regex) → 기동 실패(PatternSyntaxException) + matcher-type 높음
//       request-matcher-type=url → 기동·HTTP 200, 운영 점검 통과
//   (3) 공통컴포넌트 v5.0.7(2026-10 태그 커밋)의 AuthenticInterceptor 는 AntPathRequestMatcher(변수 패턴) → manual, 지금의 v5.0.7(11-25 에 옮겨진 태그, #1396 반영)은 0
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { COMMON_COMPONENTS_COMMITS, TEMPLATE_COMMITS } from "./pinned-upstream.mjs";
const SB_501 = TEMPLATE_COMMITS["simple-backend@5.0.1"];

let n = 0;
function assert(c, msg) { n++; if (!c) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const info = (msg) => console.log("info:", msg);
const m = await import("../dist/index.js");
const root = mkdtempSync(path.join(tmpdir(), "egov-rte51-live-"));
const show = (r) => `${r.success ? "기동" : "실패"} · ${Math.round(r.durationMs / 1000)}초${r.http ? ` · HTTP ${r.http.status}` : ""}${r.cause ? ` · ${r.cause.kind}: ${r.cause.summary.slice(0, 200)}` : ""}`;
const edit = (dir, rel, f) => { const p = path.join(dir, rel); writeFileSync(p, f(readFileSync(p, "utf8"))); };
const SEC = (r) => r.rules.filter((x) => x.rule.startsWith("egov-security")).map((x) => `${x.rule.replace("egov-security-", "")}:${x.status}`).join(" ");

try {
  // (1) 5.1.0 으로 생성·기동
  const dirs = {};
  for (const t of ["boot-web", "simple-backend"]) {
    // simple-backend 는 5.1.0 적용 전의 고정 커밋으로 받는다 — 기본 브랜치는 2026-11-27 병합으로 이미 5.1.0 이라 "5.0.x 를 5.1.0 으로" 시나리오가 없다(test/pinned-upstream.mjs)
    const c = await m.createProject({ template: t, ...(t === "simple-backend" ? { ref: SB_501 } : {}), projectName: `r51-${t}`, groupId: "egovframework.example", outputDir: root, database: "hsql", rteVersion: "5.1.0" });
    dirs[t] = c.projectPath;
    const pom = readFileSync(path.join(c.projectPath, "pom.xml"), "utf8");
    assert(/<artifactId>egovframe-boot-starter-parent<\/artifactId>\s*<version>5\.1\.0<\/version>/.test(pom) && (t === "boot-web" ? c.customized.some((x) => x.includes("이미 최신")) : c.customized.some((x) => x.includes("Final 태그가 아직 없습니다")) && !c.customized.some((x) => x.includes("MediaType 단일 import"))), `${t}: parent 5.1.0 으로 생성(boot-web zip 은 2026-12-01 재고정부터 이미 5.1.0 — 맞출 것 없음, simple-backend 는 5.0.1 에서 올림), Final 태그 전 안내${t === "simple-backend" ? " — Beta 2 parent 는 JUnit 5.12.2 라 MediaType 보정 없음" : ""}`);
    const r = await m.verifyStartup({ projectDir: c.projectPath, timeoutMs: 600_000 });
    info(`${t} 5.1.0: ${show(r)}`);
    assert(r.success && r.started, `${t}: 5.1.0 parent 로 기동${r.success ? "" : `\n${r.cause?.hint ?? ""}`}`);
  }

  // (1-b) 공식 simple-backend(5.0.1)를 5.1.0 으로 갱신 — v1.28: Beta 2 parent 는 JUnit 5.12.2 라 MediaType 항목이 없다(Beta 1 은 6.1.3 이라 auto 1), 적용 뒤 기동
  {
    const c = await m.createProject({ template: "simple-backend", ref: SB_501, projectName: "r51-sb-upgrade", groupId: "egovframework.example", outputDir: root, database: "hsql" });
    const plan = m.updateProject({ projectDir: c.projectPath, target: "5.1.0" });
    const lib = plan.items.filter((i) => i.kind === "library-change");
    assert(lib.length === 0 && !plan.notes.some((x) => x.includes("JUnit Jupiter 를 5.x → 6.x")) && plan.items.some((i) => i.kind === "parent-version"), `simple-backend 5.0.1 → 5.1.0 진단: parent 상향, JUnit 6 항목 없음 (${lib.map((i) => `${i.file.split("/").pop()}:${i.line}`).join()})`);
    const a = await m.applyUpdate({ projectDir: c.projectPath, target: "5.1.0", dryRun: false });
    const r = await m.verifyStartup({ projectDir: c.projectPath, timeoutMs: 600_000 });
    info(`simple-backend 갱신 뒤: ${show(r)}`);
    assert(a.applied.items >= 1 && r.success, `갱신 적용(${a.applied.items}) 뒤 기동${r.success ? "" : `\n${r.cause?.hint ?? ""}`}`);
  }

  // (2) 보안 스타터 — v1.28: 5.1.0 boot-web(내장 HSQL 스크립트 DATABASE/hsql, actuator 포함)으로 다시 잰다.
  //     v1.26.3 에서 "스타터만 넣으면 HTTP 200" 으로 보였던 것은 스타터 동작이 바뀐 것이 아니라 확인 경로 때문이었다 —
  //     actuator 가 있으면 기동 확인이 /actuator/health 를 보는데, Spring Boot 기본 보안은 health 를 열어 둔다. 업무 경로("/")로 확인한다.
  {
    const d = dirs["boot-web"];
    const DDL = "DATABASE/hsql/all_sample_ddl_hsql.sql";
    assert(existsSync(path.join(d, DDL)), `5.1.0 boot-web 의 내장 HSQL 스크립트(${DDL})`);
    edit(d, "pom.xml", (s) => s.replace("<dependencies>", "<dependencies>\n\t\t<dependency>\n\t\t\t<groupId>org.egovframe.boot</groupId>\n\t\t\t<artifactId>egovframe-boot-starter-security</artifactId>\n\t\t</dependency>"));
    const o1 = await m.checkOperations({ projectDir: d });
    const s1 = await m.verifyStartup({ projectDir: d, path: "/", timeoutMs: 600_000 });
    info(`스타터 + Globals.Auth 없음: ${show(s1)} · ${SEC(o1)}`);
    assert(s1.success && s1.http?.status === 401 && o1.rules.find((x) => x.rule === "egov-security-default-chain").status === "fail", `스타터만 추가 → 기동은 되지만 업무 경로 HTTP 401(Spring Boot 기본 보안), 운영 점검 default-chain 높음 (HTTP ${s1.http?.status})`);
    const h1 = await m.verifyStartup({ projectDir: d, timeoutMs: 600_000 });
    assert(h1.success && /actuator\/health$/.test(h1.http?.url ?? "") && h1.http?.status === 200, `같은 상태에서 기본 확인 경로(/actuator/health)는 200 — 기본 보안이 health 를 열어 둠(v1.26.3 의 오판 원인) (HTTP ${h1.http?.status})`);
    // Globals.Auth=security + PathPattern 보호자원 + regex(기본)
    edit(d, "src/main/resources/application.properties", (s) => `${s.replace(/\s*$/, "")}\nGlobals.Auth=security\n`);
    edit(d, DDL, (s) => `${s.replace(/\s*$/, "")}\n\n${[
      "CREATE TABLE USERS(USER_ID VARCHAR(50) NOT NULL PRIMARY KEY,PASSWORD VARCHAR(255) NOT NULL,ENABLED INTEGER DEFAULT 1,USER_NAME VARCHAR(100),BIRTH_DAY VARCHAR(8),SSN VARCHAR(13));",
      "CREATE TABLE AUTHORITIES(USER_ID VARCHAR(50) NOT NULL,AUTHORITY VARCHAR(50) NOT NULL,PRIMARY KEY(USER_ID,AUTHORITY));",
      "CREATE TABLE SECURED_RESOURCES(RESOURCE_ID VARCHAR(50) NOT NULL PRIMARY KEY,RESOURCE_PATTERN VARCHAR(500) NOT NULL,RESOURCE_TYPE VARCHAR(20) NOT NULL,SORT_ORDER INTEGER DEFAULT 0);",
      "CREATE TABLE SECURED_RESOURCES_ROLE(RESOURCE_ID VARCHAR(50) NOT NULL,AUTHORITY VARCHAR(50) NOT NULL,PRIMARY KEY(RESOURCE_ID,AUTHORITY));",
      "INSERT INTO SECURED_RESOURCES VALUES('web-000001','/**','url',1);",
      "INSERT INTO SECURED_RESOURCES_ROLE VALUES('web-000001','IS_AUTHENTICATED_ANONYMOUSLY');",
    ].join("\n")}\n`);
    const o2 = await m.checkOperations({ projectDir: d });
    const s2 = await m.verifyStartup({ projectDir: d, path: "/", timeoutMs: 600_000 });
    info(`Globals.Auth=security + '/**' + regex: ${show(s2)} · ${SEC(o2)}`);
    // Beta 2 의 인가는 요청 시점 판단(EgovDatabaseAuthorizationManager)이라 정규식 오류가 기동이 아니라 첫 요청에서 날 수 있다 — 둘 다 "실패"로 본다
    const broken = !s2.success ? /PatternSyntax|Dangling meta character/.test(JSON.stringify(s2.cause ?? {}) + (s2.logTail ?? "")) : (s2.http?.status ?? 0) >= 500;
    assert(broken && o2.rules.find((x) => x.rule === "egov-security-matcher-type").status === "fail" && o2.rules.find((x) => x.rule === "egov-security-default-chain").status === "pass", `regex(기본) + PathPattern 보호자원 → 정규식 오류(${s2.success ? `요청 시 HTTP ${s2.http?.status}` : "기동 실패"}), 운영 점검 matcher-type 높음·default-chain 통과`);
    edit(d, "src/main/resources/application.properties", (s) => `${s}org.egovframe.security.request-matcher-type=url\n`);
    const o3 = await m.checkOperations({ projectDir: d });
    const s3 = await m.verifyStartup({ projectDir: d, path: "/", timeoutMs: 600_000 });
    info(`request-matcher-type=url: ${show(s3)} · ${SEC(o3)}`);
    assert(s3.success && s3.http?.status === 200 && o3.rules.filter((x) => x.rule.startsWith("egov-security")).every((x) => x.status !== "fail"), `url 로 바꾸면 기동·HTTP 200, 운영 점검 통과 (HTTP ${s3.http?.status})`);
  }

  // (3) 공통컴포넌트 AuthenticInterceptor: 옛 v5.0.7 → manual, 지금의 v5.0.7 → 0
  const REL = "src/main/java/egovframework/com/cmm/interceptor/AuthenticInterceptor.java";
  const cc = path.join(root, "cc");
  execFileSync("git", ["clone", "-q", "--filter=blob:none", "--no-checkout", "https://github.com/eGovFramework/egovframe-common-components.git", cc], { stdio: "inherit", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const at = (ref) => execFileSync("git", ["show", `${ref}:${REL}`], { cwd: cc, encoding: "utf8" });
  // 태그 이름이 아니라 고정 커밋으로 읽는다(test/pinned-upstream.mjs)
  const i507 = m.planRequestMatcherItems(REL, at(COMMON_COMPONENTS_COMMITS["v5.0.7@2026-10"]));
  const iMain = m.planRequestMatcherItems(REL, at(COMMON_COMPONENTS_COMMITS["v5.0.7"]));
  info(`AuthenticInterceptor: v5.0.7@2026-10 ${i507.map((i) => `${i.action}:${i.line}`).join(",")} / v5.0.7(지금) ${iMain.length}`);
  assert(i507.length >= 1 && i507.every((i) => i.action === "manual") && iMain.length === 0, `공통컴포넌트 AuthenticInterceptor: 옛 v5.0.7 → manual(변수 패턴), 지금의 v5.0.7(#1396 반영) → 0`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`rte51-live FAIL (${n} assertions)`); else console.log(`rte51-live OK (${n} assertions)`);
