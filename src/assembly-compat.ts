// v1.30: 조립 호환 규칙 — 공통컴포넌트 고정 태그의 소스를 그보다 새 표준프레임워크 parent 위에 올릴 때 맞춰야 하는 곳(catalog/assembly-compat.json).
import * as fs from "node:fs";
import * as path from "node:path";
import { diagnoseProject } from "./diagnose.js";
import { loadDependencyBaseline, managedVersionIn, parentImportsBomFor } from "./dependencies.js";
import { L } from "./lang.js";

export interface AssemblyCompatRule {
  id: string;
  /** 이 규칙이 걸리는 컴포넌트 id */
  components: string[];
  when: { /** 프로젝트 parent 계열(major.minor) */ projectRte: string; /** 공식 parent 종류 — web(egovframe-web-config-parent)·boot(egovframe-boot-starter-parent). 없으면 둘 다 */ parent?: "web" | "boot"; /** 조립 원본 태그가 이 태그보다 앞일 때만 */ sourceTagBefore?: string };
  /** 바꿔 알릴 Maven 좌표(groupId:artifactId) */
  coordinates?: { from: string; to: string }[];
  /** 복사하는 소스에서 바꿔 쓸 문자열 */
  sourceEdits?: { pathPrefix: string; from: string; to: string }[];
  reason: { ko: string; en: string };
  evidence?: string;
}
export interface AssemblyCompatWatch { repository: string; branch: string; /** 조사 시점의 브랜치 커밋 */ commit: string; /** 이 태그가 생기면 카탈로그를 다시 고정한다 */ releaseTag: string; note?: string }
export interface AssemblyCompatData { schemaVersion: number; surveyedAt: string; watch?: AssemblyCompatWatch; rules: AssemblyCompatRule[] }

export interface AppliedCompatRule {
  id: string;
  components: string[];
  coordinates: { from: string; to: string }[];
  /** 규칙대로 내용을 고쳐 쓴(쓸) 파일 */
  files: string[];
  reason: string;
}
/** 조립 결과의 compatibility — 규칙이 걸리지 않았고 알릴 것도 없으면 결과에 넣지 않는다 */
export interface AssemblyCompatibility {
  /** 프로젝트의 표준프레임워크 버전(공식 parent 또는 RTE 버전) */
  projectRte: string;
  /** 조립 원본 태그 */
  sourceTag: string | null;
  applied: AppliedCompatRule[];
  /** 규칙이 없는데 이 parent 가 버전을 관리하지 않는 좌표 — 조립 전에 알린다 */
  unmanaged: { coordinate: string; components: string[]; /** 조립 원본의 parent(5.0.x)가 쓰던 버전 */ version: string }[];
  notes: string[];
}

let cached: AssemblyCompatData | null = null;
export function loadAssemblyCompat(): AssemblyCompatData {
  cached ??= JSON.parse(fs.readFileSync(new URL("../catalog/assembly-compat.json", import.meta.url), "utf8")) as AssemblyCompatData;
  return cached;
}

const PARENT_RE = /<parent>[\s\S]*?<groupId>\s*org\.egovframe\.(boot|web)\s*<\/groupId>\s*<artifactId>\s*(?:egovframe-boot-starter-parent|egovframe-web-config-parent)\s*<\/artifactId>\s*<version>\s*([0-9]+\.[0-9]+\.[0-9]+[^<\s]*)\s*<\/version>/;

/** 프로젝트가 따르는 표준프레임워크 버전 — 공식 parent 가 있으면 그 버전과 종류(관리 좌표를 정한다), 없으면 진단한 RTE 버전(kind 는 null — 버전 관리를 프로젝트가 직접 한다) */
export function projectRteOf(projectDir: string): { version: string | null; kind: "web" | "boot" | null } {
  const pom = path.join(projectDir, "pom.xml");
  if (fs.existsSync(pom)) {
    const m = fs.readFileSync(pom, "utf8").match(PARENT_RE);
    if (m) return { version: m[2], kind: m[1] as "web" | "boot" };
  }
  let version: string | null = null;
  try { version = diagnoseProject({ projectDir }).egovVersion; } catch { /* 빌드 파일 없음 */ }
  return { version, kind: null };
}

const minorOf = (v: string): string => v.match(/^v?(\d+\.\d+)/)?.[1] ?? "";
const tagNums = (t: string): number[] => (t.match(/\d+/g) ?? []).slice(0, 3).map(Number);
function tagBefore(a: string, b: string): boolean {
  const x = tagNums(a), y = tagNums(b);
  for (let i = 0; i < 3; i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d < 0; }
  return false;
}

export interface AssemblyCompatPlan {
  /** 걸리는 규칙이 없으면 받은 버퍼를 그대로 돌려준다 */
  transform(relPath: string, data: Buffer): Buffer;
  /** 좌표 목록에 규칙의 좌표 치환을 적용 */
  coordinates(list: string[]): string[];
  /** 결과에 실을 내용 — 규칙도 알릴 좌표도 없으면 undefined */
  report(): AssemblyCompatibility | undefined;
  readonly active: boolean;
}

