// 조치 전후 비교 (v1.29.0) — "이 작업을 하면 무엇이 닫히고 무엇이 새로 생기는가".
//   v1.26 의 지문(줄 번호·번역 문구와 무관)을 써서 같은 프로젝트의 전(원본)과 후(조치한 사본)의 점검 결과를 집합으로 견준다.
//   점검은 전부 정적 분석이라 빌드·네트워크가 필요 없다. 한 점검이 실패하면 그 점검만 error 로 남기고 나머지는 계속한다.
import { checkSecureCoding } from "./secure-coding.js";
import { checkAccess } from "./access.js";
import { checkPrivacy } from "./privacy.js";
import { checkOperations } from "./operations.js";
import { checkConsistency } from "./consistency.js";
import { L } from "./lang.js";

export type CompareCheck = "secure" | "access" | "privacy" | "operations" | "consistency";
export const COMPARE_CHECKS: CompareCheck[] = ["secure", "access", "privacy", "operations", "consistency"];
export const COMPARE_CHECK_LABEL: Record<CompareCheck, () => string> = {
  secure: () => L("보안약점", "Secure coding"), access: () => L("접근 통제", "Access control"), privacy: () => L("개인정보", "Personal data"),
  operations: () => L("운영 준비", "Operations"), consistency: () => L("정합성", "Consistency"),
};

/** 점검 항목 하나의 비교용 요약 */
export interface CheckItem { fingerprint: string; rule: string; severity: "high" | "medium" | "low"; file: string; line: number }
export interface CheckSnapshot { check: CompareCheck; items: CheckItem[]; error?: string }

/** 닫히지 않은(조치 뒤에도 남는) 항목의 이유 — 재조립·업그레이드 미리보기에서만 */
export type UnresolvedReason = "remains-in-target" | "user-modified" | "out-of-scope";
export interface CheckDelta {
  check: CompareCheck;
  before: number; after: number;
  /** 전에만 있음(닫힘) · 후에만 있음(새로 생김) */
  resolved: number; new: number;
  resolvedHigh: number; newHigh: number;
  /** 대표 항목(높음 먼저, 각 maxItems 건) */
  resolvedItems: CheckItem[]; newItems: CheckItem[];
  /** 조치 뒤에도 남는 항목의 이유별 건수(scope 를 준 비교에서만) */
  unresolved?: Record<UnresolvedReason, number>;
  error?: string;
}
export interface CheckComparison { durationMs: number; checks: CheckDelta[]; totals: { before: number; after: number; resolved: number; new: number; resolvedHigh: number; newHigh: number } }

const BACKUP_DIR_RE = /^(upgrade-backup|migration-backup|remove-backup)\//;
const sevOf = (s: string): CheckItem["severity"] => (s === "high" || s === "error" ? "high" : s === "medium" || s === "warning" ? "medium" : "low");
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 프로젝트 하나의 점검 결과를 지문 목록으로. 잘리지 않게 상한을 크게 준다. */
export async function snapshotChecks(projectDir: string, checks: CompareCheck[] = COMPARE_CHECKS): Promise<CheckSnapshot[]> {
  const out: CheckSnapshot[] = [];
  for (const check of checks) {
    try {
      let items: CheckItem[] = [];
      if (check === "secure") {
        const r = await checkSecureCoding({ projectDir, maxFindings: 100_000 });
        items = r.findings.map((f) => ({ fingerprint: f.fingerprint ?? "", rule: f.rule, severity: sevOf(f.severity), file: f.file, line: f.line }));
      } else if (check === "access") {
        const r = checkAccess({ projectDir, maxFindings: 100_000 } as Parameters<typeof checkAccess>[0]);
        items = r.findings.map((f) => ({ fingerprint: f.fingerprint ?? "", rule: f.kind, severity: sevOf(f.severity), file: f.file, line: f.line }));
      } else if (check === "privacy") {
        const r = checkPrivacy({ projectDir, maxFindings: 100_000 } as Parameters<typeof checkPrivacy>[0]);
        items = r.findings.map((f) => ({ fingerprint: f.fingerprint ?? "", rule: f.kind, severity: sevOf(f.severity), file: f.file, line: f.line }));
      } else if (check === "operations") {
        const r = await checkOperations({ projectDir });
        items = r.findings.map((f) => ({ fingerprint: f.fingerprint ?? "", rule: f.rule, severity: sevOf(f.severity), file: f.file, line: f.line }));
      } else {
        const r = checkConsistency({ projectDir, maxIssues: 100_000 });
        items = r.issues.map((f) => ({ fingerprint: f.fingerprint ?? "", rule: f.kind, severity: sevOf(f.severity), file: f.file, line: f.line }));
      }
      // 조치가 남기는 백업 사본(upgrade-backup 등)의 옛 파일은 프로젝트 코드가 아니다 — 비교에서 뺀다
      out.push({ check, items: items.filter((i) => i.fingerprint && !BACKUP_DIR_RE.test(i.file)) });
    } catch (e) {
      out.push({ check, items: [], error: msg(e) });
    }
  }
  return out;
}

