// node test/compat-live.mjs — 조립 호환 규칙(v1.30) 실자산 검증 (CI 통합: 네트워크·git·Maven)
//   표본: 공식 공통컴포넌트 v5.0.7 전체를 프로젝트로 두고 parent 를 5.1.0 으로 올린다(5.0.x 공통컴포넌트 기반 프로젝트를 5.1.0 으로 올린 상태).
//   (1) 그대로는 컴파일되지 않는다 — 5.1.0 web parent 가 commons-fileupload2-jakarta-servlet6 의 버전을 관리하지 않는다
//   (2) 재조립이 규칙이 고치는 파일(목표 태그와 같은 파일)을 교체 대상으로 잡고 규칙대로 고쳐 쓴다
//   (3) 결과가 알려 준 좌표로 pom 을 바꾸면 전체가 컴파일된다(공통컴포넌트 전체 — 규칙 하나로 충분하다는 실측)
//   (4) 새 프로젝트에 조립(add): 5.1.0 web parent 는 고쳐 쓰고, 5.0.2 는 원본 그대로, 5.1.0 boot parent 는 버전을 직접 적으라고 알린다
//   (5) 조립 뒤 갱신(upgrade)은 바뀔 것이 없고, 5.0.2 로 조립한 프로젝트의 parent 를 5.1.0 으로 올리면 그 파일이 갱신 대상이 된다
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { clonePinned } from "./pinned-upstream.mjs";

