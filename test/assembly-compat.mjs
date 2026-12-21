// node test/assembly-compat.mjs — 조립 호환 규칙(v1.30) 오프라인 검증: 규칙 자료·적용 조건·소스 고쳐 쓰기·좌표 치환·갱신/재조립 반영·원본 태그 식별·백업 폴더 제외·다음 공통컴포넌트 감시.
import {
  loadAssemblyCompat, planAssemblyCompat, projectRteOf, loadCatalog, loadDependencyBaseline, managedVersionIn,
  upgradeProject, reassembleComponents, MemoryOriginSource, readManifest, checkSecureCoding, checkAccess, checkConsistency, checkOperations,
  checkCatalogDrift, renderCatalogDriftLines, loadMigrationRules, OUTPUT_SCHEMAS,
} from "../dist/index.js";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const write = (root, rel, text) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };
const read = (root, rel) => readFileSync(path.join(root, rel), "utf8");
const sha = (data) => "sha256:" + createHash("sha256").update(data).digest("hex");
const tmp = (name) => mkdtempSync(path.join(tmpdir(), `egovcompat-${name}-`));
const parentPom = (kind, version) => `<project><modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.egovframe.${kind}</groupId>
    <artifactId>${kind === "boot" ? "egovframe-boot-starter-parent" : "egovframe-web-config-parent"}</artifactId>
    <version>${version}</version>
  </parent>
  <artifactId>demo</artifactId>
</project>\n`;

// ── 규칙 자료 ──────────────────────────────────────────
const data = loadAssemblyCompat();
const catalog = loadCatalog();
const byId = new Map(catalog.components.map((c) => [c.id, c]));
const rule = data.rules.find((r) => r.id === "fileupload2-servlet5");
assert(data.schemaVersion === 1 && rule && /^\d{4}-\d{2}-\d{2}$/.test(data.surveyedAt), "규칙 자료: fileupload2-servlet5 규칙이 있다");
assert(rule.components.every((id) => byId.has(id)), "규칙의 컴포넌트 id 는 모두 카탈로그에 있다");
assert(rule.coordinates.every((c) => rule.components.every((id) => byId.get(id).mavenDependencies.includes(c.from))), "규칙의 원래 좌표는 그 컴포넌트의 mavenDependencies 에 있다");
const b50 = loadDependencyBaseline(), b51 = loadDependencyBaseline("5.1.0");
for (const c of rule.coordinates) {
  const [fg, fa] = c.from.split(":"), [tg, ta] = c.to.split(":");
  assert(managedVersionIn(b50, "web", fg, fa) && !managedVersionIn(b51, "web", fg, fa) && !managedVersionIn(b51, "boot", fg, fa), `${fa}: 5.0.x parent 는 관리하고 5.1.0 parent 는 관리하지 않는다`);
  assert(managedVersionIn(b51, "web", tg, ta) && !managedVersionIn(b51, "boot", tg, ta), `${ta}: 5.1.0 web parent 만 버전을 관리한다(boot parent 는 Servlet 6.0 이라 규칙 밖)`);
}
assert(/^[0-9a-f]{40}$/.test(data.watch.commit) && data.watch.branch === "5.1.x" && data.watch.releaseTag === "v5.1.0", "watch: 다음 공통컴포넌트 브랜치와 태그");
assert(rule.when.parent === "web" && managedVersionIn(b51, "web", "jakarta.servlet", "jakarta.servlet-api") === "5.0.0" && managedVersionIn(b51, "boot", "jakarta.servlet", "jakarta.servlet-api") === "6.0.0", "규칙 근거: 5.1.0 web parent 는 Servlet 5.0, boot parent 는 6.0");
assert(rule.when.sourceTagBefore === data.watch.releaseTag, "규칙은 다음 태그가 나오면 풀린다(sourceTagBefore = watch.releaseTag)");