const bySeverity = (a: CheckItem, b: CheckItem) => ({ high: 0, medium: 1, low: 2 }[a.severity] - { high: 0, medium: 1, low: 2 }[b.severity]) || a.file.localeCompare(b.file) || a.line - b.line;

/**
 * 전·후 결과를 지문 집합으로 견준다. reasonOf 를 주면 후에도 남는 항목을 이유별로 센다
 * (재조립 범위 밖 · 사용자 수정이라 그대로 둠 · 목표에도 남아 있음).
 */
export function compareSnapshots(before: CheckSnapshot[], after: CheckSnapshot[], o: { maxItems?: number; reasonOf?: (item: CheckItem) => UnresolvedReason } = {}): CheckDelta[] {
  const max = o.maxItems ?? 10;
  return before.map((b) => {
    const a = after.find((x) => x.check === b.check);
    const err = b.error ?? a?.error ?? (a ? undefined : L("조치 뒤 결과 없음", "no result after the change"));
    if (err || !a) return { check: b.check, before: b.items.length, after: a?.items.length ?? 0, resolved: 0, new: 0, resolvedHigh: 0, newHigh: 0, resolvedItems: [], newItems: [], error: err };
    const bs = new Set(b.items.map((i) => i.fingerprint)), as = new Set(a.items.map((i) => i.fingerprint));
    const resolved = b.items.filter((i) => !as.has(i.fingerprint)).sort(bySeverity);
    const added = a.items.filter((i) => !bs.has(i.fingerprint)).sort(bySeverity);
    let unresolved: Record<UnresolvedReason, number> | undefined;
    if (o.reasonOf) {
      unresolved = { "remains-in-target": 0, "user-modified": 0, "out-of-scope": 0 };
      for (const i of a.items) if (bs.has(i.fingerprint)) unresolved[o.reasonOf(i)]++;
    }
    return {
      check: b.check, before: b.items.length, after: a.items.length, resolved: resolved.length, new: added.length,
      resolvedHigh: resolved.filter((i) => i.severity === "high").length, newHigh: added.filter((i) => i.severity === "high").length,
      resolvedItems: resolved.slice(0, max), newItems: added.slice(0, max), ...(unresolved ? { unresolved } : {}),
    };
  });
}

export function totalsOf(checks: CheckDelta[]): CheckComparison["totals"] {
  const ok = checks.filter((c) => !c.error);
  const sum = (k: "before" | "after" | "resolved" | "new" | "resolvedHigh" | "newHigh") => ok.reduce((n, c) => n + c[k], 0);
  return { before: sum("before"), after: sum("after"), resolved: sum("resolved"), new: sum("new"), resolvedHigh: sum("resolvedHigh"), newHigh: sum("newHigh") };
}

/** 원본과 조치한 사본을 점검해 비교한다. */
export async function compareProjects(beforeDir: string, afterDir: string, o: { checks?: CompareCheck[]; maxItems?: number; reasonOf?: (item: CheckItem) => UnresolvedReason; now?: () => number } = {}): Promise<CheckComparison> {
  const now = o.now ?? Date.now;
  const t0 = now();
  const before = await snapshotChecks(beforeDir, o.checks);
  const after = await snapshotChecks(afterDir, o.checks);
  const checks = compareSnapshots(before, after, o);
  return { durationMs: now() - t0, checks, totals: totalsOf(checks) };
}

/** Markdown 표(리허설·재조립·업그레이드·평가서 공용) */
export function renderComparisonLines(c: CheckComparison, o: { title?: string } = {}): string[] {
  const out: string[] = [];
  const t = c.totals;
  out.push(o.title ?? L("### 조치 전후 비교", "### Before/after comparison"), "");
  out.push(L(`- 닫히는 항목 **${t.resolved}**건(높음 ${t.resolvedHigh}) · 새로 생기는 항목 **${t.new}**건(높음 ${t.newHigh}) — 전체 ${t.before} → ${t.after}건 (점검 ${Math.round(c.durationMs / 100) / 10}초)`, `- **${t.resolved}** findings close (${t.resolvedHigh} high) · **${t.new}** new (${t.newHigh} high) — ${t.before} → ${t.after} in total (checks took ${Math.round(c.durationMs / 100) / 10}s)`), "");
  const withReason = c.checks.some((x) => x.unresolved);
  out.push(withReason
    ? L("| 점검 | 전 | 후 | 닫힘(높음) | 새로 생김(높음) | 남음: 목표에도 있음 | 남음: 사용자 수정 | 남음: 범위 밖 |", "| Check | Before | After | Closed (high) | New (high) | Left: also in target | Left: user-modified | Left: out of scope |")
    : L("| 점검 | 전 | 후 | 닫힘(높음) | 새로 생김(높음) |", "| Check | Before | After | Closed (high) | New (high) |"));
  out.push(withReason ? "|---|---:|---:|---:|---:|---:|---:|---:|" : "|---|---:|---:|---:|---:|");
  for (const x of c.checks) {
    if (x.error) { out.push(`| ${COMPARE_CHECK_LABEL[x.check]()} | - | - | ${L("비교 못함", "not compared")}: ${x.error.replace(/\|/g, "\\|").slice(0, 120)} | |${withReason ? " | | |" : ""}`); continue; }
    out.push(`| ${COMPARE_CHECK_LABEL[x.check]()} | ${x.before} | ${x.after} | ${x.resolved} (${x.resolvedHigh}) | ${x.new} (${x.newHigh}) |${withReason ? ` ${x.unresolved?.["remains-in-target"] ?? 0} | ${x.unresolved?.["user-modified"] ?? 0} | ${x.unresolved?.["out-of-scope"] ?? 0} |` : ""}`);
  }
  const show = (label: string, items: { check: CompareCheck; i: CheckItem }[]) => {
    if (!items.length) return;
    out.push("", label);
    for (const { check, i } of items) out.push(`- [${i.severity}] ${COMPARE_CHECK_LABEL[check]()} \`${i.rule}\` — ${i.file}:${i.line}`);
  };
  const top = (k: "resolvedItems" | "newItems") => c.checks.flatMap((x) => x[k].map((i) => ({ check: x.check, i }))).sort((a, b) => bySeverity(a.i, b.i)).slice(0, 10);
  show(L("닫히는 항목(대표):", "Findings that close (sample):"), top("resolvedItems"));
  show(L("새로 생기는 항목(대표):", "New findings (sample):"), top("newItems"));
  return out;
}

