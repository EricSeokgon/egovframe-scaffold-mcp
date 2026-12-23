// 동봉 규칙·기준 카탈로그의 upstream drift 감시 (v0.34, sync_egovframe_templates 의 한 절 — 읽기 전용).
// (1) migration-rules.json 의 근거 태그(egovframe-runtime toTag, egovframe-common-components toTag)보다 새 태그가 있는지,
// (2) dependency-baseline.json 의 parent 2종보다 새 버전이 저장소에 있는지(표준프레임워크 저장소는 maven-metadata.xml 과 디렉터리 목록을
//     막아 두어 다음 patch·minor·major 후보를 HEAD 로 탐침한다), (3) 고정한 parent pom·Spring Boot BOM pom 의 sha256 이 바뀌었는지를 보고한다.
// 파일은 고치지 않는다. 변화가 있으면 README 의 갱신 절차를 결과에 붙인다.
import { createHash } from "node:crypto";
import { loadAssemblyCompat, type AssemblyCompatWatch } from "./assembly-compat.js";
import { loadDependencyBaseline, newerBaselines, type DependencyBaseline } from "./dependencies.js";
import { loadUpdateRules, type UpdateRules } from "./update.js";
import { loadMigrationRules, versionBelow, type MigrationRules } from "./migrate.js";

export const DRIFT_TIMEOUT_MS = 20_000;
const UA = { "User-Agent": "egovframe-scaffold-mcp" };

export type FetchTextFn = (url: string, timeoutMs: number) => Promise<string>;
export type FetchStatusFn = (url: string, timeoutMs: number) => Promise<number>;

export interface TagDrift {
  repository: string;
  pinnedTag: string;
  pinnedCommit: string;
  /** 고정 태그보다 새 태그(버전 내림차순) */
  newerTags: string[];
  /** 조회한 태그 수 */
  seen: number;
  /** 태그 목록 출처: GitHub API, 태그 페이지(HTML), git 참조 목록(info/refs) */
  source: "api" | "html" | "git" | null;
  /** v1.27: 고정 태그가 지금 가리키는 커밋(git 참조 목록에서 — 못 읽었으면 null) */
  tagCommit?: string | null;
  /** v1.27: 고정 태그가 고정 커밋이 아닌 다른 커밋을 가리킨다(upstream 이 태그를 옮김). 못 읽었으면 null, 태그가 없어졌으면 true */
  moved?: boolean | null;
  error?: string;
}
export interface ParentDrift {
  kind: string;
  groupId: string;
  artifactId: string;
  pinnedVersion: string;
  /** 탐침한 후보 버전 */
  probed: string[];
  /** 저장소에 존재하는 더 새로운 버전 */
  newerVersions: string[];
  /** 고정 pom 의 sha256 이 바뀌었는지(조회 실패면 null) */
  sha256Changed: boolean | null;
  error?: string;
}
export interface BomDrift { groupId: string; artifactId: string; version: string; sha256Changed: boolean | null; error?: string }
/** v1.3: GitHub 태그 없이 저장소 배포 기준으로 넣은 버전의 상태 */
export interface ProvisionalDrift { version: string; tag: string; tagged: boolean; rteBom: { version: string; sha256Changed: boolean | null; error?: string } | null; /** v1.28: 규칙 근거로 삼은 프리릴리스 태그와, 그보다 새 같은 버전의 프리릴리스 태그(RC 등) */ evidenceTag?: string; newerPrerelease?: string[] }
/** v1.30: 아직 태그가 없는 다음 공통컴포넌트(브랜치) — 알림일 뿐 drift 판정에는 넣지 않는다 */
export interface BranchWatchDrift { repository: string; branch: string; surveyedCommit: string; commit: string | null; moved: boolean | null; releaseTag: string; tagged: boolean | null }
export interface CatalogDriftResult {
  migrationRules: { surveyedAt: string; runtime: TagDrift; components: TagDrift | null };
  dependencyBaseline: { surveyedAt: string; rte?: string; parents: ParentDrift[]; bootBom: BomDrift | null };
  /** v1.3: 태그 없는 버전(update-rules provisional) — 태그가 생겼으면 규칙을 git 태그 근거로 다시 만들어야 한다 */
  provisional?: ProvisionalDrift[];
  /** v1.30: 조립 호환 규칙이 지켜보는 다음 공통컴포넌트 브랜치·태그 */
  componentsNext?: BranchWatchDrift;
  /** 새 태그·새 parent 버전·sha256 변화가 하나도 없음(조회 실패는 drift 로 치지 않는다) */
  upToDate: boolean;
  /** 조회 실패 항목 수 */
  errors: number;
  warnings: string[];
  /** 변화가 있을 때 사람이 따라갈 갱신 절차(README 와 같은 내용) */
  procedure: string[];
}

