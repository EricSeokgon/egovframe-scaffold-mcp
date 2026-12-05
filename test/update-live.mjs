// node test/update-live.mjs — 5.x 최신 유지(v0.46) 실자산 검증 (CI 통합: 네트워크·Maven·JDK 17 필요)
//   공식 web-sample(Classic)·simple-backend(Boot) 의 5.1.0 갱신 전 고정 커밋(parent 5.0.1, test/pinned-upstream.mjs)으로
//   (v1.26.3 까지는 Initializr zip 의 web·boot-web(parent 5.0.0)이었다 — 2026-12-01 upstream 이 Initializr 저장소 이력을 다시 써
//    5.0.x zip 을 받을 곳이 없어졌고 남은 zip 은 모두 5.1.0 이다)
//   (1) 진단: parent 5.0.1 → 5.0.2 자동 1건, 템플릿이 참조하는 바뀐 RTE 동작(실측 고정)
//   (2) 의존성 점검(resolve=true) 기준 미만 수와 평가서 공급망 등급을 갱신 전후로 기록(실측 고정)
//   (3) dryRun 무기록 → fault-injection 롤백 → 적용 → JDK 17 mvn compile(verify) 통과
//   (4) create_egovframe_project(alignParent=true) 로 만든 프로젝트는 바로 최신이고 compile 통과
//   (5) v1.3: 저장소 배포 5.1.0(GitHub 태그 없음)으로 한 단계 더 갱신 → compile 통과, 5.1 기준으로 판정
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { TEMPLATE_COMMITS } from "./pinned-upstream.mjs";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const m = await import("../dist/index.js");
const root = mkdtempSync(path.join(tmpdir(), "egovupdate-live-"));

// 실측 고정값(2026-10-15, 5.1.0 은 2026-10-22, Initializr 고정 commit · 의존성 기준 동봉본) — 바뀌면 원인(템플릿·기준·parent)을 확인하고 갱신한다
const EXPECT = {
  "web-sample": { ref: TEMPLATE_COMMITS["web-sample@5.0.1"], parent: "egovframe-web-config-parent", changes: ["html-tag-filter"], outdated: [6, 4], grade: ["C", "B"], outdated51: 2, auto51: 1 },
  "simple-backend": { ref: TEMPLATE_COMMITS["simple-backend@5.0.1"], parent: "egovframe-boot-starter-parent", changes: [], outdated: [3, 1], grade: ["C", "C"], outdated51: 3, auto51: 1 }, // 5.1.0: parent 만 — v1.28: Beta 2 parent 는 JUnit 5.12.2 라 MediaType 보정 없음(Beta 1 때는 2)
};

