import { createHash } from "node:crypto";
import { checkCatalogDrift, fetchGitRefs, githubApiText, type CatalogDriftResult, type FetchStatusFn } from "./catalog-drift.js";
import * as fs from "node:fs";
import { loadConfigCatalog, templateSha256 } from "./config-generator.js";

/** 통합 템플릿 카탈로그 동기화 제한 시간(ms) */
export const TEMPLATE_CATALOG_TIMEOUT_MS = 30_000;
/** upstream 카탈로그 응답 상한 — 작은 JSON/XML 만 기대한다 */
export const TEMPLATE_CATALOG_MAX_BYTES = 2 * 1024 * 1024;

export interface TemplateSourceRef {
  repository: string;
  branch: string;
  path: string;
  surveyedAt?: string;
  sha256?: string;
  entries?: number;
  categories?: number;
  wizards?: number;
}

export interface UnifiedProject {
  /** Initializr projectName — 통합 카탈로그의 프로젝트 식별자 */
  id: string;
  displayName: string;
  category: string;
  description: string;
  initializr: { fileName: string; pomFile: string | null };
  /** 대응하는 MCP TEMPLATES 키. 같은 공식 산출물일 때만 채운다 */
  mcpTemplate: string | null;
  mcp: ({ repository: string; branch: string; multiProject: boolean; archive?: TemplateArchivePin } & TemplatePinFields) | null;
  note?: string;
}

/** zip 조달 템플릿의 고정 지문 (src/project.ts TemplateArchive 와 같은 값) */
export interface TemplateArchivePin {
  kind: string;
  commit: string;
  path: string;
  sha256: string;
  bytes: number;
}

/** 고정한 zip 지문이 upstream LFS 포인터와 달라진 항목 */
export interface TemplateArchiveDrift {
  template: string;
  path: string;
  pinnedSha256: string;
  upstreamSha256: string | null;
  pinnedBytes: number;
  upstreamBytes: number | null;
  /** 포인터를 읽지 못했을 때의 사유 */
  error?: string;
}

export interface McpOnlyTemplate extends TemplatePinFields {
  id: string;
  repository: string;
  branch: string;
  multiProject: boolean;
  note?: string;
}

/** v1.27: 템플릿 고정 지점(src/project.ts TEMPLATES 와 같은 값) — 저장소 템플릿은 commit, 표준프레임워크 버전, 조사일, 이전 버전의 고정 커밋 */
export interface TemplatePinFields {
  commit?: string;
  rteVersion?: string;
  surveyedAt?: string;
  previous?: Array<{ commit: string; rteVersion: string; surveyedAt: string }>;
}

/** v1.27: 저장소 템플릿의 고정 커밋 뒤 upstream 변화 */
export interface TemplateRepoDrift {
  template: string;
  repository: string;
  branch: string;
  pinnedCommit: string;
  pinnedRteVersion: string | null;
  /** 기본 브랜치가 지금 가리키는 커밋(못 읽었으면 null) */
  headCommit: string | null;
  /** 기본 브랜치가 고정 커밋에서 움직였는지(못 읽었으면 null) */
  moved: boolean | null;
  /** 고정 커밋 뒤 새 커밋 수 — GitHub 비교 API 를 읽었을 때만(아니면 null) */
  newCommits: number | null;
  /** 고정 커밋이 기본 브랜치 이력에 있는지 — false 면 upstream 이 이력을 다시 썼다(비교 API 를 못 읽었으면 null) */
  pinReachable: boolean | null;
  /** 기본 브랜치의 루트 pom 이 쓰는 표준프레임워크 parent 버전(루트 pom 이 없거나 못 읽었으면 null) */
  headRteVersion: string | null;
  error?: string;
}

export interface ConfigWizardCategory {
  name: string;
  wizards: Array<{ description: string; template: string }>;
}

export interface TemplateCatalogCoverage {
  initializrProjects: number;
  coveredByMcp: number;
  uncovered: number;
  mcpTemplates: number;
  mcpOnly: number;
}