export interface CatalogDriftDeps {
  fetchText?: FetchTextFn;
  fetchStatus?: FetchStatusFn;
  rules?: MigrationRules;
  baseline?: DependencyBaseline;
  updateRules?: UpdateRules;
  /** GitHub API 토큰(선택, 비인증 한도 60회/시간 회피) — 기본은 process.env.GITHUB_TOKEN */
  githubToken?: string | null;
  /** v1.30: 지켜볼 다음 공통컴포넌트 브랜치(null 이면 보지 않음) — 기본은 catalog/assembly-compat.json 의 watch(rules 를 주입한 테스트에서는 보지 않음) */
  compatWatch?: AssemblyCompatWatch | null;
}

/** 일시적 네트워크 오류("fetch failed"·연결 재설정)와 시간 초과(v1.6 — 표준프레임워크 저장소의 응답 지연)는 1초·2초 뒤 두 번 더 시도한다. HTTP 상태 오류는 그대로 던진다. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (error) {
      const transient = error instanceof TypeError || /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|시간 초과\(/i.test(String((error as Error)?.message) + String((error as { cause?: unknown })?.cause ?? ""));
      if (!transient || i >= attempts) throw error;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}
async function defaultFetchText(url: string, timeoutMs: number): Promise<string> {
  return withRetry(() => fetchTextOnce(url, timeoutMs));
}
async function defaultFetchStatus(url: string, timeoutMs: number): Promise<number> {
  return withRetry(() => fetchStatusOnce(url, timeoutMs));
}
async function fetchTextOnce(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: UA });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
    return await res.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error(`시간 초과(${timeoutMs}ms): ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
async function fetchStatusOnce(url: string, timeoutMs: number): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "HEAD", signal: controller.signal, headers: UA, redirect: "follow" });
    return res.status;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error(`시간 초과(${timeoutMs}ms): ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** 태그 이름에서 버전 숫자를 뽑는다(v5.0.2-Final → 5.0.2). 숫자가 없으면 null. */
export function tagVersion(tag: string): string | null {
  return tag.match(/\d+(?:\.\d+)+/)?.[0] ?? null;
}

/** GitHub API 응답(JSON 배열) 또는 태그 페이지(HTML)에서 태그 이름을 뽑는다. */
export function parseTagList(text: string, repository: string): { tags: string[]; source: "api" | "html" } | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed) as unknown;
      if (Array.isArray(arr)) {
        const tags = arr.map((t) => (t && typeof t === "object" && typeof (t as { name?: unknown }).name === "string" ? (t as { name: string }).name : null)).filter((t): t is string => !!t);
        if (tags.length) return { tags, source: "api" };
      }
    } catch { /* HTML 로 다시 시도 */ }
  }
  const re = new RegExp(`/${repository.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/releases/tag/([^"'<>\\s/?#]+)`, "g");
  const tags = [...text.matchAll(re)].map((m) => decodeURIComponent(m[1]));
  const uniq = [...new Set(tags)];
  return uniq.length ? { tags: uniq, source: "html" } : null;
}

