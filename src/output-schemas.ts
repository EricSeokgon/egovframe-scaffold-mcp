// 구조화 출력 스키마 (v0.32.0): format=json 을 제공하던 도구 5종(v0.36 SBOM·v0.37 리포트 추가로 7종)의 결과를 MCP outputSchema 로 선언한다.
// 스키마는 src/*.ts 의 결과 인터페이스를 따르며, 테스트가 실제 결과를 이 스키마로 검증해 어긋남을 잡는다.
// 알 수 없는 키는 허용(passthrough)해 결과 인터페이스에 필드가 늘어도 깨지지 않게 하고, 핵심 필드만 엄격히 본다.
import { z } from "zod";

const loose = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

// v1.23: 적용한 기관 규칙 팩(있을 때만)
const RulePackInfoSchema = loose({ name: z.string(), version: z.string(), sha256: z.string(), sections: z.array(z.enum(["secureCoding", "operations", "dependencies", "privacy", "access"])) });
const rulePacksField = z.array(RulePackInfoSchema).optional();
export const DiagnoseOutput = loose({
  projectDir: z.string(),
  isEgovProject: z.boolean(),
  buildSystem: z.enum(["maven", "gradle", "unknown"]),
  egovVersion: z.string().nullable(),
  database: z.string().nullable(),
  detectedComponents: z.array(loose({ id: z.string(), name: z.string(), matchedPrefix: z.string() })),
  aiLayer: z.boolean(),
  hasManifest: z.boolean(),
  issues: z.array(z.string()),
  suggestions: z.array(z.string()),
  dbScripts: loose({ componentScripts: z.number().int(), prepared: z.array(z.string()), compose: z.boolean() }),
  /** v1.14: 지도 요약(도구 응답에서만) */
  projectMap: loose({ tables: z.number().int(), urls: z.number().int(), views: z.number().int(), orphanMappers: z.number().int(), unresolvedRate: z.number(), durationMs: z.number().int() }).optional(),
});

// v1.26: 점검 기준선(baselinePath 를 줬을 때만)
const BaselineField = loose({ path: z.string(), findings: z.number().int(), resolved: z.number().int() }).optional();
const NewCount = z.number().int().nullable().optional();

export const ValidateOutput = loose({
  projectDir: z.string(),
  ok: z.boolean(),
  manifestFound: z.boolean(),
  components: z.array(loose({ id: z.string(), files: z.number().int(), missing: z.number().int(), missingSamples: z.array(z.string()) })),
  dbType: z.string().nullable(),
  dbScriptDirs: z.array(z.string()),
  aiChecks: z.array(loose({ componentId: z.string(), file: z.string(), exists: z.boolean(), note: z.string() })),
  warnings: z.array(z.string()),
  // v1.19: 매퍼·DAO 정합성
  // v1.25: 화면–쿼리–DB 정합성
  consistency: loose({
    durationMs: z.number().int(),
    summary: loose({ mapperFiles: z.number().int(), countPairs: z.number().int(), pairsCompared: z.number().int(), sizedFields: z.number().int(), maxlengthInputs: z.number().int(), columnsWithLength: z.number().int(), fieldsLinked: z.number().int(), errors: z.number().int(), warnings: z.number().int(), byKind: z.record(z.string(), z.number().int()), new: NewCount }),
    baseline: BaselineField,
    issues: z.array(loose({ kind: z.enum(["count-condition-mismatch", "length-exceeds-column", "maxlength-exceeds-size"]), severity: z.enum(["error", "warning"]), file: z.string(), line: z.number().int(), subject: z.string(), message: z.string(), fix: z.string(), variants: z.number().int().optional(), fingerprint: z.string().optional(), isNew: z.boolean().optional() })),
    truncated: z.boolean(),
    notes: z.array(z.string()),
  }).optional(),
  mapper: loose({
    dbType: z.string().nullable(),
    counts: loose({ mapperFiles: z.number().int(), namespaces: z.number().int(), statements: z.number().int(), stringCalls: z.number().int(), interfaceMethods: z.number().int(), dynamicCalls: z.number().int() }),
    summary: loose({ errors: z.number().int(), warnings: z.number().int(), missing: z.number().int(), dynamicMatched: z.number().int(), variantGaps: z.number().int(), byKind: z.record(z.string(), z.number().int()), new: NewCount }),
    baseline: BaselineField,
    truncated: z.boolean().optional(),
    issues: z.array(loose({ kind: z.string(), severity: z.enum(["error", "warning"]), file: z.string(), line: z.number().int(), ref: z.string(), message: z.string(), candidates: z.array(z.string()).optional(), fingerprint: z.string().optional(), isNew: z.boolean().optional() })),
    notes: z.array(z.string()),
  }).optional(),
});

const MigrationItem = loose({
  file: z.string(),
  line: z.number().int(),
  kind: z.string(),
  from: z.string(),
  to: z.string().nullable(),
  action: z.enum(["auto", "manual"]),
  reason: z.string(),
});
const MigrateSummary = loose({ auto: z.number().int(), manual: z.number().int(), files: z.number().int(), byKind: z.record(z.string(), z.number().int()) });
export const MigrateOutput = loose({
  projectDir: z.string(),
  /** "5.x"(전환) 또는 "5.0.x"(v0.46 갱신 모드) */
  target: z.string(),
  rules: loose({ toTag: z.string(), surveyedAt: z.string(), runtimeVersion: z.string() }),
  buildSystem: z.enum(["maven", "gradle", "unknown"]),
  rteVersion: z.string().nullable(),
  sourceEra: z.enum(["3.x", "4.x", "5.x", "unknown"]),
  filesScanned: z.number().int(),
  items: z.array(MigrationItem),
  summary: MigrateSummary,
  notes: z.array(z.string()),
  // 2단계(apply)·3단계(verify) 전용 — 진단만 할 때는 없음
  mode: z.enum(["apply", "verify"]).optional(),
  build: loose({ ran: z.boolean(), success: z.boolean().nullable(), errors: z.number().int(), failureKind: z.enum(["compile", "test", "repository-unavailable", "timeout", "other"]).optional(), failureHint: z.string().optional(), attempts: z.number().int().optional() }).optional(),
  links: z.array(loose({ error: loose({ file: z.string(), line: z.number().int(), message: z.string() }), itemIndex: z.number().int().nullable(), how: z.enum(["same-file-symbol", "same-file-line", "rules-symbol", "unlinked"]) })).optional(),
  worklist: z.array(loose({ index: z.number().int(), item: MigrationItem, errors: z.number().int() })).optional(),
  unlinked: z.array(loose({ file: z.string(), line: z.number().int(), message: z.string() })).optional(),
  dryRun: z.boolean().optional(),
  applied: loose({ items: z.number().int(), edits: z.number().int(), files: z.number().int() }).optional(),
  skippedManual: z.number().int().optional(),
  files: z.array(loose({ file: z.string(), items: z.number().int(), edits: z.number().int() })).optional(),
  conflicts: z.array(z.string()).optional(),
  backupDir: z.string().optional(),
  planPath: z.string().optional(),
  remaining: MigrateSummary.optional(),
  // v0.46 갱신 모드(target=5.0.x) 전용
  update: loose({ from: z.string().nullable(), to: z.string(), parent: loose({ kind: z.string(), version: z.string(), to: z.string() }).nullable(), changes: z.array(loose({ id: z.string(), since: z.string(), summary: z.string(), files: z.number().int() })), unreferencedChanges: z.number().int(), components: loose({ detected: z.number().int(), catalogTag: z.string(), tool: z.string().nullable() }).nullable() }).optional(),
});

