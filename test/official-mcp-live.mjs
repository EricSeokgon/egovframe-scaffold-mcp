// node test/official-mcp-live.mjs — 공식 MCP 서버와의 공존(v1.30) 실자산 검증 (CI 통합: 네트워크·git·npm·Maven)
//   표준프레임워크 5.1 과 함께 공개된 공식 MCP 서버(egovframe-mcp-codegen · egovframe-mcp-check)를 고정 커밋으로 받아 빌드하고 stdio 로 붙는다.
//   (1) 이 서버가 만든 것(공식 템플릿 boot-web·web + DDL 로 만든 CRUD)을 공식 점검 도구 egov_check_compliance 에 넣는다 — 준수율 100% · 버전 정합성 PASS
//   (2) 공식 생성 도구 egov_scaffold_project(5.1 Boot)가 만든 프로젝트에 이 서버의 점검·빌드·배포 설정 생성이 그대로 돈다
//       공식 점검(구조 규칙)과 이 서버의 점검(접근 통제·운영 설정 등)은 보는 것이 달라 서로를 대신하지 않는다 — 공식 100% 인 프로젝트에서도 이 서버가 항목을 찾는다
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { clonePinned } from "./pinned-upstream.mjs";

/** 공식 MCP 서버의 고정 커밋(조사일 2026-12-21). 올릴 때는 이 테스트의 기대값을 다시 잰다. */
export const OFFICIAL_MCP = {
  check: { repo: "https://github.com/eGovFramework/egovframe-mcp-check.git", commit: "906f583e887f8ebf76c2328a5b62f2d1ae7fc6fa" },
  codegen: { repo: "https://github.com/eGovFramework/egovframe-mcp-codegen.git", commit: "5e4c38e76873b8d976e7cd1c8649b6f08ef8852a" },
};