/**
 * v1.27: 같은 버전 안의 프리릴리스 순서 — Alpha < Beta < Beta-2 < RC < Final(접미사 없음 포함).
 * [단계, 단계 안 순번]. v5.1.0-Beta-2 → [2, 2], v5.1.0-Final·v5.1.0 → [4, 0].
 */
export function tagStage(tag: string): [number, number] {
  const rest = tag.replace(/^.*?\d+(?:\.\d+)+/, "");
  const m = rest.match(/(alpha|beta|rc|m|snapshot)[-._]?(\d+)?/i);
  if (!m) return [4, 0];
  const word = m[1].toLowerCase();
  const stage = word === "snapshot" ? 0 : word === "alpha" || word === "m" ? 1 : word === "beta" ? 2 : 3;
  return [stage, m[2] ? Number(m[2]) : 1];
}
/** 태그 둘의 순서(버전 숫자 → 프리릴리스 단계 → 순번). 음수면 a 가 앞(오래됨). 버전 숫자가 없으면 0. */
export function compareReleaseTags(a: string, b: string): number {
  const va = tagVersion(a), vb = tagVersion(b);
  if (!va || !vb) return 0;
  if (va !== vb) { const below = versionBelow(va, vb); if (below === true) return -1; if (versionBelow(vb, va) === true) return 1; }
  const [sa, na] = tagStage(a), [sb, nb] = tagStage(b);
  return sa !== sb ? sa - sb : na - nb;
}

/** 고정 태그보다 새 태그를 새것부터 고른다(버전 숫자가 없는 태그는 무시). 같은 버전이면 Beta < Beta-2 < RC < Final. */
export function newerTagsThan(tags: string[], pinnedTag: string): string[] {
  if (!tagVersion(pinnedTag)) return [];
  return tags
    .filter((t) => tagVersion(t) !== null && compareReleaseTags(pinnedTag, t) < 0)
    .sort((a, b) => compareReleaseTags(b, a));
}

/** git 참조 목록(smart HTTP info/refs 응답)에서 참조 → 커밋. 주석 태그는 벗긴 커밋(^{})을 쓴다. API 없이 읽을 수 있다. */
export function parseGitRefs(text: string): Map<string, string> {
  const direct = new Map<string, string>(), peeled = new Map<string, string>();
  for (const m of text.matchAll(/([0-9a-f]{40}) (HEAD|refs\/[^\s\0]+?)(\^\{\})?(?=[\s\0]|$)/g)) (m[3] ? peeled : direct).set(m[2], m[1]);
  for (const [k, v] of peeled) direct.set(k, v);
  return direct;
}
export const gitRefsUrl = (repository: string): string => `https://github.com/${repository}.git/info/refs?service=git-upload-pack`;
/** 저장소의 참조 목록을 읽는다(실패하면 null — drift 판정에서 "모름"으로 남긴다). */
export async function fetchGitRefs(repository: string, fetchText: FetchTextFn): Promise<Map<string, string> | null> {
  try {
    const refs = parseGitRefs(await fetchText(gitRefsUrl(repository), DRIFT_TIMEOUT_MS));
    return refs.size ? refs : null;
  } catch { return null; }
}