// v1.6: 5.1.0 은 GitHub 태그 없이 저장소에만 있어 같은 버전 번호로 다시 올라올 수 있다(2026-10-26: web parent 가 Jakarta EE 9 로 재배포).
//   동봉 5.1 기준을 만든 pom 과 지금 저장소의 pom 이 다르면 먼저 그 사실을 알린다(실패로 보지 않음 — 판정 단언이 실제 변화를 잡는다).
{
  const { createHash } = await import("node:crypto");
  const b51 = JSON.parse(readFileSync(new URL("../catalog/dependency-baseline-5.1.json", import.meta.url), "utf8"));
  for (const src of [...b51.sources, { artifactId: b51.rte.bom.artifactId, url: b51.rte.bom.url, sha256: b51.rte.bom.sha256 }]) {
    let now = null;
    try { const r = await fetch(src.url, { headers: { "User-Agent": "egovframe-scaffold-mcp" } }); if (r.ok) now = createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex"); } catch { /* 조회 실패는 아래 단언에서 */ }
    // 5.1.0 은 태그 전이라 자주 다시 배포된다(10-26·10-27 확인) — 실패가 아니라 알림. 판정이 바뀌면 아래 5.1 기준 판정 단언이 기준 미만 좌표와 함께 실패한다
    if (now && now !== src.sha256) console.log(`info: 5.1 기준을 만든 ${src.artifactId} 5.1.0 이 다시 배포됨(${src.sha256.slice(0, 12)} → ${now.slice(0, 12)}) — node scripts/generate-dependency-baseline.mjs --web 5.1.0 --boot 5.1.0 --out catalog/dependency-baseline-5.1.json 로 재생성 권장`);
    else console.log(`ok-info: 5.1 기준을 만든 ${src.artifactId} 5.1.0 ${now ? "이 저장소와 같음" : "조회 실패 — 건너뜀"}`);
  }
}

try {
  for (const [template, exp] of Object.entries(EXPECT)) {
    const c = await m.createProject({ template, ref: exp.ref, projectName: `upd-${template}`, groupId: "egovframework.example", outputDir: root, database: "hsql" });
    const dir = c.projectPath;
    const r = m.updateProject({ projectDir: dir });
    assert(r.update.parent?.artifactId === exp.parent && r.update.parent.version === "5.0.1" && r.update.from === "5.0.1", `${template}: 공식 템플릿 parent ${r.update.parent?.version} (최신 ${r.update.to} 미만)`);
    assert(r.summary.auto === 1 && r.items.find((i) => i.action === "auto")?.kind === "parent-version", `${template}: 자동 항목 = parent 버전 1건`);
    const ids = r.update.changes.map((x) => x.id).sort();
    assert(ids.join(",") === exp.changes.join(","), `${template}: 템플릿이 참조하는 바뀐 RTE 동작 ${ids.join(", ")}`);

    const dep0 = await m.checkDependencies({ projectDir: dir, resolve: true });
    const a0 = await m.assessProject({ projectDir: dir, resolve: true });
    assert(dep0.resolution?.success && dep0.summary.outdated === exp.outdated[0] && dep0.parent.status === "outdated", `${template}: 갱신 전 기준 미만 ${dep0.summary.outdated} · parent ${dep0.parent.status}`);
    assert(a0.grades.supplyChain.grade === exp.grade[0] && a0.migration.update?.auto === 1, `${template}: 갱신 전 공급망 ${a0.grades.supplyChain.grade}(${a0.grades.supplyChain.score}점) · 평가서 2절 최신 유지 자동 ${a0.migration.update?.auto}`);

    const pomBefore = readFileSync(path.join(dir, "pom.xml"), "utf8");
    const dry = await m.applyUpdate({ projectDir: dir });
    assert(dry.dryRun && dry.applied.items === 1 && readFileSync(path.join(dir, "pom.xml"), "utf8") === pomBefore && !existsSync(path.join(dir, "migration-backup")), `${template}: dryRun 무기록`);
    let fault = null;
    try { await m.applyUpdate({ projectDir: dir, dryRun: false, faultInjection: "after-files" }); } catch (e) { fault = e; }
    assert(fault && readFileSync(path.join(dir, "pom.xml"), "utf8") === pomBefore && (!existsSync(path.join(dir, "migration-backup")) || readdirSync(path.join(dir, "migration-backup")).length === 0), `${template}: fault-injection 롤백`);
    const ap = await m.applyUpdate({ projectDir: dir, dryRun: false });
    assert(ap.applied.edits === 1 && ap.remaining?.auto === 0 && /<version>5\.0\.2<\/version>/.test(readFileSync(path.join(dir, "pom.xml"), "utf8")), `${template}: 적용 → parent 5.0.2, 재진단 자동 0`);

    const v = await m.verifyUpdate({ projectDir: dir, timeoutMs: 600_000 });
    assert(v.build.ran && v.build.success === true, `${template}: JDK 17 mvn compile 통과(${Math.round((v.build.durationMs ?? 0) / 1000)}초)${v.build.success ? "" : ` 오류 ${v.build.errors}`}`);
    const dep1 = await m.checkDependencies({ projectDir: dir, resolve: true });
    const a1 = await m.assessProject({ projectDir: dir, resolve: true });
    assert(dep1.resolution?.success && dep1.summary.outdated === exp.outdated[1] && dep1.parent.status === "ok", `${template}: 갱신 후 기준 미만 ${dep0.summary.outdated} → ${dep1.summary.outdated} · parent ok`);
    assert(a1.grades.supplyChain.grade === exp.grade[1] && a1.grades.supplyChain.score < a0.grades.supplyChain.score, `${template}: 공급망 등급 ${a0.grades.supplyChain.grade}(${a0.grades.supplyChain.score}) → ${a1.grades.supplyChain.grade}(${a1.grades.supplyChain.score})`);
    // v1.3: 저장소에 배포된 5.1.0(GitHub 태그 없음)으로 한 단계 더 — parent 5.1.0, 5.1 기준 판정, JDK 17 compile
    const r51 = m.updateProject({ projectDir: dir, target: "5.1.0" });
    assert(r51.summary.auto === exp.auto51 && r51.items.find((i) => i.action === "auto" && i.kind === "parent-version")?.to?.endsWith(":5.1.0") && r51.notes.some((x) => x.includes("sources jar")), `${template}: target 5.1.0 → 자동 ${r51.summary.auto}건(parent 5.1.0 포함, 기대 ${exp.auto51}) + 근거(sources jar) 안내 · 참조 변경 ${r51.update.changes.map((x) => x.id).join(", ") || "없음"}`);
    const ap51 = await m.applyUpdate({ projectDir: dir, target: "5.1.0", dryRun: false });
    assert(ap51.applied.edits === exp.auto51 && /<version>5\.1\.0<\/version>/.test(readFileSync(path.join(dir, "pom.xml"), "utf8")), `${template}: 적용 → parent 5.1.0`);
    const v51 = await m.verifyUpdate({ projectDir: dir, target: "5.1.0", timeoutMs: 600_000 });
    assert(v51.build.ran && v51.build.success === true, `${template}: 5.1.0 에서 JDK 17 mvn compile 통과(${Math.round((v51.build.durationMs ?? 0) / 1000)}초)${v51.build.success ? "" : ` 오류 ${v51.build.errors}`}`);
    const dep51 = await m.checkDependencies({ projectDir: dir, resolve: true });
    assert(dep51.resolution?.success && dep51.baseline.rte === "5.1.0" && dep51.summary.unknown <= dep1.summary.unknown && dep51.summary.outdated === exp.outdated51, `${template}: 5.1 기준 판정 — 기준 미만 ${dep51.summary.outdated} · 기준 없음 ${dep1.summary.unknown} → ${dep51.summary.unknown}${dep51.summary.outdated === exp.outdated51 ? "" : ` (기대 ${exp.outdated51}) — 기준 미만: ${dep51.findings.filter((f) => f.status === "outdated").map((f) => `${f.groupId}:${f.artifactId} ${f.resolvedVersion ?? f.version} < ${f.baseline}`).join(", ")}`}`);
  }

  // create alignParent
  const al = await m.createProject({ template: "simple-backend", ref: TEMPLATE_COMMITS["simple-backend@5.0.1"], projectName: "upd-align", groupId: "egovframework.example", outputDir: root, database: "hsql", alignParent: true });
  assert(al.aligned?.length === 1 && al.aligned[0].to.endsWith(":5.0.2") && m.updateProject({ projectDir: al.projectPath }).summary.auto === 0, "create alignParent=true: 생성 직후 parent 5.0.2, 갱신 항목 0");
  const b = await m.runBuild({ projectDir: al.projectPath, goal: "compile", timeoutMs: 600_000 });
  assert(b.success === true, `create alignParent=true: compile 통과`);
} catch (e) {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`update-live FAIL (${n} assertions)`); else console.log(`update-live OK (${n} assertions)`);