const DependencyStatus = z.enum(["ok", "outdated", "managed", "legacy", "replace", "vendor", "unknown", "unversioned"]);
const DependencyBasis = z.enum(["parent", "family", "boot-bom", "rte-transitive", "migration-rules"]);
export const DependenciesOutput = loose({
  rulePacks: rulePacksField,
  localRepository: loose({ dir: z.string(), checked: z.number().int(), stale: z.array(loose({ groupId: z.string(), artifactId: z.string(), version: z.string(), path: z.string(), expectedSha256: z.string(), actualSha256: z.string() })) }).optional(),
  projectDir: z.string(),
  buildSystem: z.enum(["maven", "gradle", "unknown"]),
  offline: z.boolean(),
  baseline: loose({ surveyedAt: z.string(), rte: z.string(), springFramework: z.string().nullable(), springBoot: z.string().nullable(), java: z.number().int(), bootBom: z.number().int().optional(), rteTransitive: z.number().int().optional() }),
  parent: loose({ groupId: z.string().nullable(), artifactId: z.string().nullable(), version: z.string().nullable(), kind: z.enum(["web", "boot", "other", "none"]), status: z.enum(["ok", "outdated", "n/a"]) }),
  java: loose({ value: z.string().nullable(), status: z.enum(["ok", "outdated", "unknown"]) }),
  findings: z.array(loose({ file: z.string(), line: z.number().int(), groupId: z.string(), artifactId: z.string(), version: z.string().nullable(), resolvedVersion: z.string().nullable(), scope: z.string().nullable(), status: DependencyStatus, baseline: z.string().nullable(), basis: DependencyBasis.nullable(), origin: z.enum(["declared", "transitive"]), via: z.array(z.string()).optional(), depth: z.number().int().optional(), treeVersion: z.string().optional() })),
  summary: z.record(z.string(), z.number().int()),
  checks: z.array(loose({ id: z.string(), title: z.string(), status: z.enum(["ok", "missing", "n/a"]), evidence: z.array(loose({ file: z.string(), line: z.number().int(), text: z.string() })), hint: z.string() })),
  vulnerabilities: z.array(loose({ dependency: z.string(), version: z.string(), ids: z.array(z.string()) })).optional(),
  resolution: loose({ ran: z.boolean(), success: z.boolean(), scope: z.enum(["runtime", "all"]), command: z.string(), artifacts: z.number().int(), direct: z.number().int(), transitive: z.number().int(), differs: z.array(loose({ groupId: z.string(), artifactId: z.string(), declared: z.string(), resolved: z.string() })), summary: z.record(z.string(), z.number().int()), error: z.string().optional() }).optional(),
  osvError: z.string().optional(),
  // v0.47: 멀티 모듈 작업공간
  workspace: loose({ kind: z.string(), modules: z.array(loose({ name: z.string(), dir: z.string(), buildTool: z.string(), findings: z.number().int(), summary: z.record(z.string(), z.number().int()) })) }).optional(),
  notes: z.array(z.string()),
});

const NetworkKind = z.enum(["ok", "dns", "timeout", "tls", "proxy-auth", "refused", "reset", "unreachable", "http", "other"]);
export const NetworkOutput = loose({
  node: z.string(),
  platform: z.string(),
  envProxySupported: z.boolean(),
  env: loose({ httpsProxy: z.string().nullable(), httpProxy: z.string().nullable(), noProxy: z.string().nullable(), nodeUseEnvProxy: z.string().nullable(), nodeOptions: z.string().nullable(), nodeExtraCaCerts: z.string().nullable(), nodeTlsRejectUnauthorized: z.string().nullable() }),
  hosts: z.array(loose({
    host: z.string(), purpose: z.string(), tools: z.array(z.string()),
    dns: loose({ ok: z.boolean(), ms: z.number(), addresses: z.array(loose({ address: z.string(), family: z.number().int() })), error: z.string().nullable() }),
    http: loose({ kind: NetworkKind, status: z.number().int().nullable(), ms: z.number(), error: z.string().nullable() }),
    ok: z.boolean(),
  })),
  summary: loose({ ok: z.number().int(), failed: z.number().int(), byKind: z.record(z.string(), z.number().int()) }),
  prescriptions: z.array(loose({ id: z.string(), title: z.string(), commands: z.array(loose({ shell: z.enum(["bash", "cmd", "powershell"]), command: z.string() })), reason: z.string() })),
  notes: z.array(z.string()),
});

/** 도구 이름 → outputSchema (테스트·문서용 색인) */
export const SbomOutput = loose({
  projectDir: z.string(),
  buildTool: z.enum(["maven", "gradle"]),
  format: z.enum(["cyclonedx-json", "spdx-json"]),
  specVersion: z.string(),
  outputPath: z.string(),
  absolutePath: z.string(),
  dryRun: z.boolean(),
  written: z.boolean(),
  overwritten: z.boolean(),
  command: z.string(),
  generator: z.enum(["cyclonedx-maven-plugin", "egovframe-scaffold-mcp"]),
  durationMs: z.number().optional(),
  components: z.number().int(),
  direct: z.number().int(),
  transitive: z.number().int(),
  statuses: z.record(z.string(), z.number().int()),
  vulnerabilities: z.number().int(),
  osvError: z.string().optional(),
  minimum: loose({ verdict: z.enum(["ready", "needs-work"]), missing: z.array(z.string()), componentsWithGaps: z.number().int(), supplierFromCatalog: z.number().int() }).optional(),
  bytes: z.number().int(),
  notes: z.array(z.string()),
  logTail: z.string().optional(),
});