// ── projectRteOf ───────────────────────────────────────
const p51 = tmp("p51"); write(p51, "pom.xml", parentPom("web", "5.1.0"));
const p51boot = tmp("p51b"); write(p51boot, "pom.xml", parentPom("boot", "5.1.0"));
const p50 = tmp("p50"); write(p50, "pom.xml", parentPom("web", "5.0.2"));
const pNone = tmp("none");
assert(projectRteOf(p51).version === "5.1.0" && projectRteOf(p51).kind === "web" && projectRteOf(p51boot).kind === "boot", "projectRteOf: 공식 parent 버전과 종류");
assert(projectRteOf(p50).version === "5.0.2" && projectRteOf(pNone).version === null, "projectRteOf: 5.0.2 · 빌드 파일 없음");
const pProp = tmp("prop"); write(pProp, "pom.xml", `<project><properties><org.egovframe.rte.version>5.1.0</org.egovframe.rte.version></properties></project>\n`);
assert(projectRteOf(pProp).version === "5.1.0" && projectRteOf(pProp).kind === null, "projectRteOf: parent 가 없으면 RTE 버전 속성(kind 없음)");

// ── planAssemblyCompat ─────────────────────────────────
const WED = "src/main/java/egovframework/com/utl/wed/filter/CkImageSaver.java";
const RAW = "package egovframework.com.utl.wed.filter;\nimport org.apache.commons.fileupload2.core.DiskFileItem;\nimport org.apache.commons.fileupload2.jakarta.servlet6.JakartaServletDiskFileUpload;\npublic class CkImageSaver {}\n";
const FIXED = RAW.replace("jakarta.servlet6.", "jakarta.servlet5.");
const wed = [byId.get("cmm"), byId.get("utl.wed")];
const plan = planAssemblyCompat({ projectDir: p51, sourceTag: "v5.0.7", components: wed });
assert(plan.active, "5.1.0 프로젝트 + utl.wed(v5.0.7): 규칙이 걸린다");
assert(plan.transform(WED, Buffer.from(RAW)).toString() === FIXED, "소스의 servlet6 import 를 servlet5 로 고쳐 쓴다");
const euc = Buffer.concat([Buffer.from("// "), Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]), Buffer.from("\nimport org.apache.commons.fileupload2.jakarta.servlet6.X;\n")]);
const eucOut = plan.transform(WED, euc);
assert(eucOut.subarray(3, 7).equals(Buffer.from([0xc7, 0xd1, 0xb1, 0xdb])) && eucOut.includes("jakarta.servlet5.X") && eucOut.length === euc.length, "UTF-8 이 아닌 소스(EUC-KR)의 바이트는 그대로 두고 규칙 문자열만 바꾼다");
const other = Buffer.from(RAW);
assert(plan.transform("src/main/java/egovframework/com/cop/bbs/X.java", other) === other, "규칙 경로 밖의 파일은 그대로(같은 버퍼)");
const untouched = Buffer.from("class Y {}\n");
assert(plan.transform("src/main/java/egovframework/com/utl/wed/Y.java", untouched) === untouched, "규칙 경로 안이라도 바꿀 것이 없으면 그대로");
const coords = plan.coordinates(byId.get("utl.wed").mavenDependencies);
assert(coords.includes("org.apache.commons:commons-fileupload2-jakarta-servlet5") && !coords.some((c) => c.endsWith("servlet6")), "Maven 좌표를 servlet5 로 바꿔 알린다");
const rep = plan.report();
assert(rep.projectRte === "5.1.0" && rep.sourceTag === "v5.0.7" && rep.applied.length === 1 && rep.applied[0].id === "fileupload2-servlet5" && JSON.stringify(rep.applied[0].files) === JSON.stringify([WED]), "결과: 적용한 규칙과 고쳐 쓴 파일");
assert(rep.applied[0].components.join() === "utl.wed" && rep.unmanaged.length === 0 && rep.notes.length === 1 && rep.notes[0].includes("servlet5"), "결과: 걸린 컴포넌트·안내 문구");
const boot = planAssemblyCompat({ projectDir: p51boot, sourceTag: "v5.0.7", components: wed });
const bootRep = boot.report();
assert(boot.active && bootRep.applied.length === 0 && boot.transform(WED, Buffer.from(RAW)).toString() === RAW, "Boot parent 5.1.0(Servlet 6.0): 소스는 그대로");
assert(bootRep.unmanaged.length === 1 && bootRep.unmanaged[0].coordinate.endsWith("servlet6") && bootRep.unmanaged[0].version === "2.0.0-M5" && bootRep.notes[0].includes("<version>2.0.0-M5</version>"), "Boot parent 5.1.0: 버전을 관리하지 않는 좌표로 알리고 쓸 버전을 적어 준다");
assert(!planAssemblyCompat({ projectDir: pProp, sourceTag: "v5.0.7", components: wed }).active, "공식 parent 가 없는 프로젝트(버전을 직접 관리)에는 걸리지 않는다");
assert(!planAssemblyCompat({ projectDir: p50, sourceTag: "v5.0.7", components: wed }).active, "5.0.2 프로젝트에는 걸리지 않는다");
assert(!planAssemblyCompat({ projectDir: pNone, sourceTag: "v5.0.7", components: wed }).active, "버전을 모르는 프로젝트에는 걸리지 않는다");
assert(!planAssemblyCompat({ projectDir: p51, sourceTag: "v5.0.7", components: [byId.get("cmm"), byId.get("bbs")] }).active, "5.1.0 프로젝트라도 규칙 밖의 컴포넌트(bbs)는 그대로");
assert(!planAssemblyCompat({ projectDir: p51, sourceTag: "v5.1.0", components: wed }).active, "조립 원본이 v5.1.0 이면 규칙이 풀린다");
const noop = planAssemblyCompat({ projectDir: p50, sourceTag: "v5.0.7", components: wed });
assert(noop.report() === undefined && noop.coordinates(["a:b"]).join() === "a:b", "걸리지 않으면 결과에 싣지 않고 좌표도 그대로");
// 5.1.0 프로젝트에서 카탈로그의 어느 컴포넌트도 규칙 없이 미관리 좌표를 남기지 않는다(새 미관리 좌표가 생기면 규칙을 추가해야 한다)
const all = planAssemblyCompat({ projectDir: p51, sourceTag: catalog.source.tag, components: catalog.components }).report();
assert(all.unmanaged.length === 0, `카탈로그 전체: 규칙 없는 미관리 좌표 0 (${all.unmanaged.map((u) => u.coordinate).join(", ") || "없음"})`);
// 규칙이 없을 때는 미관리 좌표로 알린다
const bare = planAssemblyCompat({ projectDir: p51, sourceTag: "v5.0.7", components: wed, data: { schemaVersion: 1, surveyedAt: "2026-12-21", rules: [] } });
const bareRep = bare.report();
assert(bare.active && bareRep.applied.length === 0 && bareRep.unmanaged.length === 1 && bareRep.unmanaged[0].coordinate.endsWith("servlet6") && bareRep.unmanaged[0].components.join() === "utl.wed", "규칙이 없는 미관리 좌표는 조립 전에 알린다");

