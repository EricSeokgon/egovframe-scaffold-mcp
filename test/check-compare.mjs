// node test/check-compare.mjs — 조치 전후 비교(v1.29) 게이트 (오프라인)
//   지문 집합 비교 · 남는 이유 세 가지 · 점검 실패 시 본 작업 결과 유지 · 재조립 미리보기(사본에 적용, 원본 불변)·적용 · 리허설 checks · 평가서
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { compareSnapshots, compareProjects, totalsOf, snapshotChecks, previewImpact, renderComparisonLines, renderImpactLines, reassembleComponents, renderReassembleMarkdown, upgradeProject, rehearseMigration, renderRehearsalMarkdown, MemoryOriginSource, loadCatalog, fingerprintTree, OUTPUT_SCHEMAS, COMPARE_CHECKS } from "../dist/index.js";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const write = (root, rel, text) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };
const tmp = mkdtempSync(path.join(tmpdir(), "egov-cmp-"));
process.env.EGOVFRAME_CACHE_DIR = path.join(tmp, "cache");

try {
  // ── 집합 비교(순수) ─────────────────────────────────
  const it = (fp, sev = "medium", file = "a/A.java") => ({ fingerprint: fp, rule: "r", severity: sev, file, line: 1 });
  const before = [{ check: "secure", items: [it("1", "high"), it("2"), it("3", "low", "own/O.java"), it("4", "medium", "a/K.java")] }, { check: "access", items: [it("9")] }, { check: "privacy", items: [], error: "boom" }];
  const after = [{ check: "secure", items: [it("2"), it("3", "low", "own/O.java"), it("4", "medium", "a/K.java"), it("5", "high")] }, { check: "access", items: [] }, { check: "privacy", items: [] }];
  const d = compareSnapshots(before, after, { reasonOf: (i) => (i.file.startsWith("own/") ? "out-of-scope" : i.file.endsWith("K.java") ? "user-modified" : "remains-in-target") });
  const sec = d.find((x) => x.check === "secure");
  assert(sec.before === 4 && sec.after === 4 && sec.resolved === 1 && sec.new === 1 && sec.resolvedHigh === 1 && sec.newHigh === 1 && sec.resolvedItems[0].fingerprint === "1" && sec.newItems[0].fingerprint === "5", "닫힘 = 전에만 있는 지문, 새로 생김 = 후에만 있는 지문(높음 따로)");
  assert(JSON.stringify(sec.unresolved) === JSON.stringify({ "remains-in-target": 1, "user-modified": 1, "out-of-scope": 1 }), "남는 항목의 이유 세 가지(목표에도 있음 · 사용자 수정 · 범위 밖)");
  assert(d.find((x) => x.check === "access").resolved === 1 && d.find((x) => x.check === "privacy").error === "boom" && d.find((x) => x.check === "privacy").resolved === 0, "점검별로 따로, 실패한 점검은 error 로 남기고 비교하지 않음");
  const tot = totalsOf(d);
  assert(tot.resolved === 2 && tot.new === 1 && tot.before === 5 && tot.after === 4 && tot.resolvedHigh === 1, "합계는 실패한 점검을 빼고");
  assert(compareSnapshots(before, after).find((x) => x.check === "secure").unresolved === undefined && compareSnapshots([{ check: "secure", items: [it("1")] }], []).at(0).error, "reasonOf 없으면 이유 없음, 후 결과가 없으면 error");
  const md = renderComparisonLines({ durationMs: 1234, checks: d, totals: tot }).join("\n");
  assert(md.includes("닫히는 항목 **2**건(높음 1)") && md.includes("| 보안약점 | 4 | 4 | 1 (1) | 1 (1) | 1 | 1 | 1 |") && md.includes("비교 못함: boom") && md.includes("닫히는 항목(대표):") && md.includes("새로 생기는 항목(대표):"), "Markdown 표(이유 열 포함)·대표 항목");

  // ── 실제 점검으로 두 디렉터리 비교 ────────────────────
  const POM = `<project><modelVersion>4.0.0</modelVersion><groupId>x</groupId><artifactId>y</artifactId><version>1</version></project>\n`;
  const BAD = (c) => `package a;\npublic class ${c} {\n  void f() {\n    try { g(); } catch (Exception e) { e.printStackTrace(); }\n  }\n  void g() {}\n}\n`;
  const GOOD = (c) => `package a;\npublic class ${c} {\n  void f() {\n    g();\n  }\n  void g() {}\n}\n`;
  const pa = path.join(tmp, "pa"), pb = path.join(tmp, "pb");
  write(pa, "pom.xml", POM); write(pa, "src/main/java/a/A.java", BAD("A")); write(pa, "src/main/java/a/B.java", BAD("B"));
  write(pb, "pom.xml", POM); write(pb, "src/main/java/a/A.java", GOOD("A")); write(pb, "src/main/java/a/B.java", `// 위에 줄 추가\n${BAD("B")}`); write(pb, "src/main/java/a/N.java", BAD("N"));
  const snap = await snapshotChecks(pa);
  assert(snap.length === COMPARE_CHECKS.length && snap.every((s) => !s.error) && snap.find((s) => s.check === "secure").items.length === 2 && snap.find((s) => s.check === "secure").items.every((i) => /^[0-9a-f]{32}$/.test(i.fingerprint)), `점검 5종 결과를 지문 목록으로(보안약점 ${snap.find((s) => s.check === "secure").items.length}건)`);
  const cp = await compareProjects(pa, pb);
  const cs = cp.checks.find((x) => x.check === "secure");
  assert(cs.before === 2 && cs.after === 2 && cs.resolved === 1 && cs.new === 1 && cs.resolvedItems[0].file.endsWith("A.java") && cs.newItems[0].file.endsWith("N.java") && cp.durationMs >= 0, "A 는 닫힘 · N 은 새로 생김 · 줄만 밀린 B 는 같은 항목(지문은 줄 번호와 무관)");

  // ── 재조립: 미리보기(사본에 적용)·적용 ─────────────────
  const catalog = loadCatalog();
  const J = "src/main/java/egovframework/com/cop/bbs/";
  const v3100 = { [`${J}A.java`]: BAD("A"), [`${J}B.java`]: BAD("B"), [`${J}K.java`]: BAD("K"), [`${J}C.java`]: "class C { /* same */ }\n" };
  const bbs = catalog.components.find((c) => c.id === "bbs");
  const assets = Object.fromEntries(["messageBundles", "idgnContexts", "schedulingContexts", "webAssets", "webFragments"].flatMap((f) => bbs[f] ?? []).map((p) => [p, `5.0.7 asset ${p}\n`]));
  const v507 = { ...assets, [`${J}A.java`]: GOOD("A"), [`${J}B.java`]: `${BAD("B")}// 5.0.7\n`, [`${J}K.java`]: `${BAD("K")}// 5.0.7\n`, [`${J}C.java`]: "class C { /* same */ }\n" };
  const origin = new MemoryOriginSource({ "v3.10.0": v3100, "v5.0.7": v507 }, { "v5.0.7": catalog.source.commit });
  const readTarget = async (paths) => new Map(paths.map((p) => [p, origin.contentOf("v5.0.7", p)]).filter(([, b]) => b));
  const make = (name) => {
    const root = path.join(tmp, name);
    write(root, "pom.xml", `<project><properties><egovframework.rte.version>3.10.0</egovframework.rte.version></properties><dependencies>\n<dependency><groupId>egovframework.rte</groupId><artifactId>egovframework.rte.ptl.mvc</artifactId><version>\${egovframework.rte.version}</version></dependency>\n</dependencies></project>\n`);
    write(root, `${J}A.java`, v3100[`${J}A.java`]);               // 원본 그대로, 목표에서 고쳐짐 → 닫힘
    write(root, `${J}B.java`, v3100[`${J}B.java`]);               // 원본 그대로, 목표에도 남음 → 남음(목표에도 있음)
    write(root, `${J}K.java`, `${v3100[`${J}K.java`]}// 사용자\n`); // 사용자 수정, 목표에도 남음 → 남음(사용자 수정)
    write(root, `${J}C.java`, v3100[`${J}C.java`]);
    write(root, "src/main/java/own/Own.java", BAD("Own").replace("package a;", "package own;")); // 프로젝트 자체 코드 → 범위 밖
    return root;
  };
  const p1 = make("p1");
  const fp0 = fingerprintTree(p1);
  const plain = await reassembleComponents({ projectDir: p1, origin, readTarget });
  assert(plain.impact === undefined, "compareChecks 를 주지 않으면 예전과 같음(impact 없음)");
  const dry = await reassembleComponents({ projectDir: p1, origin, readTarget, compareChecks: true });
  const is = dry.impact?.checks.find((x) => x.check === "secure");
  assert(dry.dryRun && dry.impact?.mode === "preview" && is && is.before === 4 && is.resolved === 1 && is.new === 0 && is.resolvedItems[0].file === `${J}A.java`, `미리보기: 이 재조립으로 닫히는 보안약점 ${is?.resolved}건(A.java)`);
  assert(JSON.stringify(is.unresolved) === JSON.stringify({ "remains-in-target": 1, "user-modified": 1, "out-of-scope": 1 }), `남는 3건의 이유: 목표에도 있음(B) · 사용자 수정(K) · 범위 밖(Own) (${JSON.stringify(is.unresolved)})`);
  assert(fingerprintTree(p1).sha256 === fp0.sha256 && (!existsSync(path.join(tmp, "cache", "impact")) || readdirSync(path.join(tmp, "cache", "impact")).length === 0), "미리보기는 원본을 바꾸지 않고 사본을 지움");
  assert(OUTPUT_SCHEMAS.reassemble_egovframe_components.safeParse(dry).success && renderReassembleMarkdown(dry).includes("## 이 조치로 닫히는 항목 (사본에 적용해 잰 예상") && renderImpactLines(dry.impact).some((l) => l.includes("남음: 사용자 수정")), "출력 스키마·Markdown");
  const applied = await reassembleComponents({ projectDir: p1, origin, readTarget, dryRun: false, compareChecks: true });
  const as = applied.impact?.checks.find((x) => x.check === "secure");
  assert(applied.impact?.mode === "applied" && as.resolved === is.resolved && as.new === is.new && JSON.stringify(as.unresolved) === JSON.stringify(is.unresolved) && readFileSync(path.join(p1, `${J}A.java`), "utf8") === v507[`${J}A.java`], "적용 결과 = 미리보기 예상(닫힘·새로 생김·이유)");
  // 점검이 실패해도 본 작업 결과는 그대로
  const p2 = make("p2");
  const inside = await reassembleComponents({ projectDir: p2, origin, readTarget, compareChecks: true, ...{} });
  process.env.EGOVFRAME_CACHE_DIR = path.join(p2, "cache-inside");
  const failed = await reassembleComponents({ projectDir: p2, origin, readTarget, compareChecks: true });
  process.env.EGOVFRAME_CACHE_DIR = path.join(tmp, "cache");
  assert(inside.impact && !failed.impact && failed.actions.replace === inside.actions.replace && failed.notes.some((x) => x.includes("조치 전후 비교를 하지 못했습니다")), "비교를 못 하면(작업 디렉터리가 프로젝트 안) 안내만 남기고 계획은 그대로");
  // ── previewImpact 일반형 ────────────────────────────
  const pi = await previewImpact(pa, async (copy) => { writeFileSync(path.join(copy, "src/main/java/a/A.java"), GOOD("A")); return [{ path: "src/main/java/a/A.java", kept: false }, { path: "src/main/java/a/B.java", kept: true }]; });
  assert(pi.mode === "preview" && pi.scopeFiles === 2 && pi.totals.resolved === 1 && pi.checks.find((x) => x.check === "secure").unresolved["user-modified"] === 1 && readFileSync(path.join(pa, "src/main/java/a/A.java"), "utf8") === BAD("A"), "previewImpact: 사본에만 적용, 원본 그대로");

  // ── 업그레이드: 미리보기·적용 ─────────────────────────
  {
    const { createHash } = await import("node:crypto");
    const AdmZip = (await import("adm-zip")).default;
    const hash = (d) => "sha256:" + createHash("sha256").update(d).digest("hex");
    const U = "src/main/java/egovframework/com/cmm/UpgradeFixture.java", K = "src/main/java/egovframework/com/cmm/KeepFixture.java";
    const up = path.join(tmp, "up");
    write(up, "pom.xml", POM); write(up, U, BAD("UpgradeFixture")); write(up, K, `${BAD("KeepFixture")}// 사용자\n`);
    write(up, ".egovframe-components.json", JSON.stringify({ schemaVersion: 2, source: { repository: "fixture/repo", repo: "fixture/repo", branch: "main" }, components: { cmm: { installedAt: "2026-07-26T00:00:00.000Z", files: [U, K], hashes: { [U]: { hash: hash(BAD("UpgradeFixture")), srcHash: hash(BAD("UpgradeFixture")) }, [K]: { hash: hash(BAD("KeepFixture")), srcHash: hash(BAD("KeepFixture")) } }, sqlScripts: [] } } }, null, 2) + "\n");
    const zip = new AdmZip(); zip.addFile(`fixture-main/${U}`, Buffer.from(GOOD("UpgradeFixture"))); zip.addFile(`fixture-main/${K}`, Buffer.from(BAD("KeepFixture")));
    const archiveData = zip.toBuffer();
    const fpU = fingerprintTree(up).sha256;
    const ud = await upgradeProject({ projectDir: up, archiveData, compareChecks: true });
    const us = ud.impact?.checks.find((x) => x.check === "secure");
    assert(ud.dryRun && ud.impact?.mode === "preview" && us.resolved === 1 && us.new === 0 && us.unresolved["user-modified"] === 1 && fingerprintTree(up).sha256 === fpU && (await upgradeProject({ projectDir: up, archiveData })).impact === undefined, `업그레이드 미리보기: 닫힘 ${us?.resolved} · 사용자 수정 파일의 항목은 남음(${JSON.stringify(us?.unresolved)}), 원본 불변`);
    const ua = await upgradeProject({ projectDir: up, archiveData, dryRun: false, compareChecks: true });
    assert(ua.impact?.mode === "applied" && ua.impact.checks.find((x) => x.check === "secure").resolved === 1 && readFileSync(path.join(up, U), "utf8") === GOOD("UpgradeFixture"), "업그레이드 적용 전후 비교 = 미리보기");
  }

  // ── 리허설: checks ──────────────────────────────────
  const p3 = make("p3");
  const reh = await rehearseMigration({ projectDir: p3, steps: ["reassemble"], origin, readTarget, workspaceRoot: path.join(tmp, "reh") });
  const rs = reh.checks?.checks.find((x) => x.check === "secure");
  assert(reh.original.unchanged && rs && rs.resolved === 1 && rs.new === 0 && reh.checks.totals.resolved >= 1 && OUTPUT_SCHEMAS.rehearse_egovframe_migration.safeParse(reh).success, `리허설: 단계를 마친 사본과 원본 비교 — 닫힘 ${reh.checks?.totals.resolved} · 새로 생김 ${reh.checks?.totals.new}, 원본 불변`);
  assert(renderRehearsalMarkdown(reh).includes("## 조치 전후 비교 (원본 ↔ 단계를 마친 사본)"), "리허설 Markdown 에 비교 절");
  const off = await rehearseMigration({ projectDir: p3, steps: ["reassemble"], origin, readTarget, workspaceRoot: path.join(tmp, "reh"), compareChecks: false });
  assert(off.checks === undefined, "compareChecks=false 면 비교 생략");
} catch (e) {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (process.exitCode) console.error(`check-compare FAIL (${n} assertions)`); else console.log(`check-compare OK (${n} assertions)`);
