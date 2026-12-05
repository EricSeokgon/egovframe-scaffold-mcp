// node test/template-pins.mjs — 템플릿 고정 지점(v1.27) 게이트 (오프라인, 네트워크 주입)
//   카탈로그의 고정 커밋·표준프레임워크 버전·조사일 · rteVersion 에 따른 고정 커밋 선택 · 응답의 템플릿 표시 ·
//   프리릴리스 태그 순서 · git 참조 목록 해석 · 옮겨진 태그 · 저장소 템플릿의 고정 뒤 upstream 변화
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { TEMPLATES, selectTemplatePin, createProject, loadTemplateCatalog, syncTemplateCatalog, checkCatalogDrift, renderCatalogDriftLines, tagStage, compareReleaseTags, newerTagsThan, parseGitRefs, gitRefsUrl, loadMigrationRules, loadDependencyBaseline } from "../dist/index.js";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const rejects = async (fn, re, msg) => { try { await fn(); assert(false, `${msg} — 예외 없음`); } catch (e) { assert(re.test(e.message), `${msg}${re.test(e.message) ? "" : ` — ${e.message}`}`); } };
const SHA = /^[0-9a-f]{40}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const root = mkdtempSync(path.join(tmpdir(), "egov-pins-"));
const realFetch = globalThis.fetch;

