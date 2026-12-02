import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  TEMPLATES,
  loadConfigCatalog,
  diffProjects,
  loadTemplateCatalog,
  normalizeInitializrProjects,
  syncTemplateCatalog,
  parseLfsPointer,
} from "../dist/index.js";

let checks = 0;
const check = (fn) => {
  fn();
  checks += 1;
};

/* ── 1. 고정 카탈로그 무결성 ─────────────────────────────── */
const catalog = loadTemplateCatalog();

check(() => assert.equal(catalog.schemaVersion, 1));
check(() => assert.equal(catalog.generatedBy, "scripts/generate-template-catalog.mjs"));
check(() => assert.equal(catalog.sources.initializr.repository, "eGovFramework/egovframe-vscode-initializr"));
check(() => assert.equal(catalog.sources.initializr.path, "templates/templates-projects.json"));
check(() => assert.match(catalog.sources.initializr.sha256, /^[0-9a-f]{64}$/));
check(() => assert.equal(catalog.sources.development.repository, "eGovFramework/egovframe-development"));
check(() => assert.match(catalog.sources.development.sha256, /^[0-9a-f]{64}$/));
check(() => assert.ok(catalog.projects.length > 0));

// id 중복 없음
check(() => assert.equal(new Set(catalog.projects.map((p) => p.id)).size, catalog.projects.length));
check(() => assert.equal(new Set(catalog.mcpOnly.map((m) => m.id)).size, catalog.mcpOnly.length));

// 모든 프로젝트가 필수 필드를 갖는다
for (const project of catalog.projects) {
  check(() => assert.ok(project.id && project.displayName && project.category, `필드 누락: ${project.id}`));
  check(() => assert.ok(project.initializr && typeof project.initializr.fileName === "string"));
  check(() => assert.ok(project.mcpTemplate === null || typeof project.mcpTemplate === "string"));
}

// 매핑 무결성: mcpTemplate 은 실제 TEMPLATES 키여야 하고, mcp 블록과 저장소가 일치해야 한다
for (const project of catalog.projects.filter((p) => p.mcpTemplate)) {
  check(() => assert.ok(TEMPLATES[project.mcpTemplate], `존재하지 않는 MCP 템플릿: ${project.mcpTemplate}`));
  check(() => assert.equal(project.mcp.repository, TEMPLATES[project.mcpTemplate].repo));
  check(() => assert.equal(project.mcp.branch, TEMPLATES[project.mcpTemplate].branch));
}
for (const only of catalog.mcpOnly) {
  check(() => assert.ok(TEMPLATES[only.id], `mcpOnly 가 존재하지 않는 템플릿을 가리킵니다: ${only.id}`));
}

// mcpOnly = TEMPLATES - (매핑에 쓰인 템플릿)
const mapped = new Set(catalog.projects.map((p) => p.mcpTemplate).filter(Boolean));
const expectedOnly = Object.keys(TEMPLATES).filter((id) => !mapped.has(id)).sort();
check(() => assert.deepEqual(catalog.mcpOnly.map((m) => m.id).sort(), expectedOnly));

// coverage 숫자는 projects 로부터 계산된 값과 같아야 한다
// v1.26.3: 2026-12-01 부터의 upstream 형식({ repository, templates: [{ versions }] }) — 최신 버전의 파일 이름을 쓴다. 예전 배열 형식도 읽는다
check(() => {
  const v2 = normalizeInitializrProjects({ description: "x", repository: { owner: "eGovFramework" }, templates: [
    { templateId: "web-project", displayName: "Web Project", category: "Web", description: "d", projectName: "egov-web", latestVersion: "5.1.0", versions: [{ version: "4.3.2", fileName: "old.zip", pomFile: "old-pom.xml", isLatest: false }, { version: "5.1.0", fileName: "egovframe-web.zip", pomFile: "egovframe-web-pom.xml", isLatest: true }] },
    { displayName: "No pom", category: "Boot", description: "", projectName: "egov-x", versions: [{ version: "5.1.0", fileName: "x.zip" }] },
  ] });
  assert.deepEqual(v2, [{ id: "egov-web", displayName: "Web Project", category: "Web", description: "d", fileName: "egovframe-web.zip", pomFile: "egovframe-web-pom.xml" }, { id: "egov-x", displayName: "No pom", category: "Boot", description: "", fileName: "x.zip", pomFile: null }]);
  assert.deepEqual(normalizeInitializrProjects([{ projectName: "egov-web", displayName: "W", category: "Web", description: "", fileName: "a.zip", pomFile: "" }]), [{ id: "egov-web", displayName: "W", category: "Web", description: "", fileName: "a.zip", pomFile: null }]);
});
check(() => assert.equal(catalog.coverage.initializrProjects, catalog.projects.length));
check(() => assert.equal(catalog.coverage.coveredByMcp, catalog.projects.filter((p) => p.mcpTemplate).length));
check(() => assert.equal(catalog.coverage.uncovered, catalog.projects.filter((p) => !p.mcpTemplate).length));
check(() => assert.equal(catalog.coverage.mcpTemplates, Object.keys(TEMPLATES).length));
check(() => assert.equal(catalog.coverage.mcpOnly, catalog.mcpOnly.length));
check(() => assert.equal(catalog.coverage.coveredByMcp + catalog.coverage.uncovered, catalog.coverage.initializrProjects));