// ── 재조립·업그레이드의 영향 미리보기 ─────────────────────────
/** 조치가 건드리는 파일 하나 — kept: 사용자 수정이라 그대로 뒀거나 재적용이 충돌해 목표로 바뀌지 않은 파일 */
export interface ImpactFile { path: string; kept: boolean }
export interface CheckImpact extends CheckComparison {
  /** preview: 프로젝트 사본에 조치를 적용해 잰 예상 · applied: 실제 적용 전후 */
  mode: "preview" | "applied";
  /** 조치 범위의 파일 수 */
  scopeFiles: number;
}
const reasonFrom = (files: ImpactFile[]) => {
  const byPath = new Map(files.map((f) => [f.path, f]));
  return (i: CheckItem): UnresolvedReason => { const f = byPath.get(i.file); return !f ? "out-of-scope" : f.kept ? "user-modified" : "remains-in-target"; };
};

/**
 * dryRun 미리보기용 — 프로젝트를 임시 사본으로 복사해 거기에 조치를 실제로 적용하고(원본은 그대로), 원본과 사본의 점검 결과를 견준다.
 * apply 는 사본 경로를 받아 조치를 적용하고 범위 파일 목록을 돌려준다.
 */
export async function previewImpact(projectDir: string, apply: (copyDir: string) => Promise<ImpactFile[]>, o: { workspaceRoot?: string; now?: () => number } = {}): Promise<CheckImpact> {
  const fs = await import("node:fs"), path = await import("node:path");
  const { copyProject } = await import("./rehearse.js");
  const { defaultCacheDir } = await import("./component-origin.js");
  const root = path.resolve(o.workspaceRoot ?? path.join(defaultCacheDir(), "impact"));
  const rel = path.relative(path.resolve(projectDir), root);
  if (!rel || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new Error(L(`작업 디렉터리(${root})가 프로젝트 안에 있습니다 — EGOVFRAME_CACHE_DIR 을 프로젝트 밖으로 지정하세요`, `The working directory (${root}) is inside the project — set EGOVFRAME_CACHE_DIR outside the project`));
  fs.mkdirSync(root, { recursive: true });
  const ws = fs.mkdtempSync(path.join(root, `${path.basename(projectDir).replace(/[^\w.-]/g, "_")}-`));
  try {
    copyProject(projectDir, ws);
    const files = await apply(ws);
    const c = await compareProjects(projectDir, ws, { reasonOf: reasonFrom(files), now: o.now });
    return { ...c, mode: "preview", scopeFiles: files.length };
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

/** 실제 적용용 — 적용 전에 찍어 둔 결과와 적용 뒤 결과를 견준다. */
export async function appliedImpact(projectDir: string, before: CheckSnapshot[], files: ImpactFile[], startedAt: number, now: () => number = Date.now): Promise<CheckImpact> {
  const after = await snapshotChecks(projectDir);
  const checks = compareSnapshots(before, after, { reasonOf: reasonFrom(files) });
  return { durationMs: now() - startedAt, checks, totals: totalsOf(checks), mode: "applied", scopeFiles: files.length };
}

export function renderImpactLines(i: CheckImpact): string[] {
  return renderComparisonLines(i, { title: i.mode === "preview" ? L(`## 이 조치로 닫히는 항목 (사본에 적용해 잰 예상, 범위 ${i.scopeFiles}개 파일)`, `## What this change closes (measured on a copy, ${i.scopeFiles} files in scope)`) : L(`## 조치 전후 비교 (적용 결과, 범위 ${i.scopeFiles}개 파일)`, `## Before/after comparison (applied, ${i.scopeFiles} files in scope)`) });
}