// v0.40: check_egovframe_sbom
const MinimumElements = loose({
  verdict: z.enum(["ready", "needs-work"]),
  elements: z.array(loose({ id: z.string(), label: z.string(), labelEn: z.string(), level: z.enum(["document", "component"]), satisfied: z.number().int(), total: z.number().int(), ok: z.boolean(), missing: z.array(z.string()), hint: z.string() })),
  componentsWithGaps: z.number().int(),
  components: z.number().int(),
  supplierFromCatalog: z.number().int(),
});
export const SbomCheckOutput = loose({
  projectDir: z.string(),
  sbomPath: z.string(),
  absolutePath: z.string(),
  document: loose({ format: z.enum(["cyclonedx", "spdx"]), specVersion: z.string(), serialNumber: z.string().nullable(), version: z.number().int(), timestamp: z.string().nullable(), components: z.number().int(), tools: z.array(z.string()), vulnerabilities: z.number().int() }),
  minimum: MinimumElements,
  recheck: loose({
    components: z.number().int(),
    summary: z.record(z.string(), z.number().int()),
    changed: z.array(loose({ component: z.string(), from: z.string(), to: z.string(), baseline: z.string().nullable() })),
    unrecorded: z.number().int(),
    osv: loose({ queried: z.boolean(), recorded: z.boolean(), error: z.string().optional(), ids: z.number().int(), newIds: z.array(z.string()), goneIds: z.array(z.string()), items: z.array(loose({ component: z.string(), ref: z.string(), ids: z.array(z.string()) })) }),
  }),
  diff: loose({
    baselinePath: z.string(), baselineTimestamp: z.string().nullable(),
    added: z.array(loose({ component: z.string(), version: z.string().nullable() })),
    removed: z.array(loose({ component: z.string(), version: z.string().nullable() })),
    versionChanged: z.array(loose({ component: z.string(), from: z.string(), to: z.string() })),
    statusChanged: z.array(loose({ component: z.string(), from: z.string(), to: z.string() })),
    newVulnerabilities: z.array(loose({ id: z.string(), components: z.array(z.string()) })),
    resolvedVulnerabilities: z.array(z.string()),
    unchanged: z.number().int(),
  }).optional(),
  vex: loose({ path: z.string(), dryRun: z.boolean(), written: z.boolean(), created: z.boolean(), added: z.number().int(), extended: z.number().int(), preserved: z.number().int(), notDetected: z.array(z.string()), states: z.record(z.string(), z.number().int()), usedBomLink: z.boolean(), vulnerabilities: z.number().int() }).optional(),
  notes: z.array(z.string()),
});

// v0.37: generate_egovframe_report — markdown 은 text 로만 돌려주고 structuredContent 에서는 뺀다(스키마에 없음).
const GradeResult = loose({
  grade: z.enum(["A", "B", "C", "D"]),
  score: z.number().int(),
  max: z.number().int(),
  factors: z.array(loose({ id: z.string(), label: z.string(), value: z.number(), points: z.number().int(), band: z.string(), note: z.string().optional() })),
  scale: z.string(),
  caveats: z.array(z.string()),
});
export const AssessmentOutput = loose({
  rulePacks: rulePacksField,
  projectDir: z.string(),
  generatedAt: z.string(),
  tool: loose({ name: z.string(), version: z.string(), rulesTag: z.string(), rulesSurveyedAt: z.string(), baselineSurveyedAt: z.string(), targetRuntime: z.string() }),
  overview: loose({
    buildSystem: z.enum(["maven", "gradle", "unknown"]), isEgovProject: z.boolean(), rteVersion: z.string().nullable(), sourceEra: z.enum(["3.x", "4.x", "5.x", "unknown"]),
    parent: loose({ groupId: z.string().nullable(), artifactId: z.string().nullable(), version: z.string().nullable(), kind: z.enum(["web", "boot", "other", "none"]), status: z.enum(["ok", "outdated", "n/a"]) }),
    java: loose({ value: z.string().nullable(), status: z.enum(["ok", "outdated", "unknown"]) }),
    database: z.string().nullable(), components: loose({ count: z.number().int(), ids: z.array(z.string()) }), aiLayer: z.boolean(), hasManifest: z.boolean(), filesScanned: z.number().int(),
  }),
  migration: loose({
    items: z.number().int(), auto: z.number().int(), manual: z.number().int(), files: z.number().int(), byKind: z.record(z.string(), z.number().int()), manualByKind: z.record(z.string(), z.number().int()),
    reassemble: z.array(z.string()), removedApiRefs: z.number().int(),
    manualTop: z.array(loose({ kind: z.string(), from: z.string(), to: z.string().nullable(), count: z.number().int(), files: z.number().int(), example: z.string(), reason: z.string() })),
    manualTotalGroups: z.number().int(), notes: z.array(z.string()),
  }),
  dependencies: loose({
    offline: z.boolean(), findings: z.number().int(), declared: z.number().int(), transitive: z.number().int(), summary: z.record(z.string(), z.number().int()),
    actions: z.array(loose({ groupId: z.string(), artifactId: z.string(), version: z.string().nullable(), status: DependencyStatus, baseline: z.string().nullable(), basis: z.string().nullable(), origin: z.enum(["declared", "transitive"]), file: z.string(), line: z.number().int(), action: z.string() })),
    unknown: z.array(z.string()), vendor: z.array(z.string()),
    resolution: loose({ ran: z.boolean(), success: z.boolean(), scope: z.enum(["runtime", "all"]), artifacts: z.number().int(), direct: z.number().int(), transitive: z.number().int(), differs: z.number().int(), error: z.string().optional() }).optional(),
    vulnerabilities: loose({ queried: z.boolean(), dependencies: z.number().int(), ids: z.number().int(), items: z.array(loose({ dependency: z.string(), version: z.string(), ids: z.array(z.string()) })) }),
    osvError: z.string().optional(), notes: z.array(z.string()),
  }),
  security: loose({ ok: z.number().int(), missing: z.number().int(), na: z.number().int(), checks: z.array(loose({ id: z.string(), title: z.string(), status: z.enum(["ok", "missing", "n/a"]), evidence: z.array(loose({ file: z.string(), line: z.number().int(), text: z.string() })), hint: z.string() })) }),
  sbom: loose({ present: z.boolean(), path: z.string(), components: z.number().int().optional(), specVersion: z.string().optional(), timestamp: z.string().optional(), vulnerabilities: z.number().int().optional(), minimum: loose({ verdict: z.enum(["ready", "needs-work"]), missing: z.array(z.string()) }).optional(), vex: loose({ path: z.string(), present: z.boolean(), timestamp: z.string().optional(), vulnerabilities: z.number().int().optional(), states: z.record(z.string(), z.number().int()).optional() }).optional(), note: z.string() }),
  grades: loose({ migration: GradeResult, supplyChain: GradeResult }),
  operations: loose({ grade: z.string(), total: z.number().int(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), fail: z.number().int(), pass: z.number().int(), na: z.number().int(), failed: z.array(loose({ rule: z.string(), title: z.string(), severity: z.string(), findings: z.number().int() })), error: z.string().optional() }).optional(),
  // v1.24: 접근 통제 건수
  access: loose({ handlers: z.number().int(), writes: z.number().int(), writesWithoutCheck: z.number().int(), global: z.string(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), error: z.string().optional() }).optional(),
  privacy: loose({ tables: z.number().int(), columns: z.number().int(), uniqueIdTables: z.number().int(), high: z.number().int(), medium: z.number().int(), error: z.string().optional() }).optional(),
  // v1.25: 화면–쿼리–DB 정합성 건수
  consistency: loose({ errors: z.number().int(), warnings: z.number().int(), countPairs: z.number().int(), byKind: z.record(z.string(), z.number().int()), error: z.string().optional() }).optional(),
  mapper: loose({ errors: z.number().int(), warnings: z.number().int(), missing: z.number().int(), variantGaps: z.number().int(), namespaces: z.number().int(), statements: z.number().int(), byKind: z.record(z.string(), z.number().int()), error: z.string().optional() }).optional(),
  rehearsal: loose({ at: z.string(), afterAutomation: z.number().int().nullable(), afterPomAlignment: z.number().int().nullable(), projectUnchanged: z.boolean(), origin: z.string().nullable(), reapply: loose({ reapplied: z.number().int(), absorbed: z.number().int(), conflicts: z.number().int() }).optional(), checks: loose({ before: z.number().int(), after: z.number().int(), resolved: z.number().int(), new: z.number().int(), resolvedHigh: z.number().int(), newHigh: z.number().int() }).optional() }).optional(),
  notes: z.array(z.string()),
});
export const ReportOutput = loose({
  projectDir: z.string(),
  sections: z.array(z.enum(["components", "assessment"])),
  assessment: AssessmentOutput.optional(),
  outputPath: z.string().optional(),
  absolutePath: z.string().optional(),
  dryRun: z.boolean(),
  written: z.boolean(),
  bytes: z.number().int(),
  notes: z.array(z.string()),
});