// 설정 마법사(Development wizards.xml)도 함께 담겨 있다
check(() => assert.ok(catalog.configWizards.length >= 1));
check(() => assert.ok(catalog.configWizards.some((c) => c.name === "CRUD")));
check(() => assert.ok(catalog.configWizards.every((c) => Array.isArray(c.wizards))));

/* ── 2. 정규화 ───────────────────────────────────────────── */
const rawUpstream = catalog.projects.map((p) => ({
  projectName: p.id,
  displayName: p.displayName,
  category: p.category,
  description: p.description,
  fileName: p.initializr.fileName,
  pomFile: p.initializr.pomFile ?? undefined,
}));

const normalized = normalizeInitializrProjects(rawUpstream);
check(() => assert.equal(normalized.length, catalog.projects.length));
check(() => assert.equal(normalized[0].id, catalog.projects[0].id));
check(() => assert.equal(normalized[0].pomFile, catalog.projects[0].initializr.pomFile));
check(() => assert.throws(() => normalizeInitializrProjects({}), /배열도 \{ templates: \[\.\.\.\] \} 도 아닙니다/));
check(() => assert.throws(() => normalizeInitializrProjects([{ displayName: "x" }]), /projectName/));

/* ── 3. 차이 계산 ────────────────────────────────────────── */
check(() => assert.deepEqual(diffProjects(catalog.projects, normalized), []));

const added = [...normalized, { id: "egov-new", displayName: "New", category: "Web", description: "", fileName: "n.zip", pomFile: null }];
check(() => assert.deepEqual(diffProjects(catalog.projects, added), [{ id: "egov-new", kind: "added" }]));

const removed = normalized.filter((p) => p.id !== catalog.projects[0].id);
check(() => assert.deepEqual(diffProjects(catalog.projects, removed), [{ id: catalog.projects[0].id, kind: "removed" }]));

const changed = normalized.map((p, i) => (i === 0 ? { ...p, displayName: `${p.displayName} v2`, fileName: "other.zip" } : p));
const changedDrift = diffProjects(catalog.projects, changed);
check(() => assert.equal(changedDrift.length, 1));
check(() => assert.equal(changedDrift[0].kind, "changed"));
check(() => assert.deepEqual(changedDrift[0].fields, ["displayName", "fileName"]));

// pomFile 이 null ↔ 값 으로 바뀌는 것도 잡는다
const pomChanged = normalized.map((p, i) => (i === 0 ? { ...p, pomFile: `${p.pomFile ?? "x"}-changed` } : p));
check(() => assert.deepEqual(diffProjects(catalog.projects, pomChanged)[0].fields, ["pomFile"]));

// 정렬: 결과는 id 오름차순
const multi = [...added.filter((p) => p.id !== "egov-boot-web"), { id: "aaa-new", displayName: "", category: "", description: "", fileName: "", pomFile: null }];
const multiDrift = diffProjects(catalog.projects, multi);
check(() => assert.deepEqual([...multiDrift].map((d) => d.id).sort(), multiDrift.map((d) => d.id)));