// ── upgrade: 5.0.x 에서 5.1.0 으로 올린 프로젝트의 파일을 규칙대로 갱신 ──
const archive = (files) => { const zip = new AdmZip(); for (const [p, t] of Object.entries(files)) zip.addFile(`egovframe-common-components-x/${p}`, Buffer.from(t)); return zip.toBuffer(); };
const PLAIN = "src/main/java/egovframework/com/utl/wed/Plain.java";
function installed(pom) {
  const root = tmp("up");
  write(root, "pom.xml", pom);
  write(root, WED, RAW); write(root, PLAIN, "class Plain {}\n");
  const hashes = { [WED]: { hash: sha(RAW), srcHash: sha(RAW) }, [PLAIN]: { hash: sha("class Plain {}\n"), srcHash: sha("class Plain {}\n") } };
  write(root, ".egovframe-components.json", JSON.stringify({ schemaVersion: 3, source: { ...catalog.source }, components: { "utl.wed": { installedAt: "2026-12-01T00:00:00.000Z", files: [WED, PLAIN], hashes, sqlScripts: [] } } }, null, 2));
  return root;
}
const up = archive({ [WED]: RAW, [PLAIN]: "class Plain {}\n" });
{
  const root = installed(parentPom("web", "5.1.0"));
  const dry = await upgradeProject({ projectDir: root, archiveData: up });
  assert(dry.summary.update === 1 && dry.items.find((i) => i.relPath === WED).cls === "update" && dry.items.find((i) => i.relPath === PLAIN).cls === "unchanged", "upgrade(dryRun): 5.1.0 으로 올린 프로젝트는 규칙이 고치는 파일만 갱신 대상");
  assert(dry.compatibility?.applied[0].id === "fileupload2-servlet5" && dry.notes.some((x) => x.includes("fileupload2-servlet5")), "upgrade(dryRun): 결과에 compatibility");
  const r = await upgradeProject({ projectDir: root, archiveData: up, dryRun: false });
  assert(read(root, WED) === FIXED && r.applied.updated === 1, "upgrade: 파일을 규칙대로 고쳐 쓴다");
  const m = readManifest(root).components["utl.wed"].hashes[WED];
  assert(m.hash === sha(FIXED) && m.srcHash === sha(FIXED), "upgrade: 매니페스트 기준선은 고쳐 쓴 내용");
  const again = await upgradeProject({ projectDir: root, archiveData: up });
  assert(again.summary.update === 0 && again.summary.unchanged === 2, "upgrade: 다시 돌리면 바뀔 것이 없다");
  write(root, WED, FIXED + "// mine\n");
  const mod = await upgradeProject({ projectDir: root, archiveData: up });
  assert(mod.items.find((i) => i.relPath === WED).cls === "user-modified", "upgrade: 고쳐 쓴 뒤의 사용자 수정은 사용자 수정으로 본다");
}
{
  const root = installed(parentPom("web", "5.0.2"));
  const dry = await upgradeProject({ projectDir: root, archiveData: up });
  assert(dry.summary.update === 0 && dry.compatibility === undefined, "upgrade: 5.0.2 프로젝트는 그대로");
}