// v0.38: reassemble_egovframe_components
// v1.29: 조치 전후 비교(리허설 checks · 재조립 impact)
const CheckItemSchema = loose({ fingerprint: z.string(), rule: z.string(), severity: z.enum(["high", "medium", "low"]), file: z.string(), line: z.number().int() });
const CheckDeltaSchema = loose({
  check: z.enum(["secure", "access", "privacy", "operations", "consistency"]), before: z.number().int(), after: z.number().int(), resolved: z.number().int(), new: z.number().int(), resolvedHigh: z.number().int(), newHigh: z.number().int(),
  resolvedItems: z.array(CheckItemSchema), newItems: z.array(CheckItemSchema), unresolved: z.record(z.string(), z.number().int()).optional(), error: z.string().optional(),
});
const CheckComparisonShape = { durationMs: z.number(), checks: z.array(CheckDeltaSchema), totals: loose({ before: z.number().int(), after: z.number().int(), resolved: z.number().int(), new: z.number().int(), resolvedHigh: z.number().int(), newHigh: z.number().int() }) };
const CheckComparisonSchema = loose(CheckComparisonShape);
const ImpactSchema = loose({ ...CheckComparisonShape, mode: z.enum(["preview", "applied"]), scopeFiles: z.number().int() });
// v1.30: 조립 호환 규칙 적용 내역
const CompatibilitySchema = loose({
  projectRte: z.string(), sourceTag: z.string().nullable(),
  applied: z.array(loose({ id: z.string(), components: z.array(z.string()), coordinates: z.array(loose({ from: z.string(), to: z.string() })), files: z.array(z.string()), reason: z.string() })),
  unmanaged: z.array(loose({ coordinate: z.string(), components: z.array(z.string()), version: z.string() })),
  notes: z.array(z.string()),
});
const ReassembleStateEnum = z.enum(["identical", "unchanged", "user-modified", "unverified", "new", "removed-unchanged", "removed-modified", "user-added"]);
export const ReassembleOutput = loose({
  impact: ImpactSchema.optional(),
  compatibility: CompatibilitySchema.optional(),
  projectDir: z.string(),
  dryRun: z.boolean(),
  target: loose({ tag: z.string(), commit: z.string().nullable() }),
  sourceEra: z.enum(["3.x", "4.x", "5.x", "unknown"]),
  origin: loose({ tag: z.string().nullable(), mode: z.enum(["auto", "fixed"]), candidates: z.array(loose({ tag: z.string(), matched: z.number().int(), total: z.number().int(), ratio: z.number() })) }),
  components: z.array(loose({ id: z.string(), name: z.string(), files: z.number().int(), summary: z.record(z.string(), z.number().int()) })),
  summary: z.record(z.string(), z.number().int()),
  actions: z.record(z.string(), z.number().int()),
  files: z.array(loose({ componentId: z.string(), path: z.string(), asset: z.string(), state: ReassembleStateEnum, action: z.enum(["keep", "replace", "add", "delete", "keep-reference"]), patch: z.string().optional() })),
  worklist: z.array(loose({ componentId: z.string(), path: z.string(), kind: z.enum(["reapply-patch", "removed-in-5x", "review-config", "unverified-replaced"]), detail: z.string(), patch: z.string().optional(), errors: z.number().int().optional() })),
  sql: z.array(z.string()),
  manifestUpdated: z.boolean(),
  backupDir: z.string().optional(),
  planPath: z.string().optional(),
  verify: loose({ ran: z.boolean(), success: z.boolean().nullable(), command: z.string().optional(), durationMs: z.number().optional(), errors: z.number().int(), inReassembled: z.number().int(), reason: z.string().optional() }).optional(),
  reapply: loose({ reapplied: z.number().int(), absorbed: z.number().int(), conflicts: z.number().int(), binary: z.number().int(), errors: z.number().int(), reverted: z.number().int(), entries: z.array(loose({ path: z.string(), componentId: z.string(), status: z.enum(["clean", "absorbed", "conflict", "binary", "error"]), conflicts: z.number().int(), reverted: z.boolean().optional(), errors: z.number().int().optional() })) }).optional(),
  notes: z.array(z.string()),
});

// v0.41: rehearse_egovframe_migration
const ErrorAnalysisSchema = loose({
  errors: z.number().int(), files: z.number().int(), missingPackage: z.number().int(), cascade: z.number().int(), other: z.number().int(),
  missingPackages: z.array(loose({ package: z.string(), direct: z.number().int(), cascade: z.number().int(), errors: z.number().int(), files: z.number().int(), hint: z.string().nullable() })),
  byDirectory: z.array(loose({ dir: z.string(), errors: z.number().int() })),
  linked: loose({ manual: z.number().int(), rules: z.number().int(), unlinked: z.number().int() }),
  capped: z.boolean(),
  topFiles: z.array(loose({ file: z.string(), errors: z.number().int(), sample: z.string() })),
});
const RehearsalPhaseSchema = loose({ ran: z.boolean(), success: z.boolean().nullable(), command: z.string().optional(), durationMs: z.number().optional(), timedOut: z.boolean().optional(), analysis: ErrorAnalysisSchema.optional(), reason: z.string().optional(), failureKind: z.enum(["compile", "test", "repository-unavailable", "timeout", "other"]).optional(), failureHint: z.string().optional(), attempts: z.number().int().optional() });
export const RehearseOutput = loose({
  checks: CheckComparisonSchema.optional(),
  projectDir: z.string(),
  buildTool: z.enum(["maven", "gradle"]).nullable(),
  startedAt: z.string(),
  workspace: loose({ path: z.string().nullable(), kept: z.boolean(), files: z.number().int(), bytes: z.number().int(), copyMs: z.number() }),
  original: loose({ files: z.number().int(), bytes: z.number().int(), sha256: z.string(), unchanged: z.boolean() }),
  steps: z.array(loose({ step: z.enum(["reassemble", "migrate", "verify", "align-pom"]), ran: z.boolean(), ok: z.boolean(), durationMs: z.number(), summary: z.string(), error: z.string().optional() })),
  reassemble: loose({ origin: z.string().nullable(), components: z.number().int(), actions: z.record(z.string(), z.number().int()), worklist: z.number().int(), reapply: loose({ reapplied: z.number().int(), absorbed: z.number().int(), conflicts: z.number().int(), binary: z.number().int(), reverted: z.number().int() }).optional() }).optional(),
  migrate: loose({ applied: loose({ items: z.number().int(), edits: z.number().int(), files: z.number().int() }), manualRemaining: z.number().int(), byKind: z.record(z.string(), z.number().int()) }).optional(),
  afterAutomation: RehearsalPhaseSchema.optional(),
  afterPomAlignment: RehearsalPhaseSchema.extend({ reference: z.string().optional(), parent: z.string().nullable().optional(), added: z.array(z.string()).optional(), versionsChanged: z.array(z.string()).optional(), scopesChanged: z.array(z.string()).optional(), propertiesSet: z.array(z.string()).optional(), propertiesRemoved: z.array(z.string()).optional(), patch: z.string().optional() }).optional(),
  worklist: z.array(loose({ kind: z.enum(["align-pom", "missing-package", "manual-item", "file"]), title: z.string(), errors: z.number().int(), detail: z.string() })),
  savedTo: z.string().optional(),
  notes: z.array(z.string()),
});