let n = 0;
function assert(c, msg) { n++; if (!c) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const info = (msg) => console.log("info:", msg);
const m = await import("../dist/index.js");
const root = mkdtempSync(path.join(tmpdir(), "egov-official-mcp-"));
process.env.EGOVFRAME_CACHE_DIR ??= path.join(root, "cache");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

/** 고정 커밋을 받아 빌드한다. 설치 스크립트(ripgrep 바이너리 내려받기 등)는 돌리지 않는다 — 점검 도구는 ripgrep 이 없으면 파일 탐색으로 대신한다. */
function buildServer(name) {
  const dir = clonePinned(path.join(root, name), OFFICIAL_MCP[name].commit, OFFICIAL_MCP[name].repo);
  const run = (args) => execFileSync(npm, args, { cwd: dir, stdio: ["ignore", "ignore", "inherit"], timeout: 600_000 });
  run(["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
  run(["run", "build"]);
  const entry = path.join(dir, "build", "index.js");
  if (!existsSync(entry)) throw new Error(`${name}: build/index.js 가 없습니다`);
  return entry;
}
async function connect(entry) {
  const client = new Client({ name: "egovframe-scaffold-mcp-contract-test", version: "0" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], stderr: "ignore" }));
  return client;
}
const textOf = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
/** 공식 점검 결과 텍스트에서 수치를 읽는다 */
function parseCompliance(text) {
  const num = (re) => { const x = text.match(re); return x ? Number(x[1]) : null; };
  const layer = (title) => { const x = text.match(new RegExp(`${title}[^\\n]*\\n\\s*Total: (\\d+) \\| Passed: (\\d+)[^|]*\\| Failed: (\\d+)`)); return x ? { total: Number(x[1]), passed: Number(x[2]), failed: Number(x[3]) } : null; };
  return {
    total: num(/Total Files: (\d+)/), failed: num(/• Failed: (\d+)/), rate: num(/Compliance Rate: (\d+)%/),
    runtime: text.match(/Runtime: ([0-9.]+)/)?.[1] ?? null, result: text.match(/· Result: (\w+)/)?.[1] ?? null,
    versionConsistency: text.match(/Version consistency: (\w+)/)?.[1] ?? null,
    dao: layer("DAO / Mapper Layer:"), controller: layer("Controller Layer:"), service: layer("Service Layer:"),
  };
}
const DDL = "CREATE TABLE NOTICE (NOTICE_ID VARCHAR(20) NOT NULL PRIMARY KEY COMMENT '공지번호', TITLE VARCHAR(200) NOT NULL COMMENT '제목', CONTENT TEXT COMMENT '내용', USE_AT CHAR(1) DEFAULT 'Y' COMMENT '사용여부', REG_DT DATETIME COMMENT '등록일') COMMENT '공지사항';";

let check, codegen;
try {
  const t0 = Date.now();
  const checkEntry = buildServer("check"), codegenEntry = buildServer("codegen");
  info(`공식 MCP 서버 2종 받기·빌드 ${Date.now() - t0}ms (check ${OFFICIAL_MCP.check.commit.slice(0, 7)} · codegen ${OFFICIAL_MCP.codegen.commit.slice(0, 7)})`);
  check = await connect(checkEntry);
  codegen = await connect(codegenEntry);
  const checkTools = (await check.listTools()).tools.map((t) => t.name), codegenTools = (await codegen.listTools()).tools.map((t) => t.name);
  assert(checkTools.includes("egov_check_compliance") && codegenTools.includes("egov_scaffold_project") && codegenTools.includes("egov_add_entity"), `공식 도구 이름: ${[...checkTools, ...codegenTools].join(", ")}`);
  // 도구 이름이 겹치지 않아야 한 클라이언트에 함께 등록할 수 있다
  const ours = Object.keys(m.OUTPUT_SCHEMAS);
  const clash = [...checkTools, ...codegenTools].filter((t) => ours.includes(t) || !t.startsWith("egov_"));
  assert(clash.length === 0 && ours.every((t) => !t.startsWith("egov_")), "도구 이름이 겹치지 않는다(공식 egov_* · 이 서버 *_egovframe_*)");

  // ── (1) 이 서버가 만든 것 → 공식 점검 ──
  const oursDir = path.join(root, "ours"); mkdirSync(oursDir, { recursive: true });
  for (const template of ["boot-web", "web"]) {
    const created = await m.createProject({ projectName: `ours-${template}`, groupId: "egovframework.example", database: "mysql", template, outputDir: oursDir });
    const before = parseCompliance(textOf(await check.callTool({ name: "egov_check_compliance", arguments: { projectPath: created.projectPath } })));
    m.generateCrud({ projectDir: created.projectPath, basePackage: "egovframework.example.notice", ddl: DDL, search: ["TITLE"], dryRun: false });
    const res = await check.callTool({ name: "egov_check_compliance", arguments: { projectPath: created.projectPath } });
    const c = parseCompliance(textOf(res));
    info(`${template} + CRUD → 공식 점검: 파일 ${before.total} → ${c.total} · 실패 ${c.failed} · 준수율 ${c.rate}% · Runtime ${c.runtime} ${c.result} · 버전 정합성 ${c.versionConsistency} · Controller ${c.controller?.passed}/${c.controller?.total} · Service ${c.service?.passed}/${c.service?.total} · DAO ${c.dao?.passed}/${c.dao?.total}`);
    assert(!res.isError && c.rate === 100 && c.failed === 0, `(1) ${template}: 공식 점검 준수율 100%`);
    assert(c.runtime === "5.1.0" && c.result === "OK" && c.versionConsistency === "PASS", `(1) ${template}: 실행환경 5.1.0 · 필수 라이브러리 OK · 버전 정합성 PASS`);
    assert(c.controller.total === before.controller.total + 1 && c.service.total === before.service.total + 1 && c.dao.total === before.dao.total + 1 && c.controller.failed + c.service.failed + c.dao.failed === 0, `(1) ${template}: 만든 CRUD 의 Controller·Service·DAO 가 공식 점검 대상에 들어가고 모두 통과`);
  }

  // ── (2) 공식 생성 도구가 만든 것 → 이 서버 ──
  const offDir = path.join(root, "official"); mkdirSync(offDir, { recursive: true });
  const gen = await codegen.callTool({ name: "egov_scaffold_project", arguments: { projectName: "notice-app", packageName: "egovframework.example.notice", outputPath: offDir, entityName: "Notice", ddl: DDL, projectType: "boot", stackVersion: "5.1", withAttachment: false } });
  const proj = path.join(offDir, "notice-app");
  assert(!gen.isError && existsSync(path.join(proj, "pom.xml")), "(2) 공식 egov_scaffold_project(5.1 Boot)로 프로젝트 생성");
  const self = parseCompliance(textOf(await check.callTool({ name: "egov_check_compliance", arguments: { projectPath: proj } })));
  assert(self.rate === 100, "(2) 공식 생성물은 공식 점검 100%(기준선)");
  const diag = m.diagnoseProject({ projectDir: proj });
  assert(diag.isEgovProject && diag.buildSystem === "maven" && diag.egovVersion === "5.1.0", `(2) 진단: 표준프레임워크 ${diag.egovVersion} Maven 프로젝트로 인식`);
  assert(m.projectRteOf(proj).kind === "boot" && m.analyzeDeploy(proj).profile !== null, "(2) Boot parent 인식 · 배포 설정 생성 대상");
  const dep = await m.checkDependencies({ projectDir: proj });
  info(`의존성: ${JSON.stringify(dep.summary)}`);
  assert(dep.summary.unknown === 0 && dep.summary.unversioned === 0 && dep.summary.legacy === 0 && dep.summary.managed > 10, "(2) 의존성 점검: 5.1.0 기준으로 판정(모르는 좌표·옛 좌표 없음)");
  const sec = await m.checkSecureCoding({ projectDir: proj });
  assert(sec.summary.high === 0, `(2) 보안약점 점검: 높음 0 (전체 ${sec.summary.total})`);
  const acc = m.checkAccess({ projectDir: proj });
  info(`접근 통제: 처리기 ${acc.summary.handlers} · 쓰기 ${acc.summary.writes} · 확인 없는 쓰기 ${acc.summary.writesWithoutCheck}`);
  assert(acc.summary.controllers >= 1 && acc.summary.handlers >= 5 && acc.summary.writes === 3, "(2) 접근 통제 점검: 공식 생성물의 요청 처리기를 읽는다(등록·수정·삭제 3)");
  const ops = await m.checkOperations({ projectDir: proj });
  info(`운영 설정: ${JSON.stringify(ops.summary)}`);
  assert(ops.summary.pass + ops.summary.fail + ops.summary.na === 21 && ops.summary.fail > 0, "(2) 운영 설정 점검: 규칙 21개를 모두 판정");
  assert(self.rate === 100 && acc.summary.writesWithoutCheck + ops.summary.fail > 0, "(2) 공식 점검 100% 인 프로젝트에서도 이 서버의 점검이 항목을 찾는다 — 서로 보는 것이 다르다");
  const con = m.checkConsistency({ projectDir: proj });
  assert(con.summary.mapperFiles >= 1 && con.summary.errors === 0, "(2) 화면–쿼리 정합성 점검: 공식 매퍼를 읽고 오류 0");
  const t1 = Date.now();
  const b = await m.runBuild({ projectDir: proj, goal: "compile", timeoutMs: 900_000 });
  info(`compile ${b.success ? "성공" : "실패"} (${Date.now() - t1}ms)`);
  if (!b.success) console.error((b.logTail ?? "").split("\n").slice(-20).join("\n"));
  assert(b.success === true, "(2) 공식 생성물이 이 서버의 빌드 실행으로 컴파일된다");
} finally {
  await check?.close().catch(() => {});
  await codegen?.close().catch(() => {});
  rmSync(root, { recursive: true, force: true });
}
console.log(process.exitCode ? `\nFAILED (${n} checks)` : `\nOK — official-mcp-live ${n} checks`);