export interface TemplateCatalog {
  schemaVersion: number;
  generatedBy: string;
  sources: { initializr: TemplateSourceRef; development: TemplateSourceRef; mcp: { source: string; templates: number } };
  coverage: TemplateCatalogCoverage;
  projects: UnifiedProject[];
  mcpOnly: McpOnlyTemplate[];
  configWizards: ConfigWizardCategory[];
}

/** upstream 대비 달라진 항목 한 건 */
export interface TemplateDriftEntry {
  id: string;
  kind: "added" | "removed" | "changed";
  /** changed 일 때 어떤 필드가 달라졌는지 */
  fields?: string[];
}

export interface TemplateSyncResult {
  repository: string;
  path: string;
  requestedRef: string;
  pinnedSha256?: string;
  upstreamSha256: string;
  upToDate: boolean;
  pinnedProjects: number;
  upstreamProjects: number;
  drift: TemplateDriftEntry[];
  coverage: TemplateCatalogCoverage;
  /** MCP 가 아직 담지 않은 Initializr 프로젝트 */
  uncovered: Array<{ id: string; category: string; displayName: string }>;
  /** 대조한 zip 조달 템플릿 수 */
  archivesChecked: number;
  /** 고정 지문과 upstream LFS 포인터가 다른 zip */
  archiveDrift: TemplateArchiveDrift[];
  /** 동봉 설정 템플릿(Initializr templates/config) 대조 결과 */
  configTemplates: { checked: number; commit: string; drift: ConfigTemplateDrift[] };
  /** v1.27: 저장소 템플릿(고정 커밋)의 upstream 변화 — 알림일 뿐 upToDate 판정에는 넣지 않는다(갱신은 릴리스로) */
  repositories: TemplateRepoDrift[];
  /** v1.27: zip 템플릿을 받는 Initializr 저장소의 고정 커밋 상태 */
  initializr: { pinnedCommit: string | null; headCommit: string | null; moved: boolean | null; pinReachable: boolean | null };
  /** 규칙·의존성 기준 카탈로그의 upstream drift (v0.34) — 템플릿 upToDate 와는 별도 판정 */
  catalogs: CatalogDriftResult | null;
  warnings: string[];
}

/** 동봉한 설정 템플릿 파일이 upstream 과 달라진 항목 */
export interface ConfigTemplateDrift {
  file: string;
  pinnedSha256: string;
  upstreamSha256: string | null;
  error?: string;
}

export interface TemplateSyncOptions {
  ref?: string;
}

const CATALOG_URL = new URL("../catalog/templates.json", import.meta.url);
const REF_RE = /^[A-Za-z0-9._\/-]{1,128}$/;

export function loadTemplateCatalog(): TemplateCatalog {
  return JSON.parse(fs.readFileSync(CATALOG_URL, "utf8")) as TemplateCatalog;
}

/** Initializr 원본 배열을 통합 카탈로그의 비교 가능한 형태로 정규화한다. */
export function normalizeInitializrProjects(
  raw: unknown,
): Array<{ id: string; displayName: string; category: string; description: string; fileName: string; pomFile: string | null }> {
  // v1.26.3: 2026-12-01 부터 upstream 형식이 바뀌었다 — 배열이 아니라 { repository, templates: [{ projectName, versions: [{ version, fileName, pomFile, isLatest }] }] }.
  //   파일 이름은 최신 버전(isLatest, 없으면 첫 항목)의 것을 쓴다. 예전 배열 형식도 그대로 읽는다.
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { templates?: unknown }).templates) ? (raw as { templates: unknown[] }).templates : null;
  if (!list) throw new Error("Initializr 프로젝트 카탈로그가 배열도 { templates: [...] } 도 아닙니다");
  return list.map((entry, index) => {
    const e = entry as Record<string, unknown>;
    const id = typeof e.projectName === "string" ? e.projectName : "";
    if (!id) throw new Error(`Initializr 카탈로그 ${index}번 항목에 projectName 이 없습니다`);
    const versions = Array.isArray(e.versions) ? (e.versions as Record<string, unknown>[]) : [];
    const v = versions.find((x) => x && x.isLatest === true) ?? versions[0] ?? e;
    return {
      id,
      displayName: String(e.displayName ?? ""),
      category: String(e.category ?? ""),
      description: String(e.description ?? ""),
      fileName: String(v.fileName ?? ""),
      pomFile: v.pomFile ? String(v.pomFile) : null,
    };
  });
}