// v0.42: prepare_egovframe_offline_bundle
export const OfflineBundleOutput = loose({
  outputDir: z.string(),
  dryRun: z.boolean(),
  written: z.boolean(),
  items: z.array(loose({ kind: z.enum(["osv", "components", "template", "origin", "otel"]), id: z.string(), url: z.string(), path: z.string(), bytes: z.number().int().nullable(), sha256: z.string().nullable(), verified: z.boolean().nullable(), note: z.string().optional() })),
  origin: loose({ repository: z.string(), tags: z.number().int(), bytes: z.number().int(), path: z.string() }).optional(),
  totalBytes: z.number().int(),
  manifestPath: z.string().optional(),
  usage: z.array(z.string()),
  notes: z.array(z.string()),
});

// v1.7: fix_egovframe_secure_coding
const FixCount = { candidates: z.number().int(), fixed: z.number().int(), manual: z.number().int(), excluded: z.number().int() };
export const SecureFixOutput = loose({
  projectDir: z.string(),
  dryRun: z.boolean(),
  summary: loose({ ...FixCount, files: z.number().int() }),
  byRule: z.array(loose({ rule: z.string(), ...FixCount })),
  files: z.array(loose({ path: z.string(), rules: z.array(z.string()), edits: z.number().int(), changes: z.array(loose({ line: z.number().int(), before: z.string(), after: z.string() })) })),
  manual: z.array(loose({ rule: z.string(), file: z.string(), line: z.number().int(), code: z.string(), reason: z.string(), suggestion: z.string().optional() })),
  verify: loose({ before: z.number().int(), after: z.number().int(), removed: z.number().int(), expectedRemoved: z.number().int(), otherRulesUnchanged: z.boolean(), ok: z.boolean(), unexpected: z.array(z.string()) }),
  htmlTagFilter: z.string().nullable().optional(),
  backupDir: z.string().optional(),
  planPath: z.string().optional(),
  notes: z.array(z.string()),
});

// v1.9: fix_egovframe_dependencies
const DepsFixKind = z.enum(["parent", "unpin", "coordinate", "cve-bump"]);
const VulnCount = loose({ coordinates: z.number().int(), ids: z.number().int(), declarations: z.number().int() });
export const DepsFixOutput = loose({
  projectDir: z.string(),
  dryRun: z.boolean(),
  buildSystem: z.enum(["maven", "gradle", "unknown"]),
  kinds: z.array(DepsFixKind),
  target: z.string().nullable(),
  summary: loose({ actions: z.number().int(), manual: z.number().int(), files: z.number().int(), byKind: loose({ parent: z.number().int(), unpin: z.number().int(), coordinate: z.number().int(), "cve-bump": z.number().int() }) }),
  actions: z.array(loose({ kind: DepsFixKind, file: z.string(), line: z.number().int(), coordinate: z.string(), from: z.string(), to: z.string().nullable(), reason: z.string(), ids: z.array(z.string()).optional() })),
  manual: z.array(loose({ kind: z.string(), file: z.string(), line: z.number().int(), coordinate: z.string(), version: z.string().nullable(), reason: z.string(), ids: z.array(z.string()).optional() })),
  files: z.array(loose({ file: z.string(), items: z.number().int(), edits: z.number().int(), preview: z.array(loose({ line: z.number().int(), before: z.string(), after: z.string() })) })),
  vulnerabilities: loose({ before: VulnCount, after: VulnCount, predicted: z.boolean(), remaining: z.array(loose({ dependency: z.string(), version: z.string(), ids: z.array(z.string()) })) }).optional(),
  osvError: z.string().optional(),
  build: loose({ ran: z.boolean(), success: z.boolean().nullable(), command: z.string().optional(), durationMs: z.number().optional(), errors: z.number().int(), timedOut: z.boolean().optional(), reason: z.string().optional(), failureKind: z.string().optional(), failureHint: z.string().optional(), attempts: z.number().int().optional(), firstErrors: z.array(z.string()).optional(), logTail: z.string().optional() }).optional(),
  rolledBack: z.boolean().optional(),
  backupDir: z.string().optional(),
  planPath: z.string().optional(),
  notes: z.array(z.string()),
});

// v1.10: prepare_egovframe_database
const DbConn = loose({ database: z.string(), user: z.string(), passwordKey: z.string().nullable(), port: z.number().int(), host: z.string().nullable(), source: z.string().nullable() });
export const DatabaseOutput = loose({
  projectDir: z.string(),
  database: z.string(),
  dryRun: z.boolean(),
  databaseFrom: z.enum(["parameter", "project"]),
  sources: z.array(loose({ path: z.string(), kind: z.enum(["components", "full", "listed", "found"]), role: z.string().optional() })),
  supplemented: z.array(z.string()),
  outputs: z.array(loose({ path: z.string(), bytes: z.number().int(), status: z.enum(["create", "same", "written"]) })),
  statements: loose({ schema: z.number().int(), data: z.number().int(), comment: z.number().int(), duplicates: z.number().int(), skipped: z.number().int() }),
  tables: z.number().int(),
  views: z.number().int(),
  charsetFixed: z.number().int(),
  connection: DbConn,
  commands: loose({ bash: z.array(z.string()), cmd: z.array(z.string()) }),
  run: loose({
    ran: z.boolean(), ok: z.boolean(), image: z.string().optional(), container: z.string().optional(), kept: z.boolean().optional(), port: z.number().int().optional(), durationMs: z.number().optional(),
    errors: z.array(z.string()),
    tables: loose({ expected: z.number().int(), actual: z.number().int() }).optional(),
    rows: z.array(loose({ table: z.string(), expected: z.number().int(), actual: z.number().int() })).optional(),
    hangul: loose({ table: z.string(), column: z.string(), key: z.string(), expected: z.string(), ok: z.boolean(), actualHex: z.string().optional() }).optional(),
    reason: z.string().optional(), logTail: z.string().optional(),
  }).optional(),
  notes: z.array(z.string()),
});