async function checkTags(repository: string, pinnedTag: string, pinnedCommit: string, fetchText: FetchTextFn, token: string | null): Promise<TagDrift> {
  const base: TagDrift = { repository, pinnedTag, pinnedCommit, newerTags: [], seen: 0, source: null };
  const attempts: { url: string; headers?: Record<string, string> }[] = [
    { url: `https://api.github.com/repos/${repository}/tags?per_page=100`, headers: token ? { Authorization: `Bearer ${token}` } : undefined },
    { url: `https://github.com/${repository}/tags` },
  ];
  const errors: string[] = [];
  // v1.27: git 참조 목록 — 태그가 가리키는 커밋을 알 수 있어 "옮겨진 태그"를 잡고, API·태그 페이지가 막혔을 때의 태그 목록으로도 쓴다
  const refs = await fetchGitRefs(repository, fetchText);
  const gitTags = refs ? [...refs.keys()].filter((r) => r.startsWith("refs/tags/")).map((r) => r.slice("refs/tags/".length)) : [];
  const tagCommit = refs ? (refs.get(`refs/tags/${pinnedTag}`) ?? null) : null;
  const movedInfo = refs ? { tagCommit, moved: tagCommit !== pinnedCommit } : { tagCommit: null, moved: null };
  for (const a of attempts) {
    try {
      // 주입된 fetchText 는 헤더를 받지 않는다(토큰은 기본 구현에서만 쓴다)
      const text = a.headers && fetchText === defaultFetchText ? await fetchWithHeaders(a.url, a.headers) : await fetchText(a.url, DRIFT_TIMEOUT_MS);
      const parsed = parseTagList(text, repository);
      if (!parsed) { errors.push(`${a.url}: 태그 목록을 해석하지 못함`); continue; }
      // 태그 페이지는 한 쪽만 보이므로 참조 목록의 태그를 합친다
      const tags = [...new Set([...parsed.tags, ...gitTags])];
      return { ...base, ...movedInfo, newerTags: newerTagsThan(tags, pinnedTag), seen: tags.length, source: parsed.source };
    } catch (error) {
      errors.push(`${a.url}: ${(error as Error).message}`);
    }
  }
  if (gitTags.length) return { ...base, ...movedInfo, newerTags: newerTagsThan(gitTags, pinnedTag), seen: gitTags.length, source: "git" };
  return { ...base, ...movedInfo, error: errors.join(" / ") };
}
/** GitHub API 를 읽는다 — GITHUB_TOKEN 이 있으면 붙인다(익명 한도 60회/시간). */
export async function githubApiText(url: string): Promise<string> {
  const token = process.env.GITHUB_TOKEN;
  return fetchWithHeaders(url, token ? { Authorization: `Bearer ${token}` } : {});
}
async function fetchWithHeaders(url: string, headers: Record<string, string>): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DRIFT_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { ...UA, Accept: "application/vnd.github+json", ...headers } });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** 고정 버전 X.Y.Z 의 후보: patch +1..+3, minor +1, major +1 */
export function candidateVersions(version: string): string[] {
  const m = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return [];
  const [x, y, z] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return [`${x}.${y}.${z + 1}`, `${x}.${y}.${z + 2}`, `${x}.${y}.${z + 3}`, `${x}.${y + 1}.0`, `${x + 1}.0.0`];
}
const pomUrlOf = (repo: string, groupId: string, artifactId: string, version: string) => `${repo}${groupId.replace(/\./g, "/")}/${artifactId}/${version}/${artifactId}-${version}.pom`;

async function checkParent(src: DependencyBaseline["sources"][number], repo: string, fetchText: FetchTextFn, fetchStatus: FetchStatusFn): Promise<ParentDrift> {
  const probed = candidateVersions(src.version);
  const out: ParentDrift = { kind: src.kind, groupId: src.groupId, artifactId: src.artifactId, pinnedVersion: src.version, probed, newerVersions: [], sha256Changed: null };
  const errors: string[] = [];
  await Promise.all(probed.map(async (v) => {
    try {
      const status = await fetchStatus(pomUrlOf(repo, src.groupId, src.artifactId, v), DRIFT_TIMEOUT_MS);
      if (status >= 200 && status < 300) out.newerVersions.push(v);
    } catch (error) { errors.push(`${v}: ${(error as Error).message}`); }
  }));
  out.newerVersions.sort((a, b) => (versionBelow(a, b) ? 1 : -1));
  try {
    out.sha256Changed = sha256(await fetchText(src.url, DRIFT_TIMEOUT_MS)) !== src.sha256;
  } catch (error) { errors.push(`pom: ${(error as Error).message}`); }
  if (errors.length) out.error = errors.join(" / ");
  return out;
}

