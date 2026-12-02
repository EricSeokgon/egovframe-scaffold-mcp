// node test/sbom-live.mjs — 실제 Maven·Gradle 로 해석된 의존성 트리와 CycloneDX SBOM (네트워크·JDK 17·Maven·Gradle 필요, CI integration 전용)
// 공식 egovframe-web 템플릿 pom(Initializr 고정 commit, 자리표시자만 채움)과 작은 Gradle 프로젝트로 v0.36 검증 기준을 확인한다.
import { checkDependencies, generateSbom, loadTemplateCatalog, checkSbom } from "../dist/index.js";
import { validateCycloneDx } from "./cdx-schema.mjs";
import { validateSpdx } from "./spec-schemas.mjs";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
// 일시 장애(5xx·429·연결 오류)는 10초·20초·30초 뒤 다시 — 4xx(없는 파일)는 바로 실패
async function fetchText(url) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) { console.log(`info: 다시 시도(${attempt}/3) — ${last}`); await new Promise((r) => setTimeout(r, attempt * 10_000)); }
    try {
      const r = await fetch(url, { headers: { "User-Agent": "egovframe-scaffold-mcp" } });
      if (r.ok) return r.text();
      last = `${r.status} ${url}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = `${e.cause?.code ?? e.message} ${url}`; }
  }
  throw new Error(last);
}
const hasGradle = (() => { const r = spawnSync(process.platform === "win32" ? "gradle.bat" : "gradle", ["--version"], { encoding: "utf8", shell: process.platform === "win32" }); return r.status === 0; })();

const root = mkdtempSync(path.join(tmpdir(), "egovsbomlive-"));
try {
  // ── Maven: 공식 egovframe-web 템플릿 ──
  const catalog = loadTemplateCatalog();
  const p = catalog.projects.find((x) => x.id === "egov-web");
  const mvnDir = path.join(root, "web");
  mkdirSync(mvnDir, { recursive: true });
  const pom = (await fetchText(`https://raw.githubusercontent.com/${p.mcp.repository}/${p.mcp.archive.commit}/templates/projects/pom/${p.initializr.pomFile}`))
    .replace(/###GROUP_ID###/g, "egovframework.example").replace(/###ARTIFACT_ID###/g, "example").replace(/###NAME###/g, "example").replace(/###VERSION###/g, "1.0.0").replace(/###URL###/g, "http://example.com");
  writeFileSync(path.join(mvnDir, "pom.xml"), pom);

  const r = await checkDependencies({ projectDir: mvnDir, resolve: true, resolveTimeoutMs: 900_000 });
  assert(r.resolution && r.resolution.success && r.resolution.artifacts >= 50, `resolve=true: 해석 artifact ${r.resolution?.artifacts ?? 0}종 ≥ 50 (${r.resolution?.error ?? "ok"})`);
  const transitive = r.findings.filter((f) => f.origin === "transitive");
  assert(transitive.length >= 40 && transitive.every((f) => f.via.length >= 1 && f.depth >= 2) && r.findings.filter((f) => f.origin === "declared").length === 19, `전이 ${transitive.length}건 전부 경로 있음, 선언 19건`);
  // 5.1.0 pom(2026-12-01 Initializr 재고정)은 기준 미만이 줄었다(5.0.0 pom 은 5건 이상이었음) — 판정이 나오는지만 본다
  assert(r.resolution.summary.outdated >= 0 && r.resolution.summary.ok >= 30, `해석 집합 판정: ok ${r.resolution.summary.ok} · outdated ${r.resolution.summary.outdated} · unknown ${r.resolution.summary.unknown}`);

  const s = await generateSbom({ projectDir: mvnDir, dryRun: false, offline: false, timeoutMs: 900_000 });
  assert(s.written && s.generator === "cyclonedx-maven-plugin" && s.components >= 60 && existsSync(s.absolutePath), `Maven SBOM: component ${s.components}종 ≥ 60, ${s.bytes} bytes, ${s.durationMs}ms`);
  const bom = JSON.parse(readFileSync(s.absolutePath, "utf8"));
  assert(bom.bomFormat === "CycloneDX" && bom.specVersion === "1.6" && bom.components.every((c) => /^pkg:maven\//.test(c.purl) && c.properties?.some((pp) => pp.name === "egovframe:status")), "CycloneDX 1.6 · 모든 component 에 purl·egovframe:status");
  assert(bom.components.some((c) => c.hashes?.length) && bom.components.some((c) => c.licenses?.length) && bom.metadata.tools.components.some((t) => t.name === "egovframe-scaffold-mcp"), "플러그인 해시·라이선스 보존 + 도구 목록");
  assert(Array.isArray(bom.vulnerabilities) && bom.vulnerabilities.length === s.vulnerabilities && bom.vulnerabilities.every((v) => v.id && v.affects.length >= 1 && v.source.name === "OSV"), `OSV 취약점 ${s.vulnerabilities}건이 vulnerabilities[] 로 (affects 참조)`);
  assert(s.vulnerabilities >= 1, "공식 web 템플릿 해석 집합에는 OSV 권고가 붙는 component 가 있다(선행 조사 8종)");
  assert(validateCycloneDx(bom) === null, "생성 SBOM 이 CycloneDX 1.6 공식 스키마 통과");

  // ── v0.40: SBOM 운영 — 최소 요소·재점검·비교·VEX ──
  const c0 = await checkSbom({ projectDir: mvnDir, offline: false });
  const gaps = (c) => c.minimum.elements.filter((e) => !e.ok).map((e) => `${e.id} ${e.satisfied}/${e.total}${e.missing.length ? ` [${e.missing.slice(0, 5).join(", ")}${e.missing.length > 5 ? " …" : ""}]` : ""}`).join(" / ") || "없음";
  const elOf = (c, id) => c.minimum.elements.find((e) => e.id === id);
  const sup = elOf(c0, "supplier"), au = elOf(c0, "author");
  // 핵심 주장: 옵션 없이 만들면 주 component 공급자와 작성자가 빈다. 그 밖의 공백은 플러그인·저장소 환경에 따라 달라질 수 있어 로그로 남긴다
  // (실제 플러그인 출력에 대한 "보강 후 제출 가능" 판정은 고정물로 test:sbom-check 가 결정적으로 단언한다).
  console.log(`info: 옵션 없이 만든 SBOM 의 빠진 요소 — ${gaps(c0)}`);
  assert(c0.minimum.verdict === "needs-work" && !sup.ok && sup.missing.some((m) => m.startsWith("(주) ")) && !au.ok, `옵션 없이 만든 SBOM: 보완 필요 — 주 component 공급자(${sup.satisfied}/${sup.total})·작성자 빔`);
  assert(elOf(c0, "timestamp").ok && bom.metadata.timestamp, `생성 시각 충족(플러그인이 빼는 환경이면 생성기가 채움): ${bom.metadata.timestamp}${s.notes.some((x) => x.includes("metadata.timestamp 가 없어")) ? " — 생성기가 채움" : ""}`);
  assert(c0.minimum.supplierFromCatalog >= 10 && c0.recheck.components === s.components && c0.recheck.changed.length === 0 && c0.recheck.osv.queried && c0.recheck.osv.recorded && c0.recheck.osv.newIds.length === 0, `재점검: purl ${c0.recheck.components}종 판정 변화 0 · 방금 만든 SBOM 이라 새 취약점 0 (공급자 표 보완 ${c0.minimum.supplierFromCatalog}종)`);
  copyFileSync(s.absolutePath, path.join(mvnDir, "sbom", "bom-before.cdx.json"));
  const s2 = await generateSbom({ projectDir: mvnDir, dryRun: false, offline: false, overwrite: true, supplier: "예시 기관", author: "예시 SI", timeoutMs: 900_000 });
  const c1 = await checkSbom({ projectDir: mvnDir, offline: false, baselinePath: "sbom/bom-before.cdx.json", vex: true });
  console.log(`info: supplier·author 로 다시 만든 SBOM 의 빠진 요소 — ${gaps(c1)}${c1.minimum.verdict === "ready" ? "" : " (주의: 환경에 따른 공백 — 위 목록 확인)"}`);
  assert(elOf(c1, "author").ok && !elOf(c1, "supplier").missing.some((m) => m.startsWith("(주) ")) && s2.minimum.missing.join() === c1.minimum.elements.filter((e) => !e.ok).map((e) => e.id).join(), `supplier·author 로 다시 만들면 작성자·주 component 공급자 충족(판정 ${c1.minimum.verdict}, 생성 응답과 점검 결과 일치)`);
  assert(c1.diff.added.length === 0 && c1.diff.removed.length === 0 && c1.diff.versionChanged.length === 0 && c1.diff.statusChanged.length === 0 && c1.diff.unchanged === s2.components, `같은 프로젝트의 두 SBOM 비교: 의도한 차이 없음(같음 ${c1.diff.unchanged})`);
  const vexPath = path.join(mvnDir, "sbom", "vex.cdx.json");
  const vex = JSON.parse(readFileSync(vexPath, "utf8"));
  assert(c1.vex.written && vex.vulnerabilities.length >= 1 && vex.vulnerabilities.every((v) => v.analysis.state === "in_triage" && v.affects.every((a) => /^urn:cdx:[0-9a-f-]{36}\/\d+#/.test(a.ref))) && validateCycloneDx(vex) === null, `VEX 초안 ${vex.vulnerabilities.length}건(in_triage·BOM-Link·공식 스키마 통과)`);
  vex.vulnerabilities[0].analysis = { state: "not_affected", justification: "code_not_reachable", detail: "검토 완료" };
  writeFileSync(vexPath, JSON.stringify(vex, null, 2));
  const c2 = await checkSbom({ projectDir: mvnDir, offline: false, vex: true });
  const vex2 = JSON.parse(readFileSync(vexPath, "utf8"));
  assert(vex2.vulnerabilities[0].analysis.state === "not_affected" && vex2.vulnerabilities[0].analysis.detail === "검토 완료" && c2.vex.added === 0 && c2.vex.states.not_affected === 1, "VEX 재실행: 사람이 적은 판단 보존·새 항목 0");

  // ── v0.43: SPDX 2.3 — 같은 프로젝트를 SPDX 로 만들어도 최소 요소 판정·component 수가 같고 공식 스키마 통과 ──
  const sp = await generateSbom({ projectDir: mvnDir, format: "spdx-json", dryRun: false, offline: false, supplier: "예시 기관", author: "예시 SI", timeoutMs: 900_000 });
  const spdx = JSON.parse(readFileSync(sp.absolutePath, "utf8"));
  assert(sp.written && sp.outputPath === "sbom/bom.spdx.json" && spdx.spdxVersion === "SPDX-2.3" && validateSpdx(spdx) === null, `SPDX 2.3 SBOM: 공식 spdx-spec v2.3 스키마 통과${validateSpdx(spdx) ? `: ${validateSpdx(spdx)}` : ""} (패키지 ${spdx.packages.length}, 관계 ${spdx.relationships.length})`);
  const cs = await checkSbom({ projectDir: mvnDir, sbomPath: "sbom/bom.spdx.json", baselinePath: "sbom/bom.cdx.json" });
  const elems = (c) => c.minimum.elements.map((e) => `${e.id}:${e.satisfied}/${e.total}`).join(" ");
  assert(cs.document.format === "spdx" && cs.document.components === c1.document.components && elems(cs) === elems(c1) && cs.minimum.verdict === c1.minimum.verdict, `SPDX 점검 = CycloneDX 점검: component ${cs.document.components}·최소 요소 ${cs.minimum.verdict} (${elems(cs)})`);
  assert(cs.diff.added.length === 0 && cs.diff.removed.length === 0 && cs.diff.versionChanged.length === 0 && cs.recheck.unrecorded === 0, "SPDX ↔ CycloneDX 비교 차이 0·판정 annotations 보존");

  // ── Gradle: 작은 프로젝트 ──
  if (hasGradle) {
    const gDir = path.join(root, "gr");
    mkdirSync(gDir, { recursive: true });
    writeFileSync(path.join(gDir, "settings.gradle"), "rootProject.name = 'egov-gradle-sample'\n");
    writeFileSync(path.join(gDir, "build.gradle"), `plugins { id 'java' }\ngroup = 'egovframework.example'\nversion = '1.0.0'\nrepositories {\n  mavenCentral()\n  maven { url 'https://maven.egovframe.go.kr/maven/' }\n}\ndependencies {\n  implementation 'org.egovframe.rte:egovframe-rte-ptl-mvc:5.0.2'\n  implementation 'com.h2database:h2:2.3.232'\n  testImplementation 'org.junit.jupiter:junit-jupiter:5.12.2'\n}\n`);
    const gr = await checkDependencies({ projectDir: gDir, resolve: true, resolveTimeoutMs: 900_000 });
    // 전이 의존성이 풀렸는지를 본다 — 개수는 저장소 배포본에 따라 조금씩 달라져(2026-11-28 실측 29) 여유를 둔다
    assert(gr.resolution && gr.resolution.success && gr.resolution.artifacts >= 20 && gr.resolution.direct === 2, `Gradle resolve: artifact ${gr.resolution?.artifacts ?? 0}종, 직접 2 (${gr.resolution?.error ?? "ok"})`);
    const gs = await generateSbom({ projectDir: gDir, dryRun: false, timeoutMs: 900_000 });
    const gbom = JSON.parse(readFileSync(gs.absolutePath, "utf8"));
    assert(gs.written && gs.generator === "egovframe-scaffold-mcp" && gs.components >= 30 && gbom.specVersion === "1.6" && gbom.dependencies.length === gbom.components.length + 1, `Gradle SBOM: component ${gs.components}종, 의존 그래프 ${gbom.dependencies.length}`);
  } else console.log("skip: gradle 없음 — Gradle 경로는 건너뜀");
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`sbom-live FAIL (${n} assertions)`); else console.log(`sbom-live OK (${n} assertions)`);