const NOOP: AssemblyCompatPlan = { transform: (_r, d) => d, coordinates: (l) => l, report: () => undefined, active: false };

/**
 * 프로젝트 parent 와 조립 원본 태그로 걸리는 규칙을 고른다. components 는 조립 대상(의존 포함) — mavenDependencies 로 규칙 밖의 미관리 좌표도 찾는다.
 */
export function planAssemblyCompat(opts: {
  projectDir: string;
  sourceTag: string | null | undefined;
  components: { id: string; mavenDependencies?: string[] }[];
  data?: AssemblyCompatData;
}): AssemblyCompatPlan {
  const { version, kind } = projectRteOf(opts.projectDir);
  if (!version || !kind) return NOOP;
  const sourceTag = opts.sourceTag ?? null;
  const ids = new Set(opts.components.map((c) => c.id));
  const rules = (opts.data ?? loadAssemblyCompat()).rules.filter((r) =>
    r.when.projectRte === minorOf(version)
    && (!r.when.parent || r.when.parent === kind)
    && (!r.when.sourceTagBefore || !sourceTag || tagBefore(sourceTag, r.when.sourceTagBefore))
    && r.components.some((id) => ids.has(id)));
  const touched = new Map<string, Set<string>>();
  const edits = rules.flatMap((r) => (r.sourceEdits ?? []).map((e) => ({ ...e, rule: r.id })));
  const swaps = new Map(rules.flatMap((r) => (r.coordinates ?? []).map((c) => [c.from, c.to] as const)));

  // 규칙이 없는 미관리 좌표 — 원본 태그의 parent(기본 기준)는 관리하는데 이 프로젝트의 parent 는 관리하지 않는 것
  const unmanaged: AssemblyCompatibility["unmanaged"] = [];
  const base = loadDependencyBaseline(), mine = loadDependencyBaseline(version);
  if (mine !== base && (!sourceTag || minorOf(sourceTag) !== minorOf(version))) {
    const by = new Map<string, string[]>();
    for (const c of opts.components) for (const m of c.mavenDependencies ?? []) { if (!by.has(m)) by.set(m, []); by.get(m)!.push(c.id); }
    for (const [coordinate, comps] of [...by].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (swaps.has(coordinate)) continue;
      const [g, a] = coordinate.split(":");
      if (!g || !a || g.startsWith("org.egovframe")) continue;
      const was = managedVersionIn(base, "web", g, a);
      if (was && !managedVersionIn(mine, kind, g, a) && !parentImportsBomFor(mine, kind, g)) unmanaged.push({ coordinate, components: comps.sort(), version: was });
    }
  }
  if (!rules.length && !unmanaged.length) return NOOP;

  return {
    active: true,
    transform(relPath, data) {
      let text: string | null = null;
      for (const e of edits) {
        if (!relPath.startsWith(e.pathPrefix)) continue;
        // latin1 로 읽고 쓰면 바이트가 그대로다 — 규칙의 문자열은 ASCII 라 UTF-8 이 아닌 소스(EUC-KR 등)도 깨지지 않는다
        text ??= data.toString("latin1");
        if (!text.includes(e.from)) continue;
        text = text.split(e.from).join(e.to);
        if (!touched.has(e.rule)) touched.set(e.rule, new Set());
        touched.get(e.rule)!.add(relPath);
      }
      if (text === null) return data;
      const out = Buffer.from(text, "latin1");
      return out.equals(data) ? data : out;
    },
    coordinates: (list) => [...new Set(list.map((c) => swaps.get(c) ?? c))].sort(),
    report() {
      const applied = rules.map((r) => ({
        id: r.id,
        components: r.components.filter((id) => ids.has(id)),
        coordinates: r.coordinates ?? [],
        files: [...(touched.get(r.id) ?? [])].sort(),
        reason: L(r.reason.ko, r.reason.en),
      }));
      const notes: string[] = [];
      for (const a of applied)
        notes.push(L(
          `호환 규칙 ${a.id}: ${a.coordinates.map((c) => `${c.from} → ${c.to}`).join(", ")}${a.files.length ? ` · 소스 ${a.files.length}개를 맞춰 썼습니다` : ""}. pom.xml 에는 바뀐 좌표를 넣으세요.`,
          `Compatibility rule ${a.id}: ${a.coordinates.map((c) => `${c.from} → ${c.to}`).join(", ")}${a.files.length ? ` · ${a.files.length} source file(s) adjusted` : ""}. Use the replaced coordinate in pom.xml.`));
      for (const u of unmanaged)
        notes.push(L(
          `${u.coordinate}(${u.components.join(", ")})는 ${version} ${kind} parent 가 버전을 관리하지 않습니다 — <version>${u.version}</version> 처럼 버전을 직접 적어 선언하세요(${u.version} 은 조립 원본의 parent 가 쓰던 버전).`,
          `${u.coordinate} (${u.components.join(", ")}) is not managed by the ${version} ${kind} parent — declare it with an explicit version such as <version>${u.version}</version> (the version the source tag's parent used).`));
      return { projectRte: version, sourceTag, applied, unmanaged, notes };
    },
  };
}