/** 규칙·기준 카탈로그의 drift 를 조사한다(네트워크, 읽기 전용). 조회 실패는 항목별 error 로 남기고 예외를 던지지 않는다. */
export async function checkCatalogDrift(deps: CatalogDriftDeps = {}): Promise<CatalogDriftResult> {
  const rules = deps.rules ?? loadMigrationRules();
  // v1.3: 가장 새 기준(5.1 이 있으면 5.1)의 parent 보다 새 버전을 찾는다
  const baseline = deps.baseline ?? (newerBaselines().at(-1) ?? loadDependencyBaseline());
  const updateRules = deps.updateRules ?? (deps.baseline ? null : loadUpdateRules());
  const fetchText = deps.fetchText ?? defaultFetchText;
  const fetchStatus = deps.fetchStatus ?? defaultFetchStatus;
  const token = deps.githubToken === undefined ? (process.env.GITHUB_TOKEN ?? null) : deps.githubToken;

  const [runtime, components, parents, bootBom] = await Promise.all([
    checkTags(rules.source.repository, rules.source.toTag, rules.source.toCommit, fetchText, token),
    rules.source.components ? checkTags(rules.source.components.repository, rules.source.components.toTag, rules.source.components.toCommit, fetchText, token) : Promise.resolve(null),
    Promise.all(baseline.sources.map((s) => checkParent(s, baseline.repository, fetchText, fetchStatus))),
    (async (): Promise<BomDrift | null> => {
      if (!baseline.boot) return null;
      const b = baseline.boot.bom;
      const out: BomDrift = { groupId: b.groupId, artifactId: b.artifactId, version: b.version, sha256Changed: null };
      try { out.sha256Changed = sha256(await fetchText(b.url, DRIFT_TIMEOUT_MS)) !== b.sha256; } catch (error) { out.error = (error as Error).message; }
      return out;
    })(),
  ]);

  const warnings: string[] = [];
  const procedure: string[] = [];
  // v1.3: 태그 없는 버전 — 태그가 생겼는지, 고정한 RTE BOM 이 다시 배포됐는지
  const provisional: ProvisionalDrift[] = [];
  for (const p of updateRules?.provisional ?? []) {
    const tag = `v${p.version}-Final`;
    const tagged = runtime.newerTags.includes(tag);
    let rteBom: ProvisionalDrift["rteBom"] = null;
    if (baseline.rte.bom && baseline.rte.bom.version === p.version) {
      rteBom = { version: p.version, sha256Changed: null };
      try { rteBom.sha256Changed = sha256(await fetchText(baseline.rte.bom.url, DRIFT_TIMEOUT_MS)) !== baseline.rte.bom.sha256; } catch (error) { rteBom.error = (error as Error).message; }
    }
    // v1.28: 근거 프리릴리스 태그(예: v5.1.0-Beta-2)보다 새 같은 버전 태그(RC·Beta-3 등) — Final 이 아니어도 규칙을 다시 만들 이유다
    const newerPrerelease = p.tag ? runtime.newerTags.filter((t) => tagVersion(t) === p.version && t !== tag && compareReleaseTags(p.tag!, t) < 0) : [];
    provisional.push({ version: p.version, tag, tagged, rteBom, ...(p.tag ? { evidenceTag: p.tag, newerPrerelease } : {}) });
    if (newerPrerelease.length && !tagged) {
      warnings.push(`${p.version} 의 규칙 근거(${p.tag})보다 새 프리릴리스 태그가 있습니다: ${newerPrerelease.join(", ")}`);
      procedure.push(`catalog/update-mapping.json 의 mavenSteps(${p.version}) tag 를 ${newerPrerelease[0]} 로 올리고 \`node scripts/generate-update-rules.mjs --runtime-dir <clone>\` 로 다시 생성 → \`npm run test:update\``);
    }
    if (tagged) {
      warnings.push(`${p.version} 의 GitHub 태그(${tag})가 생겼습니다 — 지금 규칙은 저장소 sources jar 근거(provisional)입니다`);
      procedure.push(`catalog/update-mapping.json 의 mavenSteps 에서 ${p.version} 을 빼고 recommended 를 ${p.version} 으로 올린 뒤 \`node scripts/generate-update-rules.mjs\` 로 git 태그 근거로 다시 생성`);
    }
    if (rteBom?.sha256Changed) warnings.push(`egovframe-rte-root ${p.version} pom 의 sha256 이 고정값과 다릅니다 — 정식 배포 전 재배포로 보입니다. 기준(dependency-baseline-${p.version.split(".").slice(0, 2).join(".")}.json)을 다시 생성하세요`);
  }
  // v1.28: 태그 없는 버전의 근거 프리릴리스 태그까지는 이미 반영한 것 — "새 태그" 경고에서 뺀다(v5.1.0-Beta·Beta-2 가 매번 경고로 뜨지 않게)
  const covered = (updateRules?.provisional ?? []).filter((p) => p.tag).map((p) => p.tag!);
  if (covered.length) runtime.newerTags = runtime.newerTags.filter((t) => !covered.some((c) => tagVersion(c) === tagVersion(t) && compareReleaseTags(t, c) <= 0));
  if (runtime.newerTags.length) {
    warnings.push(`egovframe-runtime 에 규칙 근거(${runtime.pinnedTag})보다 새 태그가 있습니다: ${runtime.newerTags.join(", ")} — 전환 규칙·목표 RTE 버전이 뒤처질 수 있습니다`);
    procedure.push(`catalog/migration-mapping.json 의 runtime.toTag 를 ${runtime.newerTags[0]} 로 올리고 \`node scripts/generate-migration-rules.mjs --runtime-dir <clone> --components-dir <clone>\` 로 규칙을 다시 생성(제거 클래스에 새 사유가 필요하면 생성기가 멈춥니다) → \`npm run test:migration-rules\``);
    procedure.push(`5.x 최신 유지 규칙도 다시 생성: 새 단계(${runtime.newerTags[0]})에서 바뀐 API·동작을 catalog/update-mapping.json 의 changes 에 사유와 함께 적고 \`node scripts/generate-update-rules.mjs --runtime-dir <clone>\`(공식 parent 새 버전 pom 이 Maven 저장소에 있어야 함) → \`npm run test:update\``);
  }
  if (components?.newerTags.length) {
    warnings.push(`egovframe-common-components 에 대응표 근거(${components.pinnedTag})보다 새 태그가 있습니다: ${components.newerTags.join(", ")}`);
    procedure.push(`catalog/migration-mapping.json 의 components.toTag 를 ${components.newerTags[0]} 로 올리고 규칙을 다시 생성(공통컴포넌트 카탈로그 generate:catalog 도 같은 태그로 갱신)`);
  }
  for (const t of [runtime, components]) {
    if (!t?.moved) continue;
    const name = t.repository.split("/")[1];
    warnings.push(t.tagCommit ? `${name} 의 ${t.pinnedTag} 태그가 옮겨졌습니다(고정 ${t.pinnedCommit.slice(0, 7)} → 지금 ${t.tagCommit.slice(0, 7)}) — 규칙은 고정 커밋 기준이라 그대로 동작하지만, 같은 태그 이름이 다른 내용을 가리킵니다` : `${name} 의 ${t.pinnedTag} 태그가 없어졌습니다(고정 커밋 ${t.pinnedCommit.slice(0, 7)}) — upstream 이 태그를 지웠거나 이력을 다시 썼습니다`);
    procedure.push(`${name} 의 옮겨진 ${t.pinnedTag} 태그: 고정 커밋과 새 커밋의 차이를 확인하고 catalog/migration-mapping.json 의 toCommit 을 새 커밋으로 올려 규칙을 다시 생성`);
  }
  // v1.30: 다음 공통컴포넌트(5.1.x 브랜치·v5.1.0 태그) — 브랜치가 움직인 것은 알림, 태그가 생기면 재고정 절차
  let componentsNext: BranchWatchDrift | undefined;
  const watch = deps.compatWatch === undefined ? (deps.rules ? undefined : loadAssemblyCompat().watch) : (deps.compatWatch ?? undefined);
  if (watch) {
    const refs = await fetchGitRefs(watch.repository, fetchText);
    const commit = refs ? (refs.get(`refs/heads/${watch.branch}`) ?? null) : null;
    componentsNext = { repository: watch.repository, branch: watch.branch, surveyedCommit: watch.commit, commit, moved: refs ? commit !== watch.commit : null, releaseTag: watch.releaseTag, tagged: refs ? refs.has(`refs/tags/${watch.releaseTag}`) : null };
    if (componentsNext.tagged) procedure.push(`공통컴포넌트 ${watch.releaseTag} 태그: \`npm run generate:catalog\` 로 카탈로그를 그 태그에 다시 고정하고, catalog/assembly-compat.json 의 규칙(sourceTagBefore ${watch.releaseTag})이 풀리는지 \`npm run test:assembly-compat\` 로 확인 → watch 를 다음 브랜치로 옮김`);
  }
  const parentFlags: string[] = [];
  for (const p of parents) {
    if (p.newerVersions.length) {
      warnings.push(`${p.artifactId} ${p.pinnedVersion} 보다 새 버전이 저장소에 있습니다: ${p.newerVersions.join(", ")}`);
      parentFlags.push(`--${p.kind} ${p.newerVersions[0]}`);
    }
    if (p.sha256Changed) warnings.push(`${p.artifactId} ${p.pinnedVersion} pom 의 sha256 이 고정값과 다릅니다 — 같은 버전이 다시 배포됐습니다. 기준을 다시 생성해 차이를 확인하세요`);
  }
  if (parentFlags.length) procedure.push(`\`node scripts/generate-dependency-baseline.mjs ${parentFlags.join(" ")}\` 로 기준을 다시 생성(scripts 의 PARENTS 기본값도 올림) → \`npm run test:dependencies\``);
  if (bootBom?.sha256Changed) warnings.push(`spring-boot-dependencies ${bootBom.version} pom 의 sha256 이 고정값과 다릅니다(Maven Central 재배포) — 기준을 다시 생성해 확인하세요`);
  if (warnings.length) procedure.push("CHANGELOG.md 에 갱신 내용을 적고 버전을 올려 릴리스");
  const errors = [runtime, components, ...parents, bootBom].filter((x) => x && x.error).length;
  const upToDate = !provisional.some((p) => p.tagged || p.rteBom?.sha256Changed || p.newerPrerelease?.length) && !runtime.newerTags.length && !(components?.newerTags.length) && !runtime.moved && !components?.moved && parents.every((p) => !p.newerVersions.length && !p.sha256Changed) && !bootBom?.sha256Changed;
  return {
    migrationRules: { surveyedAt: rules.surveyedAt, runtime, components },
    dependencyBaseline: { surveyedAt: baseline.surveyedAt, rte: baseline.rte.version, parents, bootBom },
    ...(provisional.length ? { provisional } : {}),
    ...(componentsNext ? { componentsNext } : {}),
    upToDate,
    errors,
    warnings,
    procedure: [...new Set(procedure)],
  };
}