/* ── 4. 동기화(네트워크 주입) ────────────────────────────── */
// zip 조달 템플릿의 LFS 포인터 요청(.zip)에는 고정 지문과 같은 포인터를, 그 밖에는 카탈로그 본문을 돌려주는 가짜 fetch
const pinByPath = new Map(
  catalog.projects.filter((p) => p.mcp?.archive).map((p) => [p.mcp.archive.path, p.mcp.archive]),
);
const pointerText = (pin) => `version https://git-lfs.github.com/spec/v1\noid sha256:${pin.sha256}\nsize ${pin.bytes}\n`;
const configFiles = new Map();
for (const e of loadConfigCatalog().entries) for (const spec of Object.values(e.formats)) configFiles.set(spec.file, spec.sha256);
const configText = new Map([...configFiles.keys()].map((f) => [f, readFileSync(new URL(`../catalog/config-templates/${f}`, import.meta.url), "utf8")]));
const fakeFetch = (body, overrides = {}) => async (url) => {
  if (url.endsWith(".hbs")) {
    const f = [...configFiles.keys()].find((k) => url.endsWith(`/templates/config/${k}`));
    if (f && f in overrides) { if (overrides[f] instanceof Error) throw overrides[f]; return overrides[f]; }
    return f ? configText.get(f) : "";
  }
  if (!url.endsWith(".zip")) return body;
  const pinPath = [...pinByPath.keys()].find((k) => url.endsWith(`/${k}`));
  if (pinPath && pinPath in overrides) {
    if (overrides[pinPath] instanceof Error) throw overrides[pinPath];
    return overrides[pinPath];
  }
  return pinPath ? pointerText(pinByPath.get(pinPath)) : "not a pointer";
};
const identicalText = JSON.stringify(rawUpstream);
const identicalSha = createHash("sha256").update(identicalText, "utf8").digest("hex");

// 고정 sha 가 같은 카탈로그를 만들어 upToDate 경로를 검증
const pinnedCatalog = { ...catalog, sources: { ...catalog.sources, initializr: { ...catalog.sources.initializr, sha256: identicalSha } } };
const clean = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText) });
check(() => assert.equal(clean.upToDate, true));
check(() => assert.equal(clean.drift.length, 0));
check(() => assert.equal(clean.warnings.length, 0));
check(() => assert.equal(clean.upstreamSha256, identicalSha));
check(() => assert.equal(clean.pinnedProjects, catalog.projects.length));
check(() => assert.equal(clean.upstreamProjects, catalog.projects.length));
check(() => assert.equal(clean.requestedRef, catalog.sources.initializr.branch));
check(() => assert.equal(clean.uncovered.length, catalog.coverage.uncovered));

// 내용이 같아도 고정 sha 가 다르면 upToDate 가 아니다(스냅샷 갱신 필요 신호)
const shaMismatch = await syncTemplateCatalog({}, { catalog, fetchText: fakeFetch(identicalText) });
check(() => assert.equal(shaMismatch.drift.length, 0));
check(() => assert.equal(shaMismatch.upToDate, catalog.sources.initializr.sha256 === identicalSha));

// upstream 에 새 항목이 생기면 경고와 함께 보고한다
const addedText = JSON.stringify([...rawUpstream, { projectName: "egov-new", displayName: "New", category: "Web", description: "", fileName: "n.zip" }]);
const withAdded = await syncTemplateCatalog({}, { catalog, fetchText: fakeFetch(addedText) });
check(() => assert.equal(withAdded.upToDate, false));
check(() => assert.deepEqual(withAdded.drift, [{ id: "egov-new", kind: "added" }]));
check(() => assert.ok(withAdded.warnings.some((w) => w.includes("template-mapping.json"))));

// upstream 에서 사라지면 removed 경고
const removedText = JSON.stringify(rawUpstream.slice(1));
const withRemoved = await syncTemplateCatalog({}, { catalog, fetchText: fakeFetch(removedText) });
check(() => assert.deepEqual(withRemoved.drift, [{ id: rawUpstream[0].projectName, kind: "removed" }]));
check(() => assert.ok(withRemoved.warnings.some((w) => w.includes("upstream"))));

// ref 를 주면 그 ref 로 조회한다
let requestedUrl = "";
await syncTemplateCatalog(
  { ref: "v1.2.3" },
  {
    catalog,
    fetchText: async (url) => {
      if (!requestedUrl) requestedUrl = url;
      return fakeFetch(identicalText)(url);
    },
  },
);
check(() => assert.ok(requestedUrl.includes("/v1.2.3/")));
check(() => assert.ok(requestedUrl.startsWith("https://raw.githubusercontent.com/eGovFramework/egovframe-vscode-initializr/")));

