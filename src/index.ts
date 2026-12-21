#!/usr/bin/env node
/**
 * egovframe-scaffold-mcp — 전자정부 표준프레임워크 프로젝트 스캐폴딩·조립·진단 MCP 서버
 *
 * eGovFramework/egovframe-common-components#1120 제안의 개념 증명 구현입니다.
 *
 * 이 파일은 (1) 실행 진입점(stdio 서버 기동)과 (2) 라이브러리 공개 API 재수출만 담당합니다.
 * 구현은 도메인별 모듈에 있습니다.
 *
 *   server.ts      MCP tools·resources·prompts 등록
 *   project.ts     프로젝트 생성           components.ts  공통컴포넌트 조립·제거
 *   catalog.ts     카탈로그 로드·검색      manifest.ts    설치 매니페스트
 *   ai.ts          AI RAG 계층 조립        recipes.ts     레시피 조립
 *   validate.ts    무결성 진단             diagnose.ts    기존 프로젝트 진단·리포트
 *   upgrade.ts     3-way 업그레이드        explain.ts     컴포넌트 설명
 *   guide.ts       가이드 문서 조회·검색   ci-config.ts   CI 설정 생성(GitHub·GitLab·Jenkins)
 *   template-catalog.ts  공식 템플릿 통합 카탈로그·upstream 대조
 *   config-generator.ts  설정 파일 생성(Initializr 템플릿 동봉)
 *   crud.ts · catalog-sync.ts · build-runner.ts · test-runner.ts
 *   file-transaction.ts · allowed-roots.ts · shared.ts
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildServer } from "./server.js";

// ── 공개 API — 모듈 분리 전과 동일한 표면을 유지한다 ──
export { DOWNLOAD_TIMEOUT_MS, COMPONENTS_DOWNLOAD_TIMEOUT_MS, fetchWithTimeout } from "./shared.js";
export { TEMPLATES, GLOBALS_PROPS_REL, DB_TYPES, INITIALIZR_REPO, INITIALIZR_COMMIT, archiveDownloadUrl, applyPomPlaceholders, isGlobalsPropertiesPath, customizePomCoordinates, createProject, alignPom, selectTemplatePin } from "./project.js";
export type { CreateOptions, CreateResult, TemplateArchive, TemplateDefinition, TemplatePin, SelectedTemplatePin } from "./project.js";
export { loadCatalog, resolveComponents, searchComponents } from "./catalog.js";
export type { CatalogComponent, Catalog, SearchResult } from "./catalog.js";
export { MANIFEST_FILE, readManifest } from "./manifest.js";
export type { ManifestEntry, Manifest } from "./manifest.js";
export { addRteAiComponents, resolveAiBase, bootParentVersion, findBootApplicationPackage, AI_RTE_FORMATS, AI_RTE_COMPONENT_IDS, AI_RTE_MIN_PARENT, AI_RTE_SEARCH, detectAiAccessControl } from "./ai-rte.js";
export type { AiRteSearch, AiAccessControl } from "./ai-rte.js";
export { AI_STACKS, loadAiCatalog, planAiComponents, findProjectDependenciesClose, AI_POM_BACKUP, addAiComponents, stripAiPomAdditions } from "./ai.js";
export type { AiMavenDependency, AiCopyGroup, AiComponent, AiCatalog, AddAiComponentsOptions, AiPlanResult, AddAiResult } from "./ai.js";
export { ECC_DB_TYPES, addComponents, removeComponents, buildComponentSqlPlan } from "./components.js";
export type { AddComponentsOptions, AddComponentsResult, RemoveOptions, RemoveFileState, RemoveFilePlan, RemoveResult } from "./components.js";
export { resolveConfigPlaceholders, collectAiChecks, validateProject } from "./validate.js";
export type { ValidateResult } from "./validate.js";
export { DOCS_REPO, GUIDE_MAX_CHARS, getGuide, searchDocs } from "./guide.js";
export type { GuideResult, DocHit } from "./guide.js";
export { loadRecipes, applyRecipe } from "./recipes.js";
export type { Recipe, ApplyRecipeOptions, ApplyRecipeResult } from "./recipes.js";
export { diagnoseProject, generateReport } from "./diagnose.js";
export type { DiagnoseResult } from "./diagnose.js";
export { REMOVED_API_KINDS, ERA_POINTS, MIGRATION_RUBRIC, SUPPLY_CHAIN_RUBRIC, pointsFor, gradeFor, describeScale, computeGrade, groupManualItems, actionFor, kindLabel, assessProject, renderAssessmentMarkdown } from "./assessment.js";
export type { Grade, Band, RubricFactor, Rubric, GradeFactorResult, GradeResult, AssessmentOptions, AssessmentAction, AssessmentResult } from "./assessment.js";
export { REPORT_SECTIONS, generateProjectReport } from "./report.js";
export type { ReportSection, ReportOptions, ReportResult } from "./report.js";
export { classifyUpgrade, upgradeProject } from "./upgrade.js";
export type { UpgradeClass, UpgradeItem, UpgradeResult, UpgradeOptions } from "./upgrade.js";
export { explainComponent } from "./explain.js";
export type { ComponentExplain } from "./explain.js";
export { CI_JDK_RE, CI_FAIL_ON_RE, CI_NPM_REGISTRY_RE, CI_BUNDLE_PATH_RE, CI_SUPPLIER_RE, CI_PATHS, validateCiJdk, jdkMajor, ciEnvEntries, ciMavenGoals, ciMirrorWriteCommand, ciMavenBashRetry, ciMavenShRetry, jenkinsMavenRetryFunction, CI_MAVEN_LOG, CI_MAVEN_ATTEMPTS, supplyChainCommands, supplyChainJobYaml, generateCiYaml, generateGitlabCi, generateJenkinsfile, generateCiConfig } from "./ci-config.js";
export type { CiResult, CiPlatform, CiSupplyChainOptions, CiEnvOptions, GenerateCiOptions } from "./ci-config.js";
export { cdxToSpdx, spdxToCdx, isSpdxDocument, spdxAgent, spdxTimestamp, SPDX_VERSION, DEFAULT_SPDX_PATH } from "./spdx.js";
export type { SpdxDocument, SpdxPackage, SpdxRelationship } from "./spdx.js";
export { SERVER_VERSION, buildServer } from "./server.js";
export { CRUD_JAVA_TYPES, CRUD_PROFILES, generateCrud, PAGING_STYLE, detectDbType, detectJdbcDialect } from "./crud.js";
export { parseCreateTable, splitTopLevel, stripSqlComments, mapSqlType, chooseBackslashMode } from "./ddl.js";
export type { ParsedDdl } from "./ddl.js";
export type { CrudFieldInput, GenerateCrudOptions, GenerateCrudResult, CrudPaging } from "./crud.js";
export { inspectCatalogArchive, syncCatalog } from "./catalog-sync.js";
export type { ArchiveInspection, CatalogSyncOptions, CatalogSyncResult } from "./catalog-sync.js";
export { ProjectFileTransaction, TransactionError, withDirectoryTransaction, withFileTransaction } from "./file-transaction.js";
export type { RollbackFailure, RollbackReport } from "./file-transaction.js";
export { ALLOWED_ROOTS_ENV, AllowedRootsError, assertPathAllowed, describeAllowedRoots, enforceAllowedRoots, loadAllowedRoots } from "./allowed-roots.js";
export { detectBuildToolAt, resolveGoals, resolveCommand, parseBuildErrors, capOutput, defaultRunner, killProcessTree, KILL_GRACE_MS, runBuild, runWithTransientRetry, failureFields, failureSummary, refreshArgs, TRANSIENT_RETRY_DELAY_MS } from "./build-runner.js";
// v1.6: 원격 저장소 일시 장애 내성
export { MAVEN_RETRY_FLAGS, MAVEN_MIRROR_RE, MAVEN_MIRROR_ENV, CI_MIRROR_SETTINGS, TRANSIENT_CONTEXT, TRANSIENT_CAUSE, validateMavenMirror, mavenMirrorSettings, findRepositoryFailure, classifyFailure, repositoryFailureHint, mavenResilienceEnv, shellTransientTest } from "./maven-resilience.js";
export type { FailureKind, RepositoryFailure } from "./maven-resilience.js";
export type { BuildTool, BuildGoal, BuildError, ResolvedCommand, Runner, RunnerResult, BuildRunResult } from "./build-runner.js";
export { reportDirFor, resolveTestArgs, validateTestFilter, locateInStack, parseJUnitXml, snapshotReports, readJUnitReports, summarizeReports, runTests } from "./test-runner.js";
export type { TestOutcome, TestCaseResult, TestSuiteResult, TestSummary, TestRunResult, ParsedReport } from "./test-runner.js";
export { loadTemplateCatalog, syncTemplateCatalog, diffProjects, normalizeInitializrProjects, parseLfsPointer } from "./template-catalog.js";
export { DRIFT_TIMEOUT_MS, tagVersion, parseTagList, newerTagsThan, tagStage, compareReleaseTags, parseGitRefs, gitRefsUrl, fetchGitRefs, candidateVersions, checkCatalogDrift, renderCatalogDriftLines } from "./catalog-drift.js";
export { CONFIG_FORMATS, CONFIG_EXTENSIONS, loadConfigCatalog, getConfigTemplate, describeConfigTemplates, validateConfigFields, buildConfigContext, renderConfig, resolveFileName, defaultOutputDir, generateConfig, templateSha256 } from "./config-generator.js";
export type { ConfigFormat, ConfigTemplateEntry, ConfigCatalog, GenerateConfigOptions, GenerateConfigResult, ConfigFieldValidation } from "./config-generator.js";
export { RTE_VERSION_PROPERTY, loadMigrationRules, migrateProject, renderMigrationMarkdown, classifyRteToken, classifyComponentToken, classifyJavaxPackage, versionBelow, applyTextEdits, applyMigration, renderMigrationApplyMarkdown, linkBuildError, verifyMigration, renderMigrationVerifyMarkdown } from "./migrate.js";
export type { MigrationRules, MigrationItem, MigrationKind, MigrationAction, MigrateResult, MigrateOptions, SourceEra, TextEdit, ApplyOptions, ApplyFilePlan, MigrateApplyResult, VerifyOptions, VerifyLink, VerifyWorkItem, MigrateVerifyResult } from "./migrate.js";
export { loadDependencyBaseline, newerBaselines, BASELINE_FILES, isEgovRebuild, osvVersion, classifyDependency, checkDependencies, renderDependencyMarkdown, defaultOsvQuery, managedVersionIn, managedAlternative, parentImportsBomFor, mavenLocalRepository, staleLocalPoms } from "./dependencies.js";
export type { DependencyBaseline, BaselineManaged, DependencyStatus, DependencyFinding, SecurityCheck, Vulnerability, ParentInfo, CheckDependenciesResult, CheckDependenciesOptions, OsvQuery } from "./dependencies.js";
export { NETWORK_HOSTS, classifyNetworkError, diagnoseNetwork, networkHint, renderNetworkMarkdown } from "./network.js";
export type { NetworkHost, NetworkErrorKind, HostProbe, ProxyEnv, NetworkDiagnosis, NetworkOptions } from "./network.js";
export { collectAgentsFacts, renderAgentsMd, generateAgentsMd } from "./agents-md.js";
export type { AgentsLang, AgentsMdOptions, AgentsMdResult, AgentsFacts } from "./agents-md.js";
export { LANG_ENV, TOOL_DESCRIPTIONS_EN, resolveToolLang, toolDescription } from "./i18n.js";
export type { ToolLang } from "./i18n.js";
export { TOOL_META, READ_ONLY_TOOLS, DESTRUCTIVE_TOOLS, toolTitle, toolAnnotations } from "./tool-meta.js";
export type { ToolMeta, ToolAnnotationsLite } from "./tool-meta.js";
export { OUTPUT_SCHEMAS, DiagnoseOutput, ValidateOutput, MigrateOutput, DependenciesOutput, NetworkOutput } from "./output-schemas.js";
export type { StructuredToolName } from "./output-schemas.js";
export type {
  TemplateCatalog,
  UnifiedProject,
  McpOnlyTemplate,
  ConfigWizardCategory,
  TemplateCatalogCoverage,
  TemplateDriftEntry,
  TemplateSyncOptions,
  TemplateSyncResult,
  TemplateArchivePin,
  TemplateArchiveDrift,
  ConfigTemplateDrift,
} from "./template-catalog.js";

/**
 * 이 파일이 실행 진입점인지 판정한다.
 *
 * POSIX 에서 npm 은 bin 을 `node_modules/.bin/egovframe-scaffold-mcp → dist/index.js` symlink 로 만들기 때문에
 * `process.argv[1]` 은 symlink 경로(확장자·파일명이 다름)다. 파일명 끝을 비교하면 `npx egovframe-scaffold-mcp`
 * 실행 시 진입점이 아니라고 판단해 서버를 띄우지 않고 조용히 종료하므로, 양쪽 모두 realpath 로 풀어 비교한다.
 */