// v1.11: verify_egovframe_startup
export const StartupOutput = loose({
  projectDir: z.string(),
  runtime: z.enum(["boot", "tomcat", "unknown"]),
  buildTool: z.enum(["maven", "gradle"]).nullable(),
  command: z.string(),
  port: z.number().int(),
  url: z.string().nullable(),
  success: z.boolean(),
  started: z.boolean(),
  startedInMs: z.number().optional(),
  durationMs: z.number(),
  http: loose({ url: z.string(), status: z.number().int().nullable(), ok: z.boolean() }).optional(),
  cause: loose({ kind: z.enum(["build", "repository-unavailable", "port-in-use", "driver-missing", "db-connection", "db-schema", "mapper-xml", "config-missing", "javax-namespace", "bean-creation", "http-error", "timeout", "other"]), summary: z.string(), bean: z.string().optional(), resource: z.string().optional(), line: z.number().int().optional(), jdbcUrl: z.string().optional(), driver: z.string().optional(), hint: z.string() }).optional(),
  chain: z.array(z.string()),
  tomcat: loose({ version: z.string(), home: z.string(), downloaded: z.boolean() }).optional(),
  build: loose({ ran: z.boolean(), success: z.boolean().nullable(), command: z.string().optional(), durationMs: z.number().optional(), errors: z.number().int(), failureKind: z.string().optional(), failureHint: z.string().optional() }).optional(),
  logTail: z.string(),
  notes: z.array(z.string()),
});

// v0.44: check_egovframe_secure_coding
const SecureSeverity = z.enum(["high", "medium", "low"]);
export const SecureCodingOutput = loose({
  rulePacks: rulePacksField,
  projectDir: z.string(),
  rulesVersion: loose({ surveyedAt: z.string(), rules: z.number().int(), source: z.string() }),
  filesScanned: z.number().int(),
  byTarget: z.record(z.string(), z.number().int()),
  summary: loose({ total: z.number().int(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), new: z.number().int().nullable(), suppressed: z.number().int() }),
  byRule: z.array(loose({ rule: z.string(), guideItem: z.string(), severity: SecureSeverity, count: z.number().int() })),
  byOrigin: z.record(z.string(), z.number().int()),
  byModule: z.array(loose({ module: z.string(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), total: z.number().int() })).optional(),
  findings: z.array(loose({ rule: z.string(), guideItem: z.string(), category: z.string(), cwe: z.number().int(), severity: SecureSeverity, file: z.string(), line: z.number().int(), column: z.number().int(), code: z.string(), message: z.string(), fix: z.string(), note: z.string().optional(), origin: z.enum(["component", "component-modified", "component-unmanaged", "project", "test"]), component: z.string().optional(), fingerprint: z.string(), isNew: z.boolean().optional(), flow: loose({ status: z.enum(["tainted", "constant", "unknown"]), method: z.string(), path: z.array(loose({ line: z.number().int(), code: z.string(), step: z.string() })), detected: z.boolean().optional() }).optional() })),
  truncated: z.boolean(),
  suppressions: loose({ applied: z.number().int(), invalid: z.array(z.string()), file: z.string().nullable() }),
  baseline: loose({ path: z.string(), findings: z.number().int(), resolved: z.number().int() }).optional(),
  sarif: loose({ path: z.string(), written: z.boolean(), overwritten: z.boolean(), results: z.number().int() }).optional(),
  dataFlow: loose({ enabled: z.boolean(), tainted: z.number().int(), constant: z.number().int(), unknown: z.number().int(), detected: z.number().int() }).optional(),
  htmlTagFilter: z.string().nullable().optional(),
  notes: z.array(z.string()),
  disclaimer: z.string(),
});

// v0.45: generate_egovframe_deploy
export const DeployOutput = loose({
  projectDir: z.string(),
  supported: z.boolean(),
  unsupported: loose({ id: z.string(), reason: z.string() }).optional(),
  profile: loose({
    appName: z.string(), version: z.string(), buildTool: z.enum(["maven", "gradle"]), wrapper: z.boolean(), packaging: z.enum(["war", "jar"]), runtime: z.enum(["tomcat", "boot"]),
    web: z.boolean(), actuator: z.boolean(), tomcat: z.enum(["10.1", "11.0"]), port: z.number().int(), contextPath: z.string(), liveness: z.string(), readiness: z.string(),
    // v1.22: add_ai_components(base="rte-ai") 조립물이 있을 때
    ai: loose({ stack: z.enum(["spring-ai", "langchain4j"]), search: z.enum(["dense", "hybrid"]) }).optional(),
    db: loose({ type: z.string(), inject: z.enum(["env", "file", "none"]), file: z.string(), url: z.string().nullable(), user: z.string().nullable(), host: z.string().nullable(), port: z.number().int().nullable(), database: z.string().nullable(), service: z.enum(["container", "external"]), initScripts: z.array(z.string()) }).nullable(),
  }).optional(),
  dryRun: z.boolean(),
  written: z.boolean(),
  files: z.array(loose({ path: z.string(), target: z.enum(["docker", "compose", "k8s"]), bytes: z.number().int(), content: z.string().optional() })),
  usage: z.array(z.string()),
  notes: z.array(z.string()),
  // v0.47: 멀티 모듈 작업공간
  workspace: loose({ kind: z.string(), appName: z.string(), services: z.array(loose({ name: z.string(), module: z.string(), runtime: z.string(), port: z.number().int(), web: z.boolean(), ownDockerfile: z.boolean(), image: z.string(), env: z.array(z.string()), dependsOn: z.array(z.string()) })), infra: z.array(loose({ name: z.string(), image: z.string() })), skipped: z.array(loose({ module: z.string(), reason: z.string() })), unresolved: z.array(loose({ service: z.string(), key: z.string(), value: z.string() })) }).optional(),
});

// v1.1: prepare_egovframe_delivery (만들기·verify 두 모양을 한 스키마로 — mode 로 구분)
const DeliveryItemSchema = loose({ id: z.enum(["assessment", "dependencies", "sbom", "sbom-check", "secure-coding", "deploy", "map", "privacy", "access", "build"]), label: z.string(), status: z.enum(["ok", "failed", "skipped"]), durationMs: z.number().int(), files: z.array(z.string()), summary: z.record(z.string(), z.unknown()), error: z.string().optional() });
export const DeliveryOutput = loose({
  mode: z.enum(["prepare", "verify"]),
  projectDir: z.string().optional(),
  outputDir: z.string(),
  dryRun: z.boolean().optional(),
  written: z.boolean().optional(),
  include: z.array(z.string()).optional(),
  items: z.array(DeliveryItemSchema).optional(),
  files: z.number().int().optional(),
  bytes: z.number().int().optional(),
  rootHash: z.string().nullable().optional(),
  manifestPath: z.string().optional(),
  zipPath: z.string().optional(),
  diff: loose({ previousDir: z.string(), changed: z.boolean(), skipped: z.array(z.string()) }).optional(),
  verify: loose({ ok: z.boolean(), verified: z.number().int(), mismatched: z.array(loose({ path: z.string(), expected: z.string(), actual: z.string() })), missing: z.array(z.string()), extra: z.array(z.string()), rootHashMatches: z.boolean().nullable(), manifest: loose({ createdAt: z.string(), tool: z.string(), rootHash: z.string(), files: z.number().int(), items: z.number().int() }).nullable() }).optional(),
  notes: z.array(z.string()),
});