// zip 조달 템플릿 지문 대조 (v0.27)
check(() => assert.ok(pinByPath.size >= 12, `zip 조달 템플릿 고정 지문 ${pinByPath.size}종`));
check(() => assert.equal(clean.archivesChecked, new Set(catalog.projects.filter((p) => p.mcp?.archive).map((p) => p.mcpTemplate)).size));
check(() => assert.equal(clean.archiveDrift.length, 0));
for (const pin of pinByPath.values()) {
  check(() => assert.match(pin.sha256, /^[0-9a-f]{64}$/));
  check(() => assert.match(pin.commit, /^[0-9a-f]{40}$/));
  check(() => assert.ok(Number.isInteger(pin.bytes) && pin.bytes > 0));
  check(() => assert.match(pin.path, /^templates\/projects\/examples\/[a-z0-9-]+\.zip$/));
}
const [firstPinPath, firstPin] = [...pinByPath.entries()][0];
const changedPointer = pointerText({ sha256: "0".repeat(64), bytes: firstPin.bytes + 1 });
const pinDrift = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText, { [firstPinPath]: changedPointer }) });
check(() => assert.equal(pinDrift.upToDate, false));
check(() => assert.equal(pinDrift.drift.length, 0));
check(() => assert.equal(pinDrift.archiveDrift.length, 1));
check(() => assert.equal(pinDrift.archiveDrift[0].upstreamSha256, "0".repeat(64)));
check(() => assert.equal(pinDrift.archiveDrift[0].upstreamBytes, firstPin.bytes + 1));
check(() => assert.ok(pinDrift.warnings.some((w) => w.includes("INITIALIZR_COMMIT"))));
// 포인터를 못 읽어도 동기화 전체가 실패하지 않고 항목별 오류로 보고한다
const pinError = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText, { [firstPinPath]: new Error("boom") }) });
check(() => assert.equal(pinError.archiveDrift.length, 1));
check(() => assert.equal(pinError.archiveDrift[0].error, "boom"));
const notPointer = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText, { [firstPinPath]: "PK\u0003\u0004 binary" }) });
check(() => assert.ok(notPointer.archiveDrift[0].error?.includes("LFS")));
check(() => assert.deepEqual(parseLfsPointer(pointerText(firstPin)), { sha256: firstPin.sha256, bytes: firstPin.bytes }));
check(() => assert.equal(parseLfsPointer("oid sha256:abc"), null));
check(() => assert.equal(parseLfsPointer(""), null));

// 동봉 설정 템플릿 대조 (v0.28)
check(() => assert.equal(clean.configTemplates.checked, configFiles.size));
check(() => assert.ok(clean.configTemplates.checked >= 49));
check(() => assert.equal(clean.configTemplates.drift.length, 0));
check(() => assert.match(clean.configTemplates.commit, /^[0-9a-f]{40}$/));
const [firstCfg] = [...configFiles.keys()];
const cfgDrift = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText, { [firstCfg]: "changed upstream" }) });
check(() => assert.equal(cfgDrift.upToDate, false));
check(() => assert.equal(cfgDrift.configTemplates.drift.length, 1));
check(() => assert.equal(cfgDrift.configTemplates.drift[0].file, firstCfg));
check(() => assert.ok(cfgDrift.warnings.some((w) => w.includes("generate:config-catalog"))));
const cfgErr = await syncTemplateCatalog({}, { catalog: pinnedCatalog, fetchText: fakeFetch(identicalText, { [firstCfg]: new Error("nope") }) });
check(() => assert.equal(cfgErr.configTemplates.drift[0].error, "nope"));

// 잘못된 ref 는 네트워크 접근 전에 거부한다
let touched = false;
await assert.rejects(
  syncTemplateCatalog({ ref: "../../etc/passwd\n" }, { catalog, fetchText: async () => { touched = true; return ""; } }),
  /ref 형식/,
);
check(() => assert.equal(touched, false));

// 깨진 JSON 은 해석 오류로 보고한다
await assert.rejects(syncTemplateCatalog({}, { catalog, fetchText: async () => "{not json" }), /해석하지 못했습니다/);
checks += 1;

// 배열이 아닌 JSON 도 같은 경로로 잡힌다
await assert.rejects(syncTemplateCatalog({}, { catalog, fetchText: async () => '{"a":1}' }), /해석하지 못했습니다/);
checks += 1;

console.log(`template-catalog OK (${checks} assertions)`);
