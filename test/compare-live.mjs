// node test/compare-live.mjs — 조치 전후 비교(v1.29) 실자산 검증 (CI 통합: 네트워크·git)
//   표본: 공식 공통컴포넌트 v5.0.6 전체를 프로젝트로 → v5.0.7(카탈로그 고정 커밋)로 재조립.
//   (1) 미리보기(compareChecks, 사본에 적용)의 점검별 닫힘·새로 생김 = 두 태그 트리를 따로 점검해 지문 집합으로 독립 계산한 차(소스 기반 점검 4종, 재조립 범위 안)
//       v5.0.7 에서 사라진 보안약점 169건 중 163건은 src/test 의 디버그 코드라 재조립으로는 닫히지 않는다 — 미리보기가 "범위 밖"으로 센다
//   (2) 사용자 수정을 넣은 파일의 남는 항목은 "사용자 수정"으로, 원본은 그대로
//   (3) 실제 적용의 전후 비교 = 미리보기
//   (4) 비교에 드는 시간
import { mkdtempSync, rmSync, cpSync, appendFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { clonePinned } from "./pinned-upstream.mjs";

let n = 0;
function assert(c, msg) { n++; if (!c) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const info = (msg) => console.log("info:", msg);
const m = await import("../dist/index.js");
const root = mkdtempSync(path.join(tmpdir(), "egov-compare-live-"));
process.env.EGOVFRAME_CACHE_DIR ??= path.join(root, "cache");
const SOURCE_CHECKS = ["secure", "access", "privacy", "consistency"];
try {
  const clone = (tag) => { const d = clonePinned(path.join(root, tag), tag); rmSync(path.join(d, ".git"), { recursive: true, force: true }); return d; };
  const d506 = clone("v5.0.6"), d507 = clone("v5.0.7");
  const proj = path.join(root, "proj");
  cpSync(d506, proj, { recursive: true });
  const readTarget = async (paths) => new Map(paths.filter((p) => existsSync(path.join(d507, p))).map((p) => [p, readFileSync(path.join(d507, p))]));

  // 독립 계산: 두 트리를 따로 점검해 지문 집합 차
  const t0 = Date.now();
  const s506 = await m.snapshotChecks(d506), s507 = await m.snapshotChecks(d507);
  const snapMs = Date.now() - t0;
  // 재조립 범위 = 카탈로그 컴포넌트의 경로 접두어(소스·매퍼·화면). 그 밖(src/test·pom·공통 설정)은 재조립이 건드리지 않아 그대로 남는다
  const prefixes = m.loadCatalog().components.flatMap((c) => c.pathPrefixes);
  const inScope = (i) => prefixes.some((p) => i.file.startsWith(p));
  const expect = Object.fromEntries(s506.map((a) => { const b = s507.find((x) => x.check === a.check); const fa = new Set(a.items.map((i) => i.fingerprint)), fb = new Set(b.items.map((i) => i.fingerprint)); return [a.check, { before: fa.size, after: fb.size, resolved: a.items.filter((i) => !fb.has(i.fingerprint) && inScope(i)).length, added: b.items.filter((i) => !fa.has(i.fingerprint) && inScope(i)).length, outside: a.items.filter((i) => !fb.has(i.fingerprint) && !inScope(i)).length }]; }));
  info(`독립 계산(두 트리 점검 ${snapMs}ms): ${Object.entries(expect).map(([k, v]) => `${k} ${v.before}→${v.after} 범위 안 닫힘 ${v.resolved}·새로 ${v.added}(범위 밖에서 사라짐 ${v.outside})`).join(" · ")}`);
  assert(s506.every((x) => !x.error) && expect.access.resolved > 20 && expect.consistency.resolved > 10 && expect.secure.outside > 50, `v5.0.6 → v5.0.7: 범위 안에서 닫히는 항목(접근 통제 ${expect.access.resolved} · 정합성 ${expect.consistency.resolved} · 보안약점 ${expect.secure.resolved}) — 보안약점 ${expect.secure.outside}건은 src/test 등 재조립 범위 밖에서 고쳐진 것`);

  // (1) 미리보기
  const before = m.fingerprintTree(proj);
  const t1 = Date.now();
  // v1.30: 원본 태그를 주지 않는다 — 매니페스트 없는 5.x 프로젝트의 원본을 스스로 찾아야 한다(v1.29 까지는 v4.3.2 로 잘못 식별해 sourceTag 를 줘야 했다)
  const dry = await m.reassembleComponents({ projectDir: proj, readTarget, compareChecks: true });
  assert(dry.origin.mode === "auto" && dry.origin.tag === "v5.0.6", `원본 태그를 스스로 식별: ${dry.origin.tag} (후보 ${dry.origin.candidates.map((c) => `${c.tag} ${Math.round(c.ratio * 100)}%`).join(" · ")}, 좌표 세대 ${dry.sourceEra})`);
  const dryMs = Date.now() - t1;
  const by = (r) => Object.fromEntries((r.impact?.checks ?? []).map((c) => [c.check, c]));
  const d = by(dry);
  info(`미리보기(${dryMs}ms, 원본 ${dry.origin.tag}, 범위 ${dry.impact?.scopeFiles}개 파일): ${(dry.impact?.checks ?? []).map((c) => `${c.check} ${c.before}→${c.after} 닫힘 ${c.resolved}(높음 ${c.resolvedHigh})·새로 ${c.new} 남음 ${JSON.stringify(c.unresolved)}`).join(" · ")}`);
  assert(dry.dryRun && dry.origin.tag === "v5.0.6" && dry.impact?.mode === "preview" && m.fingerprintTree(proj).sha256 === before.sha256, "미리보기: 원본 태그 v5.0.6 식별, 프로젝트는 그대로");
  for (const c of SOURCE_CHECKS) assert(d[c] && !d[c].error && d[c].resolved === expect[c].resolved && d[c].new === expect[c].added, `${c}: 미리보기 닫힘 ${d[c]?.resolved}·새로 ${d[c]?.new} = 독립 계산 ${expect[c].resolved}·${expect[c].added}`);
  assert(dry.impact.totals.resolved > 100 && dry.impact.totals.resolvedHigh > 0 && m.renderReassembleMarkdown(dry).includes("## 이 조치로 닫히는 항목"), `이 재조립으로 닫히는 항목 ${dry.impact.totals.resolved}건(높음 ${dry.impact.totals.resolvedHigh}) · 새로 ${dry.impact.totals.new}건`);
  assert(dryMs < 180_000, `미리보기(복사·적용·점검 두 번) ${Math.round(dryMs / 1000)}초`);

  // (2) 사용자 수정: 목표에도 남는 항목이 있는 파일 하나를 고친다 → 그 항목의 이유가 "사용자 수정"
  const remains = s507.find((x) => x.check === "secure").items.filter((i) => s506.find((x) => x.check === "secure").items.some((j) => j.fingerprint === i.fingerprint) && i.file.endsWith(".java") && i.file.startsWith("src/main/java/egovframework/com/"));
  const victim = remains[0].file;
  const inVictim = remains.filter((i) => i.file === victim).length;
  const proj2 = path.join(root, "proj2");
  cpSync(d506, proj2, { recursive: true });
  appendFileSync(path.join(proj2, victim), "\n// 사용자 변경\n");
  const dry2 = await m.reassembleComponents({ projectDir: proj2, sourceTag: "v5.0.6", readTarget, compareChecks: true });
  const u1 = d.secure.unresolved, u2 = by(dry2).secure.unresolved;
  assert(dry2.files.find((f) => f.path === victim)?.state === "user-modified" && u2["user-modified"] === u1["user-modified"] + inVictim && u2["remains-in-target"] === u1["remains-in-target"] - inVictim, `사용자가 고친 ${path.basename(victim)} 의 남는 ${inVictim}건 → "사용자 수정"(${u1["user-modified"]} → ${u2["user-modified"]}), "목표에도 있음" ${u1["remains-in-target"]} → ${u2["remains-in-target"]}`);

  // (3) 적용 = 미리보기
  const t2 = Date.now();
  const applied = await m.reassembleComponents({ projectDir: proj, sourceTag: "v5.0.6", readTarget, dryRun: false, compareChecks: true });
  const a = by(applied);
  assert(applied.impact?.mode === "applied" && SOURCE_CHECKS.every((c) => a[c].resolved === d[c].resolved && a[c].new === d[c].new && a[c].after === d[c].after), `적용 전후 비교 = 미리보기(${SOURCE_CHECKS.map((c) => `${c} ${a[c].resolved}/${a[c].new}`).join(" · ")}, ${Date.now() - t2}ms)`);
} catch (e) {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`compare-live FAIL (${n} assertions)`); else console.log(`compare-live OK (${n} assertions)`);