export function isMainModule(argv1: string | undefined = process.argv[1], moduleUrl: string = import.meta.url): boolean {
  if (!argv1) return false;
  try {
    const entry = fs.realpathSync(argv1);
    const self = fs.realpathSync(fileURLToPath(moduleUrl));
    return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
  } catch {
    return false;
  }
}

const isMain = isMainModule();
if (isMain) {
  const cliArgs = process.argv.slice(2);
  if (cliArgs.length > 0) {
    // v0.39: 명령이 있으면 CLI 로 한 번 실행하고 종료(인자 없는 실행은 그대로 stdio 서버)
    const { runCli } = await import("./cli.js");
    process.exitCode = await runCli(cliArgs);
  } else {
    const server = buildServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("egovframe-scaffold-mcp: stdio에서 대기 중");
  }
}
// v0.36 — 해석된 의존성 트리
export { MAVEN_DEPENDENCY_PLUGIN, parseMavenCoord, parseMavenTree, parseGradleTree, dedupeArtifacts, treeCommand, resolveDependencyTree } from "./dependency-tree.js";
export { CYCLONEDX_MAVEN_PLUGIN, CYCLONEDX_SPEC_VERSION, DEFAULT_SBOM_PATH, resolveOutputPath, resolveSbomOutputPath, sbomCommand, purlOf, pomIdentity, applySbomMetadata, fillComponentSuppliers, parentKindOf, buildBomFromTree, enrichBom, attachVulnerabilities, generateSbom, renderSbomMarkdown } from "./sbom.js";
export { DEFAULT_VEX_PATH, loadSbomRules, valuesAt, parseMavenPurl, coordinateOf, supplierFor, checkMinimumElements, recheckSbom, diffSboms, bomLink, mergeVex, checkSbom, renderSbomCheckMarkdown } from "./sbom-check.js";
export type { SbomRules, SbomElementRule, MinimumElementsReport, RecheckResult, SbomDiff, VexDocument, VexMergeResult, CheckSbomOptions, CheckSbomResult } from "./sbom-check.js";
export { REHEARSAL_STEPS, JAVAC_MAX_ERRORS, fingerprintTree, copyProject, mainDependencies, alignPomToReference, missingPackageOf, packageHint, analyzeErrors, rehearsalRecordPath, readRehearsalRecord, rehearseMigration, renderRehearsalMarkdown } from "./rehearse.js";
export type { RehearsalStep, PomAlignment, ErrorAnalysis, RehearseOptions, RehearseResult } from "./rehearse.js";
export { COMPARE_CHECKS, snapshotChecks, compareSnapshots, compareProjects, totalsOf, previewImpact, appliedImpact, renderComparisonLines, renderImpactLines } from "./check-compare.js";
export type { CompareCheck, CheckItem, CheckSnapshot, CheckDelta, CheckComparison, UnresolvedReason, ImpactFile, CheckImpact } from "./check-compare.js";
export { BUNDLE_ENV, BUNDLE_MANIFEST, OSV_MAVEN_DUMP_URL, BUNDLE_MAX_AGE_DAYS, BUNDLE_INCLUDES, loadBundle, resetBundleCache, readBundleFile, bundleResponseFor, bundleOriginDir, compareMavenVersions, buildOsvIndex, inOsvRange, queryOsvIndex, bundleOsv, bundleOsvQuery, osvProvenanceNote, bundleSources, prepareOfflineBundle, renderBundleMarkdown } from "./offline-bundle.js";
export type { BundleManifest, BundleFile, PrepareBundleOptions, PrepareBundleResult } from "./offline-bundle.js";
export { bundleTemplateList, prepareEgovframeOfflineBundle } from "./offline-bundle-plan.js";
export { COMPONENTS_REPOSITORY, gitBlobId, blobIdsOf, tagVersionKey, compareTags, defaultCacheDir, GitOriginSource, MemoryOriginSource } from "./component-origin.js";
export type { OriginSource } from "./component-origin.js";
export { EXIT as CLI_EXIT, COMMANDS as CLI_COMMANDS, parseArgs, kebabToCamel, coerceArgs, parseFailOn, evaluateFailOn, usage as cliUsage, runCli } from "./cli.js";
export type { ParsedArgs, FailCondition, CliIo } from "./cli.js";
export { REASSEMBLE_STATES, REASSEMBLE_STATE_LABEL, unifiedPatch, reassembleComponents, renderReassembleMarkdown } from "./reassemble.js";
export type { ReassembleState, ReassembleAction, ReassembleFile, ReassembleWorkItem, ReassembleOptions, ReassembleResult } from "./reassemble.js";
export { loadSecureRules, compileRulePattern, stripJavaComments, stripMarkupComments, targetOf, checkSecureCoding, toSarif, renderSecureCodingMarkdown, IGNORE_FILE, findHtmlTagFilter } from "./secure-coding.js";
// v1.7: 보안약점 자동 조치
export { FIXABLE_RULES, HTML_FIELD_RE, fixSecureCoding, fixCoutLine, fixJavaLine, findLogger, renderSecureFixMarkdown } from "./secure-fix.js";
export type { SecureFixOptions, SecureFixResult, FixChange, FixFile, FixManual, LoggerField, FixableRule } from "./secure-fix.js";
export { DEPS_FIX_KINDS, COORDINATE_SWAPS, fixDependencies, pickFixVersion, parentManagedVersion, sameFamily, versionFlavor, previewChanges, defaultOsvDetails, defaultMavenVersions, renderDepsFixMarkdown, depsFixKindLabel } from "./deps-fix.js";
export type { DepsFixKind, DepsFixOptions, DepsFixResult, DepsFixAction, DepsFixManual, OsvAdvisory, OsvDetailsQuery, MavenVersionsQuery, VulnCount } from "./deps-fix.js";
export { queryOsvIndexDetails, bundleOsvDetails } from "./offline-bundle.js";
export { readFixHistory } from "./fix-history.js";
export { mergeThreeWay, emptyReapply, tallyReapply, reapplyLine } from "./reapply.js";
export type { MergeStatus, MergeResult, ReapplyEntry, ReapplySummary } from "./reapply.js";
export { DATABASE_TYPES, CONTAINER_DBS, MYSQL_CHARSET, DB_OUTPUT_DIR, normalizeDbType, splitSql, classifyStatement, orderByReferences, buildScripts, parseInsert, hangulProbe, missingReferences, supplementFrom, renderDbCompose, loadCommands, prepareDatabase, databaseReadiness, renderDatabaseMarkdown, defaultDocker } from "./database.js";
export { analyzeStartupLog, normalizeResource, ensureTomcat, prepareCatalinaBase, freePort, RESERVED_APP_PORTS, verifyStartup, renderStartupMarkdown, startupKindLabel } from "./startup.js";
export type { StartupFailureKind, StartupCause, StartupLogAnalysis, StartupOptions, StartupResult, HttpProbe, Download } from "./startup.js";
export { scanSecrets, externalizeConfig, renderExternalizeMarkdown, envNameForKey, maskSecret, looksEgovEncrypted, algorithmKeyHash, CONFIG_PASSWORD_RULE, CRYPTO_CONFIG_FILE, CRYPTO_PATH_KEY, CRYPTO_ENV } from "./externalize.js";
export type { SecretKind, SecretFormat, SecretAction, SecretFinding, ExternalizeOptions, ExternalizeResult, ExternalizeChange } from "./externalize.js";
export { findSecretPlaceholders } from "./deploy.js";
export { summarizePortfolio, classifyPortfolioInput, expandPortfolioInputs, parsePortfolioFilter, rowFromAssessment, renderPortfolioMarkdown, renderPortfolioCsv, GRADE_ORDER } from "./portfolio.js";
export type { PortfolioSource, PortfolioRow, PortfolioOptions, PortfolioResult } from "./portfolio.js";
export { loadOperationsRules, classifyOpsFile, checkOperations, renderOperationsMarkdown, flattenConfig, OPS_IGNORE_FILE } from "./operations.js";
export { planRequestMatcherItems, planJunit6Items, pathPatternCompatible, maskJavaComments } from "./request-matcher.js";
export type { OpsSeverity, OpsTarget, OpsRule, OpsRules, OpsFinding, OpsRuleResult, OperationsOptions, OperationsResult } from "./operations.js";
export { readIgnoreFile } from "./secure-coding.js";
export { buildProjectMap, impactOf, handoverTables, tablesInSql, renderMermaid, renderProjectMapMarkdown } from "./project-map.js";
export type { MapNode, MapEdge, MapNodeType, ClassRole, EdgeKind, MapperStatement, ImpactResult, ProjectMap, MapOptions, HandoverTables } from "./project-map.js";
export type { DbType, SqlStatement, PreparedScripts, DbSourceFile, DbConnection, DockerExec, DbRunResult, PrepareDatabaseOptions, PrepareDatabaseResult } from "./database.js";
export type { FixHistoryEntry } from "./fix-history.js";
export { analyzeJavaFlows, findMethods, blankJavaLiterals } from "./java-flow.js";
export type { SinkFlow, FlowSink, FlowStep } from "./java-flow.js";
export type { SecureRule, SecureRules, SecureFinding, SecureCodingOptions, SecureCodingResult, SecureSeverity, SecureOrigin } from "./secure-coding.js";
export { loadDeployRules, analyzeDeploy, parseProperties, parseJdbcUrl, envNameOf, renderDockerfile, renderDockerignore, renderCompose, renderEnvExample, renderKubernetes, renderClassicConfig, generateDeploy, renderDeployMarkdown, detectAiAssembly, DEPLOY_IMAGE_REGISTRY_RE, DEPLOY_IMAGE_RE, DEPLOY_HOST_RE } from "./deploy.js";
export type { DeployRules, DeployProfile, DeployDb, DeployTarget, DeployAnalysis, GenerateDeployOptions, GenerateDeployResult } from "./deploy.js";
export { detectWorkspace, isMultiModule, moduleOf, flattenYaml } from "./workspace.js";
export { planWorkspaceDeploy, workspaceDeployFiles, rewriteLocal, springEnvName, serviceName, slf4jProviderConflict } from "./deploy-workspace.js";
export { gradleVariables } from "./dependencies.js";
export { mergeModuleBoms } from "./sbom.js";
export type { Workspace, WorkspaceModule, WorkspaceKind } from "./workspace.js";
export { loadUpdateRules, isUpdateTarget, planPomUpdate, planGradleUpdate, duplicateDependencyItems, unmanagedDependencyItems, findClassReference, updateProject, applyUpdate, verifyUpdate, renderUpdateMarkdown, updateKindLabel } from "./update.js";
export type { UpdateRules, UpdateChange, UpdateParent, UpdateInfo, UpdateResult, UpdateOptions, UpdateApplyResult, UpdateApplyOptions, UpdateVerifyResult, UpdateVerifyOptions, PomUpdatePlan } from "./update.js";
export { buildApiContract, compareContracts, checkVersionBump, normalizeSchema, maxLevel, PUBLIC_ENV, PATTERN_WIDENINGS } from "./api-contract.js";
export type { ApiContract, ContractChange, ChangeLevel } from "./api-contract.js";
export { DEPRECATED_PARAMS, applyDeprecatedParams } from "./deprecations.js";
export type { DeprecatedParam } from "./deprecations.js";
export { prepareDelivery, verifyDelivery, diffDeliveries, readDeliveryData, projectFingerprint, rootHashOf, renderDeliveryMarkdown, renderVerifyMarkdown, renderDeliveryDiffMarkdown, DELIVERY_ITEMS, DELIVERY_DEFAULT_INCLUDE, DELIVERY_MANIFEST, DELIVERY_INDEX } from "./delivery.js";
export type { PrepareDeliveryOptions, PrepareDeliveryResult, VerifyDeliveryResult, DeliveryManifest, DeliveryItem, DeliveryItemId, DeliveryDiff } from "./delivery.js";
export { L, tr, isEn, getLang, setLang, langFromEnv } from "./lang.js";
export type { Lang } from "./lang.js";
// v1.2 — 진행 알림·취소
export { AbortError, isAbortError, throwIfAborted, NOOP_PROGRESS, collectProgress, subProgress, stepper, progressFromExtra } from "./progress.js";
export type { Progress, ProgressEvent } from "./progress.js";
export { checkMappers, renderMapperCheckMarkdown, editDistance, similarIds } from "./mapper-check.js";
export type { MapperCheckResult, MapperIssue, MapperIssueKind, MapperCheckOptions } from "./mapper-check.js";
export { loadPrivacyRules, classifyPrivacyColumn, checkPrivacy, renderPrivacyMarkdown, renderPrivacyCsv, camelOf, PRIVACY_IGNORE_FILE } from "./privacy.js";
export type { PrivacyGrade, PrivacyRules, PrivacyItemRule, PrivacyColumn, PrivacyFlow, PrivacyFinding, PrivacyOptions, PrivacyResult } from "./privacy.js";
export { RULE_PACKS_ENV, RULE_PACK_FILE, RULE_PACK_SECTIONS, RulePackError, resolveRulePackPaths, loadRulePack, loadRulePacks, rulePackInfo, applySecurePacks, applyOpsPacks, applyPrivacyPacks, packDependencyRule, listRules, renderRuleListMarkdown } from "./rule-packs.js";
export type { RulePack, RulePackInfo, RulePackSection, RuleListResult, RuleListEntry, PackBannedDependency, PackMinimumDependency } from "./rule-packs.js";
export { loadAccessRules, checkAccess, renderAccessMarkdown, renderAccessCsv, parseControllerHandlers, detectGlobalAccess, antToRegExp, maskJava, ACCESS_IGNORE_FILE } from "./access.js";
export type { AccessResult, AccessHandler, AccessFinding, AccessGlobal, AccessLevel, AccessAction, AccessRules } from "./access.js";
export { checkConsistency, renderConsistencyMarkdown, parseMapperForConsistency, listPartnerOf, dynamicConditions, fieldColumnPairs } from "./consistency.js";
export type { ConsistencyResult, ConsistencyIssue, ConsistencyKind } from "./consistency.js";
// v1.26: 점검 기준선(새 항목만 게이트)
export { fingerprintOf, assignFingerprints, readCheckBaseline, applyBaseline, baselineKindOf, baselineLine } from "./baseline.js";
export type { BaselineCheck, BaselineInfo, LoadedBaseline } from "./baseline.js";
export { opsSubject } from "./operations.js";
export { baselineCommands, CI_BASELINE_DIR_RE, DEFAULT_BASELINE_DIR, BASELINE_CHECKS } from "./ci-config.js";
export { newFindingsOf } from "./portfolio.js";
export type { AssessmentBaseline } from "./assessment.js";
export { loadAssemblyCompat, planAssemblyCompat, projectRteOf } from "./assembly-compat.js";
export type { AssemblyCompatRule, AssemblyCompatData, AssemblyCompatWatch, AssemblyCompatibility, AppliedCompatRule, AssemblyCompatPlan } from "./assembly-compat.js";