/** sync_egovframe_templates 응답에 붙일 요약 줄. */
export function renderCatalogDriftLines(r: CatalogDriftResult): string[] {
  const L: string[] = [];
  const tagLine = (label: string, t: TagDrift | null) => {
    if (!t) return;
    if (t.error) L.push(`  - ${label}: 확인 실패 (${t.error})`);
    else L.push(`  - ${label}: 고정 ${t.pinnedTag}(${t.pinnedCommit.slice(0, 7)}) · 조회 ${t.seen}개(${t.source}) · 새 태그 ${t.newerTags.length ? t.newerTags.join(", ") : "없음"}${t.moved ? ` · ⚠️ 태그 ${t.tagCommit ? `옮겨짐(지금 ${t.tagCommit.slice(0, 7)})` : "없어짐"}` : t.moved === false ? " · 태그 위치 동일" : ""}`);
  };
  L.push(`- 규칙 카탈로그(migration-rules, 조사일 ${r.migrationRules.surveyedAt})`);
  tagLine("egovframe-runtime", r.migrationRules.runtime);
  tagLine("egovframe-common-components", r.migrationRules.components);
  L.push(`- 의존성 기준(dependency-baseline${r.dependencyBaseline.rte ? ` RTE ${r.dependencyBaseline.rte}` : ""}, 조사일 ${r.dependencyBaseline.surveyedAt})`);
  for (const p of r.dependencyBaseline.parents) {
    L.push(`  - ${p.artifactId} ${p.pinnedVersion}: 새 버전 ${p.newerVersions.length ? p.newerVersions.join(", ") : "없음"}(탐침 ${p.probed.join("·")}) · pom sha256 ${p.sha256Changed === null ? "확인 실패" : p.sha256Changed ? "변경됨" : "동일"}${p.error ? ` · 오류: ${p.error}` : ""}`);
  }
  if (r.dependencyBaseline.bootBom) {
    const b = r.dependencyBaseline.bootBom;
    L.push(`  - ${b.artifactId} ${b.version}: pom sha256 ${b.sha256Changed === null ? "확인 실패" : b.sha256Changed ? "변경됨" : "동일"}${b.error ? ` · 오류: ${b.error}` : ""}`);
  }
  for (const p of r.provisional ?? []) L.push(`- ${p.version}: ${p.tagged ? `GitHub 태그 ${p.tag} 생김 — 규칙 재생성 필요` : `저장소 배포 기준(GitHub 태그 ${p.tag} 없음)`}${p.evidenceTag ? ` · 근거 프리릴리스 ${p.evidenceTag}${p.newerPrerelease?.length ? ` → 더 새 ${p.newerPrerelease.join(", ")}` : ""}` : ""}${p.rteBom ? ` · egovframe-rte-root pom sha256 ${p.rteBom.sha256Changed === null ? `확인 실패${p.rteBom.error ? `(${p.rteBom.error})` : ""}` : p.rteBom.sha256Changed ? "변경됨" : "동일"}` : ""}`);
  if (r.componentsNext) {
    const n = r.componentsNext;
    L.push(`- 다음 공통컴포넌트(${n.branch} 브랜치, 조사 ${n.surveyedCommit.slice(0, 7)}): ${n.moved === null ? "확인 실패" : n.commit === null ? "브랜치 없음" : n.moved ? `움직임(지금 ${n.commit.slice(0, 7)})` : "그대로"} · ${n.releaseTag} 태그 ${n.tagged === null ? "확인 실패" : n.tagged ? "생김 — 카탈로그 재고정 필요" : "없음"}`);
  }
  L.push(`- 카탈로그 drift: ${r.upToDate ? "없음" : "있음"}${r.errors ? ` (확인 실패 ${r.errors}건)` : ""}`);
  for (const w of r.warnings) L.push(`- 경고: ${w}`);
  if (r.procedure.length) { L.push(`- 갱신 절차:`); r.procedure.forEach((p, i) => L.push(`  ${i + 1}. ${p}`)); }
  return L;
}