/** 고정 카탈로그와 upstream 목록의 차이를 낸다. */
export function diffProjects(
  pinned: UnifiedProject[],
  upstream: ReturnType<typeof normalizeInitializrProjects>,
): TemplateDriftEntry[] {
  const pinnedById = new Map(pinned.map((p) => [p.id, p]));
  const upstreamById = new Map(upstream.map((p) => [p.id, p]));
  const drift: TemplateDriftEntry[] = [];

  for (const [id, up] of upstreamById) {
    const pin = pinnedById.get(id);
    if (!pin) {
      drift.push({ id, kind: "added" });
      continue;
    }
    const fields: string[] = [];
    if (pin.displayName !== up.displayName) fields.push("displayName");
    if (pin.category !== up.category) fields.push("category");
    if (pin.description !== up.description) fields.push("description");
    if (pin.initializr.fileName !== up.fileName) fields.push("fileName");
    if ((pin.initializr.pomFile ?? null) !== up.pomFile) fields.push("pomFile");
    if (fields.length > 0) drift.push({ id, kind: "changed", fields });
  }
  for (const id of pinnedById.keys()) {
    if (!upstreamById.has(id)) drift.push({ id, kind: "removed" });
  }
  return drift.sort((a, b) => a.id.localeCompare(b.id));
}

/** Git LFS 포인터 본문에서 oid·size 를 읽는다. 포인터가 아니면 null. */
export function parseLfsPointer(text: string): { sha256: string; bytes: number } | null {
  if (!/^version https:\/\/git-lfs\.github\.com\/spec\/v1\s*$/m.test(text)) return null;
  const oid = /^oid sha256:([0-9a-f]{64})\s*$/m.exec(text);
  const size = /^size (\d+)\s*$/m.exec(text);
  if (!oid || !size) return null;
  return { sha256: oid[1], bytes: Number(size[1]) };
}

async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "egovframe-scaffold-mcp" },
    });
    if (!response.ok) throw new Error(`템플릿 카탈로그 조회 실패(${response.status} ${response.statusText}): ${url}`);
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > TEMPLATE_CATALOG_MAX_BYTES)
      throw new Error(`템플릿 카탈로그 응답이 상한(${TEMPLATE_CATALOG_MAX_BYTES} bytes)을 넘었습니다: ${url}`);
    return text;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error(`템플릿 카탈로그 조회 시간 초과(${timeoutMs}ms): ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const EGOV_PARENT_RE = /<parent>[\s\S]*?<artifactId>\s*(?:org\.egovframe\.boot\.starter\.parent|egovframe-boot-starter-parent|egovframe-web-config-parent)\s*<\/artifactId>[\s\S]*?<\/parent>/;

/** 저장소 템플릿 하나의 고정 커밋 뒤 변화. 조회 실패는 null·error 로 남기고 던지지 않는다. */
async function checkRepoPin(
  p: { template: string; repository: string; branch: string; commit: string; rteVersion: string | null },
  fetchText: (url: string, timeoutMs: number) => Promise<string>,
  apiText: (url: string) => Promise<string>,
): Promise<TemplateRepoDrift> {
  const out: TemplateRepoDrift = { template: p.template, repository: p.repository, branch: p.branch, pinnedCommit: p.commit, pinnedRteVersion: p.rteVersion, headCommit: null, moved: null, newCommits: null, pinReachable: null, headRteVersion: null };
  const refs = await fetchGitRefs(p.repository, fetchText);
  out.headCommit = refs?.get(`refs/heads/${p.branch}`) ?? null;
  if (!out.headCommit) { out.error = "git 참조 목록을 읽지 못했습니다"; return out; }
  out.moved = out.headCommit !== p.commit;
  if (!out.moved) { out.newCommits = 0; out.pinReachable = true; out.headRteVersion = p.rteVersion; return out; }
  // 새 커밋 수·이력 유지 여부: 비교 API(익명 한도에 걸릴 수 있어 실패해도 무시)
  try {
    const cmp = JSON.parse(await apiText(`https://api.github.com/repos/${p.repository}/compare/${p.commit}...${out.headCommit}`)) as { status?: string; ahead_by?: number; behind_by?: number };
    if (typeof cmp.ahead_by === "number") { out.newCommits = cmp.ahead_by; out.pinReachable = cmp.status !== "diverged" && (cmp.behind_by ?? 0) === 0; }
  } catch (error) { if (/\b404\b/.test((error as Error).message)) out.pinReachable = false; }
  // 루트 pom 의 표준프레임워크 parent 버전(멀티 프로젝트는 루트 pom 이 없을 수 있다)
  try {
    const pom = await fetchText(`https://raw.githubusercontent.com/${p.repository}/${out.headCommit}/pom.xml`, TEMPLATE_CATALOG_TIMEOUT_MS);
    out.headRteVersion = pom.match(EGOV_PARENT_RE)?.[0].match(/<version>\s*([^<\s]+)/)?.[1] ?? null;
  } catch { /* 루트 pom 없음 */ }
  return out;
}