// v1.13: externalize_egovframe_config
export const ExternalizeOutput = loose({
  projectDir: z.string(),
  dryRun: z.boolean(),
  mode: z.enum(["auto", "env", "crypto"]),
  runtime: z.enum(["boot", "tomcat", "unknown"]),
  findings: z.array(loose({ file: z.string(), line: z.number().int(), key: z.string(), kind: z.enum(["db-password", "crypto-key", "file-crypto-key", "secret"]), format: z.enum(["properties", "yaml", "xml"]), masked: z.string(), action: z.enum(["env", "crypto-path", "manual", "encrypted"]), envName: z.string().optional(), reason: z.string().optional(), directReaders: z.array(z.string()) })),
  summary: loose({ found: z.number().int(), env: z.number().int(), cryptoPath: z.number().int(), encrypted: z.number().int(), manual: z.number().int(), files: z.number().int() }),
  files: z.array(loose({ path: z.string(), changes: z.array(loose({ line: z.number().int(), before: z.string(), after: z.string() })) })),
  env: z.array(loose({ name: z.string(), keys: z.array(z.string()), example: z.string() })),
  generated: z.array(z.string()),
  deployUpdated: z.array(z.string()),
  manual: z.array(loose({ file: z.string(), line: z.number().int(), key: z.string(), reason: z.string() })),
  secureCoding: loose({ rule: z.string(), before: z.number().int(), after: z.number().int().nullable() }),
  verify: loose({ ran: z.boolean(), success: z.boolean().nullable(), cause: StartupOutput.shape.cause, durationMs: z.number().int(), env: z.array(z.string()) }).optional(),
  rolledBack: z.boolean().optional(),
  backupDir: z.string().optional(),
  planPath: z.string().optional(),
  notes: z.array(z.string()),
});

// v1.14: map_egovframe_project
const MapNodeSchema = loose({ id: z.string(), type: z.enum(["table", "mapper", "class", "url", "view"]), name: z.string(), file: z.string().optional(), files: z.array(z.string()).optional(), role: z.enum(["controller", "service", "service-impl", "dao", "mapper-interface", "other"]).optional(), component: z.string().optional(), module: z.string().optional(), count: z.number().int().optional() });
export const ProjectMapOutput = loose({
  projectDir: z.string(),
  generatedAt: z.string(),
  durationMs: z.number().int(),
  nodes: z.array(MapNodeSchema),
  edges: z.array(loose({ from: z.string(), to: z.string(), kind: z.enum(["reads", "writes", "calls", "injects", "implements", "maps", "renders", "links"]), detail: z.string().optional() })),
  statements: z.array(loose({ namespace: z.string(), id: z.string(), kind: z.enum(["select", "insert", "update", "delete"]), tables: z.array(z.string()), unresolved: z.number().int(), file: z.string(), line: z.number().int() })),
  summary: loose({ files: loose({ java: z.number().int(), mapperXml: z.number().int(), views: z.number().int() }), tables: z.number().int(), mappers: z.number().int(), statements: z.number().int(), classes: z.record(z.string(), z.number().int()), urls: z.number().int(), views: z.number().int(), unresolvedStatements: z.number().int(), unresolvedViews: z.number().int(), orphanMappers: z.number().int(), orphanStatements: z.number().int(), controllersWithoutUrl: z.number().int(), unreferencedTables: z.number().int(), unresolvedRate: z.number(), modules: z.array(z.string()) }),
  orphans: loose({ mappers: z.array(z.string()), statements: z.array(z.string()), controllersWithoutUrl: z.array(z.string()), unreferencedTables: z.array(z.string()) }),
  componentTables: z.array(loose({ component: z.string(), tables: z.number().int(), referenced: z.number().int() })),
  impact: loose({ start: MapNodeSchema, direction: z.enum(["upstream", "downstream", "both"]), nodes: z.array(loose({ node: MapNodeSchema, distance: z.number().int(), via: z.string() })), byType: z.record(z.string(), z.number().int()) }).optional(),
  handover: loose({ screens: z.array(loose({ url: z.string(), method: z.string(), controller: z.string(), views: z.array(z.string()), component: z.string().optional() })), programs: z.array(loose({ controller: z.string(), services: z.array(z.string()), daos: z.array(z.string()), mappers: z.array(z.string()), component: z.string().optional() })), dbAccess: z.array(loose({ table: z.string(), C: z.array(z.string()), R: z.array(z.string()), U: z.array(z.string()), D: z.array(z.string()) })) }).optional(),
  notes: z.array(z.string()),
});

// v1.21: check_egovframe_privacy
const PGradeP = z.enum(["unique-id", "credential", "financial", "general"]);
export const PrivacyOutput = loose({
  rulePacks: rulePacksField,
  projectDir: z.string(),
  rulesVersion: loose({ surveyedAt: z.string(), items: z.number().int() }),
  durationMs: z.number(),
  columns: z.array(loose({ table: z.string(), column: z.string(), item: z.string(), label: z.string(), grade: PGradeP, source: z.enum(["ddl", "mapper"]), file: z.string(), line: z.number().int() })),
  flows: z.array(loose({ table: z.string(), items: z.array(z.string()), grades: z.array(PGradeP), read: z.number().int(), write: z.number().int(), daos: z.array(z.string()), services: z.array(z.string()), controllers: z.array(z.string()), urls: z.array(z.string()), views: z.array(z.string()) })),
  findings: z.array(loose({ kind: z.enum(["plaintext-storage", "screen-exposure", "log-exposure"]), severity: z.enum(["high", "medium"]), item: z.string(), label: z.string(), grade: PGradeP, file: z.string(), line: z.number().int(), code: z.string(), message: z.string(), evidence: z.string(), table: z.string().optional(), column: z.string().optional(), variants: z.number().int().optional(), fingerprint: z.string().optional(), isNew: z.boolean().optional() })),
  summary: loose({ tables: z.number().int(), columns: z.number().int(), items: z.number().int(), byGrade: z.record(z.string(), z.number().int()), uniqueIdTables: z.number().int(), high: z.number().int(), medium: z.number().int(), suppressed: z.number().int(), ddlFiles: z.number().int(), mapperStatements: z.number().int(), new: NewCount }),
  baseline: BaselineField,
  ignoreFile: z.string().nullable(),
  invalidIgnores: z.array(z.string()),
  notes: z.array(z.string()),
});