let n = 0;
function assert(c, msg) { n++; if (!c) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const info = (msg) => console.log("info:", msg);
const m = await import("../dist/index.js");
const root = mkdtempSync(path.join(tmpdir(), "egov-compat-live-"));
process.env.EGOVFRAME_CACHE_DIR ??= path.join(root, "cache");
const WED = "src/main/java/egovframework/com/utl/wed/filter/CkImageSaver.java";
const S6 = "org.apache.commons.fileupload2.jakarta.servlet6.", S5 = "org.apache.commons.fileupload2.jakarta.servlet5.";
const parentPom = (kind, version) => `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.egovframe.${kind}</groupId>
    <artifactId>${kind === "boot" ? "egovframe-boot-starter-parent" : "egovframe-web-config-parent"}</artifactId>
    <version>${version}</version>
  </parent>
  <groupId>egovframework.example</groupId>
  <artifactId>compat-live</artifactId>
  <version>1.0.0</version>
  <packaging>war</packaging>
</project>
`;
try {
  const catalog = m.loadCatalog();
  const d507 = clonePinned(path.join(root, "v5.0.7"), "v5.0.7");
  rmSync(path.join(d507, ".git"), { recursive: true, force: true });
  const proj = d507;
  // 프로젝트가 곧 목표 태그의 트리다 — 재조립은 쓰기 전에 목표 내용을 읽는다
  const readTarget = async (paths) => new Map(paths.filter((p) => existsSync(path.join(proj, p))).map((p) => [p, readFileSync(path.join(proj, p))]));

  // parent 5.0.2 → 5.1.0
  const pomPath = path.join(proj, "pom.xml");
  const pom0 = readFileSync(pomPath, "utf8");
  const pom51 = pom0.replace(/(<artifactId>egovframe-web-config-parent<\/artifactId>\s*<version>)[^<]+/, "$15.1.0");
  assert(pom51 !== pom0 && m.projectRteOf(proj).version !== "5.1.0", "표본: 공통컴포넌트 v5.0.7 의 parent 는 5.0.x");
  writeFileSync(pomPath, pom51);
  assert(m.projectRteOf(proj).version === "5.1.0" && m.projectRteOf(proj).kind === "web", "parent 를 5.1.0 으로 올린 프로젝트");

  // (1) 그대로는 빌드되지 않는다
  const t0 = Date.now();
  const b0 = await m.runBuild({ projectDir: proj, goal: "compile", timeoutMs: 900_000 });
  info(`규칙 적용 전 compile: ${b0.success ? "성공" : "실패"} (${Date.now() - t0}ms) — ${(b0.logTail ?? "").split("\n").find((l) => /servlet6/.test(l))?.trim().slice(0, 200) ?? "(servlet6 줄 없음)"}`);
  assert(b0.success === false && /commons-fileupload2-jakarta-servlet6/.test(b0.logTail ?? ""), "(1) parent 만 5.1.0 으로 올리면 빌드되지 않는다 — servlet6 좌표의 버전이 없다");

  // (2) 재조립: 규칙이 고치는 파일을 교체 대상으로
  const dry = await m.reassembleComponents({ projectDir: proj, components: ["utl.wed"], sourceTag: catalog.source.tag, readTarget });
  const f = dry.files.find((x) => x.path === WED);
  const replaced = dry.files.filter((x) => x.action === "replace").map((x) => x.path);
  info(`재조립 계획: 파일 ${dry.files.length}개 · 교체 ${replaced.length}개(${replaced.join(", ")}) · 규칙 ${dry.compatibility?.applied.map((a) => a.id).join(", ")}`);
  assert(f?.state === "identical" && f.action === "replace" && replaced.length === 1, "(2) 목표 태그와 같은 파일 가운데 규칙이 고치는 CkImageSaver 만 교체 대상");
  assert(dry.compatibility?.projectRte === "5.1.0" && dry.compatibility.applied[0]?.id === "fileupload2-servlet5" && dry.compatibility.unmanaged.length === 0, "(2) 결과에 적용한 규칙");
  const r = await m.reassembleComponents({ projectDir: proj, components: ["utl.wed"], sourceTag: catalog.source.tag, readTarget, dryRun: false });
  const wedText = readFileSync(path.join(proj, WED), "utf8");
  assert(wedText.includes(S5) && !wedText.includes(S6) && r.manifestUpdated, "(2) CkImageSaver 의 import 를 servlet5 로 고쳐 썼다");

  // (3) 알려 준 좌표로 pom 을 바꾸면 전체가 컴파일된다
  let pomFixed = readFileSync(pomPath, "utf8");
  for (const c of r.compatibility.applied.flatMap((a) => a.coordinates)) pomFixed = pomFixed.split(`<artifactId>${c.from.split(":")[1]}</artifactId>`).join(`<artifactId>${c.to.split(":")[1]}</artifactId>`);
  assert(pomFixed !== readFileSync(pomPath, "utf8"), "(3) pom 에 규칙의 원래 좌표가 있다");
  writeFileSync(pomPath, pomFixed);
  const t1 = Date.now();
  const b1 = await m.runBuild({ projectDir: proj, goal: "compile", timeoutMs: 900_000 });
  info(`규칙 적용 뒤 compile: ${b1.success ? "성공" : "실패"} (${Date.now() - t1}ms, 오류 ${b1.errors?.length ?? 0})`);
  if (!b1.success) console.error((b1.logTail ?? "").split("\n").slice(-30).join("\n"));
  assert(b1.success === true && (b1.errors?.length ?? 0) === 0, "(3) 공통컴포넌트 v5.0.7 전체가 5.1.0 web parent 위에서 컴파일된다 — 규칙 하나로 충분");

  // (4) 새 프로젝트에 조립
  const mk = (name, pom) => { const d = path.join(root, name); mkdirSync(d, { recursive: true }); writeFileSync(path.join(d, "pom.xml"), pom); return d; };
  const a51 = mk("add51", parentPom("web", "5.1.0"));
  const dryAdd = await m.addComponents({ projectDir: a51, components: ["utl.wed"], dryRun: true });
  assert(dryAdd.compatibility?.applied[0]?.id === "fileupload2-servlet5" && dryAdd.mavenDependencies.some((c) => c.endsWith("servlet5")) && !dryAdd.mavenDependencies.some((c) => c.endsWith("servlet6")), "(4) 미리보기(dryRun)에서 규칙과 바뀐 좌표를 먼저 알린다");
  const add51 = await m.addComponents({ projectDir: a51, components: ["utl.wed"] });
  const t51 = readFileSync(path.join(a51, WED), "utf8");
  assert(t51.includes(S5) && !t51.includes(S6), "(4) 5.1.0 web parent 프로젝트: 조립하면서 고쳐 쓴다");
  assert(add51.compatibility.applied[0].files.join() === WED && add51.mavenDependencies.some((c) => c.endsWith("servlet5")) && add51.nextSteps.some((s) => s.includes("fileupload2-servlet5")), "(4) 결과: 고쳐 쓴 파일·바뀐 좌표·안내");
  const v51 = await m.validateProject({ projectDir: a51, mapper: false });
  assert(v51.manifestFound && v51.components.every((c) => c.missing === 0), "(4) 조립 검증: 매니페스트의 파일이 모두 있다");
  const up51 = await m.upgradeProject({ projectDir: a51 });
  assert(up51.summary.update === 0 && up51.summary.conflict === 0 && up51.summary["user-modified"] === 0, "(5) 조립 뒤 갱신: 고쳐 쓴 파일을 사용자 수정으로 보지 않는다");

  const a50 = mk("add50", parentPom("web", "5.0.2"));
  const add50 = await m.addComponents({ projectDir: a50, components: ["utl.wed"] });
  assert(readFileSync(path.join(a50, WED), "utf8").includes(S6) && add50.compatibility === undefined && add50.mavenDependencies.some((c) => c.endsWith("servlet6")), "(4) 5.0.2 프로젝트: 원본 그대로");
  assert(add50.totalFiles === add51.totalFiles, "(4) 규칙은 파일 수를 바꾸지 않는다");
  writeFileSync(path.join(a50, "pom.xml"), parentPom("web", "5.1.0"));
  const up50 = await m.upgradeProject({ projectDir: a50 });
  const upd = up50.items.filter((i) => i.cls === "update").map((i) => i.relPath);
  assert(upd.join() === WED && up50.compatibility?.applied[0]?.id === "fileupload2-servlet5", "(5) 5.0.2 로 조립한 뒤 parent 를 5.1.0 으로 올리면 그 파일만 갱신 대상");
  await m.upgradeProject({ projectDir: a50, dryRun: false });
  assert(readFileSync(path.join(a50, WED), "utf8") === t51, "(5) 갱신 결과 = 5.1.0 에 바로 조립한 결과");

  const aBoot = mk("addboot", parentPom("boot", "5.1.0"));
  const addBoot = await m.addComponents({ projectDir: aBoot, components: ["utl.wed"] });
  assert(readFileSync(path.join(aBoot, WED), "utf8").includes(S6) && addBoot.compatibility?.applied.length === 0 && addBoot.compatibility.unmanaged.some((u) => u.coordinate.endsWith("servlet6") && u.version), "(4) 5.1.0 boot parent(Servlet 6.0): 소스는 그대로, 버전을 직접 적으라고 알린다");
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(process.exitCode ? `\nFAILED (${n} checks)` : `\nOK — compat-live ${n} checks`);