/**
 * Initializr 프로젝트 카탈로그를 내려받아 고정 카탈로그와 대조한다.
 * 네트워크 접근이 필요하며, 파일을 고쳐 쓰지 않고 차이만 보고한다.
 */
export async function syncTemplateCatalog(
  options: TemplateSyncOptions = {},
  deps: { fetchText?: (url: string, timeoutMs: number) => Promise<string>; fetchStatus?: FetchStatusFn; catalog?: TemplateCatalog; catalogDrift?: boolean } = {},
): Promise<TemplateSyncResult> {
  const catalog = deps.catalog ?? loadTemplateCatalog();
  const source = catalog.sources.initializr;
  const ref = options.ref ?? source.branch;
  if (!REF_RE.test(ref)) throw new Error(`ref 형식이 올바르지 않습니다: ${ref}`);

  const url = `https://raw.githubusercontent.com/${source.repository}/${ref}/${source.path}`;
  const fetchText = deps.fetchText ?? fetchTextWithTimeout;
  const text = await fetchText(url, TEMPLATE_CATALOG_TIMEOUT_MS);
  const upstreamSha256 = createHash("sha256").update(text, "utf8").digest("hex");

  let upstream: ReturnType<typeof normalizeInitializrProjects>;
  try {
    upstream = normalizeInitializrProjects(JSON.parse(text));
  } catch (error) {
    throw new Error(`Initializr 프로젝트 카탈로그를 해석하지 못했습니다: ${(error as Error).message}`);
  }

  const drift = diffProjects(catalog.projects, upstream);
  const warnings: string[] = [];
  if (drift.some((d) => d.kind === "added"))
    warnings.push("upstream 에 새 프로젝트가 있습니다 — catalog/template-mapping.json 에 매핑을 추가한 뒤 generate:template-catalog 로 승격하세요");
  if (drift.some((d) => d.kind === "removed"))
    warnings.push("고정 카탈로그에만 있는 프로젝트가 있습니다 — upstream 에서 제거됐는지 확인하세요");

  const uncovered = catalog.projects
    .filter((p) => !p.mcpTemplate)
    .map((p) => ({ id: p.id, category: p.category, displayName: p.displayName }));

  // zip 조달 템플릿: raw 호스트가 돌려주는 LFS 포인터(작은 텍스트)만 읽어 고정 지문과 대조한다(zip 본문은 받지 않는다).
  const pins = new Map<string, { template: string; repository: string; pin: TemplateArchivePin }>();
  for (const p of catalog.projects) {
    if (p.mcpTemplate && p.mcp?.archive) pins.set(p.mcpTemplate, { template: p.mcpTemplate, repository: p.mcp.repository, pin: p.mcp.archive });
  }
  const archiveDrift: TemplateArchiveDrift[] = [];
  await Promise.all(
    [...pins.values()].map(async ({ template, repository, pin }) => {
      const pointerUrl = `https://raw.githubusercontent.com/${repository}/${ref}/${pin.path}`;
      const base = { template, path: pin.path, pinnedSha256: pin.sha256, pinnedBytes: pin.bytes };
      try {
        const pointer = parseLfsPointer(await fetchText(pointerUrl, TEMPLATE_CATALOG_TIMEOUT_MS));
        if (!pointer) archiveDrift.push({ ...base, upstreamSha256: null, upstreamBytes: null, error: "LFS 포인터 형식이 아닙니다" });
        else if (pointer.sha256 !== pin.sha256 || pointer.bytes !== pin.bytes)
          archiveDrift.push({ ...base, upstreamSha256: pointer.sha256, upstreamBytes: pointer.bytes });
      } catch (error) {
        archiveDrift.push({ ...base, upstreamSha256: null, upstreamBytes: null, error: (error as Error).message });
      }
    }),
  );
  archiveDrift.sort((a, b) => a.template.localeCompare(b.template));

  // 동봉 설정 템플릿: upstream 의 같은 경로 파일 sha256 과 대조한다(파일당 수 KB).
  const configCatalog = loadConfigCatalog();
  const configFiles = new Map<string, string>();
  for (const e of configCatalog.entries) for (const spec of Object.values(e.formats)) configFiles.set(spec.file, spec.sha256);
  const configDrift: ConfigTemplateDrift[] = [];
  await Promise.all(
    [...configFiles.entries()].map(async ([file, pinned]) => {
      const url = `https://raw.githubusercontent.com/${configCatalog.source.repository}/${ref}/${configCatalog.source.templateDir}/${file}`;
      try {
        const upstreamSha = templateSha256(await fetchText(url, TEMPLATE_CATALOG_TIMEOUT_MS));
        if (upstreamSha !== pinned) configDrift.push({ file, pinnedSha256: pinned, upstreamSha256: upstreamSha });
      } catch (error) {
        configDrift.push({ file, pinnedSha256: pinned, upstreamSha256: null, error: (error as Error).message });
      }
    }),
  );
  configDrift.sort((a, b) => a.file.localeCompare(b.file));
  if (configDrift.length > 0)
    warnings.push("동봉 설정 템플릿이 upstream 과 다릅니다 — 생성은 동봉본으로 계속 동작합니다. 변경 내용을 검토한 뒤 generate:config-catalog --commit <sha> 로 갱신하세요");
  if (archiveDrift.length > 0)
    warnings.push(
      "zip 조달 템플릿의 upstream 지문이 고정값과 다릅니다 — 고정 commit 의 zip 은 계속 받을 수 있으므로 생성은 동작합니다. 새 zip 을 검토한 뒤 src/project.ts 의 INITIALIZR_COMMIT·sha256·bytes 를 갱신하세요",
    );

  // v1.27: 저장소 템플릿 — 기본 브랜치가 고정 커밋에서 얼마나 움직였나(git 참조 목록 + 가능하면 비교 API·루트 pom)
  const repoPins: Array<{ template: string; repository: string; branch: string; commit: string; rteVersion: string | null }> = [];
  for (const p of catalog.projects) if (p.mcpTemplate && p.mcp && !p.mcp.archive && p.mcp.commit && !repoPins.some((x) => x.template === p.mcpTemplate)) repoPins.push({ template: p.mcpTemplate, repository: p.mcp.repository, branch: p.mcp.branch, commit: p.mcp.commit, rteVersion: p.mcp.rteVersion ?? null });
  for (const m of catalog.mcpOnly) if (m.commit) repoPins.push({ template: m.id, repository: m.repository, branch: m.branch, commit: m.commit, rteVersion: m.rteVersion ?? null });
  const repositories = await Promise.all(repoPins.map((p) => checkRepoPin(p, fetchText, deps.fetchText ? (u) => fetchText(u, TEMPLATE_CATALOG_TIMEOUT_MS) : githubApiText)));
  repositories.sort((a, b) => a.template.localeCompare(b.template));
  const movedRepos = repositories.filter((r) => r.moved);
  if (movedRepos.length)
    warnings.push(`저장소 템플릿 ${movedRepos.length}종의 upstream 이 고정 커밋 뒤로 움직였습니다(${movedRepos.map((r) => `${r.template}${r.newCommits !== null ? ` +${r.newCommits}` : ""}`).join(", ")}) — 생성은 고정 커밋으로 계속 같은 결과를 냅니다. 변경을 검토한 뒤 src/project.ts 의 commit 을 올려 릴리스하세요`);
  for (const r of repositories) {
    if (r.pinReachable === false) warnings.push(`${r.template}: 고정 커밋 ${r.pinnedCommit.slice(0, 7)} 이 ${r.repository} 의 ${r.branch} 이력에 없습니다 — upstream 이 이력을 다시 썼습니다. 고정 커밋을 다시 잡아야 합니다`);
    if (r.headRteVersion && r.pinnedRteVersion && r.headRteVersion !== r.pinnedRteVersion) warnings.push(`${r.template}: upstream 의 표준프레임워크 버전이 ${r.pinnedRteVersion} → ${r.headRteVersion} 로 바뀌었습니다`);
  }
  // zip 템플릿의 고정 커밋(Initializr): 이력 재작성으로 사라지면 고정 주소가 404 가 된다(v1.26.3)
  const initPin = [...pins.values()][0]?.pin.commit ?? null;
  const initializr: TemplateSyncResult["initializr"] = { pinnedCommit: initPin, headCommit: null, moved: null, pinReachable: null };
  if (initPin) {
    const refs = await fetchGitRefs(source.repository, fetchText);
    initializr.headCommit = refs?.get(`refs/heads/${source.branch}`) ?? null;
    if (initializr.headCommit) initializr.moved = initializr.headCommit !== initPin;
    if (initializr.moved === false) initializr.pinReachable = true;
    else {
      try { await fetchText(`https://raw.githubusercontent.com/${source.repository}/${initPin}/${source.path}`, TEMPLATE_CATALOG_TIMEOUT_MS); initializr.pinReachable = true; }
      catch (error) { if (/\(404 /.test((error as Error).message)) initializr.pinReachable = false; }
    }
    if (initializr.pinReachable === false) warnings.push(`Initializr 고정 커밋 ${initPin.slice(0, 7)} 을 더 이상 받을 수 없습니다(upstream 이력 재작성) — 생성은 기본 브랜치에서 받아 고정 지문으로 검증하며 동작하지만, src/project.ts 의 INITIALIZR_COMMIT 을 다시 고정하세요`);
  }

  // 규칙·의존성 기준 카탈로그 drift(v0.34): 조회 실패는 항목별 error 로 남고 예외를 던지지 않는다
  const catalogs = deps.catalogDrift === false ? null : await checkCatalogDrift({ fetchText: deps.fetchText, fetchStatus: deps.fetchStatus });

  return {
    repository: source.repository,
    path: source.path,
    requestedRef: ref,
    pinnedSha256: source.sha256,
    upstreamSha256,
    upToDate: drift.length === 0 && source.sha256 === upstreamSha256 && archiveDrift.length === 0 && configDrift.length === 0,
    pinnedProjects: catalog.projects.length,
    upstreamProjects: upstream.length,
    drift,
    coverage: catalog.coverage,
    uncovered,
    archivesChecked: pins.size,
    archiveDrift,
    configTemplates: { checked: configFiles.size, commit: configCatalog.source.commit, drift: configDrift },
    repositories,
    initializr,
    catalogs,
    warnings,
  };
}