try {
  // ── 고정 지점 정의 ─────────────────────────────────
  const keys = Object.keys(TEMPLATES);
  const repoKeys = keys.filter((k) => !TEMPLATES[k].archive), zipKeys = keys.filter((k) => TEMPLATES[k].archive);
  assert(keys.length === 23 && repoKeys.length === 10 && zipKeys.length === 13, `템플릿 23종(저장소 ${repoKeys.length} · zip ${zipKeys.length})`);
  assert(repoKeys.every((k) => SHA.test(TEMPLATES[k].commit)) && keys.every((k) => DAY.test(TEMPLATES[k].surveyedAt)), "저장소 템플릿은 전부 고정 커밋, 모든 템플릿에 조사일");
  assert(keys.filter((k) => !TEMPLATES[k].rteVersion).join() === "simple-react" && keys.filter((k) => TEMPLATES[k].rteVersion).every((k) => TEMPLATES[k].rteVersion === "5.1.0"), "프런트엔드(simple-react) 말고는 전부 표준프레임워크 5.1.0 고정");
  const withPrev = repoKeys.filter((k) => TEMPLATES[k].previous?.length);
  assert(withPrev.length === 9 && withPrev.every((k) => TEMPLATES[k].previous.every((p) => SHA.test(p.commit) && p.commit !== TEMPLATES[k].commit && /^5\.0\.\d$/.test(p.rteVersion) && DAY.test(p.surveyedAt))) && zipKeys.every((k) => !TEMPLATES[k].previous), `5.1.0 갱신 전 고정 커밋: 저장소 템플릿 ${withPrev.length}종(5.0.x), zip 은 없음`);

  // ── 카탈로그가 같은 값을 담는다 ─────────────────────
  const catalog = loadTemplateCatalog();
  const inCatalog = new Map();
  for (const p of catalog.projects) if (p.mcpTemplate && p.mcp) inCatalog.set(p.mcpTemplate, p.mcp);
  for (const m of catalog.mcpOnly) inCatalog.set(m.id, m);
  assert(keys.every((k) => inCatalog.has(k)), "카탈로그에 23종 모두");
  assert(keys.every((k) => { const c = inCatalog.get(k), t = TEMPLATES[k]; return (c.commit ?? null) === (t.commit ?? null) && (c.rteVersion ?? null) === (t.rteVersion ?? null) && c.surveyedAt === t.surveyedAt && JSON.stringify(c.previous ?? []) === JSON.stringify(t.previous ?? []); }), "카탈로그의 commit·rteVersion·surveyedAt·previous 가 TEMPLATES 와 같음(generate:template-catalog)");

  // ── rteVersion 에 따른 고정 지점 선택 ───────────────
  const ws = TEMPLATES["web-sample"];
  const cur = selectTemplatePin("web-sample");
  assert(cur.commit === ws.commit && cur.rteVersion === "5.1.0" && cur.previous === false && cur.surveyedAt === ws.surveyedAt, "rteVersion 없음 → 현재 고정(5.1.0)");
  assert(selectTemplatePin("web-sample", "5.1.0").commit === ws.commit, "rteVersion 이 고정 버전과 같음 → 현재 고정");
  const old = selectTemplatePin("web-sample", "5.0.2");
  assert(old.commit === ws.previous[0].commit && old.rteVersion === "5.0.1" && old.previous === true && !old.note, "5.0.2 → 5.1.0 갱신 전 고정(5.0.1) — 생성 뒤 5.0.2 로 올림");
  assert(selectTemplatePin("web-sample", "5.0.1").commit === ws.previous[0].commit && !selectTemplatePin("web-sample", "5.0.1").note, "5.0.1 → 같은 버전의 고정");
  const low = selectTemplatePin("web-sample", "5.0.0");
  assert(low.commit === ws.previous[0].commit && /가장 낮은 고정 버전은 5\.0\.1/.test(low.note ?? ""), "5.0.0 → 가장 낮은 고정(5.0.1)과 '내리지 않음' 안내");
  assert(selectTemplatePin("msa-edu", "5.0.2").rteVersion === "5.0.0" && selectTemplatePin("simple-react", "5.0.2").commit === TEMPLATES["simple-react"].commit, "msa-edu 는 5.0.0 고정, 실행환경이 없는 simple-react 는 그대로");
  await rejects(async () => selectTemplatePin("web", "5.0.2"), /web 템플릿은 표준프레임워크 5\.1\.0 로만.*zip 은 5\.1\.0 판만.*web-sample/s, "zip 템플릿에 5.0.x 요청 → 조용히 5.1.0 을 만들지 않고 오류(대안 템플릿 안내)");
  await rejects(async () => selectTemplatePin("nope"), /알 수 없는 템플릿/, "모르는 템플릿");

  // ── createProject: 받는 주소와 응답 ─────────────────
  const urls = [];
  const repoZip = (parentVersion) => {
    const z = new AdmZip();
    z.addFile("repo-main/pom.xml", Buffer.from(`<project>\n  <parent>\n    <groupId>org.egovframe.web</groupId>\n    <artifactId>egovframe-web-config-parent</artifactId>\n    <version>${parentVersion}</version>\n  </parent>\n  <groupId>egovframework</groupId>\n  <artifactId>sample</artifactId>\n  <name>sample</name>\n</project>\n`, "utf8"));
    return z.toBuffer();
  };
  globalThis.fetch = async (url) => { urls.push(String(url)); return new Response(repoZip(String(url).includes(ws.previous[0].commit) ? "5.0.1" : "5.1.0"), { status: 200 }); };
  const base = { template: "web-sample", groupId: "egovframework.example", outputDir: root, database: "mysql", dryRun: true };
  const d1 = await createProject({ ...base, projectName: "pin-cur" });
  assert(urls.at(-1).endsWith(`/zip/${ws.commit}`) && d1.ref === ws.commit && d1.template.pinned && d1.template.commit === ws.commit && d1.template.rteVersion === "5.1.0", "기본: 현재 고정 커밋을 받고 응답에 커밋·버전");
  assert(d1.customized.some((x) => x.includes("템플릿 고정 커밋") && x.includes(ws.commit.slice(0, 7)) && x.includes("표준프레임워크 5.1.0") && x.includes(`조사 ${ws.surveyedAt}`) && x.includes('ref="main"')), "안내: 고정 커밋 · 표준프레임워크 버전 · 조사일");
  const d2 = await createProject({ ...base, projectName: "pin-old", rteVersion: "5.0.2" });
  assert(urls.at(-1).endsWith(`/zip/${ws.previous[0].commit}`) && d2.template.rteVersion === "5.0.1" && d2.aligned?.some((a) => a.from.endsWith(":5.0.1") && a.to.endsWith(":5.0.2")), "rteVersion=5.0.2: 갱신 전 고정 커밋을 받아 pom 을 5.0.1 → 5.0.2");
  assert(d2.customized.some((x) => x.includes("5.1.0 갱신 전의 고정 커밋") && x.includes("표준프레임워크 5.0.1")), "안내: 갱신 전 고정 커밋임을 밝힘");
  const d3 = await createProject({ ...base, projectName: "pin-align", alignParent: true });
  assert(d3.aligned?.length === 0 && d3.customized.some((x) => x.includes("템플릿이 이미 5.1.0 입니다 — 내리지 않습니다")), "alignParent(권장 5.0.2) + 5.1.0 템플릿: 내리지 않는다고 안내");
  const d4 = await createProject({ ...base, projectName: "pin-ref", ref: "main" });
  assert(urls.at(-1).endsWith("/zip/main") && d4.template.pinned === false && d4.template.commit === null && d4.template.rteVersion === null && !d4.customized.some((x) => x.includes("템플릿 고정 커밋")), "ref 를 주면 그 ref — 고정 정보 없음");
  const before = urls.length;
  await rejects(() => createProject({ ...base, template: "boot-web", projectName: "pin-zip", rteVersion: "5.0.2" }), /boot-web 템플릿은 표준프레임워크 5\.1\.0 로만/, "zip 템플릿 + 5.0.x: 내려받기 전에 오류");
  assert(urls.length === before, "오류일 때는 아무것도 받지 않음");
  globalThis.fetch = realFetch;

  // ── 태그 순서 ──────────────────────────────────────
  assert(JSON.stringify([tagStage("v5.1.0-Beta"), tagStage("v5.1.0-Beta-2"), tagStage("v5.1.0-RC1"), tagStage("v5.1.0-Final"), tagStage("v5.1.0")]) === "[[2,1],[2,2],[3,1],[4,0],[4,0]]", "tagStage: Beta < Beta-2 < RC < Final(접미사 없음)");
  assert(compareReleaseTags("v5.1.0-Beta", "v5.1.0-Beta-2") < 0 && compareReleaseTags("v5.1.0-Beta-2", "v5.1.0-RC1") < 0 && compareReleaseTags("v5.1.0-RC1", "v5.1.0-Final") < 0 && compareReleaseTags("v5.0.2-Final", "v5.1.0-Beta") < 0 && compareReleaseTags("v5.1.0-Final", "v5.1.0") === 0 && compareReleaseTags("v5.10.0", "v5.9.0") > 0, "compareReleaseTags: 버전 → 단계 → 순번");
  assert(JSON.stringify(newerTagsThan(["v5.1.0-Beta", "v5.1.0-Final", "v5.1.0-Beta-2", "v5.0.2-Final", "v5.1.0-RC1", "latest"], "v5.1.0-Beta-2")) === '["v5.1.0-Final","v5.1.0-RC1"]', "newerTagsThan: 같은 버전의 더 뒤 단계만(새것부터)");
  assert(JSON.stringify(newerTagsThan(["v5.1.0-Beta", "v5.1.0-Beta-2"], "v5.0.2-Final")) === '["v5.1.0-Beta-2","v5.1.0-Beta"]', "newerTagsThan: Beta-2 가 Beta 보다 앞");

  // ── git 참조 목록 ──────────────────────────────────
  const A = "a".repeat(40), B = "b".repeat(40), C = "c".repeat(40), D = "d".repeat(40);
  const pkt = (lines) => `001e# service=git-upload-pack\n0000${lines.map((l, i) => `00xx${l}${i === 0 ? "\0multi_ack side-band-64k" : ""}\n`).join("")}0000`;
  const refs = parseGitRefs(pkt([`${A} HEAD`, `${A} refs/heads/main`, `${B} refs/tags/v1.0.0`, `${C} refs/tags/v2.0.0`, `${D} refs/tags/v2.0.0^{}`]));
  assert(refs.get("HEAD") === A && refs.get("refs/heads/main") === A && refs.get("refs/tags/v1.0.0") === B && refs.get("refs/tags/v2.0.0") === D && refs.size === 4, "parseGitRefs: 브랜치·태그, 주석 태그는 벗긴 커밋");
  assert(parseGitRefs("<html>nope</html>").size === 0 && gitRefsUrl("o/r") === "https://github.com/o/r.git/info/refs?service=git-upload-pack", "parseGitRefs: 참조 없음 · 주소");

  // ── 옮겨진 태그(규칙 카탈로그) ──────────────────────
  const rules = loadMigrationRules(), baseline = loadDependencyBaseline();
  const RT = rules.source.repository, CC = rules.source.components.repository;
  const driftFetch = (refsOf) => async (url) => {
    for (const [repo, text] of Object.entries(refsOf)) if (url === gitRefsUrl(repo)) { if (text instanceof Error) throw text; return text; }
    if (url.startsWith("https://api.github.com/repos/") && url.includes("/tags")) return JSON.stringify([{ name: url.includes(RT) ? rules.source.toTag : rules.source.components.toTag }]);
    throw new Error(`unexpected GET ${url}`);
  };
  const run = (refsOf) => checkCatalogDrift({ fetchText: driftFetch(refsOf), fetchStatus: async () => 404, rules, baseline, githubToken: null });
  const same = await run({ [RT]: pkt([`${rules.source.toCommit} refs/tags/${rules.source.toTag}`]), [CC]: pkt([`${A} refs/tags/${rules.source.components.toTag}`, `${rules.source.components.toCommit} refs/tags/${rules.source.components.toTag}^{}`]) });
  assert(same.migrationRules.runtime.moved === false && same.migrationRules.components.moved === false && !same.warnings.some((w) => w.includes("옮겨졌")), "태그가 고정 커밋 그대로 → moved=false");
  assert(renderCatalogDriftLines(same).some((l) => l.includes("태그 위치 동일")), "렌더링: 태그 위치 동일");
  const moved = await run({ [RT]: pkt([`${rules.source.toCommit} refs/tags/${rules.source.toTag}`]), [CC]: pkt([`${B} refs/tags/${rules.source.components.toTag}`]) });
  assert(moved.migrationRules.components.moved === true && moved.migrationRules.components.tagCommit === B && moved.upToDate === false && moved.warnings.some((w) => w.includes("egovframe-common-components") && w.includes("태그가 옮겨졌습니다") && w.includes(B.slice(0, 7))) && moved.procedure.some((p) => p.includes("옮겨진")), "옮겨진 태그 → 경고·절차·upToDate=false");
  assert(renderCatalogDriftLines(moved).some((l) => l.includes("⚠️ 태그 옮겨짐")), "렌더링: 태그 옮겨짐");
  const gone = await run({ [RT]: pkt([`${A} refs/heads/main`]), [CC]: new Error("blocked") });
  assert(gone.migrationRules.runtime.moved === true && gone.migrationRules.runtime.tagCommit === null && gone.warnings.some((w) => w.includes("태그가 없어졌습니다")), "태그가 없어짐(이력 재작성) → 경고");
  assert(gone.migrationRules.components.moved === null && !gone.migrationRules.components.error, "참조 목록을 못 읽으면 moved=null(모름) — 오류로 치지 않음");
  const viaGit = await checkCatalogDrift({ fetchText: async (url) => { if (url === gitRefsUrl(RT)) return pkt([`${rules.source.toCommit} refs/tags/${rules.source.toTag}`, `${A} refs/tags/v9.0.0-Final`]); throw new Error("blocked"); }, fetchStatus: async () => 404, rules, baseline, githubToken: null });
  assert(viaGit.migrationRules.runtime.source === "git" && viaGit.migrationRules.runtime.newerTags.join() === "v9.0.0-Final" && !viaGit.migrationRules.runtime.error, "API·태그 페이지가 막혀도 git 참조 목록으로 새 태그 확인");

  // v1.28: 태그 없는 버전의 근거 프리릴리스 태그 — 그 태그까지는 "새 태그"로 경고하지 않고, 더 새 프리릴리스(RC 등)만 알린다
  {
    const ur = { provisional: [{ version: "5.1.0", kind: "maven-sources", reason: "x", tag: "v5.1.0-Beta-2", prerelease: true, commit: A }] };
    const runP = (tags) => checkCatalogDrift({ fetchText: async (url) => { if (url === gitRefsUrl(RT)) return pkt([`${rules.source.toCommit} refs/tags/${rules.source.toTag}`, ...tags.map((t, i) => `${String(i + 1).repeat(40).slice(0, 40)} refs/tags/${t}`)]); if (url === gitRefsUrl(CC)) return pkt([`${rules.source.components.toCommit} refs/tags/${rules.source.components.toTag}`]); throw new Error("blocked"); }, fetchStatus: async () => 404, rules, baseline, updateRules: ur, githubToken: null });
    const p0 = await runP(["v5.1.0-Beta", "v5.1.0-Beta-2"]);
    assert(p0.migrationRules.runtime.newerTags.length === 0 && p0.provisional[0].evidenceTag === "v5.1.0-Beta-2" && p0.provisional[0].newerPrerelease.length === 0 && !p0.warnings.some((w) => w.includes("새 태그") || w.includes("프리릴리스")), "근거 태그(Beta-2)와 그 이전(Beta)은 경고하지 않음");
    const p1 = await runP(["v5.1.0-Beta", "v5.1.0-Beta-2", "v5.1.0-RC1"]);
    assert(JSON.stringify(p1.provisional[0].newerPrerelease) === '["v5.1.0-RC1"]' && p1.upToDate === false && p1.warnings.some((w) => w.includes("규칙 근거(v5.1.0-Beta-2)보다 새 프리릴리스 태그") && w.includes("v5.1.0-RC1")) && p1.procedure.some((x) => x.includes("v5.1.0-RC1")) && renderCatalogDriftLines(p1).some((l) => l.includes("근거 프리릴리스 v5.1.0-Beta-2 → 더 새 v5.1.0-RC1")), "근거보다 새 프리릴리스(RC1) → 경고·절차·렌더링");
    const p2 = await runP(["v5.1.0-Beta-2", "v5.1.0-Final"]);
    assert(p2.provisional[0].tagged === true && p2.provisional[0].newerPrerelease.join() === "" && p2.warnings.some((w) => w.includes("v5.1.0-Final")), "Final 태그가 생기면 기존 경고(규칙을 git 태그 근거로)");
  }

  // ── 저장소 템플릿의 고정 뒤 변화 ────────────────────
  const initText = JSON.stringify({ templates: [] });
  const repoOf = (k) => TEMPLATES[k].repo;
  const syncFetch = ({ heads = {}, compare = {}, poms = {}, initHead = null, initPinGone = false }) => async (url) => {
    const m = url.match(/^https:\/\/github\.com\/(.+)\.git\/info\/refs/);
    if (m) {
      const key = repoKeys.find((k) => repoOf(k) === m[1]);
      if (key) { if (heads[key] instanceof Error) throw heads[key]; return pkt([`${heads[key] ?? TEMPLATES[key].commit} refs/heads/main`]); }
      if (initHead) return pkt([`${initHead} refs/heads/main`]);
      throw new Error("no refs");
    }
    if (url.startsWith("https://api.github.com/")) { const key = repoKeys.find((k) => url.includes(`/repos/${repoOf(k)}/compare/`)); if (key && compare[key]) { if (compare[key] instanceof Error) throw compare[key]; return JSON.stringify(compare[key]); } throw new Error("403 rate limit"); }
    const pk = repoKeys.find((k) => url.startsWith(`https://raw.githubusercontent.com/${repoOf(k)}/`) && url.endsWith("/pom.xml"));
    if (pk) { if (poms[pk]) return `<project><parent><groupId>org.egovframe.boot</groupId><artifactId>egovframe-boot-starter-parent</artifactId><version>${poms[pk]}</version></parent></project>`; throw new Error("템플릿 카탈로그 조회 실패(404 Not Found)"); }
    if (initPinGone && url.includes("/075a5248")) throw new Error("템플릿 카탈로그 조회 실패(404 Not Found): x");
    if (url.endsWith("templates-projects.json")) return initText;
    return "";
  };
  const s0 = await syncTemplateCatalog({}, { catalogDrift: false, fetchText: syncFetch({ initHead: TEMPLATES.web.archive.commit }) });
  assert(s0.repositories.length === 10 && s0.repositories.every((r) => r.moved === false && r.newCommits === 0 && r.pinReachable === true) && new Set(s0.repositories.map((r) => r.template)).size === 10, "저장소 템플릿 10종: upstream 이 고정 커밋 그대로");
  assert(s0.initializr.moved === false && s0.initializr.pinReachable === true && !s0.warnings.some((w) => w.includes("저장소 템플릿")), "Initializr 고정 커밋도 그대로 — 경고 없음");
  const s1 = await syncTemplateCatalog({}, { catalogDrift: false, fetchText: syncFetch({ heads: { "portal-site": A, "msa-edu": B, "simple-backend": C, "ai-rag": new Error("x") }, compare: { "portal-site": { status: "ahead", ahead_by: 2, behind_by: 0 }, "simple-backend": { status: "diverged", ahead_by: 1, behind_by: 40 } }, poms: { "portal-site": "5.1.0", "simple-backend": "5.2.0" }, initHead: D, initPinGone: true }) });
  const by = Object.fromEntries(s1.repositories.map((r) => [r.template, r]));
  assert(by["portal-site"].moved === true && by["portal-site"].headCommit === A && by["portal-site"].newCommits === 2 && by["portal-site"].pinReachable === true && by["portal-site"].headRteVersion === "5.1.0", "움직인 템플릿: 새 커밋 2개 · 버전 그대로");
  assert(by["msa-edu"].moved === true && by["msa-edu"].newCommits === null && by["msa-edu"].pinReachable === null && by["msa-edu"].headRteVersion === null, "비교 API·루트 pom 을 못 읽어도 움직임은 안다(나머지는 모름)");
  assert(by["simple-backend"].pinReachable === false && by["simple-backend"].headRteVersion === "5.2.0" && s1.warnings.some((w) => w.includes("simple-backend") && w.includes("이력에 없습니다")) && s1.warnings.some((w) => w.includes("simple-backend") && w.includes("5.1.0 → 5.2.0")), "이력 재작성(diverged)과 버전 변화 → 경고");
  assert(by["ai-rag"].moved === null && by["ai-rag"].error && by["web-sample"].moved === false, "참조 목록 실패는 모름(error) — 나머지는 그대로 판정");
  assert(s1.warnings.some((w) => w.includes("저장소 템플릿 3종") && w.includes("portal-site +2") && w.includes("고정 커밋으로 계속 같은 결과")), "요약 경고: 움직인 3종(생성은 고정 커밋으로 계속)");
  assert(s1.initializr.moved === true && s1.initializr.headCommit === D && s1.initializr.pinReachable === false && s1.warnings.some((w) => w.includes("Initializr 고정 커밋") && w.includes("INITIALIZR_COMMIT")), "Initializr 고정 커밋이 사라짐 → 다시 고정하라는 경고");
} finally {
  globalThis.fetch = realFetch;
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`template-pins FAIL (${n} assertions)`); else console.log(`template-pins OK (${n} assertions)`);