// ── reassemble: 목표와 같은 파일도 규칙이 고치면 고쳐 쓴다 · 원본 태그 식별 ──
const filter = byId.get("utl.wed.filter");
const assetsOf = (c) => Object.fromEntries(["messageBundles", "idgnContexts", "schedulingContexts", "webAssets", "webFragments"].flatMap((f) => c[f] ?? []).map((p) => [p, `asset ${p}\n`]));
const OTHER = "src/main/java/egovframework/com/utl/wed/filter/Other.java";
const target = { ...assetsOf(filter), [WED]: RAW, [OTHER]: "class Other { /* 5.0.7 */ }\n" };
const v506 = { [WED]: RAW, [OTHER]: "class Other { /* 5.0.6 */ }\n" };
const v432 = { [WED]: "class CkImageSaver { /* 4.3.2 */ }\n", [OTHER]: "class Other { /* 4.3.2 */ }\n" };
const origin = () => new MemoryOriginSource({ "v4.3.2": v432, "v5.0.6": v506, [catalog.source.tag]: target }, { [catalog.source.tag]: catalog.source.commit });
const readTarget = async (paths) => new Map(paths.map((p) => [p, Buffer.from(target[p] ?? "")]).filter(([p]) => p in target));
{
  const root = tmp("re"); write(root, "pom.xml", parentPom("web", "5.1.0")); write(root, WED, RAW); write(root, OTHER, v506[OTHER]);
  const dry = await reassembleComponents({ projectDir: root, components: ["utl.wed.filter"], origin: origin(), readTarget });
  const f = dry.files.find((x) => x.path === WED);
  assert(f.state === "identical" && f.action === "replace", "reassemble(dryRun): 목표와 같아도 규칙이 고치는 파일은 교체");
  assert(dry.origin.tag === "v5.0.6", `reassemble: 5.x 프로젝트의 원본 태그를 5.x 에서 찾는다 (${dry.origin.tag})`);
  assert(dry.compatibility?.applied[0].files.includes(WED), "reassemble(dryRun): 결과에 compatibility");
  assert(OUTPUT_SCHEMAS.reassemble_egovframe_components ? OUTPUT_SCHEMAS.reassemble_egovframe_components.safeParse(dry).success : true, "reassemble 결과는 출력 스키마를 통과");
  const r = await reassembleComponents({ projectDir: root, components: ["utl.wed.filter"], origin: origin(), readTarget, dryRun: false });
  assert(read(root, WED) === FIXED && read(root, OTHER) === target[OTHER], "reassemble: 규칙대로 고쳐 쓰고 나머지는 목표 그대로");
  const m = readManifest(root).components["utl.wed.filter"].hashes[WED];
  assert(m.hash === sha(FIXED) && r.manifestUpdated, "reassemble: 매니페스트 기준선은 고쳐 쓴 내용");
  const upAfter = await upgradeProject({ projectDir: root, archiveData: archive(target) });
  assert(upAfter.summary.update === 0 && upAfter.summary.conflict === 0, "reassemble 뒤 upgrade: 바뀔 것이 없다");
}
{
  // 좌표 세대가 4.x 로 잡혀도(옛 좌표가 남은 pom) 파일이 5.0.6 과 맞으면 5.0.6 을 원본으로 본다
  const root = tmp("era");
  write(root, "pom.xml", `<project><properties><org.egovframe.rte.version>4.3.0</org.egovframe.rte.version></properties><dependencies>
<dependency><groupId>org.egovframe.rte</groupId><artifactId>org.egovframe.rte.ptl.mvc</artifactId><version>\${org.egovframe.rte.version}</version></dependency>
</dependencies></project>\n`);
  write(root, WED, RAW); write(root, OTHER, v506[OTHER]);
  const dry = await reassembleComponents({ projectDir: root, components: ["utl.wed.filter"], origin: origin(), readTarget });
  assert(dry.origin.tag === "v5.0.6" && dry.origin.candidates[0].ratio === 1, `reassemble: 같은 major 후보가 절반도 못 맞추면 다른 major 태그까지 본다 (${dry.sourceEra} → ${dry.origin.tag})`);
  const root2 = tmp("era2");
  write(root2, "pom.xml", read(root, "pom.xml")); write(root2, WED, v432[WED]); write(root2, OTHER, v432[OTHER]);
  const dry2 = await reassembleComponents({ projectDir: root2, components: ["utl.wed.filter"], origin: origin(), readTarget });
  assert(dry2.origin.tag === "v4.3.2" && dry2.origin.candidates.length === 1, "reassemble: 같은 major 에서 맞으면 다른 major 는 조회하지 않는다");
}