// v1.15: check_egovframe_operations
const OpsSev = z.enum(["high", "medium", "low"]);
export const OperationsOutput = loose({
  rulePacks: rulePacksField,
  projectDir: z.string(),
  rulesVersion: loose({ surveyedAt: z.string(), rules: z.number().int() }),
  runtime: z.enum(["boot", "classic", "unknown"]),
  configSet: loose({ properties: z.array(z.string()), profile: z.string().nullable(), excludedProfiles: z.array(z.string()) }),
  filesScanned: z.number().int(),
  findings: z.array(loose({ rule: z.string(), category: z.string(), severity: OpsSev, title: z.string(), file: z.string(), line: z.number().int(), code: z.string(), message: z.string(), fix: z.string(), basis: z.string(), suggestion: z.string().optional(), fingerprint: z.string().optional(), isNew: z.boolean().optional() })),
  rules: z.array(loose({ rule: z.string(), category: z.string(), severity: OpsSev, title: z.string(), status: z.enum(["pass", "fail", "n/a"]), findings: z.number().int() })),
  summary: loose({ total: z.number().int(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), suppressed: z.number().int(), pass: z.number().int(), fail: z.number().int(), na: z.number().int(), new: NewCount }),
  baseline: BaselineField,
  grade: loose({ grade: z.enum(["A", "B", "C", "D"]), formula: z.string() }),
  ignoreFile: z.string().nullable(),
  invalidIgnores: z.array(z.string()),
  notes: z.array(z.string()),
});

// v1.17: summarize_egovframe_portfolio
const PGrade = z.string().nullable();
// v1.24: check_egovframe_access
const AccessLevelSchema = z.enum(["none", "login", "role", "owner"]);
const AccessActionSchema = z.enum(["create", "update", "delete", "read", "other"]);
export const AccessOutput = loose({
  projectDir: z.string(),
  rulesVersion: loose({ surveyedAt: z.string() }),
  durationMs: z.number().int(),
  global: loose({ kind: z.enum(["spring-security", "egov-security", "interceptor", "none"]), file: z.string().nullable(), protect: z.array(z.string()), exclude: z.array(z.string()), note: z.string() }),
  handlers: z.array(loose({ file: z.string(), line: z.number().int(), controller: z.string(), method: z.string(), urls: z.array(z.string()), http: z.array(z.string()), action: AccessActionSchema, level: AccessLevelSchema, evidence: z.array(z.string()), globalLogin: z.boolean().nullable(), ownerData: z.boolean() })),
  findings: z.array(loose({ kind: z.enum(["unprotected-write", "sibling-mismatch", "missing-ownership", "unprotected-detail"]), severity: z.enum(["high", "medium", "low"]), file: z.string(), line: z.number().int(), controller: z.string(), method: z.string(), url: z.string(), action: AccessActionSchema, level: AccessLevelSchema, message: z.string(), fix: z.string(), sibling: loose({ method: z.string(), level: AccessLevelSchema, line: z.number().int() }).optional(), fingerprint: z.string().optional(), isNew: z.boolean().optional() })),
  summary: loose({ controllers: z.number().int(), handlers: z.number().int(), byLevel: z.record(z.string(), z.number().int()), byAction: z.record(z.string(), z.number().int()), writes: z.number().int(), writesWithoutCheck: z.number().int(), high: z.number().int(), medium: z.number().int(), low: z.number().int(), suppressed: z.number().int(), new: NewCount }),
  baseline: BaselineField,
  ignoreFile: z.string().nullable(),
  invalidIgnores: z.array(z.string()),
  rulePacks: rulePacksField,
  notes: z.array(z.string()),
});

// v1.23: list_egovframe_rules
export const RuleListOutput = loose({
  rulePacks: z.array(RulePackInfoSchema),
  summary: loose({ total: z.number().int(), bundled: z.number().int(), fromPacks: z.number().int(), disabled: z.number().int(), byTool: z.record(z.string(), z.number().int()) }),
  rules: z.array(loose({ tool: z.enum(["secureCoding", "operations", "dependencies", "privacy", "access"]), id: z.string(), severity: z.string().nullable(), title: z.string(), source: z.string(), status: z.enum(["active", "disabled"]) })),
  notes: z.array(z.string()),
});

export const PortfolioOutput = loose({
  org: z.string().nullable(),
  generatedAt: z.string(),
  rows: z.array(loose({ name: z.string(), input: z.string(), source: z.enum(["project", "delivery", "ci-artifact"]).nullable(), assessedAt: z.string().nullable(), owner: z.string().optional(), rteVersion: z.string().nullable(), era: z.string().nullable(), buildSystem: z.string().nullable(), migration: PGrade, supplyChain: PGrade, operations: PGrade, manual: z.number().int().nullable(), vulnerableDependencies: z.number().int().nullable(), vulnerabilityIds: z.number().int().nullable(), outdated: z.number().int().nullable(), secureHigh: z.number().int().nullable(), secureMedium: z.number().int().nullable(), components: z.number().int().nullable(), change: loose({ migration: z.string().optional(), supplyChain: z.string().optional(), operations: z.string().optional(), vulnerabilityIds: z.number().int().optional(), new: z.boolean().optional() }).optional(), error: z.string().optional() })),
  summary: loose({ projects: z.number().int(), failed: z.number().int(), bySource: z.record(z.string(), z.number().int()), era: z.record(z.string(), z.number().int()), migration: z.record(z.string(), z.number().int()), supplyChain: z.record(z.string(), z.number().int()), operations: z.record(z.string(), z.number().int()), vulnerableProjects: z.number().int(), vulnerabilityIds: z.number().int(), secureHigh: z.number().int() }),
  top: loose({ vulnerableCoordinates: z.array(loose({ dependency: z.string(), projects: z.number().int(), ids: z.array(z.string()) })), secureRules: z.array(loose({ rule: z.string(), guideItem: z.string(), projects: z.number().int(), findings: z.number().int() })), operationsRules: z.array(loose({ rule: z.string(), title: z.string(), projects: z.number().int() })) }),
  filter: z.string().nullable(),
  previous: loose({ path: z.string(), generatedAt: z.string().nullable(), removed: z.array(z.string()) }).nullable(),
  written: z.array(z.string()).optional(),
  notes: z.array(z.string()),
});

export const OUTPUT_SCHEMAS = {
  diagnose_egovframe_project: DiagnoseOutput,
  validate_egovframe_project: ValidateOutput,
  migrate_egovframe_project: MigrateOutput,
  check_egovframe_dependencies: DependenciesOutput,
  diagnose_egovframe_network: NetworkOutput,
  generate_egovframe_sbom: SbomOutput,
  check_egovframe_sbom: SbomCheckOutput,
  check_egovframe_secure_coding: SecureCodingOutput,
  fix_egovframe_secure_coding: SecureFixOutput,
  fix_egovframe_dependencies: DepsFixOutput,
  prepare_egovframe_database: DatabaseOutput,
  verify_egovframe_startup: StartupOutput,
  externalize_egovframe_config: ExternalizeOutput,
  map_egovframe_project: ProjectMapOutput,
  check_egovframe_operations: OperationsOutput,
  check_egovframe_privacy: PrivacyOutput,
  list_egovframe_rules: RuleListOutput,
  check_egovframe_access: AccessOutput,
  summarize_egovframe_portfolio: PortfolioOutput,
  generate_egovframe_deploy: DeployOutput,
  rehearse_egovframe_migration: RehearseOutput,
  prepare_egovframe_offline_bundle: OfflineBundleOutput,
  prepare_egovframe_delivery: DeliveryOutput,
  generate_egovframe_report: ReportOutput,
  reassemble_egovframe_components: ReassembleOutput,
} as const;
export type StructuredToolName = keyof typeof OUTPUT_SCHEMAS;