// ── 점검 5종: 조치가 남긴 백업 폴더는 프로젝트 코드가 아니다 ──
{
  const root = tmp("bk");
  write(root, "pom.xml", parentPom("web", "5.0.2"));
  const bad = `package a;\nimport jakarta.servlet.http.HttpServletRequest;\nimport org.springframework.stereotype.Controller;\nimport org.springframework.web.bind.annotation.RequestMapping;\n@Controller\npublic class C {\n  @RequestMapping("/admin/run.do")\n  public String run(HttpServletRequest request) throws Exception {\n    Runtime.getRuntime().exec(request.getParameter("cmd"));\n    return "x";\n  }\n}\n`;
  write(root, "src/main/java/a/C.java", bad);
  for (const d of ["upgrade-backup/2026-12-01", "remove-backup/2026-12-01", "migration-backup/2026-12-01/originals"]) write(root, `${d}/src/main/java/a/C.java`, bad);
  const inBackup = (file) => /^(upgrade|remove|migration)-backup\//.test(file);
  const sec = await checkSecureCoding({ projectDir: root });
  assert(sec.findings.length > 0 && !sec.findings.some((f) => inBackup(f.file)), `secure: 백업 폴더의 사본은 보지 않는다 (${sec.findings.length}건)`);
  const acc = checkAccess({ projectDir: root });
  assert(JSON.stringify(acc).includes("src/main/java/a/C.java") && !/(upgrade|remove|migration)-backup\//.test(JSON.stringify(acc)), "access: 백업 폴더의 사본은 보지 않는다");
  assert(!/(upgrade|remove|migration)-backup\//.test(JSON.stringify(checkConsistency({ projectDir: root }))), "consistency: 백업 폴더의 사본은 보지 않는다");
  assert(!/(upgrade|remove|migration)-backup\//.test(JSON.stringify(await checkOperations({ projectDir: root }))), "operations: 백업 폴더의 사본은 보지 않는다");
}

// ── drift: 다음 공통컴포넌트 브랜치·태그 감시(알림) ──
{
  const rules = loadMigrationRules();
  const watch = data.watch;
  const refs = (lines) => async (url) => { if (url.includes(`${watch.repository}.git/info/refs`)) return lines.join("\n") + "\n"; throw new Error("offline"); };
  const fetchStatus = async () => 404;
  const same = await checkCatalogDrift({ fetchText: refs([`${watch.commit} refs/heads/${watch.branch}`, `${rules.source.components.toCommit} refs/tags/${rules.source.components.toTag}`]), fetchStatus, rules, compatWatch: watch, githubToken: null });
  assert(same.componentsNext.moved === false && same.componentsNext.tagged === false, "drift: 브랜치 그대로 · 태그 없음");
  const moved = await checkCatalogDrift({ fetchText: refs([`${"a".repeat(40)} refs/heads/${watch.branch}`, `${"b".repeat(40)} refs/tags/${watch.releaseTag}`, `${rules.source.components.toCommit} refs/tags/${rules.source.components.toTag}`]), fetchStatus, rules, compatWatch: watch, githubToken: null });
  assert(moved.componentsNext.moved === true && moved.componentsNext.commit === "a".repeat(40) && moved.componentsNext.tagged === true, "drift: 브랜치 움직임 · 태그 생김");
  assert(moved.procedure.some((p) => p.includes("assembly-compat.json")) && moved.migrationRules.components.newerTags.includes(watch.releaseTag), "drift: 태그가 생기면 카탈로그 재고정 절차를 붙인다");
  assert(renderCatalogDriftLines(moved).some((l) => l.includes("다음 공통컴포넌트") && l.includes("움직임") && l.includes("생김")), "drift: 요약 줄");
  const off = await checkCatalogDrift({ fetchText: async () => { throw new Error("offline"); }, fetchStatus, rules, compatWatch: watch, githubToken: null });
  assert(off.componentsNext.moved === null && off.componentsNext.tagged === null, "drift: 조회 실패는 '모름'");
  const none = await checkCatalogDrift({ fetchText: async () => { throw new Error("offline"); }, fetchStatus, rules, githubToken: null });
  assert(none.componentsNext === undefined, "drift: 규칙을 주입한 호출은 기본으로 보지 않는다");
}

console.log(process.exitCode ? `\nFAILED (${n} checks)` : `\nOK — assembly-compat ${n} checks`);
