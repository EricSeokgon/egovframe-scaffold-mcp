// MCP 서버 구성 — tools·resources·prompts 등록.
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import { CRUD_JAVA_TYPES, CRUD_PROFILES, generateCrud } from "./crud.js";
import { enforceAllowedRoots } from "./allowed-roots.js";
import { runBuild } from "./build-runner.js";
import { runTests } from "./test-runner.js";
import { syncCatalog, type CatalogSyncOptions } from "./catalog-sync.js";
import { DOWNLOAD_TIMEOUT_MS, fetchWithTimeout } from "./shared.js";
import { DB_TYPES, TEMPLATES, createProject, type CreateOptions } from "./project.js";
import { loadCatalog, searchComponents } from "./catalog.js";
import { AI_STACKS, addAiComponents, loadAiCatalog, type AddAiComponentsOptions, type AiCatalog } from "./ai.js";
import { ECC_DB_TYPES, addComponents, removeComponents, type AddComponentsOptions, type RemoveOptions } from "./components.js";
import { validateProject } from "./validate.js";
import { DOCS_REPO, GUIDE_MAX_CHARS, extractDocSnippet, getGuide, searchDocs } from "./guide.js";
import { applyRecipe, loadRecipes, type ApplyRecipeOptions } from "./recipes.js";
import { diagnoseProject } from "./diagnose.js";
import { generateProjectReport } from "./report.js";
import { upgradeProject } from "./upgrade.js";
import { explainComponent } from "./explain.js";
import { CI_BUNDLE_PATH_RE, CI_RULE_PACKS_RE, CI_FAIL_ON_RE, CI_JDK_RE, CI_NPM_REGISTRY_RE, CI_SUPPLIER_RE, CI_BASELINE_DIR_RE, generateCiConfig } from "./ci-config.js";
import { loadTemplateCatalog, syncTemplateCatalog } from "./template-catalog.js";
import { renderCatalogDriftLines } from "./catalog-drift.js";
import { CONFIG_FORMATS, describeConfigTemplates, generateConfig, loadConfigCatalog } from "./config-generator.js";
import { renderMapperCheckMarkdown } from "./mapper-check.js";
import { renderConsistencyMarkdown } from "./consistency.js";
import { checkPrivacy, renderPrivacyCsv, renderPrivacyMarkdown } from "./privacy.js";
import { checkAccess, renderAccessCsv, renderAccessMarkdown } from "./access.js";
import { applyUpdate, isUpdateTarget, loadUpdateRules, renderUpdateMarkdown, updateProject, verifyUpdate } from "./update.js";
import { applyMigration, loadMigrationRules, migrateProject, renderMigrationApplyMarkdown, renderMigrationMarkdown, renderMigrationVerifyMarkdown, verifyMigration, type MigrateResult } from "./migrate.js";
import { checkDependencies, loadDependencyBaseline, renderDependencyMarkdown } from "./dependencies.js";
import { NETWORK_HOSTS, diagnoseNetwork, renderNetworkMarkdown } from "./network.js";
import { generateAgentsMd } from "./agents-md.js";
import { generateSbom, renderSbomMarkdown } from "./sbom.js";
import { checkSbom, renderSbomCheckMarkdown } from "./sbom-check.js";
import { checkSecureCoding, renderSecureCodingMarkdown, toSarif } from "./secure-coding.js";
import { FIXABLE_RULES, fixSecureCoding, renderSecureFixMarkdown } from "./secure-fix.js";
import { DEPS_FIX_KINDS, fixDependencies, renderDepsFixMarkdown } from "./deps-fix.js";
import { DATABASE_TYPES, prepareDatabase, renderDatabaseMarkdown } from "./database.js";
import { verifyStartup, renderStartupMarkdown } from "./startup.js";
import { externalizeConfig, renderExternalizeMarkdown } from "./externalize.js";
import { buildProjectMap, handoverTables, renderMermaid, renderProjectMapMarkdown } from "./project-map.js";
import { checkOperations, renderOperationsMarkdown, loadOperationsRules } from "./operations.js";
import { listRules, renderRuleListMarkdown, RULE_PACK_SECTIONS } from "./rule-packs.js";
import { summarizePortfolio, renderPortfolioMarkdown, renderPortfolioCsv } from "./portfolio.js";
import { DEPLOY_HOST_RE, DEPLOY_IMAGE_RE, DEPLOY_IMAGE_REGISTRY_RE, generateDeploy, renderDeployMarkdown } from "./deploy.js";
import { rehearseMigration, renderRehearsalMarkdown } from "./rehearse.js";
import { renderImpactLines } from "./check-compare.js";
import { prepareEgovframeOfflineBundle } from "./offline-bundle-plan.js";
import { renderBundleMarkdown } from "./offline-bundle.js";
import { flushProgress, progressFromExtra } from "./progress.js";
import { prepareDelivery, verifyDelivery, renderDeliveryMarkdown, renderVerifyMarkdown, DELIVERY_ITEMS, DELIVERY_DEFAULT_INCLUDE } from "./delivery.js";
import { reassembleComponents, renderReassembleMarkdown } from "./reassemble.js";
import { resolveToolLang, toolDescription } from "./i18n.js";
import { toolAnnotations, toolTitle } from "./tool-meta.js";
import { OUTPUT_SCHEMAS } from "./output-schemas.js";
import { applyDeprecatedParams } from "./deprecations.js";

/** MCP handshake 에 알리는 서버 버전 — package.json 을 단일 출처로 사용한다. */
export { SERVER_VERSION } from "./version.js";
import { SERVER_VERSION } from "./version.js";
import { L } from "./lang.js";
import { MAVEN_MIRROR_RE } from "./maven-resilience.js";

/** v1.6: 빌드·테스트 결과의 일시 장애 안내 줄 */
function resilienceLines(r: { failureKind?: string; failureHint?: string; attempts?: number }): string[] {
  const out: string[] = [];
  if (r.attempts && r.attempts > 1) out.push(L(`- 실행 ${r.attempts}회(원격 저장소 일시 장애로 다시 실행)`, `- Ran ${r.attempts} times (re-run after a transient repository outage)`));
  if (r.failureKind === "repository-unavailable" && r.failureHint) out.push("", `🌐 ${r.failureHint}`);
  return out;
}

/** 통합 템플릿 카탈로그 요약 — 카탈로그 파일이 없어도 기본 목록은 계속 동작한다. */
function unifiedTemplateSummary():
  | { coverage: ReturnType<typeof loadTemplateCatalog>["coverage"]; uncovered: Array<{ id: string; category: string; displayName: string }>; mcpOnly: string[] }
  | undefined {
  try {
    const catalog = loadTemplateCatalog();
    return {
      coverage: catalog.coverage,
      uncovered: catalog.projects
        .filter((project) => !project.mcpTemplate)
        .map((project) => ({ id: project.id, category: project.category, displayName: project.displayName })),
      mcpOnly: catalog.mcpOnly.map((template) => template.id),
    };
  } catch {
    return undefined;
  }
}

/** structuredContent 용: 편집 오프셋(edits)은 적용 내부용이라 구조화 출력에서 뺀다 (json text 에는 그대로 남음) */
function stripEdits(r: Pick<MigrateResult, "items">): Record<string, unknown> {
  return { ...r, items: r.items.map(({ edits: _e, ...rest }) => rest) } as unknown as Record<string, unknown>;
}

export function buildServer(opts: { lang?: "ko" | "en" } = {}): McpServer {
  const server = new McpServer({ name: "egovframe-scaffold-mcp", version: SERVER_VERSION });
  // v1.6: 모든 도구 처리기가 응답 전에 진행 알림을 다 보내도록 감싼다
  const register = server.registerTool.bind(server) as (...a: unknown[]) => unknown;
  (server as unknown as { registerTool: (...a: unknown[]) => unknown }).registerTool = (name: unknown, config: unknown, handler: unknown) =>
    register(name, config, async (...a: unknown[]) => {
      // 입력 스키마가 있으면 (args, extra), 없으면 (extra) — extra 는 항상 마지막
      try { return await (handler as (...x: unknown[]) => Promise<unknown>)(...a); } finally { const extra = a[a.length - 1]; if (extra && typeof extra === "object") await flushProgress(extra); }
    });
  const lang = opts.lang ?? resolveToolLang();
  const d = (name: string, ko: string) => toolDescription(name, ko, lang);
  const t = (name: string) => toolTitle(name, lang);

  server.registerTool(
    "list_egovframe_templates",
    { title: t("list_egovframe_templates"), description: d("list_egovframe_templates", "사용 가능한 전자정부 표준프레임워크 프로젝트 템플릿 목록을 반환합니다."), inputSchema: {}, annotations: toolAnnotations("list_egovframe_templates") },
        async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({ templates: TEMPLATES, databases: DB_TYPES, unified: unifiedTemplateSummary() }, null, 2),
        },
      ],
    }),
  );

  server.registerTool(
    "create_egovframe_project",
    { title: t("create_egovframe_project"), description: d("create_egovframe_project", "전자정부 표준프레임워크 공식 템플릿으로 새 프로젝트 골격을 생성합니다. " +
      "공식 GitHub 템플릿을 내려받아 projectName/groupId/DB 타입을 적용합니다. " +
      "dryRun=true로 먼저 미리보기할 수 있습니다. 템플릿은 고정 커밋·지문으로 받으며 지금의 고정 지점은 표준프레임워크 5.1.0 입니다(응답에 커밋·버전 표시). rteVersion 으로 5.0.x 를 고르면 저장소 템플릿은 5.1.0 갱신 전의 고정 커밋을 받아 그 버전으로 맞추고, 5.1.0 판만 있는 zip 템플릿은 오류로 알립니다. alignParent=true 는 pom 의 5.x parent·RTE 버전을 권장 버전까지 올립니다(내리지는 않음)."), inputSchema: {
      projectName: z.string().describe("프로젝트명(artifactId). 소문자·숫자·하이픈, 예: my-egov-app"),
      groupId: z.string().describe("자바 groupId. 예: egovframework.example"),
      database: z.enum(DB_TYPES).default("hsql").describe("DB 타입 (템플릿 지원: hsql|mysql|oracle|altibase|tibero)"),
      template: z.enum(Object.keys(TEMPLATES) as [string, ...string[]]).default("simple-backend").describe("템플릿 종류"),
      outputDir: z.string().describe("프로젝트를 생성할 상위 디렉터리(절대경로 권장)"),
      ref: z.string().optional().describe("내려받을 브랜치/태그/커밋. 미지정 시 이 서버 버전이 고정한 커밋(저장소 템플릿, v1.26.2)·고정 지문(zip 템플릿) — 같은 버전은 항상 같은 템플릿을 받습니다. upstream 최신을 받으려면 main"),
      dryRun: z.boolean().default(false).describe("true면 디스크에 쓰지 않고 생성 예정 내용만 미리보기"),
      alignParent: z.boolean().default(false).describe("true면 생성 직후 pom 의 5.x parent·RTE 버전을 최신 5.0.x(공식 parent 기준)로 맞춤. 기본 false = 공식 템플릿 그대로(Initializr 템플릿은 parent 5.0.0·5.0.1)"),
      rteVersion: z.enum(loadUpdateRules().versions as [string, ...string[]]).optional().describe("만들 프로젝트의 표준프레임워크 버전. 템플릿의 고정 버전(5.1.0)보다 낮으면 그 버전의 고정 커밋을 받고(저장소 템플릿만), pom 의 5.x parent·RTE 버전을 이 버전까지 올림. 미지정이면 템플릿 그대로"),
    }, annotations: toolAnnotations("create_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      const result = await createProject(args as CreateOptions);
      const head = result.dryRun
        ? `🔍 미리보기(dryRun): ${result.projectPath}`
        : `✅ 프로젝트 생성 완료: ${result.projectPath}`;
      const text = [
        head,
        `- 템플릿 ref: ${result.ref}`,
        `- ${result.dryRun ? "생성 예정" : "추출"} 파일: ${result.filesExtracted}개`,
        `- ${result.dryRun ? "적용 예정 설정" : "적용된 설정"}:`,
        ...result.customized.map((c) => `  · ${c}`),
        ``,
        `다음 단계:`,
        ...result.nextSteps.map((s, i) => `  ${i + 1}. ${s}`),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );


  server.registerTool(
    "sync_egovframe_catalog",
    { title: t("sync_egovframe_catalog"), description: d("sync_egovframe_catalog", "공식 egovframe-common-components 태그·commit·아카이브 무결성을 검증하고, 고정 카탈로그 대비 upstream 변경과 sec.security 보안 패키지를 점검합니다."), inputSchema: {
      ref: z.string().optional().describe("확인할 태그·브랜치·commit. 미지정 시 카탈로그의 공식 고정 태그 사용"),
    }, annotations: toolAnnotations("sync_egovframe_catalog") },
    async (args) => {
      enforceAllowedRoots(args);
      const result = await syncCatalog(args as CatalogSyncOptions);
      const text = [
        result.tagMoved ? `⚠️ upstream 이 ${result.tagMoved.tag} 태그를 옮겼습니다 — 카탈로그 고정 커밋의 아카이브는 그대로 유효합니다.` : result.upToDate ? "✅ 공통컴포넌트 카탈로그가 고정 upstream과 일치합니다." : "⚠️ 공통컴포넌트 upstream 변경이 감지됐습니다.",
        `- 저장소: ${result.repository}`,
        `- 요청 ref: ${result.requestedRef}`,
        `- resolved commit: ${result.resolvedCommit}`,
        `- pinned commit: ${result.pinnedCommit ?? "없음"}`,
        `- 아카이브: ${result.archive.files}개 파일, ${result.archive.bytes} bytes, sha256:${result.archive.sha256}`,
        `- sec.security: ${result.archive.securityPaths.length}개 파일`,
        `- 미매핑 경로: ${result.archive.unmappedComponentPaths.length}건`,
        ...result.warnings.map((warning) => `- 경고: ${warning}`),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "sync_egovframe_templates",
    { title: t("sync_egovframe_templates"), description: d("sync_egovframe_templates", "공식 프로젝트 템플릿 통합 카탈로그(Initializr·MCP·Development)를 upstream 과 대조해 추가·삭제·변경과 MCP 커버리지 격차를 보고하고, 동봉한 5.x 전환 규칙·의존성 기준 카탈로그의 drift(egovframe-runtime·공통컴포넌트의 새 태그·옮겨진 태그, 공식 parent 의 새 버전, 고정 pom sha256 변화)와 저장소 템플릿의 고정 커밋 뒤 upstream 변화(새 커밋 수·표준프레임워크 버전)도 함께 보고합니다. 파일은 고치지 않습니다."), inputSchema: {
      ref: z.string().optional().describe("확인할 Initializr 저장소의 브랜치·태그·commit. 미지정 시 고정 카탈로그의 branch 사용"),
    }, annotations: toolAnnotations("sync_egovframe_templates") },
    async (args) => {
      enforceAllowedRoots(args);
      const result = await syncTemplateCatalog(args as { ref?: string });
      const driftLines =
        result.drift.length === 0
          ? ["- 차이: 없음"]
          : result.drift.map((entry) =>
              entry.kind === "changed"
                ? `- 변경: ${entry.id} (${entry.fields?.join(", ")})`
                : entry.kind === "added"
                  ? `- 추가: ${entry.id}`
                  : `- 삭제: ${entry.id}`,
            );
      const text = [
        result.upToDate
          ? "✅ 템플릿 카탈로그가 upstream 과 일치합니다."
          : "⚠️ 템플릿 카탈로그와 upstream 사이에 차이가 있습니다.",
        `- 출처: ${result.repository}/${result.path} @ ${result.requestedRef}`,
        `- 고정 sha256: ${result.pinnedSha256 ?? "없음"}`,
        `- upstream sha256: ${result.upstreamSha256}`,
        `- 프로젝트 수: 고정 ${result.pinnedProjects} / upstream ${result.upstreamProjects}`,
        ...driftLines,
        `- MCP 커버리지: ${result.coverage.coveredByMcp}/${result.coverage.initializrProjects} (미커버 ${result.coverage.uncovered}종, MCP 단독 ${result.coverage.mcpOnly}종)`,
        ...(result.uncovered.length > 0
          ? [`- 미커버 목록: ${result.uncovered.map((project) => `${project.id}(${project.category})`).join(", ")}`]
          : []),
        `- zip 조달 템플릿 지문: ${result.archivesChecked}종 대조, 차이 ${result.archiveDrift.length}건`,
        `- 동봉 설정 템플릿: ${result.configTemplates.checked}개 대조(commit ${result.configTemplates.commit.slice(0, 12)}), 차이 ${result.configTemplates.drift.length}건`,
        ...result.configTemplates.drift.map((d) => (d.error ? `  - ${d.file}: 확인 실패 (${d.error})` : `  - ${d.file}: ${d.pinnedSha256.slice(0, 12)}… → ${d.upstreamSha256}`)),
        ...result.archiveDrift.map((d) =>
          d.error
            ? `  - ${d.template}: 확인 실패 (${d.error})`
            : `  - ${d.template}: sha256 ${d.pinnedSha256.slice(0, 12)}… → ${d.upstreamSha256} (${d.pinnedBytes} → ${d.upstreamBytes} bytes)`,
        ),
        `- 저장소 템플릿 고정 커밋: ${result.repositories.length}종 대조, upstream 이 움직인 것 ${result.repositories.filter((r) => r.moved).length}종`,
        ...result.repositories.filter((r) => r.moved !== false).map((r) =>
          r.moved === null
            ? `  - ${r.template}: 확인 실패 (${r.error ?? "알 수 없음"})`
            : `  - ${r.template}: 고정 ${r.pinnedCommit.slice(0, 7)}${r.pinnedRteVersion ? `(${r.pinnedRteVersion})` : ""} → upstream ${r.headCommit!.slice(0, 7)}${r.headRteVersion ? `(${r.headRteVersion})` : ""}${r.newCommits !== null ? ` · 새 커밋 ${r.newCommits}개` : ""}${r.pinReachable === false ? " · ⚠️ 고정 커밋이 이력에 없음" : ""}`,
        ),
        ...(result.initializr.pinnedCommit ? [`- Initializr 고정 커밋 ${result.initializr.pinnedCommit.slice(0, 7)}: ${result.initializr.moved === null ? "확인 실패" : result.initializr.moved ? `upstream ${result.initializr.headCommit!.slice(0, 7)} 로 움직임` : "upstream 과 같음"}${result.initializr.pinReachable === false ? " · ⚠️ 고정 커밋을 받을 수 없음(이력 재작성)" : ""}`] : []),
        ...result.warnings.map((warning) => `- 경고: ${warning}`),
        ...(result.catalogs ? ["", "규칙·의존성 기준 카탈로그 drift:", ...renderCatalogDriftLines(result.catalogs)] : []),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "list_egovframe_components",
    { title: t("list_egovframe_components"), description: d("list_egovframe_components", "선택 설치를 지원하는 공통컴포넌트 카탈로그를 반환합니다 (저장소 스캔으로 자동 생성, scripts/generate-catalog.mjs)."), inputSchema: {}, annotations: toolAnnotations("list_egovframe_components") },
        async () => {
      const catalog = loadCatalog();
      let ai: { source: AiCatalog["source"]; components: { id: string; stack: string; name: string; description: string; approxFiles: number }[] } | undefined;
      try {
        const aiCat = loadAiCatalog();
        ai = {
          source: aiCat.source,
          components: aiCat.components.map((c) => ({
            id: c.id, stack: c.stack, name: c.name, description: c.description, approxFiles: c.approxFiles,
          })),
        };
      } catch { /* AI 카탈로그가 없어도 기본 목록은 동작 */ }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                source: catalog.source,
                sqlNote: catalog.sqlNote,
                aiComponents: ai,
                components: catalog.components.map((c) => ({
                  id: c.id, name: c.name, category: c.category,
                  description: c.description, dependsOn: c.dependsOn, approxFiles: c.approxFiles,
                  assets: {
                    messageBundles: c.messageBundles?.length ?? 0,
                    idgnContexts: c.idgnContexts?.length ?? 0,
                    schedulingContexts: c.schedulingContexts?.length ?? 0,
                    webAssets: c.webAssets?.length ?? 0,
                    webFragments: c.webFragments?.length ?? 0,
                  },
                  mavenDependencies: c.mavenDependencies ?? [],
                })),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "add_egovframe_components",
    { title: t("add_egovframe_components"), description: d("add_egovframe_components", "공통컴포넌트를 골라 기존 프로젝트에 조립합니다. 의존 컴포넌트를 포함해 소스·매퍼·JSP를 복사하고, " +
      "database 지정 시 DB DDL·DML 스크립트도 복사합니다. 기존 파일과 충돌하면 아무것도 쓰지 않고 거부합니다. " +
      "dryRun=true로 먼저 미리볼 수 있습니다."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장). 먼저 create_egovframe_project로 생성"),
      components: z.array(z.string()).min(1).describe("컴포넌트 id 목록. 예: [\"bbs\", \"login\"]"),
      includeDependencies: z.boolean().default(true).describe("의존 컴포넌트 자동 포함 여부"),
      database: z.enum(ECC_DB_TYPES).optional().describe("DB 스크립트 복사 대상 DB (altibase|cubrid|goldilocks|maria|mysql|oracle|postgres|tibero)"),
      dryRun: z.boolean().default(false).describe("true면 복사 없이 설치 순서·규모만 미리보기(네트워크 불필요)"),
    }, annotations: toolAnnotations("add_egovframe_components") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await addComponents(args as AddComponentsOptions);
      const head = r.dryRun
        ? `🔍 컴포넌트 조립 미리보기(dryRun): ${r.projectDir}`
        : `✅ 컴포넌트 조립 완료: ${r.projectDir}`;
      const text = [
        head,
        `- 요청: ${r.requested.join(", ")}`,
        `- 설치 순서(의존성 포함):`,
        ...r.installOrder.map((c, i) => `  ${i + 1}. ${c.id} — ${c.name} (${r.dryRun ? "약 " : ""}${c.files}개 파일)`),
        `- 총 ${r.dryRun ? "예상 " : ""}복사 파일: ${r.totalFiles}개`,
        `- 추가 자산: 메시지 ${r.assets.messageBundles}, ID 생성기 ${r.assets.idgnContexts}, 스케줄러 ${r.assets.schedulingContexts}, 웹 자산 ${r.assets.webAssets}, 설정 조각 ${r.assets.webFragments}`,
        ...(r.assets.reusedFiles ? [`- 동일 파일 재사용: ${r.assets.reusedFiles}개`] : []),
        ...(r.mavenDependencies.length ? [`- 감지된 Maven 좌표: ${r.mavenDependencies.length}건`, ...r.mavenDependencies.map((dependency) => `  · ${dependency}`)] : []),
        ...(r.sourceVerification ? [`- upstream 검증: ${r.sourceVerification.files}개 파일, sha256:${r.sourceVerification.sha256}`] : []),
        ...(r.sqlScripts.length ? [`- DB 스크립트: ${r.sqlScripts.length}개 복사`] : []),
        `- 참고: ${r.sqlNote}`,
        ``,
        `다음 단계:`,
        ...r.nextSteps.map((s, i) => `  ${i + 1}. ${s}`),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "search_egovframe_components",
    { title: t("search_egovframe_components"), description: d("search_egovframe_components", "키워드로 공통컴포넌트를 검색합니다 (id·이름·설명·카테고리 부분 일치, 점수순 상위 10건)."), inputSchema: {
      query: z.string().describe("검색어. 예: 게시판, bbs, 로그인"),
      category: z.string().optional().describe("카테고리 필터 (cmm|cop|uss|sym|sec|utl|dam|ext|ssi|sts|uat)"),
    }, annotations: toolAnnotations("search_egovframe_components") },
    async (args) => {
      enforceAllowedRoots(args);
      const results = searchComponents(loadCatalog(), args.query as string, args.category as string | undefined);
      const text = results.length === 0
        ? `'${args.query}'에 해당하는 컴포넌트가 없습니다 — list_egovframe_components로 전체 목록을 확인하세요`
        : [`🔎 '${args.query}' 검색 결과 (${results.length}건):`,
           ...results.map((r, i) => `  ${i + 1}. ${r.id} — ${r.name} [${r.category}] (${r.approxFiles}개 파일${r.dependsOn.length ? ", 의존: " + r.dependsOn.join(",") : ""})`)].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "remove_egovframe_components",
    { title: t("remove_egovframe_components"), description: d("remove_egovframe_components", "add_egovframe_components로 조립한 컴포넌트를 제거합니다. 설치 매니페스트에 기록된 파일만 삭제하며, " +
      "다른 설치 컴포넌트가 의존하거나 설치 시점 hash와 달라진 파일은 기본 거부합니다. " +
      "force=true는 remove-backup/에 사본을 만든 뒤 트랜잭션 제거하며, dryRun 미리보기를 지원합니다."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리"),
      components: z.array(z.string()).min(1).describe("제거할 컴포넌트 id 목록"),
      dryRun: z.boolean().default(false).describe("true면 삭제 없이 대상만 미리보기"),
      force: z.boolean().default(false).describe("사용자 수정·hash 미검증 파일도 remove-backup/에 백업한 뒤 제거"),
    }, annotations: toolAnnotations("remove_egovframe_components") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await removeComponents(args as RemoveOptions);
      const head = r.dryRun ? `🔍 제거 미리보기(dryRun): ${r.projectDir}` : `🗑️ 컴포넌트 제거 완료: ${r.projectDir}`;
      const text = [head,
        ...r.removed.map((c) => `  - ${c.id}: 파일 ${c.files}개${c.sqlScripts ? `, DB 스크립트 ${c.sqlScripts}개` : ""}`),
        `- 현재 파일: 정상 ${r.summary.unchanged} · 수정 ${r.summary.modified} · hash 미검증 ${r.summary.unverified} · 누락 ${r.summary.missing}`,
        `- 총 ${r.dryRun ? "삭제 가능" : "삭제"} 파일: ${r.totalFiles}개`,
        ...(r.backupDir ? [`- 강제 제거 백업: ${r.backupDir}`] : []),
        ...(r.dryRun && r.blocked
          ? ["", "⚠️ 수정·hash 미검증 파일이 있어 기본 제거는 중단됩니다. 직접 보존하거나 force=true로 백업 후 제거하세요."]
          : r.dryRun ? ["", "실제 제거하려면 dryRun 없이 다시 호출하세요."] : []),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "validate_egovframe_project",
    { title: t("validate_egovframe_project"), description: d("validate_egovframe_project", "조립된 프로젝트의 무결성을 진단합니다: 설치 매니페스트 기준 파일 존재 확인, Globals.DbType과 복사된 DB 스크립트 일치 확인, 매퍼·DAO 정합성(v1.19 — DAO 의 문자열 ID·Mapper 인터페이스 메서드가 가리키는 문장이 XML 에 없는 곳과 비슷한 이름 후보, DB 별 매퍼 사이 문장 차이, include·resultMap 대상 없음, id 중복. 컴파일·기동으로 잡히지 않고 그 화면을 누를 때 실패하는 결함). v1.25: 화면–쿼리–DB 정합성(consistency) — 목록과 건수 쿼리의 검색조건 차이, 화면 maxlength·VO @Size·DDL 컬럼 길이 불일치를 함께 봅니다."), inputSchema: {
      projectDir: z.string().describe("검증할 프로젝트 디렉터리"),
      mapper: z.boolean().default(true).describe("매퍼·DAO 정합성 검사(v1.19): DAO 의 문자열 ID 호출·Mapper 인터페이스 메서드가 가리키는 문장이 XML 에 없는 곳, DB 별 매퍼 사이 문장 차이, include·resultMap 대상 없음, 같은 DB 로 올라가는 파일 사이 id 중복. 결과는 mapper 에 따로 — ok(조립 무결성)에는 넣지 않음, CI 게이트는 --fail-on mapperErrors>0"),
      consistency: z.boolean().default(true).describe("화면–쿼리–DB 정합성 검사(v1.25): 목록·건수 쿼리 쌍(selectXList ↔ …Cnt)의 동적 검색조건 차이(페이지 수 불일치), JSP maxlength·VO @Size·DDL 컬럼 길이의 불일치(저장 때 잘림·오류). ok 판정에는 넣지 않음"),
      baselinePath: z.string().optional().describe("v1.26: 이 도구의 이전 결과(format=json 출력·CLI --json-out, 프로젝트 상대 경로) — 항목마다 isNew, mapper·consistency 요약에 new(새 항목 수)·해결 건수. 지문은 줄 번호가 아닌 대상(문장 ID·VO 필드)이라 줄이 밀려도 같은 항목. CI 게이트는 --fail-on new>0"),
      maxIssues: z.number().int().min(1).max(5000).optional().describe("v1.26: 구조화 출력에 담을 매퍼·정합성 항목 수(기본 200) — 기준선으로 쓸 결과는 잘리지 않게 넉넉히"),
      topN: z.number().int().min(1).max(500).default(20).describe("Markdown 에 보일 매퍼·정합성 항목 수(구조화 출력은 최대 200)"),
    }, outputSchema: OUTPUT_SCHEMAS.validate_egovframe_project.shape, annotations: toolAnnotations("validate_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      const { topN, ...vopts } = args as { projectDir: string; mapper?: boolean; consistency?: boolean; topN?: number; baselinePath?: string; maxIssues?: number };
      const r = await validateProject(vopts);
      const text = [
        `${r.ok ? `✅ 검증 통과: ${r.projectDir}` : `⚠️ 경고 ${r.warnings.length}건: ${r.projectDir}`}${r.mapper?.summary.errors ? ` · 매퍼 오류 ${r.mapper.summary.errors}건(아래)` : ""}${r.consistency?.summary.errors ? ` · 정합성 오류 ${r.consistency.summary.errors}건(아래)` : ""}`,
        `- 매니페스트: ${r.manifestFound ? "있음" : "없음"}`,
        ...(r.components.length
          ? [`- 설치 컴포넌트:`, ...r.components.map((c) => `  · ${c.id}: ${c.files}개 파일${c.missing ? ` (누락 ${c.missing}개: ${c.missingSamples.join(", ")})` : " (정상)"}`)]
          : []),
        `- Globals.DbType: ${r.dbType ?? "(미검출)"}` + (r.dbScriptDirs.length ? ` / DB 스크립트: ${r.dbScriptDirs.join(", ")}` : ""),
        ...(r.aiChecks.length
          ? ["- AI 실행 전제 진단:", ...r.aiChecks.map((c) => `  ${c.exists ? "✓" : "✗"} ${c.note}: ${c.file}${c.exists ? "" : " (준비 필요)"}`)]
          : []),
        ...(r.warnings.length ? ["", "경고:", ...r.warnings.map((w) => `  ! ${w}`)] : []),
        ...(r.mapper ? ["", renderMapperCheckMarkdown(r.mapper, topN ?? 20)] : []),
        ...(r.consistency ? ["", renderConsistencyMarkdown(r.consistency, topN ?? 20)] : []),
      ].join("\n");
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );

  server.registerTool(
    "get_egovframe_guide",
    { title: t("get_egovframe_guide"), description: d("get_egovframe_guide", "컴포넌트의 공식 가이드 문서(표준프레임워크 포털 egovframe-docs)를 가져옵니다. " +
      "문서가 여러 건이면 목록을 함께 반환하며 docIndex로 선택할 수 있습니다."), inputSchema: {
      component: z.string().describe("컴포넌트 id. 예: bbs, login, cop.cmy"),
      docIndex: z.number().int().min(0).default(0).describe("문서가 여러 건일 때 선택 (0부터, 기본 0)"),
    }, annotations: toolAnnotations("get_egovframe_guide") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await getGuide(args.component as string, args.docIndex as number);
      if (!r.selected)
        return { content: [{ type: "text", text: `'${r.componentId}'에 매핑된 가이드 문서가 없습니다. list_egovframe_components로 다른 컴포넌트를 확인하세요.` }] };
      const head = [
        `📘 ${r.selected.title} — ${r.componentId}`,
        `문서: https://github.com/${DOCS_REPO}/blob/main/${r.selected.path}`,
        r.docs.length > 1 ? `관련 문서 ${r.docs.length}건: ` + r.docs.map((d, i) => `[${i}] ${d.title}`).join(", ") : "",
        r.truncated ? `(본문이 길어 ${GUIDE_MAX_CHARS}자로 잘렸습니다 — 전문은 링크 참조)` : "",
        "", "---", "",
      ].filter((l, i) => l !== "" || i >= 4).join("\n");
      return { content: [{ type: "text", text: head + r.content }] };
    },
  );


  server.registerTool(
    "add_ai_components",
    { title: t("add_ai_components"), description: d("add_ai_components", "공식 egovframe-ai-rag 샘플 기반 AI RAG 챗봇(문서 업로드→임베딩→하이브리드 검색→LLM 응답)을 기존 Boot 프로젝트에 조립합니다. " +
      "소스·설정(application-ai.yml 프로필)·UI·인프라를 복사하고 pom에 누락 의존성만 마커 구간으로 삽입합니다(백업 생성, 제거 시 원복). " +
      "기존 파일과 충돌하면 아무것도 쓰지 않고 거부합니다. dryRun=true로 먼저 미리볼 수 있습니다. " +
      "v1.20: Boot parent 가 5.1.0 이상이면(base=auto) 샘플 복사 대신 5.1.0 실행환경 AI 모듈(egovframe-rte-ai-core + Spring AI/LangChain4j 어댑터)을 쓰는 조립물을 프로젝트 패키지에 생성합니다 — 문서 추출(HWP·HWPX·DOCX·PDF·Markdown, 추출 한도)→정규화→한국어 문장 청킹→개인정보 마스킹→PGVector 재색인, 질의는 프롬프트 인젝션 가드→검색→OpenAI 호환 모델 응답(POST /ai/documents·/ai/ask), 접속 정보는 환경 변수 EGOV_AI_*. v1.22: search=hybrid 면 벡터 순위와 어휘(pg_trgm) 순위를 RRF 로 융합하고, EGOV-AI.md 에 프로젝트 보안 방식에 맞는 /ai/** 접근 통제 조각을 싣습니다."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장). egovframe-boot-starter-parent 기반 Boot 프로젝트"),
      base: z.enum(["auto", "sample", "rte-ai"]).default("auto").describe("auto = Boot parent 5.1.0 이상이면 rte-ai, 아니면 sample. rte-ai = 5.1.0 AI 모듈로 생성(parent 5.1.0 이상 필요, 벡터 저장소 PGVector). sample = 공식 egovframe-ai-rag 샘플 복사"),
      formats: z.array(z.enum(["hwp", "hwpx", "docx", "pdf"])).optional().describe("rte-ai: pom 에 넣을 문서 파서(기본 전부). Markdown 은 항상 지원"),
      search: z.enum(["dense", "hybrid"]).default("dense").describe("rte-ai(v1.22): dense = 벡터 검색(v1.20 과 같은 코드). hybrid = 벡터 + 어휘(pg_trgm) 순위를 RRF 로 융합 — 조문 번호·고유명사·약어 질의용, PostgreSQL pg_trgm 확장 필요"),
      stack: z.enum(AI_STACKS).describe("AI 스택: spring-ai | langchain4j. 상호 배타. 벡터 저장소 — sample: spring-ai=Redis Stack·langchain4j=PGVector, rte-ai: 둘 다 PGVector"),
      includeInfra: z.boolean().default(true).describe("sample: docker-compose.ai.yml·Dockerfile.ai·k8s/ai 복사"),
      includeUi: z.boolean().default(true).describe("채팅 UI(chat.html·static) 복사"),
      includeTests: z.boolean().default(false).describe("샘플 테스트 복사"),
      ref: z.string().optional().describe("egovframe-ai-rag 브랜치/태그 (기본: 카탈로그 기준 브랜치)"),
      dryRun: z.boolean().default(false).describe("true면 복사·병합 없이 계획만 미리보기(네트워크 불필요)"),
    }, annotations: toolAnnotations("add_ai_components") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await addAiComponents(args as AddAiComponentsOptions);
      const c = r.compatibility;
      const head = r.dryRun
        ? `🔍 AI 컴포넌트 조립 미리보기(dryRun): ${r.projectDir}`
        : `✅ AI 컴포넌트 조립 완료: ${r.projectDir}`;
      const text = [
        head,
        `- 컴포넌트: ${r.component.id} — ${r.component.name}`,
        `- 호환성: 부모 POM ${c.parentOk === true ? "일치" : c.parentOk === false ? "불일치" : "미확인"}` +
          ` (요구 ${c.required}${c.parentFound ? ", 발견 " + c.parentFound : ""})`,
        ...(c.warnings.length ? c.warnings.map((w) => `  ! ${w}`) : []),
        `- pom 의존성: ${r.dryRun ? "추가 예정" : "추가됨"} ${r.dependencyChanges.toAdd.length}건` +
          (r.dependencyChanges.alreadyPresent.length ? `, 이미 존재 ${r.dependencyChanges.alreadyPresent.length}건` : "") +
          (r.pomBackup ? ` (백업: ${r.pomBackup})` : ""),
        ...r.dependencyChanges.toAdd.slice(0, 8).map((d) => `  + ${d}`),
        ...(r.dependencyChanges.toAdd.length > 8 ? [`  + … 외 ${r.dependencyChanges.toAdd.length - 8}건`] : []),
        `- ${r.dryRun ? "복사 계획" : "복사 완료"} (총 ${r.totalFiles}개 파일):`,
        ...r.copyPlan.map((g) => `  · ${g.group}: ${g.files}개`),
        `- 실행 전제: ${r.prerequisites.join(", ")}`,
        ...(r.search ? [`- 검색: ${r.search === "hybrid" ? "하이브리드(벡터 + pg_trgm 어휘, RRF 융합)" : "벡터(dense)"} · 접근 통제: ${r.accessControl?.kind ?? "-"}${r.accessControl?.evidence ? ` (${r.accessControl.evidence})` : ""}`] : []),
        ``,
        `다음 단계:`,
        ...r.nextSteps.map((s, i) => `  ${i + 1}. ${s}`),
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  // ── 레시피 도구 (v0.13.0) ──────────────────────────────
  server.registerTool(
    "list_egovframe_recipes",
    { title: t("list_egovframe_recipes"), description: d("list_egovframe_recipes", "큐레이션된 레시피(템플릿+컴포넌트 번들) 목록을 반환합니다. apply_egovframe_recipe로 한 번에 조립할 수 있습니다."), inputSchema: {}, annotations: toolAnnotations("list_egovframe_recipes") },
        async () => ({
      content: [{ type: "text", text: JSON.stringify({ recipes: loadRecipes() }, null, 2) }],
    }),
  );

  server.registerTool(
    "apply_egovframe_recipe",
    { title: t("apply_egovframe_recipe"), description: d("apply_egovframe_recipe", "레시피 하나를 골라 프로젝트 생성 → 공통컴포넌트(필요 시 AI 계층) 조립까지 순차 실행합니다. dryRun=true로 전체 계획을 먼저 미리볼 수 있습니다."), inputSchema: {
      recipeId: z.string().describe("list_egovframe_recipes의 id. 예: board-login"),
      projectName: z.string().describe("프로젝트명(artifactId). 소문자·숫자·하이픈"),
      groupId: z.string().default("egovframework.example").describe("자바 groupId"),
      outputDir: z.string().describe("생성할 상위 디렉터리(절대경로 권장)"),
      database: z.enum(ECC_DB_TYPES).optional().describe("DB 스크립트 대상(미지정 시 레시피 기본값)"),
      dryRun: z.boolean().default(false).describe("true면 디스크 변경 없이 전체 계획만 미리보기"),
    }, annotations: toolAnnotations("apply_egovframe_recipe") },
    async (args) => {
      enforceAllowedRoots(args);
      const recipe = loadRecipes().find((r) => r.id === args.recipeId);
      if (!recipe) {
        return { content: [{ type: "text", text: `❌ 알 수 없는 recipeId: ${args.recipeId}` }] };
      }
      const result = await applyRecipe(args as ApplyRecipeOptions);

      const head = args.dryRun
        ? `🔍 레시피 미리보기(dryRun): ${recipe.name}`
        : `✅ 레시피 적용 완료: ${recipe.name}`;
      const text = [
        head,
        `- recipe: ${recipe.id}`,
        ...result.steps,
        ``,
        `다음 단계: validate_egovframe_project(projectDir="${result.project.projectPath}")로 무결성 확인`,
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  // ── 리소스 (v0.13.0) ───────────────────────────────────
  server.resource(
    "components-catalog",
    "egovframe://catalog/components",
    { mimeType: "application/json", description: "공통컴포넌트 카탈로그(요약)" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            loadCatalog().components.map((c) => ({
              id: c.id, name: c.name, category: c.category, dependsOn: c.dependsOn,
            })),
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.resource(
    "templates-catalog",
    "egovframe://catalog/templates",
    { mimeType: "application/json", description: "프로젝트 템플릿·지원 DB" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ templates: TEMPLATES, databases: DB_TYPES }, null, 2) }],
    }),
  );

  server.resource(
    "recipes-catalog",
    "egovframe://catalog/recipes",
    { mimeType: "application/json", description: "레시피 목록" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ recipes: loadRecipes() }, null, 2) }],
    }),
  );

  server.resource(
    "component-detail",
    new ResourceTemplate("egovframe://catalog/components/{id}", { list: undefined }),
    { mimeType: "application/json", description: "단일 공통컴포넌트 상세" },
    async (uri, variables) => {
      const id = Array.isArray(variables.id) ? variables.id[0] : (variables.id as string);
      const c = loadCatalog().components.find((x) => x.id === id);
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(c ?? { error: `unknown id: ${id}` }, null, 2) }],
      };
    },
  );

  // ── 프롬프트 (v0.13.0) ─────────────────────────────────
  server.prompt(
    "scaffold_board_login",
    "게시판+로그인 최소 구성을 만드는 절차를 안내합니다.",
    { projectName: z.string(), database: z.string().optional() },
    ({ projectName, database }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `표준프레임워크로 '${projectName}' 프로젝트를 만들고 게시판+로그인을 붙여줘. ` +
              `apply_egovframe_recipe(recipeId="board-login", projectName="${projectName}"` +
              `${database ? `, database="${database}"` : ""}) 실행 후 validate_egovframe_project로 확인.`,
          },
        },
      ],
    }),
  );

  server.prompt(
    "scaffold_ai_chatbot",
    "백엔드에 RAG 챗봇(AI 계층)을 붙이는 절차를 안내합니다.",
    { projectName: z.string(), stack: z.enum(AI_STACKS).default("spring-ai") },
    ({ projectName, stack }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `'${projectName}' 백엔드를 만들고 ${stack} 기반 AI 챗봇을 붙여줘. ` +
              `apply_egovframe_recipe(recipeId="ai-chatbot-backend", projectName="${projectName}") 실행 후 ` +
              `validate_egovframe_project의 aiChecks로 실행 전제를 확인.`,
          },
        },
      ],
    }),
  );
  // ── 진단 도구 (v0.14.0) ────────────────────────────────
  server.registerTool(
    "diagnose_egovframe_project",
    { title: t("diagnose_egovframe_project"), description: d("diagnose_egovframe_project", "기존(스캐폴딩 도구로 만들지 않은 것 포함) 전자정부 표준프레임워크 프로젝트를 스캔해 빌드시스템·RTE 버전·DbType·설치된 공통컴포넌트(카탈로그 pathPrefixes 지문)·설정 문제를 진단합니다. 디스크를 변경하지 않는 읽기 전용입니다."), inputSchema: {
      projectDir: z.string().describe("진단할 프로젝트 디렉터리(절대경로 권장)"),
    }, outputSchema: OUTPUT_SCHEMAS.diagnose_egovframe_project.shape, annotations: toolAnnotations("diagnose_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = diagnoseProject({ projectDir: args.projectDir });
      // v1.14: 지도 요약 한 줄(정적 해석, 실패해도 진단은 그대로)
      let mapLine = "";
      try { const pm = buildProjectMap({ projectDir: args.projectDir }); (r as unknown as Record<string, unknown>).projectMap = { tables: pm.summary.tables, urls: pm.summary.urls, views: pm.summary.views, orphanMappers: pm.summary.orphanMappers, unresolvedRate: pm.summary.unresolvedRate, durationMs: pm.durationMs }; mapLine = `- 구조 지도: 테이블 ${pm.summary.tables} · URL ${pm.summary.urls} · 화면 ${pm.summary.views} · 고아 매퍼 ${pm.summary.orphanMappers} (map_egovframe_project)`; } catch { /* 지도는 부가 정보 */ }
      const lines = [
        `📋 진단: ${r.projectDir}`,
        `- 빌드: ${r.buildSystem}${r.isEgovProject ? " · egovframe 좌표 감지" : ""}`,
        `- RTE 버전: ${r.egovVersion ?? "미검출"}`,
        `- DbType: ${r.database ?? "미설정"}`,
        `- 감지 컴포넌트(${r.detectedComponents.length}): ${r.detectedComponents.map((c) => c.id).join(", ") || "없음"}`,
        `- AI 계층: ${r.aiLayer ? "있음" : "없음"} / 매니페스트: ${r.hasManifest ? "있음" : "없음"}`,
        `- DB 준비: 조립 스크립트 ${r.dbScripts.componentScripts}개 · 적재용 준비본 ${r.dbScripts.prepared.join(", ") || "없음"} · compose ${r.dbScripts.compose ? "있음" : "없음"}`,
        ...(mapLine ? [mapLine] : []),
      ];
      if (r.issues.length) lines.push(``, `⚠️ 이슈:`, ...r.issues.map((i) => ` · ${i}`));
      if (r.suggestions.length) lines.push(``, `💡 제안:`, ...r.suggestions.map((s) => ` · ${s}`));
      return { content: [{ type: "text", text: lines.join("\n") }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 5.x 전환 진단 도구 (v0.29.0, 1단계 읽기 전용) ──────
  server.registerTool(
    "migrate_egovframe_project",
    { title: t("migrate_egovframe_project"), description: d("migrate_egovframe_project", "표준프레임워크 3.x/4.x 프로젝트를 5.x(Jakarta EE 9+, Spring 6, Java 17) 로 옮기기 위해 바꿔야 할 것을 파일·라인 단위로 진단하고(1단계), apply=true 이면 auto 항목을 실제로 치환합니다(2단계). 진단: RTE Maven 좌표(egovframework.rte → org.egovframe.rte:egovframe-rte-*)·패키지(egovframework.rte.* → org.egovframe.rte.*)·5.x 에서 이름이 바뀌거나 제거된 클래스·javax→jakarta 패키지와 의존성·web.xml 스키마·제거된 egov-* XML 네임스페이스·교체 필요 라이브러리, 항목마다 auto(기계 치환 가능)/manual(코드 수정 필요). 적용: apply=true 는 dryRun=true(기본)면 파일별 변경 미리보기만 돌려주고, dryRun=false 면 auto 항목을 하나의 transaction 으로 치환하며 원본을 migration-backup/<시각>/ 에 보관하고 migration-plan.json 을 남깁니다(중간 실패 시 작업 전 상태로 복구). manual 항목은 건드리지 않고 결과에 남깁니다. verify=true 는 3단계(검증): 적용 뒤 compile 을 실행해 컴파일 오류를 수동 항목과 연결하고 \"이 항목을 처리하면 해결될 오류 수\" 순으로 작업 목록을 만듭니다. 3.x 공통컴포넌트 소스가 섞여 있으면 컴포넌트 단위 재조립 권고를 내고 skipComponents 로 치환에서 뺄 수 있습니다. 규칙은 egovframe-runtime·egovframe-common-components 태그 비교로 만든 동봉 카탈로그(catalog/migration-rules.json)에서 읽습니다. target 에 5.0.2 같은 5.0.2·5.1.0 같은 5.y.z 를 주면 이미 5.x 인 프로젝트의 갱신 모드가 됩니다(5.1.0 은 GitHub 태그 없이 저장소에 배포된 버전 — 근거는 sources jar 비교): parent·RTE 버전 속성·RTE 의존성 리터럴 버전과 예전 parent 기본값을 그대로 덮어쓴 속성은 auto, 그 사이 바뀐 RTE API·동작(보안 설정 Bean 시그니처, 엑셀 수식 주입 방지, XML XXE 차단 등)을 프로젝트가 참조하는 곳과 공통컴포넌트 최신 유지(upgrade·reassemble 안내)는 manual 로 보고하며, apply·dryRun·verify 는 전환과 같게 동작합니다(백업에 update-plan.json, 규칙 catalog/update-rules.json)."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장)"),
      target: z.string().regex(/^(5\.x|5\.\d+\.\d+)$/).default("5.x").describe("전환 목표. 5.x(기본) = 3.x/4.x → 5.x 전환, 5.0.2·5.1.0 같은 5.y.z = 이미 5.x 인 프로젝트를 그 버전으로 갱신(parent·RTE 버전 auto, 그 사이 바뀐 RTE API·동작 참조 manual, 공통컴포넌트 최신 유지 안내). 5.1.0 은 공식 템플릿이 쓰는 버전(실행환경 저장소의 Final 태그는 아직 없음 — 규칙 근거는 저장소 배포본)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("출력 형식. markdown=사람이 읽는 요약, json=항목 배열 그대로"),
      apply: z.boolean().default(false).describe("true 면 2단계(적용). false(기본)면 진단만"),
      dryRun: z.boolean().default(true).describe("apply=true 일 때만 의미. true(기본)면 파일별 변경 미리보기만, false 면 실제로 치환(백업 생성)"),
      verify: z.boolean().default(false).describe("true 면 3단계(검증): 진단 후 compile 을 실행해 컴파일 오류를 수동 항목과 연결한 작업 목록을 반환(apply 와 함께 쓰지 않음, 빌드 도구 필요)"),
      skipComponents: z.boolean().default(false).describe("true 면 3.x 공통컴포넌트 디렉터리(재조립 권고 대상)의 자동 항목을 치환하지 않고 수동으로 남김"),
    }, outputSchema: OUTPUT_SCHEMAS.migrate_egovframe_project.shape, annotations: toolAnnotations("migrate_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      if (isUpdateTarget(args.target)) {
        // v0.46: 5.x 안의 갱신
        const r = args.verify ? await verifyUpdate({ projectDir: args.projectDir, target: args.target })
          : args.apply ? await applyUpdate({ projectDir: args.projectDir, target: args.target, dryRun: args.dryRun })
          : updateProject({ projectDir: args.projectDir, target: args.target });
        const text = args.format === "json" ? JSON.stringify(stripEdits(r), null, 2) : renderUpdateMarkdown(r);
        return { content: [{ type: "text", text }], structuredContent: stripEdits(r) };
      }
      const target = "5.x" as const;
      if (args.verify) {
        const r = await verifyMigration({ projectDir: args.projectDir, target, skipComponents: args.skipComponents });
        const text = args.format === "json" ? JSON.stringify(stripEdits(r), null, 2) : renderMigrationVerifyMarkdown(r);
        return { content: [{ type: "text", text }], structuredContent: stripEdits(r) };
      }
      if (args.apply) {
        const r = await applyMigration({ projectDir: args.projectDir, target, dryRun: args.dryRun, skipComponents: args.skipComponents });
        const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderMigrationApplyMarkdown(r);
        return { content: [{ type: "text", text }], structuredContent: stripEdits(r) };
      }
      const r = migrateProject({ projectDir: args.projectDir, target, skipComponents: args.skipComponents });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderMigrationMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: stripEdits(r) };
    },
  );
  // ── 의존성 점검 도구 (v0.30.0, 읽기 전용) ──────────────
  server.registerTool(
    "check_egovframe_dependencies",
    { title: t("check_egovframe_dependencies"), description: d("check_egovframe_dependencies", "프로젝트의 Maven/Gradle 의존성(resolve=true 면 빌드 도구로 해석한 전이 의존성까지, 트리 경로와 선언·해석 버전 차이 포함)을 공식 5.x parent(egovframe-web-config-parent·egovframe-boot-starter-parent)가 관리하는 기준 버전, Spring Boot BOM 전체(spring-boot-dependencies + import 한 단계), RTE 모듈 18종의 전이 의존성과 대조해 기준 충족/기준 미만/parent 관리/전환 대상(3.x·4.x RTE, javax 좌표)/교체 필요(DBCP 1.x·Log4j 1.x·Jackson 1·Ehcache 2 등)/벤더 배포(국내 DBMS·GPKI 등)/기준 없음 으로 분류하고 항목마다 기준 출처(parent 직접·계열·Boot BOM·RTE 전이)를 적으며, 5.x parent 사용 여부와 Java 버전, 보안 설정 존재 여부(sec.security 컴포넌트·CSRF·XSS 필터·보안 헤더·HTTPS 저장소)를 파일·라인 근거와 함께 보고합니다. 기본은 오프라인(동봉 기준 catalog/dependency-baseline.json)이며 offline=false 일 때만 OSV(api.osv.dev)로 알려진 취약점을 조회합니다. 디스크를 변경하지 않습니다. 멀티 모듈 작업공간이면 모듈별로 판정하고(모듈 parent·Gradle 버전 변수·공식 parent BOM) 모듈 요약을 함께 냅니다. parent 5.1.0 프로젝트는 5.1 기준(BOM egovframe-rte-root, GitHub 태그 없이 저장소에 배포된 버전)으로 판정하고, -egov.N 재빌드 좌표는 원 버전으로 비교·OSV 조회합니다."), inputSchema: {
      projectDir: z.string().describe("점검할 프로젝트 디렉터리(절대경로 권장)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      offline: z.boolean().default(true).describe("true(기본)면 네트워크 없이 기준 대조만, false 면 OSV 취약점 조회 추가"),
      resolve: z.boolean().default(false).describe("true 면 빌드 도구(Maven dependency:tree / Gradle dependencies)로 전이 의존성까지 해석해 함께 판정(빌드 도구·저장소 접근 필요, 수십 초)"),
      resolveScope: z.enum(["runtime", "all"]).default("runtime").describe("resolve 범위: runtime(compile+runtime, 기본) | all(test·provided 포함)"),
      resolveTimeoutMs: z.number().int().min(10_000).max(1_800_000).default(300_000).describe("해석 명령 타임아웃(ms)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("출력 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_dependencies.shape, annotations: toolAnnotations("check_egovframe_dependencies") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await checkDependencies({ progress: progressFromExtra(extra), projectDir: args.projectDir, offline: args.offline, resolve: args.resolve, resolveScope: args.resolveScope, resolveTimeoutMs: args.resolveTimeoutMs, rulePacks: args.rulePacks });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderDependencyMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 공통컴포넌트 재조립 (v0.38.0) ─────────────────────
  server.registerTool(
    "reassemble_egovframe_components",
    { title: t("reassemble_egovframe_components"), description: d("reassemble_egovframe_components", "3.x/4.x(또는 이전 5.x) 프로젝트에 복사돼 있는 공통컴포넌트 소스를 카탈로그 고정 버전(현재 v5.0.7)으로 다시 조립합니다. (1) 프로젝트 파일의 git blob id 를 공식 egovframe-common-components 후보 태그(좌표 세대별)와 대조해 원본 태그를 식별하고(파일 내용을 내려받지 않음, sourceTag 로 지정 가능) (2) 원본·현재·목표로 파일마다 목표와 같음/원본 그대로(교체)/사용자 수정/5.x 신규/5.x 에서 제거/원본 미확인/사용자 추가를 판정한 뒤 (3) dryRun=false 면 하나의 transaction 으로 목표 파일을 쓰고(아카이브 sha256 검증), 5.x 에 없는 원본 파일은 백업 후 지우고, 사용자 수정 소스는 교체하되 원본 대비 변경을 unified diff 패치로 보존하며(설정·자산 파일은 사용자본을 유지하고 목표본을 참고로 저장) 매니페스트를 기록해 이후 upgrade·validate·remove 도구가 적용되게 합니다. 백업·패치·reassemble-plan.json 은 migration-backup/<시각>-reassemble-*/ 에 남고, 작업 목록(패치 다시 반영·5.x 제거 파일·설정 비교)을 돌려줍니다. verify=true 면 적용 뒤 compile 을 실행해 오류를 작업 목록 파일에 붙입니다. 원본 태그 비교에 git 이 필요하며 캐시는 EGOVFRAME_CACHE_DIR(기본 ~/.cache/egovframe-scaffold-mcp)에 둡니다. v1.12: reapply=true 면 사용자 수정 파일(소스·설정)을 원본·현재·목표 3-way(git merge-file)로 합쳐 충돌 없는 것만 그 결과로 쓰고, 충돌·이진은 지금처럼 목표본 + 패치 + 작업 목록(충돌 hunk 수)으로 남깁니다 — 파일에 충돌 표식을 넣지 않습니다. verify=true 와 함께 쓰면 합친 파일에서 컴파일 오류가 나는 것은 목표본으로 되돌립니다."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장)"),
      components: z.array(z.string()).optional().describe("재조립할 컴포넌트 id(그룹 id 는 하위 컴포넌트로 펼침). 미지정 시 감지된 컴포넌트 전부"),
      sourceTag: z.string().regex(/^(auto|[A-Za-z0-9._-]+)$/).default("auto").describe("원본 태그(예: v3.10.0). auto(기본)면 파일 대조로 식별"),
      database: z.enum(ECC_DB_TYPES).optional().describe("지정 시 컴포넌트별 DDL·DML 을 scripts/egovframe-components/<db>/ 에 함께 생성"),
      dryRun: z.boolean().default(true).describe("true(기본)면 분류·계획만, false 면 적용(transaction)"),
      verify: z.boolean().default(false).describe("적용 뒤 compile 실행해 오류를 작업 목록에 연결(reapply=true 면 합친 파일에 오류가 있으면 목표본으로 되돌림)"),
      reapply: z.boolean().default(false).describe("사용자 수정 파일을 원본·현재·목표 3-way 로 합쳐 충돌 없는 것만 자동 반영(충돌은 파일에 표식을 남기지 않고 작업 목록으로)"),
      compareChecks: z.boolean().default(false).describe("v1.29: 이 재조립으로 닫히는·새로 생기는 점검 항목(보안약점·접근 통제·개인정보·운영·정합성)을 냄 — dryRun 이면 프로젝트 사본에 적용해 잰 예상(원본 불변, 목표 파일을 내려받음), 적용이면 전후 비교"),
      timeoutMs: z.number().int().min(10_000).max(1_800_000).default(300_000).describe("verify 컴파일 타임아웃(ms)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("출력 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.reassemble_egovframe_components.shape, annotations: toolAnnotations("reassemble_egovframe_components") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await reassembleComponents({ progress: progressFromExtra(extra), projectDir: args.projectDir, components: args.components, sourceTag: args.sourceTag, database: args.database, dryRun: args.dryRun, verify: args.verify, compareChecks: args.compareChecks, reapply: args.reapply, timeoutMs: args.timeoutMs });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderReassembleMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 네트워크 진단 도구 (v0.31.0) ──────────────────────
  server.registerTool(
    "diagnose_egovframe_network",
    { title: t("diagnose_egovframe_network"), description: d("diagnose_egovframe_network", "이 서버의 도구들이 내려받는 외부 호스트(codeload.github.com·raw.githubusercontent.com·media.githubusercontent.com·maven.egovframe.go.kr·repo1.maven.org·registry.npmjs.org·api.osv.dev)에 DNS 조회와 HEAD 요청을 실제로 보내 접속 가능 여부·소요 시간·실패 종류(DNS·타임아웃·TLS·프록시 인증·거부)를 보고하고, 환경에 맞는 처방(HTTPS_PROXY+NODE_USE_ENV_PROXY=1, NODE_OPTIONS=--dns-result-order=ipv4first, NODE_EXTRA_CA_CERTS)을 bash/cmd/PowerShell 명령으로 안내합니다. 프로젝트 생성·컴포넌트 조립이 타임아웃으로 실패할 때 먼저 실행하세요. 파일을 쓰지 않으며 프로젝트 디렉터리도 필요 없습니다."), inputSchema: {
      hosts: z.array(z.enum(NETWORK_HOSTS.map((h) => h.host) as [string, ...string[]])).optional().describe("점검할 호스트(기본: 전부)"),
      timeoutMs: z.number().int().min(1000).max(60_000).default(10_000).describe("호스트당 제한 시간(ms, 기본 10000)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("출력 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.diagnose_egovframe_network.shape, annotations: toolAnnotations("diagnose_egovframe_network") },
    async (args) => {
      const r = await diagnoseNetwork({ hosts: args.hosts, timeoutMs: args.timeoutMs });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderNetworkMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── AGENTS.md 생성 도구 (v0.31.0) ─────────────────────
  server.registerTool(
    "generate_agents_md",
    { title: t("generate_agents_md"), description: d("generate_agents_md", "프로젝트를 진단해 AI 코딩 도구(Claude Code·Copilot·Cursor 등)용 AGENTS.md 를 생성합니다 — 빌드·테스트 명령(래퍼 감지), RTE 버전과 5.x 전환 상태, DbType, 기본 패키지·설정 디렉터리, 설치 공통컴포넌트(매니페스트 관리 여부), 지켜야 할 규칙(좌표·백업 디렉터리·비밀 정보·의존성 기준), 사용할 수 있는 MCP 도구. 기존 파일은 overwrite=true 가 아니면 거부하고, dryRun=true 면 내용만 돌려줍니다. 한국어(기본)·영어."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장)"),
      fileName: z.string().regex(/^[A-Za-z0-9_.-]{1,64}\.md$/).default("AGENTS.md").describe("파일명(프로젝트 루트 기준, 기본 AGENTS.md — CLAUDE.md 등으로 바꿀 수 있음)"),
      lang: z.enum(["ko", "en"]).default("ko").describe("문서 언어"),
      overwrite: z.boolean().default(false).describe("기존 파일 덮어쓰기(transaction, 실패 시 원복)"),
      dryRun: z.boolean().default(false).describe("true 면 파일을 쓰지 않고 내용만 반환"),
    }, annotations: toolAnnotations("generate_agents_md") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await generateAgentsMd({ projectDir: args.projectDir, fileName: args.fileName, lang: args.lang, overwrite: args.overwrite, dryRun: args.dryRun });
      const head = r.dryRun ? `📝 dryRun — ${r.fileName} 미리보기 (기록 없음)` : `✅ ${r.filePath} ${r.overwritten ? "덮어씀" : "생성"}`;
      return { content: [{ type: "text", text: `${head}\n\n${r.content}` }] };
    },
  );

  server.registerTool(
    "generate_egovframe_sbom",
    { title: t("generate_egovframe_sbom"), description: d("generate_egovframe_sbom", "Maven/Gradle 프로젝트의 SBOM 을 CycloneDX 1.6 JSON(기본) 또는 SPDX 2.3 JSON(bomFormat=spdx-json — 패키지·DEPENDS_ON 관계·purl·공급자·작성자·생성 시각)으로 만듭니다(빌드 파일 변경 없음). Maven 은 cyclonedx-maven-plugin(makeAggregateBom, 해시·라이선스 포함), Gradle 은 해석된 의존성 트리로 문서를 구성합니다. enrich=true(기본)면 component 마다 기준 판정(egovframe:status·basis·baseline)을 properties 로 붙이고, offline=false 면 OSV 로 알려진 취약점을 vulnerabilities[] 로 넣습니다. 출력은 프로젝트 안 경로(기본 sbom/bom.cdx.json)만 허용하고 기존 파일은 overwrite=true 가 아니면 거부하며, dryRun(기본)은 실행 없이 계획만 돌려줍니다. 2027년부터 단계화되는 공공기관 SBOM 등록·제출에 쓸 수 있는 표준 형식입니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      outputPath: z.string().optional().describe("프로젝트 상대 출력 경로(기본 sbom/bom.cdx.json, spdx-json 이면 sbom/bom.spdx.json)"),
      bomFormat: z.enum(["cyclonedx-json", "spdx-json"]).default("cyclonedx-json").describe("SBOM 형식: cyclonedx-json(CycloneDX 1.6, 기본) | spdx-json(SPDX 2.3 — CycloneDX 로 만든 뒤 변환)"),
      scope: z.enum(["runtime", "all"]).default("runtime").describe("runtime(compile+runtime, 기본) | all(test·provided 포함)"),
      enrich: z.boolean().default(true).describe("component 마다 기준 판정 속성 부착"),
      supplier: z.string().min(1).max(200).optional().describe("공급자(주 component·문서 metadata.supplier) — 없으면 pom <organization><name>"),
      author: z.string().min(1).max(200).optional().describe("SBOM 작성자(metadata.authors) — 없으면 supplier"),
      componentName: z.string().min(1).max(200).optional().describe("주 component 이름 덮어쓰기(기본 artifactId)"),
      componentVersion: z.string().min(1).max(100).optional().describe("주 component 버전 덮어쓰기(기본 pom version)"),
      fillSuppliers: z.boolean().optional().describe("공급자가 없는 component 를 공급자 표(catalog/sbom-rules.json)로 보완(egovframe:supplierBasis=catalog) — 기본은 enrich 와 같음"),
      offline: z.boolean().default(true).describe("false 면 OSV 조회 결과를 vulnerabilities[] 로 포함"),
      overwrite: z.boolean().default(false).describe("기존 출력 파일 덮어쓰기 허용"),
      dryRun: z.boolean().default(true).describe("true(기본)면 실행 없이 명령·출력 경로만 보고"),
      timeoutMs: z.number().int().min(10_000).max(1_800_000).default(600_000).describe("생성 명령 타임아웃(ms)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.generate_egovframe_sbom.shape, annotations: toolAnnotations("generate_egovframe_sbom") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await generateSbom({ progress: progressFromExtra(extra), projectDir: args.projectDir, outputPath: args.outputPath, format: args.bomFormat, scope: args.scope, enrich: args.enrich, offline: args.offline, overwrite: args.overwrite, dryRun: args.dryRun, timeoutMs: args.timeoutMs, supplier: args.supplier, author: args.author, componentName: args.componentName, componentVersion: args.componentVersion, fillSuppliers: args.fillSuppliers });
      const { bom: _bom, spdx: _spdx, ...structured } = r; // 문서 전체는 파일에 있으므로 구조화 출력에서 제외
      const text = args.format === "json" ? JSON.stringify(structured, null, 2) : renderSbomMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: structured as unknown as Record<string, unknown> };
    },
  );
  // ── 폐쇄망 오프라인 번들 (v0.42) ──────────────────────
  server.registerTool(
    "prepare_egovframe_offline_bundle",
    { title: t("prepare_egovframe_offline_bundle"), description: d("prepare_egovframe_offline_bundle", "망분리(폐쇄망) 개발 환경용 오프라인 번들을 인터넷 PC 에서 만듭니다. OSV Maven 취약점 전체 덤프·고정 공통컴포넌트 아카이브(sha256 검증)·Initializr zip 템플릿(고정 지문)·재조립용 공식 공통컴포넌트 태그 미러를 한 디렉터리에 담고 bundle-manifest.json(파일별 sha256·크기·출처 URL·받은 시각)을 씁니다. 새(또는 빈) 디렉터리에만 쓰며 dryRun(기본)은 받을 목록만 보여 줍니다. 폐쇄망 PC 에서 환경변수 EGOVFRAME_OFFLINE_BUNDLE 에 옮긴 경로를 지정하면 다운로드는 번들 파일을 지문 검증 후 쓰고, offline=false 의 OSV 조회는 로컬 덤프로 판정하며(스냅숏 기준일 표시·30일 넘으면 경고), 재조립은 번들 미러를 씁니다. Maven 의존성 jar 는 담지 않습니다(기관 저장소 미러 사용)."), inputSchema: {
      outputDir: z.string().describe("번들을 만들 디렉터리(없거나 비어 있어야 함)"),
      include: z.array(z.enum(["osv", "components", "templates", "origin", "otel"])).min(1).default(["osv", "components", "templates", "origin"]).describe("담을 항목(otel: OpenTelemetry Java 에이전트 jar — 기본 포함 아님, v1.16)"),
      templates: z.array(z.string()).optional().describe("담을 템플릿 id(기본: 고정 지문이 있는 Initializr zip 템플릿 전부, 저장소 템플릿은 지정할 때만)"),
      dryRun: z.boolean().default(true).describe("true(기본)면 받을 목록만"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.prepare_egovframe_offline_bundle.shape, annotations: toolAnnotations("prepare_egovframe_offline_bundle") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await prepareEgovframeOfflineBundle({ progress: progressFromExtra(extra), outputDir: args.outputDir, include: args.include, templates: args.templates, dryRun: args.dryRun });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderBundleMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 납품 패키지 (v1.1) ─────────────────────────────────
  server.registerTool(
    "prepare_egovframe_delivery",
    { title: t("prepare_egovframe_delivery"), description: d("prepare_egovframe_delivery", "감리·검수에 내는 산출물을 새 디렉터리 하나에 모읍니다 — 전환 준비도 평가서, 의존성 조치 목록, SBOM(CycloneDX 1.6·SPDX 2.3), SBOM 점검과 VEX 초안, 보안약점 결과와 SARIF, 컨테이너·배포 산출물, (지정 시) 빌드 결과. delivery-manifest.json(파일별 sha256·크기, 도구 버전, 입력 지문, 전체 지문 rootHash)과 목차 index.md 를 쓰고, 실패한 항목은 빼지 않고 이유와 함께 목차에 남깁니다. previousDelivery 를 주면 이전 차수와 비교한 diff.md(등급·SBOM 구성요소와 버전·새/해소 취약점·새/해소 보안약점)를 만들고 이전 VEX 의 사람 판단을 보존합니다. verify=true 면 받은 패키지(outputDir)의 지문을 다시 계산해 변조·누락을 봅니다. 프로젝트는 읽기만 하고(SBOM 도 프로젝트에 쓰지 않음) outputDir 는 비어 있어야 합니다. dryRun(기본)은 계획만, zip=true 면 <outputDir>.zip 도 만듭니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장) — 읽기만 함"),
      outputDir: z.string().describe("패키지를 만들 디렉터리(프로젝트 밖, 없거나 비어 있어야 함). verify=true 면 검증할 패키지 디렉터리"),
      include: z.array(z.enum(DELIVERY_ITEMS as [string, ...string[]])).min(1).default(DELIVERY_DEFAULT_INCLUDE).describe("담을 항목(기본: build 를 뺀 전부 — build 는 로컬 JDK·Maven/Gradle 로 package 를 실제 실행)"),
      previousDelivery: z.string().optional().describe("이전 차수 패키지 디렉터리 — 비교 절(diff.md)과 VEX 판단 보존"),
      offline: z.boolean().default(true).describe("false 면 OSV 취약점 조회(의존성·SBOM·평가서, 오프라인 번들이 있으면 번들로)"),
      supplier: z.string().min(1).max(200).optional().describe("SBOM 공급자(없으면 pom <organization><name>)"),
      zip: z.boolean().default(false).describe("true 면 <outputDir>.zip 도 만듦"),
      verify: z.boolean().default(false).describe("true 면 만들지 않고 outputDir 의 manifest 지문을 재검증"),
      dryRun: z.boolean().default(true).describe("true(기본)면 계획만"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.prepare_egovframe_delivery.shape, annotations: toolAnnotations("prepare_egovframe_delivery") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      if (args.verify) {
        const v = verifyDelivery(args.outputDir);
        const r = { mode: "verify" as const, outputDir: v.dir, verify: { ok: v.ok, verified: v.verified, mismatched: v.mismatched, missing: v.missing, extra: v.extra, rootHashMatches: v.rootHashMatches, manifest: v.manifest }, notes: v.notes };
        const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderVerifyMarkdown(v);
        return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
      }
      const p = await prepareDelivery({ progress: progressFromExtra(extra), projectDir: args.projectDir, outputDir: args.outputDir, include: args.include as never, previousDelivery: args.previousDelivery, offline: args.offline, supplier: args.supplier, zip: args.zip, dryRun: args.dryRun });
      const r = { mode: "prepare" as const, ...p };
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderDeliveryMarkdown(p);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 전환 리허설 (v0.41) ───────────────────────────────
  server.registerTool(
    "rehearse_egovframe_migration",
    { title: t("rehearse_egovframe_migration"), description: d("rehearse_egovframe_migration", "프로젝트를 건드리지 않고 사본에서 5.x 전환을 미리 돌려 봅니다. 사본(EGOVFRAME_CACHE_DIR/rehearsal, 빌드 산출물·VCS·백업 제외)에서 (1) 공통컴포넌트 재조립(원본 태그 식별이 깨지지 않도록 전환 적용보다 먼저) (2) 전환 자동 항목 적용 (3) 컴파일 — Maven 은 javac 를 fork 해 -Xmaxerrs 로 오류 100개 상한 없이 모두 셈 (4) 사본 pom 을 공식 공통컴포넌트 고정 태그 pom 기준(parent·누락 좌표·버전·scope·parent 관리 속성)으로 맞춘 뒤 다시 컴파일합니다. 두 시점의 오류 수, 누락 패키지와 후보 좌표, 같은 파일의 연쇄 오류, 남는 수동 항목·파일, 사라지는 오류 순 작업 목록, 사본에 적용한 pom 패치를 돌려주고, 실행 전후 디렉터리 지문으로 원본 불변을 확인합니다. 최근 결과는 평가서 6절에 실측으로 표시됩니다. keepWorkspace=true 면 사본을 남깁니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장) — 읽기만 함"),
      steps: z.array(z.enum(["reassemble", "migrate", "verify", "align-pom"])).min(1).default(["reassemble", "migrate", "verify", "align-pom"]).describe("실행할 단계(순서는 고정)"),
      components: z.array(z.string()).optional().describe("재조립 대상 컴포넌트 id(기본: 감지된 전부)"),
      sourceTag: z.string().default("auto").describe("재조립 원본 태그(기본 auto = 식별)"),
      keepWorkspace: z.boolean().default(false).describe("true 면 사본을 지우지 않고 경로를 돌려줌"),
      reapply: z.boolean().default(false).describe("재조립 때 사용자 수정을 3-way 로 다시 적용해 봄(사본에서, 자동·충돌 수를 결과에)"),
      compareChecks: z.boolean().default(true).describe("v1.29: 단계를 마친 사본과 원본의 정적 점검 결과를 견줘 닫히는·새로 생기는 항목을 냄(기본 true)"),
      timeoutMs: z.number().int().min(30_000).max(3_600_000).default(900_000).describe("컴파일 1회 타임아웃(ms)"),
      topN: z.number().int().min(1).max(100).default(20).describe("작업 목록 수"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.rehearse_egovframe_migration.shape, annotations: toolAnnotations("rehearse_egovframe_migration") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await rehearseMigration({ progress: progressFromExtra(extra), compareChecks: args.compareChecks, projectDir: args.projectDir, steps: args.steps, components: args.components, sourceTag: args.sourceTag === "auto" ? undefined : args.sourceTag, keepWorkspace: args.keepWorkspace, reapply: args.reapply, timeoutMs: args.timeoutMs, topN: args.topN });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderRehearsalMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 컨테이너·배포 산출물 (v0.45) ──────────────────────
  server.registerTool(
    "generate_egovframe_deploy",
    { title: t("generate_egovframe_deploy"), description: d("generate_egovframe_deploy", "프로젝트 진단(빌드 도구·패키징·Boot 여부·웹·actuator·DbType·설정 파일)으로 컨테이너·배포 산출물을 만듭니다 — Dockerfile(멀티 스테이지: Maven/Gradle 빌드 → Classic war 는 Tomcat 10.1(Servlet 6.1 이상이면 11.0)에 ROOT 로 풀어서, Boot jar 는 eclipse-temurin JRE 로; 비루트·HEALTHCHECK·Asia/Seoul·UTF-8, buildInImage=false 면 미리 빌드한 산출물), .dockerignore, deploy/docker-compose.yml(앱 + DbType 별 DB 컨테이너 mysql·mariadb·postgres, 템플릿 DDL·DATA 초기화, 상용 DB 는 연결 정보만), Kubernetes 매니페스트(deploy/k8s/<app>.yaml — Deployment(startup·readiness·liveness 프로브, 비루트 securityContext, 리소스)·Service·ConfigMap·Secret·선택 Ingress). DB 설정은 Boot 는 Spring 환경 변수(Globals.mysql.Url → GLOBALS_MYSQL_URL), Classic 은 globals.properties 사본을 볼륨·Secret 으로 덮어씁니다. imageRegistry 로 기반 이미지를 사내 레지스트리(폐쇄망)에서 받습니다. 새 파일만 쓰고(기존 파일 거부) dryRun(기본)은 내용만 보여 줍니다. 멀티 모듈·라이브러리 jar·빌드 파일 없는 프로젝트는 이유를 돌려줍니다. 멀티 모듈 작업공간(Maven <modules>·Gradle include·루트 빌드 파일 없는 독립 프로젝트 묶음)이면 서비스 모듈마다 이미지(자체 Dockerfile 은 그대로)와 하나의 docker-compose·서비스별 Kubernetes 매니페스트를 만들고, 설정의 localhost 참조(설정 서버·디스커버리·DB·메시지 브로커·캐시)를 서비스 이름으로 바꿉니다(모듈 설정은 환경 변수, 설정 서버 저장소는 사본). modules 로 일부 서비스만 고릅니다. v1.16: observability=\"otel\" 이면 OpenTelemetry Java 에이전트(고정 버전·sha256 확인, 폐쇄망은 빌드 컨텍스트 deploy/otel/ 의 jar 또는 --build-arg OTEL_AGENT_URL)를 이미지에 두고 compose·Kubernetes 가 JAVA_TOOL_OPTIONS·OTEL_SERVICE_NAME·OTEL_EXPORTER_OTLP_ENDPOINT·OTEL_RESOURCE_ATTRIBUTES 로 붙여 OpenTelemetry Collector(core 배포판, Apache-2.0)로 trace·metric·log 를 보냅니다 — 수집기는 기본 debug 출력, 기관 백엔드(otlp_http·prometheus)는 설정 주석, 저장·대시보드(AGPL 스택)는 동봉하지 않음."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      targets: z.array(z.enum(["docker", "compose", "k8s"])).min(1).default(["docker", "compose", "k8s"]).describe("만들 산출물(compose 는 Dockerfile 도 함께)"),
      jdk: z.enum(["17", "21"]).default("17").describe("JDK(빌드·실행 이미지)"),
      imageRegistry: z.string().regex(DEPLOY_IMAGE_REGISTRY_RE, "예: docker.io/library, harbor.example.go.kr/dockerhub").default("docker.io/library").describe("기반 이미지 레지스트리(폐쇄망 사내 레지스트리·프록시 캐시) — Dockerfile ARG BASE_REGISTRY 기본값"),
      image: z.string().regex(DEPLOY_IMAGE_RE).optional().describe("앱 이미지 이름(기본 <appName>:<version>)"),
      appName: z.string().regex(/^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$/).optional().describe("앱 이름(기본 artifactId)"),
      buildInImage: z.boolean().default(true).describe("true: 이미지 안에서 빌드(멀티 스테이지) · false: 미리 빌드한 target/*.war·jar 를 담음(폐쇄망에서 컨테이너 안 Maven 접근이 어려울 때)"),
      dockerfilePath: z.string().default("Dockerfile").describe("Dockerfile 경로(프로젝트 상대) — 템플릿에 이미 Dockerfile 이 있으면 deploy/Dockerfile 등"),
      ingressHost: z.string().regex(DEPLOY_HOST_RE).optional().describe("Kubernetes Ingress 호스트(주면 Ingress 추가)"),
      dryRun: z.boolean().default(true).describe("true(기본)면 쓰지 않고 내용만"),
      modules: z.array(z.string().regex(/^[\w.\-\/]{1,120}$/)).max(50).optional().describe("멀티 모듈 작업공간에서 일부 서비스만(모듈 이름·경로). 그 서비스가 먼저 띄워야 하는 서비스·인프라는 함께 들어감"),
      observability: z.enum(["none", "otel"]).default("none").describe("otel 이면 OpenTelemetry Java 에이전트(이미지, sha256 확인, 폐쇄망은 deploy/otel/ 의 jar)·수집기(compose·k8s, core 배포판 — debug 출력, 기관 백엔드는 주석 예시)·앱 환경 변수(JAVA_TOOL_OPTIONS·OTEL_*)를 함께 만듦(단일 프로젝트)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.generate_egovframe_deploy.shape, annotations: toolAnnotations("generate_egovframe_deploy") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await generateDeploy({ projectDir: args.projectDir, targets: args.targets, jdk: args.jdk, imageRegistry: args.imageRegistry, image: args.image, appName: args.appName, buildInImage: args.buildInImage, dockerfilePath: args.dockerfilePath, ingressHost: args.ingressHost, dryRun: args.dryRun, modules: args.modules, observability: args.observability });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderDeployMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 보안약점 점검 (v0.44) ─────────────────────────────
  server.registerTool(
    "check_egovframe_secure_coding",
    { title: t("check_egovframe_secure_coding"), description: d("check_egovframe_secure_coding", "행정안전부·KISA 「소프트웨어 개발보안 가이드」(2021) 구현단계 보안약점 중 정적 패턴으로 오탐을 통제할 수 있는 항목을 소스에서 찾습니다 — SQL 삽입(MyBatis ${…}·iBATIS $…$·JDBC 문자열 연결), 크로스사이트 스크립트(요청 값·EL param/header/cookie 무이스케이프 출력, <c:out escapeXml=\"false\">), 경로 조작, 신뢰되지 않는 URL 자동접속, 운영체제 명령어, XML 외부개체, 취약한 해시·암호, 보안 문맥의 부적절한 난수, 코드·설정의 하드코드된 중요정보, HttpOnly·Secure 없는 쿠키, printStackTrace, 빈 catch, 역직렬화, 남은 디버그 출력. 규칙은 catalog/secure-coding-rules.json 데이터이고 주석은 무시합니다. 항목마다 파일·라인·CWE·등급·조치와 출처(공통컴포넌트 원본·수정본·매니페스트 없음·프로젝트 코드·테스트)를 냅니다. 예외는 .egovframe-secure-ignore.json(사유·검토자 필수), baselinePath(이전 JSON 결과·SARIF)와 비교해 새 항목 표시, format=sarif 또는 sarifPath 로 SARIF 2.1.0(GitHub code scanning 등). v1.5: 메서드 안 데이터 흐름(요청 파라미터·헤더·쿠키·Spring 바인딩 값 → 대입·결합·append → JDBC·파일 경로·OS 명령·리다이렉트)으로 등급을 올리거나 내리고 변수를 거친 미탐을 찾습니다(메서드 간 흐름은 보지 않음). v1.7: HTMLTagFilter 가 등록돼 있으면(요청 값을 엔티티로 저장) c:out escapeXml=\"false\" 를 낮음으로 보고 사유를 적습니다. 고칠 수 있는 항목은 fix_egovframe_secure_coding 으로. 패턴 기반 진단 보조이며 공인 진단을 대체하지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장) — 읽기만 함"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      rules: z.array(z.string()).optional().describe("점검할 규칙 id(기본 전체)"),
      paths: z.array(z.string()).optional().describe("프로젝트 상대 경로 접두어로 좁히기(예: src/main/java/egovframework/example)"),
      includeTests: z.boolean().default(true).describe("src/test 도 점검(등급은 낮음으로)"),
      baselinePath: z.string().optional().describe("이전 결과(format=json 출력 또는 SARIF, 프로젝트 상대 경로) — 새로 생긴 항목만 표시"),
      sarifPath: z.string().optional().describe("SARIF 2.1.0 을 쓸 프로젝트 상대 경로(예: egovframe-secure.sarif)"),
      overwrite: z.boolean().default(false).describe("sarifPath 가 있으면 덮어쓰기"),
      dataFlow: z.boolean().default(true).describe("v1.5: 메서드 안 데이터 흐름 분석 — 요청 값이 SQL·파일 경로·OS 명령·리다이렉트 인자로 들어가면 등급을 올리고(경로를 note·flow·SARIF codeFlows 에), 상수만이면 내리며, 변수를 거친 흐름도 찾음. false 면 v1.4 까지의 패턴 판정만"),
      maxFindings: z.number().int().min(1).max(20_000).default(2000).describe("응답에 담을 최대 항목 수(SARIF 파일에는 전부)"),
      topN: z.number().int().min(1).max(500).optional().describe("Markdown 상세 항목 수(기본 40)"),
      top: z.number().int().min(1).max(500).optional().describe("[deprecated 1.0.0 — topN 을 쓰세요, 2.0.0 에서 제거] Markdown 상세 항목 수"),
      format: z.enum(["markdown", "json", "sarif"]).default("markdown").describe("응답 형식(sarif 는 SARIF 2.1.0 JSON 본문)"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_secure_coding.shape, annotations: toolAnnotations("check_egovframe_secure_coding") },
    async (raw) => {
      enforceAllowedRoots(raw);
      const { args, warnings } = applyDeprecatedParams("check_egovframe_secure_coding", raw);
      const r = await checkSecureCoding({ rulePacks: args.rulePacks, projectDir: args.projectDir, rules: args.rules, paths: args.paths, includeTests: args.includeTests, baselinePath: args.baselinePath, sarifPath: args.sarifPath, overwrite: args.overwrite, dataFlow: args.dataFlow, maxFindings: args.maxFindings });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : args.format === "sarif" ? JSON.stringify(toSarif(r), null, 2) : renderSecureCodingMarkdown(r, args.topN ?? 40);
      // 경고는 본문과 섞지 않는다(format=json·sarif 본문이 그대로 파싱되도록 별도 content 항목)
      return { content: [{ type: "text" as const, text }, ...warnings.map((w) => ({ type: "text" as const, text: `⚠ ${w}` }))], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 보안약점 자동 조치 (v1.7) ─────────────────────────
  server.registerTool(
    "fix_egovframe_secure_coding",
    { title: t("fix_egovframe_secure_coding"), description: d("fix_egovframe_secure_coding", "check_egovframe_secure_coding 이 찾은 항목 중 고친 결과를 규칙으로 정할 수 있는 것만 고치고, 나머지는 사유와 함께 수동 항목으로 냅니다. xss-cout-unescaped: 줄바꿈을 <br/> 로 바꾸는 값은 fn:escapeXml 로 먼저 감싸고, 단순 속성 값은 escapeXml=\"false\" 를 지웁니다(HTML 편집기 값일 수 있는 본문 필드는 수동, HTMLTagFilter 가 등록돼 있으면 요청 값이 엔티티로 저장되므로 ignoreHtmlTagFilter=true 가 아니면 모두 수동). print-stack-trace·debug-code: 클래스의 로거(SLF4J·Commons Logging·Log4j 2/1·Lombok)로 바꿉니다(로거가 없거나 정적 문맥에서 인스턴스 로거면 수동). cookie-flags: Secure·HttpOnly 는 동작을 바꾸므로 제안만. 공통컴포넌트 출처·테스트는 기본 제외(includeComponents·includeTests). 기본 dryRun(바뀔 줄과 재점검 결과), 적용은 파일 트랜잭션(원본은 migration-backup/)이며 재점검이 계획과 다르면(고친 항목만 사라지고 새 항목·다른 규칙 변화가 없어야 함) 적용하지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      rules: z.array(z.enum(FIXABLE_RULES)).optional().describe("조치할 규칙(기본 전체: xss-cout-unescaped·print-stack-trace·debug-code·cookie-flags)"),
      paths: z.array(z.string()).optional().describe("프로젝트 상대 경로 접두어로 좁히기"),
      includeComponents: z.boolean().default(false).describe("공통컴포넌트 출처(매니페스트·egovframework/com 경로)도 고침 — 업그레이드·재조립 때 원본으로 바뀔 수 있음"),
      includeTests: z.boolean().default(false).describe("src/test 도 고침"),
      ignoreHtmlTagFilter: z.boolean().default(false).describe("HTMLTagFilter 가 등록돼 있어도 c:out 을 고침(필터를 걷어내고 출력 escape 로 바꿀 때만)"),
      dryRun: z.boolean().default(true).describe("true(기본)면 파일을 쓰지 않고 계획·재점검만"),
      topN: z.number().int().min(1).max(500).default(30).describe("Markdown 에 보일 파일·수동 항목 수"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.fix_egovframe_secure_coding.shape, annotations: toolAnnotations("fix_egovframe_secure_coding") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await fixSecureCoding({ projectDir: args.projectDir, rules: args.rules, paths: args.paths, includeComponents: args.includeComponents, includeTests: args.includeTests, ignoreHtmlTagFilter: args.ignoreHtmlTagFilter, dryRun: args.dryRun });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderSecureFixMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 취약 의존성 자동 조치 (v1.9) ──────────────────────
  server.registerTool(
    "fix_egovframe_dependencies",
    { title: t("fix_egovframe_dependencies"), description: d("fix_egovframe_dependencies", "check_egovframe_dependencies 가 찾기만 하던 의존성 문제를 규칙으로 정할 수 있는 만큼 pom.xml(멀티 모듈 포함)에서 고칩니다. 순서: (1) parent 상향 — 공식 parent 5.x 를 target(기본 권장 버전)으로(migrate_egovframe_project target 의 자동 항목), (2) 고정 해제 — parent(또는 Boot BOM)가 관리하는 좌표에 그보다 낮게 적은 <version> 을 지워 parent 에 맡김(major 가 다르면 수동), (3) 좌표 교체 — 좌표만 바뀌고 패키지가 같은 것(mysql-connector-java→mysql-connector-j, ojdbc→ojdbc11, xbean→xmlbeans), (4) 취약 버전 상향 — 직접 적은 버전(리터럴 또는 같은 계열 좌표만 쓰는 버전 속성)이 OSV 에 걸리면 모든 권고를 피하는 가장 낮은 같은 major 정식 릴리스로(저장소 maven-metadata 로 실제 배포 버전 확인, major 가 바뀌거나 수정 버전이 없으면 수동). parent 가 관리하는 버전·전이 의존성의 취약점은 고치지 않고 보고합니다. 결과에 선언 좌표 기준 전·후 취약점 수를 적습니다. 기본 dryRun(계획·변경 미리보기), 적용은 파일 트랜잭션(원본은 migration-backup/<시각>-deps-fix-…/)이며 compile 로 확인해 실패하면 모두 되돌립니다. Gradle 은 리터럴 'g:a:v' 의 고정 해제·취약 버전 상향만. 오프라인 번들(EGOVFRAME_OFFLINE_BUNDLE)이 있으면 OSV 를 번들로 판정합니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      kinds: z.array(z.enum(DEPS_FIX_KINDS)).optional().describe("적용할 조치(기본 전부: parent·unpin·coordinate·cve-bump)"),
      target: z.string().regex(/^5\.\d+\.\d+$/).optional().describe("parent 상향 목표 5.x 버전(기본: 권장 버전)"),
      offline: z.boolean().default(false).describe("true 면 OSV 를 조회하지 않음(취약 버전 상향·전후 집계 생략)"),
      verify: z.boolean().default(true).describe("dryRun=false 일 때 compile 로 확인하고 실패하면 되돌림"),
      dryRun: z.boolean().default(true).describe("true(기본)면 파일을 쓰지 않고 계획만"),
      timeoutMs: z.number().int().min(10_000).max(3_600_000).optional().describe("compile 제한 시간(기본 600000)"),
      topN: z.number().int().min(1).max(500).default(40).describe("Markdown 에 보일 조치·수동 항목 수"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.fix_egovframe_dependencies.shape, annotations: toolAnnotations("fix_egovframe_dependencies") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await fixDependencies({ progress: progressFromExtra(extra), projectDir: args.projectDir, kinds: args.kinds, target: args.target, offline: args.offline, verify: args.verify, dryRun: args.dryRun, timeoutMs: args.timeoutMs });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderDepsFixMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── DB 준비·검증 (v1.10) ───────────────────────────────
  server.registerTool(
    "prepare_egovframe_database",
    { title: t("prepare_egovframe_database"), description: d("prepare_egovframe_database", "공통컴포넌트·프로젝트의 DB 스크립트를 개발·테스트 DB 에 바로 넣을 수 있게 준비합니다. 원본은 자동으로 고릅니다 — 조립 선별본(scripts/egovframe-components/<db>/, 매니페스트 설치 순서) → 공통컴포넌트 전체(script/ddl·dml/<db>/) → 이름 규칙(ddl·schema / dml·data), 또는 scripts 로 지정. 문장 단위로 나눠 스키마·데이터로 가르고, 겹친 문장을 한 번만 두고, 외래키·뷰 참조 순서로 테이블을 정렬하며(데이터도 부모 행이 먼저), 선별본이 참조하는데 빠진 테이블(예: COMTCCMMNDETAILCODE → COMTCCMMNCODE)은 공통컴포넌트 통합 스크립트에서 보완합니다. MySQL·MariaDB 는 테이블마다 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci 와 스크립트 머리의 SET NAMES utf8mb4 로 클라이언트 문자셋과 무관하게 한글이 같게 저장되게 하고(Docker 초기화의 한글 이중 인코딩·latin1 클라이언트의 정렬 규칙 충돌), PostgreSQL 은 client_encoding UTF8. 산출물은 scripts/egovframe-db/<db>/01-schema.sql·02-data.sql 과 docker-compose.db.yml(MySQL 8.4·MariaDB 11.4·PostgreSQL 16, 접속 정보는 프로젝트 설정), 적재 명령(bash·cmd). Oracle·Tibero·Altibase·CUBRID 는 스크립트·명령만. run=true 면 Docker 로 DB 를 띄워 넣고 테이블 수·필수 행(관리자 계정·메뉴·공통코드)·한글 왕복을 확인한 뒤 컨테이너를 지웁니다(keep=true 면 남김). 기본 dryRun, 기존 파일은 덮어쓰지 않습니다(다른 내용이면 거부). 운영 DB 적재·스키마 이관은 하지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      database: z.enum([...DATABASE_TYPES, "mariadb", "postgresql"] as [string, ...string[]]).optional().describe("DB 종류(기본: 프로젝트 Globals.DbType·JDBC URL)"),
      scripts: z.array(z.string()).optional().describe("직접 고를 원본 스크립트(프로젝트 상대 경로, 순서대로)"),
      includeComments: z.boolean().default(false).describe("공통컴포넌트 전체의 주석 스크립트(script/comment/<db>/)도 넣음"),
      offline: z.boolean().default(false).describe("true 면 빠진 참조 테이블 보완에 공통컴포넌트 저장소를 내려받지 않음"),
      dryRun: z.boolean().default(true).describe("true(기본)면 파일을 쓰지 않고 계획만"),
      run: z.boolean().default(false).describe("Docker 로 DB 를 띄워 적재·확인(mysql·maria·postgres)"),
      keep: z.boolean().default(false).describe("run=true 뒤 컨테이너를 남김"),
      imageRegistry: z.string().regex(DEPLOY_IMAGE_REGISTRY_RE, "예: docker.io/library, mirror.gcr.io/library").default("docker.io/library").describe("DB 이미지 레지스트리(사내 미러 등)"),
      timeoutMs: z.number().int().min(30_000).max(3_600_000).default(600_000).describe("run=true 초기화 대기 제한(ms)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.prepare_egovframe_database.shape, annotations: toolAnnotations("prepare_egovframe_database") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await prepareDatabase({ progress: progressFromExtra(extra), projectDir: args.projectDir, database: args.database, scripts: args.scripts, includeComments: args.includeComments, offline: args.offline, dryRun: args.dryRun, run: args.run, keep: args.keep, imageRegistry: args.imageRegistry, timeoutMs: args.timeoutMs });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderDatabaseMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 기동 검증 (v1.11) ──────────────────────────────────
  server.registerTool(
    "verify_egovframe_startup",
    { title: t("verify_egovframe_startup"), description: d("verify_egovframe_startup", "프로젝트를 바꾸지 않고 실제로 띄워 기동되는지 확인합니다 — 컴파일로 잡히지 않는 빈 생성 실패·설정 파일 경로·DB 접속·JDBC 드라이버·MyBatis 매퍼 XML 오류를 찾습니다. Spring Boot 는 mvn spring-boot:run / gradle bootRun 에 빈 포트를 --server.port 로 주고, Classic war 는 패키징한 war 를 캐시의 고정 버전 Tomcat 10.1(Servlet 6.1 이상이면 11.0, sha256 검증, 사내 미러 EGOVFRAME_MAVEN_MIRROR 우선)에 ROOT 로 두고 임시 CATALINA_BASE 로 띄웁니다(tomcatHome 으로 설치된 Tomcat 지정 가능). 로그의 기동 완료 문구 뒤 HTTP(기본 /, actuator 가 있으면 /actuator/health)로 확인해 5xx 가 아니면 기동으로 보고, 실패면 Spring 원인 사슬을 구조화합니다 — 종류(빌드 실패·원격 저장소 장애·포트 사용 중·JDBC 드라이버 없음·DB 접속 실패·매퍼 XML 오류·설정 누락·javax 네임스페이스·빈 생성 실패·HTTP 오류·시간 초과), 실제로 실패한 빈 이름, 관련 설정 자원(배포 사본 경로를 프로젝트 원본 경로로)·줄, JDBC URL·드라이버, 종류별 처방(드라이버 좌표, prepare_egovframe_database, migrate_egovframe_project 등)과 로그 끝부분. 끝나면 프로세스 트리를 끝냅니다. 화면 기능 테스트·운영 WAS(JEUS 등) 기동은 하지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장, 멀티 모듈이면 모듈 디렉터리)"),
      path: z.string().regex(/^\/[\w\-./]*$/).optional().describe("기동 뒤 확인할 경로(기본 / — Boot 에 actuator 가 있으면 /actuator/health)"),
      port: z.number().int().min(1024).max(65535).optional().describe("고정 포트(기본: 빈 포트)"),
      timeoutMs: z.number().int().min(30_000).max(1_800_000).default(300_000).describe("전체 제한(ms, 첫 실행은 의존성 다운로드 포함)"),
      tomcatHome: z.string().optional().describe("Classic war 를 띄울 설치된 Tomcat 10.1/11.0(폐쇄망 등, 기본: 캐시에 내려받음)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.verify_egovframe_startup.shape, annotations: toolAnnotations("verify_egovframe_startup") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await verifyStartup({ progress: progressFromExtra(extra), projectDir: args.projectDir, path: args.path, port: args.port, timeoutMs: args.timeoutMs, tomcatHome: args.tomcatHome });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderStartupMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 설정·비밀값 외부화 (v1.13) ─────────────────────────
  server.registerTool(
    "externalize_egovframe_config",
    { title: t("externalize_egovframe_config"), description: d("externalize_egovframe_config", "설정 파일(globals.properties·application.properties/yml·context-*.xml)의 DB 비밀번호·비밀 값을 저장소 밖으로 옮깁니다. 판정은 check_egovframe_secure_coding 의 hardcoded-config-password 규칙과 화이트리스트(.egovframe-secure-ignore.json)를 그대로 써서 두 도구의 결과가 같습니다(XML 의 <property name=\"password\" value=\"리터럴\"/> 은 주석을 뺀 채 추가로 찾음). 키를 읽는 방식에 따라 — Spring 자리표시자·Boot Environment 로 읽는 키는 값을 지우고 ${EGOV_…_PASSWORD} 자리표시자로(env), 표준프레임워크 암호화 값(Globals.*.Password)은 그대로 두고 복호화 키가 든 egov-crypto-config.properties 의 algorithmKey·algorithmKeyHash 를 지운 뒤 globals.properties 에 Globals.CryptoConfigPath=${EGOV_CRYPTO_CONFIG:} 를 넣어 외부 파일에서 읽게 하며(crypto-path, runtime 5.x), deploy/secrets/egov-crypto-config.properties.example 을 만듭니다. EgovProperties.getProperty(\"…\") 처럼 파일을 직접 읽는 키(Globals.File.algorithmKey 등)와 4.x context-crypto.xml 의 키는 자리표시자가 풀리지 않으므로 사유와 함께 수동 항목으로 냅니다. generate_egovframe_deploy 산출물(deploy/.env.example·docker-compose.yml·k8s Secret)이 있으면 환경 변수 자리를 추가합니다. 기본 dryRun(바뀔 줄은 가린 값으로), 적용은 파일 트랜잭션(원본은 migration-backup/ — 비밀 값이 들어 있으니 저장소에 넣지 마세요)이고 적용 뒤 보안약점 규칙 전·후 수를 보고합니다. verify=true 면 원래 값을 환경 변수로 주고 verify_egovframe_startup 으로 띄워 설정 해석에 실패하면(config-missing) 되돌립니다. 결과·로그에 원래 값은 적지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      mode: z.enum(["auto", "env", "crypto"]).default("auto").describe("auto(기본): 읽는 방식대로 env·crypto-path | env: 자리표시자 교체만 | crypto: 암호화 키 파일 외부화만"),
      paths: z.array(z.string()).optional().describe("프로젝트 상대 경로 접두어로 좁히기"),
      dryRun: z.boolean().default(true).describe("true(기본)면 파일을 쓰지 않고 계획만"),
      verify: z.boolean().default(false).describe("적용 뒤 원래 값을 환경 변수로 주고 기동 검증 — 설정 해석 실패(config-missing)면 되돌림"),
      timeoutMs: z.number().int().min(30_000).max(1_800_000).default(300_000).describe("기동 검증 제한(ms)"),
      tomcatHome: z.string().optional().describe("기동 검증에 쓸 설치된 Tomcat(기본: 캐시)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.externalize_egovframe_config.shape, annotations: toolAnnotations("externalize_egovframe_config") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await externalizeConfig({ projectDir: args.projectDir, mode: args.mode, paths: args.paths, dryRun: args.dryRun, verify: args.verify, timeoutMs: args.timeoutMs, tomcatHome: args.tomcatHome });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderExternalizeMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 프로젝트 구조 지도·변경 영향 (v1.14) ────────────────
  server.registerTool(
    "map_egovframe_project",
    { title: t("map_egovframe_project"), description: d("map_egovframe_project", "프로젝트를 읽어 테이블 → 매퍼 XML(네임스페이스, DB 별 사본은 하나로) → DAO/Mapper 인터페이스 → Service → Controller → URL → 화면(JSP·Thymeleaf)의 구조 지도를 만듭니다(읽기 전용, 정적 해석 — 파일·정규식·심볼 테이블, 런타임 추적 없음). 표준프레임워크 규약(EgovComAbstractDAO 의 \"네임스페이스.문장id\" 문자열, @Resource(name=…) 빈 이름, *ServiceImpl)과 Spring 어노테이션(@Mapper·@Autowired·@GetMapping 등)을 둘 다 읽고, 공통컴포넌트 파일은 카탈로그 경로 접두어로 컴포넌트를 표시합니다. impact 로 한 노드의 영향을 거리순으로 — table(COMTNBBS) 은 사용하는 매퍼·서비스·컨트롤러·URL·화면(위로), url(/cop/bbs/selectArticleList.do)·view 는 거꾸로 테이블까지(아래로) + 링크하는 화면 한 단계, class 는 양쪽. 인수인계 표 3종(화면 목록: URL·Controller·화면 / 프로그램 목록: Controller·Service·DAO·매퍼 / DB 접근 표: 테이블 × C·R·U·D × 매퍼)과 고아(호출 없는 매퍼·문장, URL 없는 Controller, 미참조 컴포넌트 테이블), 해석 실패율(동적 SQL ${…} 테이블·찾지 못한 뷰)을 함께 냅니다. format=json 은 전체 그래프(nodes·edges·statements·handover), mermaid 는 components 또는 impact 로 좁힌 200 노드 이하만. 동적 SQL 의 테이블 이름·프런트(React) 라우팅·리플렉션은 보지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장, 멀티 모듈이면 루트 — 노드에 module 표시)"),
      components: z.array(z.string()).optional().describe("공통컴포넌트 id 로 범위를 좁힘(그 경로 아래 파일 + 거기에 닿는 화면)"),
      impactTable: z.string().optional().describe("영향 조회: 테이블 이름(예 COMTNBBS) — 사용하는 매퍼·서비스·컨트롤러·URL·화면"),
      impactUrl: z.string().optional().describe("영향 조회: URL(예 /cop/bbs/selectArticleList.do) — 거꾸로 테이블까지 + 링크하는 화면"),
      impactClass: z.string().optional().describe("영향 조회: 클래스(FQN 또는 단순명) — 양쪽"),
      impactView: z.string().optional().describe("영향 조회: 화면(뷰 이름 또는 파일 경로)"),
      topN: z.number().int().min(1).max(1000).default(30).describe("Markdown 표마다 보일 행 수"),
      format: z.enum(["markdown", "json", "mermaid"]).default("markdown").describe("응답 형식(mermaid 는 components 또는 impact 로 좁힌 범위만)"),
    }, outputSchema: OUTPUT_SCHEMAS.map_egovframe_project.shape, annotations: toolAnnotations("map_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      const impact = { ...(args.impactTable ? { table: args.impactTable } : {}), ...(args.impactUrl ? { url: args.impactUrl } : {}), ...(args.impactClass ? { class: args.impactClass } : {}), ...(args.impactView ? { view: args.impactView } : {}) };
      const r = buildProjectMap({ projectDir: args.projectDir, components: args.components, ...(Object.keys(impact).length ? { impact } : {}) });
      const full = { ...r, handover: handoverTables(r) };
      const text = args.format === "json" ? JSON.stringify(full, null, 2) : args.format === "mermaid" ? renderMermaid(r) : renderProjectMapMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: full as unknown as Record<string, unknown> };
    },
  );
  // ── 운영 준비 점검 (v1.15) ─────────────────────────────
  server.registerTool(
    "check_egovframe_operations",
    { title: t("check_egovframe_operations"), description: d("check_egovframe_operations", "\"기동은 되는데 운영에서 터지는\" 설정을 운영 투입 전에 점검합니다(읽기 전용, 값을 고치지 않고 바뀔 줄을 제안). 운영 설정 세트 — Boot 는 application + application-prod(production·release·ops 중 있는 것, profile 로 지정).* 만 보고 dev·local·test 프로파일은 뺍니다, Classic 은 globals.properties·context-*.xml·web.xml·log4j2/logback.xml — 에서 규칙 데이터(catalog/operations-rules.json, 규칙마다 출처 명시) 17종을 평가합니다: SQL 로깅 프록시 드라이버(log4jdbc·P6Spy) 잔존, DEBUG/TRACE 로그 수준, 콘솔 전용 로그(로테이션 없음), spring-boot-devtools, 내장 DB(HSQL·H2) 잔존, 커넥션 풀 크기·타임아웃·수명·누수 감지 미설정, 세션 타임아웃 없음/60분 초과, 세션 쿠키 http-only·secure, 업로드 상한 없음/100MB 이상·허용 확장자 없음, 업로드 경로 상대·/tmp·웹 루트, 오류 상세 노출(include-stacktrace·show-sql·debug), error-page 없음, actuator 전체 노출, 표준프레임워크 개발 플래그(LocalIp 127.0.0.1·Hsql.AutoInit), 운영 프로파일 없음, 하드코드 비밀값(보안약점 규칙과 같은 판정, externalize_egovframe_config 참조). 결과는 점검표(규칙 × 통과/미달/해당 없음)·미달 항목(파일·줄·현재 값·제안·근거)·등급 A–D(규칙 단위: A 높음 0·중간 ≤1, B 높음 ≤1·중간 ≤3, C 높음 ≤3, D). 예외는 .egovframe-ops-ignore.json(rule·path·reason·reviewer). 공식 운영 기준 문서가 없어 근거는 공식 템플릿 기본값 실측·HikariCP/Spring Boot/Tomcat 문서입니다. 평가서(generate_egovframe_report)에도 「운영 준비」가 들어갑니다. 부하 시험·운영 WAS(JEUS 등)·OS/DB 서버 설정은 보지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      profile: z.string().optional().describe("운영 프로파일 이름(Boot, 기본: prod·production·release·ops 중 있는 것)"),
      rules: z.array(z.enum(loadOperationsRules().rules.map((r) => r.id) as [string, ...string[]])).optional().describe("점검할 규칙 id(기본 전체)"),
      baselinePath: z.string().optional().describe("v1.26: 이 도구의 이전 결과(format=json 출력·CLI --json-out, 프로젝트 상대 경로) — 항목마다 isNew, 요약에 new(새 항목 수)·해결 건수. 지문은 줄 번호가 아닌 대상(설정 키)이라 줄이 밀려도 같은 항목. CI 게이트는 --fail-on new>0"),
      topN: z.number().int().min(1).max(1000).default(50).describe("Markdown 에 보일 미달 항목 수"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_operations.shape, annotations: toolAnnotations("check_egovframe_operations") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await checkOperations({ projectDir: args.projectDir, profile: args.profile, rules: args.rules, rulePacks: args.rulePacks, baselinePath: args.baselinePath });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderOperationsMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 접근 통제 점검 (v1.24) ─────────────────
  server.registerTool(
    "check_egovframe_access",
    { title: t("check_egovframe_access"), description: d("check_egovframe_access", "접근 통제 누락을 정적으로 찾습니다(읽기 전용, 고치지 않음). 컨트롤러 핸들러마다 URL·HTTP 메서드·하는 일(서비스 호출·메서드 이름으로 등록/조회/수정/삭제)·검증 수준(없음 < 로그인 < 역할 < 소유권 — EgovUserDetailsHelper·EgovAuthorizationHelper·@PreAuthorize/@Secured·등록자 비교의 호출 사전)을 URL 권한 표로 내고(format=csv 는 감리 제출용), 전역 보호(Spring Security URL 규칙·인증 인터셉터·표준프레임워크 보호자원)를 읽은 뒤, 누락 의심을 근거와 함께 보고합니다: 검증이 전혀 없는 변경 핸들러, 같은 컨트롤러의 형제 핸들러보다 낮은 검증, 로그인만 확인하고 등록자와 비교하지 않는 수정·삭제(CWE-639), 형제보다 낮은 상세 조회. 예외 파일 .egovframe-access-ignore.json. 호출 이름 기반 휴리스틱이라 서비스·AOP·필터의 검증과 DB 의 역할–URL 데이터는 보이지 않습니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("기관 규칙 팩 디렉터리(access 절: 검증 호출 사전·소유자 필드·공개 경로). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      baselinePath: z.string().optional().describe("v1.26: 이 도구의 이전 결과(format=json 출력·CLI --json-out, 프로젝트 상대 경로) — 항목마다 isNew, 요약에 new(새 항목 수)·해결 건수. 지문은 줄 번호가 아닌 대상(컨트롤러·메서드·URL)이라 줄이 밀려도 같은 항목. CI 게이트는 --fail-on new>0"),
      topN: z.number().int().min(1).max(2000).default(40).describe("Markdown 에 보일 누락 의심 수(URL 표는 3배)"),
      format: z.enum(["markdown", "json", "csv"]).default("markdown").describe("응답 형식(csv = URL 권한 표)"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_access.shape, annotations: toolAnnotations("check_egovframe_access") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = checkAccess({ projectDir: args.projectDir, rulePacks: args.rulePacks, baselinePath: args.baselinePath });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : args.format === "csv" ? renderAccessCsv(r) : renderAccessMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 적용 중인 규칙·규칙 팩 검증 (v1.23) ─────────────────
  server.registerTool(
    "list_egovframe_rules",
    { title: t("list_egovframe_rules"), description: d("list_egovframe_rules", "지금 적용되는 점검 규칙과 출처(동봉/기관 규칙 팩)를 보여 주고 규칙 팩을 검증합니다(읽기 전용). 규칙 팩은 동봉 규칙 위에 얹는 기관 기준입니다 — 디렉터리의 rule-pack.json 에 보안약점(규칙 추가·등급 조정·끄기)·운영 점검(규칙 추가·임계값·끄기)·의존성(금지 좌표·최소 버전)·개인정보(컬럼 사전·암호화 호출)를 데이터로 적습니다. 경로는 rulePacks 파라미터 또는 환경 변수 EGOVFRAME_RULE_PACKS(여러 개면 뒤가 이김). 팩의 형식·정규식·id·check 종류가 틀리면 사유를 모두 돌려주고 거부합니다."), inputSchema: {
      rulePacks: z.array(z.string()).max(10).optional().describe("규칙 팩 디렉터리(없으면 환경 변수 EGOVFRAME_RULE_PACKS, 그것도 없으면 동봉 규칙만)"),
      tools: z.array(z.enum(RULE_PACK_SECTIONS)).optional().describe("볼 도구(기본 전부): secureCoding | operations | dependencies | privacy | access"),
      topN: z.number().int().min(1).max(2000).default(200).describe("Markdown 에 보일 규칙 수(팩이 정한 것 먼저)"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.list_egovframe_rules.shape, annotations: toolAnnotations("list_egovframe_rules") },
    async (args) => {
      const r = listRules({ rulePacks: args.rulePacks, tools: args.tools });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderRuleListMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 개인정보 흐름·보호조치 점검 (v1.21) ─────────────────
  server.registerTool(
    "check_egovframe_privacy",
    { title: t("check_egovframe_privacy"), description: d("check_egovframe_privacy", "개인정보가 어느 테이블에 있고 어느 화면이 다루는지(개인정보 파일·처리 흐름표)와 보호조치 누락 의심을 정적으로 찾습니다(읽기 전용, 고치지 않음). 컬럼 이름 사전(catalog/privacy-rules.json — 주민등록번호·여권·운전면허·외국인등록번호·비밀번호·계좌·카드·연락처·주소·이메일·생년월일·성명)으로 DDL 과 매퍼 XML 의 SQL 에서 개인정보 컬럼을 찾고, 구조 지도로 테이블 → 매퍼 문장 → DAO → Service → Controller → URL → 화면을 잇습니다. 보호조치: plaintext-storage(높음 — 고유식별정보·비밀번호·금융정보 컬럼에 쓰는 문장인데 SQL 에 DB 암호화 함수가 없고 호출 경로의 Java 에 그 필드와 암호화 호출이 함께 있는 줄이 없음), screen-exposure(중간 — 화면이 고유식별정보를 마스킹 없이 출력), log-exposure(중간 — 로그로 출력). 이름·호출 패턴 기반 휴리스틱이라 근거(evidence)를 함께 돌려주며, 예외는 .egovframe-privacy-ignore.json(rule=종류·path·line·reason·reviewer). format: markdown·json·csv(개인정보 파일 대장, 엑셀)."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      baselinePath: z.string().optional().describe("v1.26: 이 도구의 이전 결과(format=json 출력·CLI --json-out, 프로젝트 상대 경로) — 항목마다 isNew, 요약에 new(새 항목 수)·해결 건수. 지문은 줄 번호가 아닌 대상(테이블·컬럼)이라 줄이 밀려도 같은 항목. CI 게이트는 --fail-on new>0"),
      topN: z.number().int().min(1).max(1000).default(30).describe("Markdown 에 보일 항목·흐름 수"),
      format: z.enum(["markdown", "json", "csv"]).default("markdown").describe("응답 형식(csv = 개인정보 파일 대장)"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_privacy.shape, annotations: toolAnnotations("check_egovframe_privacy") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = checkPrivacy({ projectDir: args.projectDir, rulePacks: args.rulePacks, baselinePath: args.baselinePath });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : args.format === "csv" ? renderPrivacyCsv(r) : renderPrivacyMarkdown(r, args.topN);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 포트폴리오(기관 단위) 현황 (v1.17) ─────────────────
  server.registerTool(
    "summarize_egovframe_portfolio",
    { title: t("summarize_egovframe_portfolio"), description: d("summarize_egovframe_portfolio", "여러 전자정부 표준프레임워크 프로젝트의 전환 준비도·공급망·보안약점·운영 준비를 한 표로 모읍니다(새 분석 없이 평가서를 모으기·비교·표). 입력 inputs 는 디렉터리 목록(끝이 /* 면 그 아래 디렉터리 전부)이고 종류를 자동 판별합니다 — 프로젝트(pom.xml·build.gradle: generate_egovframe_report 평가서를 실행, jobs 로 병렬, offline 기본 true), 납품 패키지(delivery-manifest.json: assessment/assessment.json 을 읽기만), CI 아티팩트(egovframe-assessment.json 또는 egovframe-delivery/ — 생성 CI 의 egovframe-supply-chain 아티팩트를 내려받은 폴더). 행: RTE 버전·세대, 전환 난이도·공급망·운영 준비 등급, 수동 전환 항목, 취약 의존성(OSV 조회한 평가서만)·노후 의존성, 보안약점 높음/중간, 공통컴포넌트 수, 평가일, 담당(ownerMap CSV). 분포(세대·등급별)와 '먼저 손댈 것'(여러 프로젝트에 걸친 취약 좌표·보안약점 규칙·운영 미달 규칙 Top N). previous(이전 portfolio.json)를 주면 프로젝트별 등급·취약 ID 변화와 빠진 프로젝트, sort·only(migration:C·supplyChain:D·operations:C·vulnerabilities>0·secure>0·era:4.x·failed)로 정렬·필터. 실패한 입력은 행에 사유. outputDir 를 주면 portfolio.md·portfolio.csv(UTF-8 BOM, 엑셀)·portfolio.json 을 새 디렉터리에 씁니다(프로젝트는 바꾸지 않음)."), inputSchema: {
      inputs: z.array(z.string()).min(1).max(500).describe("프로젝트·납품 패키지·CI 아티팩트 디렉터리(절대경로 권장, 끝이 /* 면 하위 디렉터리 전부)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      run: z.boolean().default(true).describe("프로젝트 디렉터리면 평가서를 실행(false 면 납품 패키지·CI 아티팩트만 읽음)"),
      offline: z.boolean().default(true).describe("프로젝트 평가 때 OSV 조회 안 함(false 면 조회 — 취약점 열이 채워짐)"),
      jobs: z.number().int().min(1).max(8).default(2).describe("동시에 평가할 프로젝트 수"),
      previous: z.string().optional().describe("비교할 이전 portfolio.json"),
      sort: z.enum(["name", "migration", "supplyChain", "operations", "vulnerabilities"]).default("name").describe("정렬(등급은 나쁜 순, vulnerabilities 는 많은 순)"),
      only: z.string().optional().describe("필터(쉼표로 여러 개, 모두 만족): migration:C · supplyChain:D · operations:C · vulnerabilities>0 · secure>0 · manual>=10 · era:4.x · failed"),
      org: z.string().max(100).optional().describe("기관·사업 이름(제목)"),
      ownerMap: z.string().optional().describe("프로젝트 → 담당 CSV(name,owner)"),
      outputDir: z.string().optional().describe("portfolio.md·csv·json 을 쓸 새(비어 있는) 디렉터리"),
      topN: z.number().int().min(1).max(100).default(10).describe("'먼저 손댈 것' 항목 수"),
      format: z.enum(["markdown", "json", "csv"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.summarize_egovframe_portfolio.shape, annotations: toolAnnotations("summarize_egovframe_portfolio") },
    async (args, extra) => {
      for (const p of [...args.inputs.map((x) => x.replace(/[\\/]\*$/, "")), ...(args.previous ? [args.previous] : []), ...(args.ownerMap ? [args.ownerMap] : []), ...(args.outputDir ? [args.outputDir] : [])]) enforceAllowedRoots({ projectDir: p });
      const r = await summarizePortfolio({ progress: progressFromExtra(extra), inputs: args.inputs, run: args.run, offline: args.offline, jobs: args.jobs, previous: args.previous, sort: args.sort, only: args.only, org: args.org, ownerMap: args.ownerMap, topN: args.topN, rulePacks: args.rulePacks });
      const md = renderPortfolioMarkdown(r, args.topN), csv = renderPortfolioCsv(r);
      let written: string[] | undefined;
      if (args.outputDir) {
        const out = path.resolve(args.outputDir);
        if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`outputDir 가 비어 있지 않습니다(기존 파일을 덮어쓰지 않음): ${out}`);
        fs.mkdirSync(out, { recursive: true });
        written = [["portfolio.md", `${md}\n`], ["portfolio.csv", csv], ["portfolio.json", `${JSON.stringify(r, null, 2)}\n`]].map(([f, c]) => { fs.writeFileSync(path.join(out, f), c); return path.join(out, f); });
      }
      const full = { ...r, ...(written ? { written } : {}) };
      const text = args.format === "json" ? JSON.stringify(full, null, 2) : args.format === "csv" ? csv : `${md}${written ? `\n\n- ${written.join("\n- ")}` : ""}`;
      return { content: [{ type: "text", text }], structuredContent: full as unknown as Record<string, unknown> };
    },
  );
  // ── SBOM 운영 (v0.40) ─────────────────────────────────
  server.registerTool(
    "check_egovframe_sbom",
    { title: t("check_egovframe_sbom"), description: d("check_egovframe_sbom", "이미 만든 CycloneDX 또는 SPDX 2.x JSON SBOM 을 제출물로서 점검합니다(SBOM 파일은 바꾸지 않음, 형식은 자동 판별). (1) 최소 요소 7종 — 공급자·구성요소명·버전·고유식별자(purl/cpe)·의존관계·작성자·생성 시각(NTIA 최소 요소 = 국내 SW 공급망 보안 가이드라인 핵심 구성요소)을 component 마다 세어 '제출 가능/보완 필요'와 빠진 component 를 보고 (2) 빌드 도구 없이 purl 만으로 기준 판정을 다시 해 생성 당시와 달라진 판정을, offline=false 면 OSV 를 다시 조회해 생성 이후 새로 알려진 취약점을 보고(운영 중 주기 점검) (3) baselinePath(이전 SBOM)를 주면 추가·제거·버전 변경·판정 변화·새 취약점을 비교 (4) vex=true 면(CycloneDX 입력만) CycloneDX VEX 초안(기본 sbom/vex.cdx.json)을 씁니다 — 새 취약점은 analysis.state=in_triage, affects 는 BOM-Link 로 원본 SBOM 참조, 기존 VEX 에 사람이 적은 판단(not_affected·exploitable 등)은 보존하고 새 취약점만 추가합니다(dryRun=true 면 미리보기). 2027년 공공 SBOM 제출 제도화 대비."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      sbomPath: z.string().default("sbom/bom.cdx.json").describe("점검할 SBOM(프로젝트 상대 경로)"),
      baselinePath: z.string().optional().describe("비교할 이전 SBOM(프로젝트 상대 경로)"),
      offline: z.boolean().default(true).describe("false 면 OSV 재조회로 생성 이후 새 취약점 확인"),
      vex: z.boolean().default(false).describe("true 면 VEX 초안 작성·갱신(판단 보존)"),
      vexPath: z.string().default("sbom/vex.cdx.json").describe("VEX 파일(프로젝트 상대 경로)"),
      dryRun: z.boolean().default(false).describe("vex=true 일 때 쓰지 않고 미리보기"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("응답 형식"),
    }, outputSchema: OUTPUT_SCHEMAS.check_egovframe_sbom.shape, annotations: toolAnnotations("check_egovframe_sbom") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await checkSbom({ projectDir: args.projectDir, sbomPath: args.sbomPath, baselinePath: args.baselinePath, offline: args.offline, vex: args.vex, vexPath: args.vexPath, dryRun: args.dryRun });
      const text = args.format === "json" ? JSON.stringify(r, null, 2) : renderSbomCheckMarkdown(r);
      return { content: [{ type: "text", text }], structuredContent: r as unknown as Record<string, unknown> };
    },
  );
  // ── 문서 검색 도구 (v0.15.0) ───────────────────────────
  server.registerTool(
    "search_egovframe_docs",
    { title: t("search_egovframe_docs"), description: d("search_egovframe_docs", "공식 가이드 문서(egovframe-docs) 인덱스를 키워드로 검색합니다. 기본은 오프라인 인덱스 검색(제목·경로·연계 컴포넌트·카테고리 점수순)이며, fetchTop>0이면 상위 결과의 문서 본문을 내려받아 스니펫도 함께 제공합니다."), inputSchema: {
      query: z.string().describe("검색어. 예: \"로그인\", \"게시판 권한\""),
      limit: z.number().int().min(1).max(30).default(10).describe("최대 결과 수 (기본 10)"),
      fetchTop: z.number().int().min(0).max(5).default(0).describe("본문을 내려받아 스니펫을 붙일 상위 결과 수 (0=오프라인, 최대 5)"),
    }, annotations: toolAnnotations("search_egovframe_docs") },
    async (args) => {
      enforceAllowedRoots(args);
      const hits = searchDocs({ query: args.query, limit: args.limit });
      if (hits.length === 0)
        return { content: [{ type: "text", text: `🔎 "${args.query}" — 검색 결과 없음` }] };
      const terms = args.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const snippets = new Map<string, string>();
      const n = Math.min(args.fetchTop ?? 0, hits.length);
      for (let i = 0; i < n; i++) {
        const h = hits[i];
        try {
          const res = await fetchWithTimeout(`https://raw.githubusercontent.com/${DOCS_REPO}/main/${h.path}`, DOWNLOAD_TIMEOUT_MS);
          if (res.ok) snippets.set(h.path, extractDocSnippet(await res.text(), terms));
        } catch { /* 네트워크 실패 시 스니펫 생략 */ }
      }
      const lines = [
        `🔎 "${args.query}" — ${hits.length}건${n ? ` (상위 ${n}건 본문 스니펫)` : ""}`,
        ...hits.map((h, i) => {
          const base = `${i + 1}. ${h.title} [${h.category}] · 컴포넌트 ${h.componentId}\n   ${h.url}`;
          const s = snippets.get(h.path);
          return s ? `${base}\n   ▷ ${s}` : base;
        }),
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    },
  );
  // ── 리포트 도구 (v0.16.0 · v0.37 평가서) ───────────────
  server.registerTool(
    "generate_egovframe_report",
    { title: t("generate_egovframe_report"), description: d("generate_egovframe_report", "프로젝트 리포트를 Markdown(또는 format=json)으로 만듭니다. sections=[\"components\"](기본)는 설치 공통컴포넌트·참조 테이블·가이드 문서 링크·이슈, sections=[\"assessment\"]는 5.x 전환 준비도 평가서 — (1) 개요(빌드 도구·RTE 세대·parent·Java·공통컴포넌트) (2) 전환 범위(migrate 진단 요약: 자동/수동·종류별·재조립 권고·예상 수동 작업 상위 N) (3) 의존성(기준 판정 집계·조치 목록, resolve=true 면 전이 포함, offline=false 면 OSV 취약점) (4) 보안 설정 점검 (5) SBOM 요약(sbomPath 에 있으면) (6) 등급과 근거 — 전환 난이도·공급망 상태를 각각 A–D 로 매기고 산식(요인·구간·점수)을 리포트에 그대로 적어 사람이 재계산할 수 있게 합니다. 비용·공수는 산정하지 않습니다. outputPath 를 주면 프로젝트 안에 새 파일로만 저장하고(기존 파일 거부, transaction), 그 외에는 디스크를 바꾸지 않습니다."), inputSchema: {
      projectDir: z.string().describe("리포트를 만들 프로젝트 디렉터리(절대경로 권장)"),
      rulePacks: z.array(z.string()).max(10).optional().describe("v1.23: 기관 규칙 팩 디렉터리(rule-pack.json 이 있는 곳, 여러 개면 뒤가 이김). 없으면 환경 변수 EGOVFRAME_RULE_PACKS"),
      baselineDir: z.string().regex(CI_BASELINE_DIR_RE, "프로젝트 상대 경로").optional().describe("v1.26: assessment — 기준선 디렉터리(프로젝트 상대, 예: .egovframe/baseline). <dir>/<secure|ops|privacy|access|validate>.json 가운데 있는 것만 비교해 점검 절마다 새 항목·해결·그대로를 적습니다"),
      sections: z.array(z.enum(["components", "assessment"])).default(["components"]).describe("포함할 절: components(설치 컴포넌트 리포트, 기본) · assessment(전환 준비도 평가서) — 둘 다 주면 이어 붙임"),
      resolve: z.boolean().default(false).describe("assessment: 빌드 도구로 전이 의존성까지 해석해 판정(빌드 도구·저장소 접근 필요)"),
      resolveScope: z.enum(["runtime", "all"]).default("runtime").describe("resolve 범위"),
      resolveTimeoutMs: z.number().int().min(10_000).max(1_800_000).default(300_000).describe("해석 명령 타임아웃(ms)"),
      offline: z.boolean().default(true).describe("assessment: true(기본)면 네트워크 없이, false 면 OSV 로 알려진 취약점 조회(공급망 등급 확정에 필요)"),
      sbomPath: z.string().default("sbom/bom.cdx.json").describe("assessment: 요약할 SBOM 의 프로젝트 상대 경로(없으면 '없음'으로 표시, 생성하지 않음)"),
      topN: z.number().int().min(1).max(200).default(20).describe("assessment: 예상 수동 작업 목록 상위 N"),
      outputPath: z.string().optional().describe("프로젝트 상대 .md 경로. 주면 새 파일로 저장(기존 파일이 있으면 거부)"),
      dryRun: z.boolean().default(false).describe("true 면 outputPath 가 있어도 쓰지 않고 내용만"),
      format: z.enum(["markdown", "json"]).default("markdown").describe("출력 형식(json 은 assessment 데이터 포함)"),
    }, outputSchema: OUTPUT_SCHEMAS.generate_egovframe_report.shape, annotations: toolAnnotations("generate_egovframe_report") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await generateProjectReport({ projectDir: args.projectDir, sections: args.sections, resolve: args.resolve, resolveScope: args.resolveScope, resolveTimeoutMs: args.resolveTimeoutMs, offline: args.offline, sbomPath: args.sbomPath, topN: args.topN, outputPath: args.outputPath, dryRun: args.dryRun, rulePacks: args.rulePacks, baselineDir: args.baselineDir });
      const { markdown, ...structured } = r;
      const head = r.outputPath ? (r.written ? `✅ ${r.outputPath} 저장 (${r.bytes} bytes)\n\n` : `📝 dryRun — ${r.outputPath} 에 쓰지 않음\n\n`) : "";
      const text = args.format === "json" ? JSON.stringify(structured, null, 2) : `${head}${markdown}`;
      return { content: [{ type: "text", text }], structuredContent: structured as unknown as Record<string, unknown> };
    },
  );
  // ── 업그레이드 도구 (v0.17.0) ──────────────────────────
  server.registerTool(
    "upgrade_egovframe_project",
    { title: t("upgrade_egovframe_project"), description: d("upgrade_egovframe_project", "매니페스트에 기록된 설치 공통컴포넌트를 카탈로그 고정 태그(이 도구 버전이 아는 최신)로 3-way 갱신합니다 — 기준은 매니페스트에 적힌 설치 태그, 파일마다 불변/갱신/추가/사용자수정(보존)/충돌/upstream삭제 로 분류. 사용자가 수정한 파일은 force 없이는 보존하며, dryRun(기본)으로 변경 계획을 먼저 확인합니다. 덮어쓰기 전 upgrade-backup/에 백업하고, 하드 충돌 시 아무것도 쓰지 않고 거부합니다. v1.12: reapply=true 면 충돌 파일(사용자 수정 + upstream 변경)을 기준·현재·목표 3-way(git merge-file)로 합쳐 충돌 없는 것만 적용하고, 합치지 못한 파일만 거부(force 로 덮어쓰기)합니다 — 파일에 충돌 표식을 넣지 않습니다. verify=true 면 적용 뒤 compile 해 합친 파일에서 오류가 나면 그 파일을 upstream 본으로 되돌립니다."), inputSchema: {
      projectDir: z.string().describe("업그레이드할 프로젝트 디렉터리(절대경로 권장)"),
      components: z.array(z.string()).optional().describe("대상 컴포넌트 id (미지정 시 매니페스트 전체)"),
      dryRun: z.boolean().default(true).describe("true(기본)면 계획만 미리보기, 디스크 변경 없음"),
      force: z.boolean().default(false).describe("사용자 수정 파일(충돌)도 백업 후 덮어쓸지"),
      reapply: z.boolean().default(false).describe("충돌 파일을 3-way 로 합쳐 충돌 없는 것만 자동 적용"),
      compareChecks: z.boolean().default(false).describe("v1.29: 이 업그레이드로 닫히는·새로 생기는 점검 항목을 냄 — dryRun 이면 프로젝트 사본에 적용해 잰 예상(원본 불변), 적용이면 전후 비교"),
      verify: z.boolean().default(false).describe("적용 뒤 compile — 합친 파일에 오류가 있으면 upstream 본으로 되돌림"),
      timeoutMs: z.number().int().min(10_000).max(1_800_000).default(300_000).describe("verify 컴파일 타임아웃(ms)"),
    }, annotations: toolAnnotations("upgrade_egovframe_project") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = await upgradeProject({ projectDir: args.projectDir, components: args.components, dryRun: args.dryRun, force: args.force, reapply: args.reapply, verify: args.verify, timeoutMs: args.timeoutMs, compareChecks: args.compareChecks });
      const s = r.summary;
      const head = r.dryRun ? `🔍 업그레이드 미리보기(dryRun): ${r.projectDir}` : `✅ 업그레이드 적용: ${r.projectDir}`;
      const lines = [
        head,
        `- 불변 ${s.unchanged} · 갱신 ${s.update} · 추가 ${s.added} · 사용자수정(보존) ${s["user-modified"]} · 충돌 ${s.conflict} · upstream삭제 ${s.removed}`,
      ];
      if (r.dryRun) {
        const changing = r.items.filter((i) => i.cls === "update" || i.cls === "added" || i.cls === "conflict").slice(0, 20);
        if (changing.length) lines.push(``, `변경 예정:`, ...changing.map((i) => ` · [${i.cls}] ${i.relPath}`));
        lines.push(``, s.conflict ? `⚠️ 충돌 ${s.conflict}건 — force=true라야 덮어씁니다.` : `적용하려면 dryRun=false로 다시 호출하세요.`);
      } else {
        lines.push(`- 적용: 갱신 ${r.applied?.updated} · 추가 ${r.applied?.added} · 강제 ${r.applied?.forced}${r.applied?.reapplied !== undefined ? ` · 사용자 수정 합침 ${r.applied.reapplied}` : ""}`);
        if (r.backupDir) lines.push(`- 백업: ${r.backupDir}`);
        if (r.verify) lines.push(`- 컴파일: ${r.verify.ran ? (r.verify.success ? "성공" : `실패(오류 ${r.verify.errors})`) : r.verify.reason}`);
      }
      if (r.target?.tag || r.base?.tag) lines.push(`- 기준 ${r.base?.tag ?? "?"} → 목표 ${r.target?.tag ?? "?"}`);
      if (r.impact) lines.push(``, ...renderImpactLines(r.impact));
      for (const n of r.notes) lines.push(`- ${n}`);
      if (r.reapply?.entries.some((e) => e.status === "conflict" || e.reverted)) lines.push(``, `3-way 로 합치지 못한 파일:`, ...r.reapply.entries.filter((e) => e.status === "conflict" || e.reverted).slice(0, 20).map((e) => ` · ${e.path} — ${e.reverted ? `컴파일 오류 ${e.errors}건으로 되돌림` : `충돌 ${e.conflicts}곳`}`));
      return { content: [{ type: "text", text: lines.join("\n") }] };
    },
  );
  // ── 컴포넌트 설명 도구 (v0.18.0) ───────────────────────
  server.registerTool(
    "explain_egovframe_component",
    { title: t("explain_egovframe_component"), description: d("explain_egovframe_component", "공통컴포넌트 하나의 상세(설명·직접/전이 의존성·이 컴포넌트에 의존하는 컴포넌트·참조 테이블·가이드 문서 링크·설치 명령)를 한 번에 반환합니다. (읽기 전용)"), inputSchema: {
      id: z.string().describe("컴포넌트 id. 예: bbs"),
    }, annotations: toolAnnotations("explain_egovframe_component") },
    async (args) => {
      enforceAllowedRoots(args);
      const e = explainComponent(args.id);
      const L = [
        `# ${e.name} (${e.id}) · ${e.category}`,
        ``,
        e.description,
        ``,
        `- 직접 의존: ${e.dependsOn.join(", ") || "없음"}`,
        `- 전이 의존: ${e.transitiveDeps.join(", ") || "없음"}`,
        `- 이 컴포넌트에 의존: ${e.dependents.join(", ") || "없음"}`,
        `- 참조 테이블(${e.tables.length}): ${e.tables.join(", ") || "-"}`,
        `- 예상 파일: ${e.approxFiles}`,
        ``,
        `설치: ${e.installHint}`,
      ];
      if (e.docs.length) L.push(``, `가이드:`, ...e.docs.map((d) => `- [${d.title}](${d.url})`));
      return { content: [{ type: "text", text: L.join("\n") }] };
    },
  );

  // ── 리소스·프롬프트 확장 (v0.18.0) ─────────────────────
  // ── 설정 파일 생성 도구 (v0.28.0) ────────────────────────
  server.registerTool(
    "generate_egovframe_config",
    { title: t("generate_egovframe_config"), description: d("generate_egovframe_config", "공식 eGovFrame Initializr 설정 템플릿(21종, 오프라인 동봉)으로 Spring 설정 파일을 생성합니다 — datasource(DBCP/C3P0/JDBC·JNDI), transaction(datasource/JPA/JTA), cache(Ehcache), logging(log4j2 console/file/rolling/time-rolling/jdbc), scheduling(Quartz job/trigger/scheduler), idGeneration(sequence/table/uuid), property. " +
      "형식은 xml(Spring XML)·javaConfig(@Configuration 클래스)·yaml·properties(logging 만). 필드를 생략하면 Initializr 웹뷰 폼과 같은 기본값을 쓰고, 기존 파일이 있으면 덮어쓰지 않고 거부합니다. " +
      "템플릿별 필드·기본값·선택지는 리소스 egovframe://catalog/config-templates 에서 확인하거나 dryRun 결과의 context 로 볼 수 있습니다."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장)"),
      configId: z.enum(loadConfigCatalog().entries.map((e) => e.id) as [string, ...string[]]).describe("설정 템플릿 id (예: datasource, transaction-datasource, logging-rolling-file, scheduling-cron-trigger)"),
      format: z.enum(CONFIG_FORMATS).default("xml").describe("xml | javaConfig | yaml | properties (yaml·properties 는 logging 계열만)"),
      fields: z.record(z.string(), z.union([z.string(), z.boolean()])).optional().describe("템플릿 변수 덮어쓰기 (예: { txtDatasourceName: 'dataSource', rdoType: 'DBCP', txtUrl: 'jdbc:mysql://…', txtConfigPackage: 'kr.go.sample.config' }). 템플릿에 없는 필드는 거부"),
      fileName: z.string().optional().describe("파일명(확장자 제외) 또는 JavaConfig 클래스명. 미지정 시 Initializr 기본값(예: context-datasource, EgovDataSourceConfig)"),
      outputDir: z.string().optional().describe("프로젝트 상대 출력 디렉터리. 미지정 시 xml→src/main/resources/egovframework/spring(logging 은 src/main/resources), javaConfig→src/main/java/<패키지>"),
      dryRun: z.boolean().default(false).describe("true면 파일을 쓰지 않고 내용·경로·컨텍스트만 반환"),
    }, annotations: toolAnnotations("generate_egovframe_config") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = generateConfig({
        projectDir: args.projectDir,
        configId: args.configId,
        format: args.format,
        fields: args.fields,
        fileName: args.fileName,
        outputDir: args.outputDir,
        dryRun: args.dryRun,
      });
      const head = r.dryRun ? `🔍 설정 미리보기(dryRun): ${r.path}` : `✅ 설정 파일 생성: ${r.path}`;
      const lang = r.format === "javaConfig" ? "java" : r.format;
      const text = [
        head,
        `- 템플릿: ${r.configId} (${r.format})`,
        `- 덮어쓴 필드: ${r.overridden.length ? r.overridden.join(", ") : "없음(기본값)"}`,
        `- 컨텍스트: ${JSON.stringify(r.context)}`,
        "",
        `\`\`\`${lang}`,
        r.content.trimEnd(),
        "\`\`\`",
        "",
        "다음 단계: 템플릿 본문 주석의 의존성(pom.xml/gradle)을 프로젝트에 추가하고, XML 은 web.xml/애플리케이션 컨텍스트 로딩 경로에 포함하세요.",
      ].join("\n");
      return { content: [{ type: "text", text }] };
    },
  );

  server.resource(
    "config-templates-catalog",
    "egovframe://catalog/config-templates",
    { mimeType: "application/json", description: "설정 템플릿 카탈로그 — id·형식·필드·기본값·선택지 (generate_egovframe_config 용)" },
    async (uri) => {
      const catalog = loadConfigCatalog();
      const text = JSON.stringify({ source: catalog.source, outputDirs: catalog.outputDirs, templates: describeConfigTemplates() }, null, 2);
      return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
    },
  );

  server.resource(
    "migration-rules",
    "egovframe://catalog/migration-rules",
    { mimeType: "application/json", description: "3.x/4.x → 5.x 전환 규칙 — RTE 좌표 대응표·패키지 변경·제거 클래스·javax→jakarta·라이브러리 (migrate_egovframe_project 용; 5.x 클래스 전체 목록은 제외)" },
    async (uri) => {
      const { evidence, ...rest } = loadMigrationRules();
      const text = JSON.stringify({ ...rest, evidence: { classes: evidence.classes } }, null, 2);
      return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
    },
  );

  server.resource(
    "dependency-baseline",
    "egovframe://catalog/dependency-baseline",
    { mimeType: "application/json", description: "의존성 기준 버전 — 공식 5.x parent 의 properties·dependencyManagement + Spring Boot BOM 전체 + RTE 모듈 전이 의존성 (check_egovframe_dependencies 용)" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(loadDependencyBaseline(), null, 2) }] }),
  );

  server.resource(
    "ai-catalog",
    "egovframe://catalog/ai-components",
    { mimeType: "application/json", description: "AI 컴포넌트 카탈로그(스택 정의)" },
    async (uri) => {
      let text = "{}";
      try { text = JSON.stringify(loadAiCatalog(), null, 2); } catch { /* AI 카탈로그 없으면 빈 객체 */ }
      return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
    },
  );

  server.prompt(
    "scaffold_portal",
    "포털사이트 최소 구성(공통·게시판·로그인)을 만드는 절차를 안내합니다.",
    { projectName: z.string(), database: z.string().optional() },
    ({ projectName, database }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `포털 백엔드 '${projectName}'를 만들어줘. ` +
              `apply_egovframe_recipe(recipeId="standard-portal", projectName="${projectName}"` +
              `${database ? `, database="${database}"` : ""}) 실행 후 validate_egovframe_project로 확인.`,
          },
        },
      ],
    }),
  );

  server.prompt(
    "maintain_existing",
    "기존 프로젝트를 진단→리포트→업그레이드로 점검하는 유지보수 절차를 안내합니다.",
    { projectDir: z.string() },
    ({ projectDir }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `기존 표준프레임워크 프로젝트 '${projectDir}'를 점검해줘. ` +
              `1) diagnose_egovframe_project 2) generate_egovframe_report ` +
              `3) upgrade_egovframe_project(dryRun=true)로 갱신 계획을 확인.`,
          },
        },
      ],
    }),
  );
  server.registerTool(
    "generate_egovframe_crud",
    { title: t("generate_egovframe_crud"), description: d("generate_egovframe_crud", "eGovFrame Development의 공식 CRUD wizard 입력 체계에 맞춰 VO·Mapper(XML)·Service·Controller·JSP(선택)·JUnit 5 테스트(선택) 골격을 생성합니다. Classic XML과 Boot REST 프로필을 지원하며, 전체 파일 충돌을 먼저 검사해 하나라도 존재하면 아무것도 쓰지 않습니다. v1.4: ddl 에 CREATE TABLE 문을 주면 컬럼·타입·기본키·NOT NULL·자동 증가·COMMENT 를 읽어 필드를 만들고(COMMENT·DEFAULT 안의 콤마·괄호·'primary key' 문구에 속지 않음), search 로 방언 중립 LIKE(<bind>) 검색과 이스케이프된 검색 필드를 더합니다. v1.8: paging 으로 방언별 목록 페이징(LIMIT/OFFSET 또는 공통컴포넌트와 같은 ROWNUM 감싸기), classic 화면의 PaginationInfo·<ui:pagination>, boot REST 의 page·size 응답을 더합니다(방언은 dialect 또는 Globals.DbType)."), inputSchema: {
      projectDir: z.string().describe("대상 프로젝트 디렉터리(절대경로 권장, pom.xml 또는 build.gradle 필요)"),
      tableName: z.string().optional().describe("CRUD 대상 테이블명. 단일 SQL 식별자, 예: SAMPLE_BOARD. ddl 을 주면 생략 가능(주면 DDL 의 테이블명과 같아야 함)"),
      entityName: z.string().optional().describe("생성 클래스명. 미지정 시 tableName에서 PascalCase로 생성"),
      basePackage: z.string().describe("기본 자바 패키지. 예: egovframework.example.board"),
      fields: z.array(z.object({
        columnName: z.string().describe("DB 컬럼명. 예: BOARD_ID"),
        propertyName: z.string().optional().describe("자바 프로퍼티명. 미지정 시 columnName에서 camelCase로 생성"),
        javaType: z.enum(CRUD_JAVA_TYPES).default("String").describe("자바 타입"),
        jdbcType: z.string().optional().describe("MyBatis JDBC 타입. 미지정 시 javaType에서 추론"),
        primaryKey: z.boolean().default(false).describe("기본키 여부. 안전한 update/delete를 위해 최소 1개 필수"),
        generated: z.boolean().default(false).describe("DB 생성키 여부. 단일 기본키에서만 지원"),
        nullable: z.boolean().default(true).describe("NULL 허용 여부(메타데이터·후속 검증용)"),
        hasDefault: z.boolean().optional().describe("테이블에 DEFAULT 가 정의된 컬럼이면 true — 값이 없을 때 INSERT 에서 빼 DEFAULT 가 적용되게 생성(ddl 로 주면 자동 판정)"),
        label: z.string().optional().describe("Javadoc/JSP 표시명"),
      })).min(1).max(100).optional().describe("테이블 컬럼 정의(ddl 과 둘 중 하나)"),
      ddl: z.string().max(200_000).optional().describe("v1.4: CREATE TABLE 문. 컬럼·타입·PRIMARY KEY·NOT NULL·자동 증가(AUTO_INCREMENT·IDENTITY·SERIAL)·COMMENT(또는 COMMENT ON COLUMN)를 읽어 fields 를 만듭니다. COMMENT·DEFAULT 안의 콤마·괄호와 'primary key' 문구에 속지 않습니다. fields 와 함께 줄 수 없음"),
      dialect: z.enum(["mysql", "mariadb", "postgresql", "oracle", "tibero", "altibase", "cubrid", "hsql"]).optional().describe("v1.4: ddl 의 DB 방언(oracle·tibero 면 DATE 를 날짜+시각 LocalDateTime 으로). v1.8: paging 의 SQL 방식도 이것으로 정함"),
      search: z.array(z.string()).max(10).optional().describe("v1.4: 목록 검색 대상 컬럼(문자열 타입). Mapper 에 방언 중립 LIKE(<bind>)와 searchCondition 분기, classic 화면에 검색 조건·이스케이프된 hidden 필드"),
      paging: z.boolean().default(false).describe("v1.8: 목록 페이징 — 방언별 SQL(MySQL·MariaDB·PostgreSQL·HSQL 은 LIMIT/OFFSET, Oracle·Tibero·Altibase·CUBRID 는 공통컴포넌트와 같은 ROWNUM 감싸기), classic 은 PaginationInfo·<ui:pagination>, boot 는 page·size 와 {content, totalCount, page, size} 응답. 방언은 dialect, 없으면 프로젝트의 Globals.DbType, 그것도 없으면 설정 파일의 JDBC URL(한 방언일 때)"),
      pageUnit: z.number().int().min(1).max(100).optional().describe("v1.8: paging 의 한 페이지 행 수(기본 10)"),
      pageSize: z.number().int().min(1).max(20).optional().describe("v1.8: paging 의 페이지 목록 크기(기본 10)"),
      profile: z.enum(CRUD_PROFILES).default("classic").describe("classic=Spring MVC+JSP, boot=REST Controller"),
      author: z.string().default("egovframe-scaffold-mcp").describe("공식 wizard의 author"),
      createDate: z.string().optional().describe("공식 wizard의 createDate. 미지정 시 오늘 날짜"),
      mapperFolder: z.string().optional().describe("프로젝트 기준 Mapper XML 폴더"),
      mapperPackage: z.string().optional().describe("Mapper 인터페이스 패키지"),
      voPackage: z.string().optional().describe("VO 패키지"),
      servicePackage: z.string().optional().describe("Service 패키지"),
      implPackage: z.string().optional().describe("ServiceImpl 패키지"),
      controllerPackage: z.string().optional().describe("Controller 패키지"),
      jspFolder: z.string().optional().describe("프로젝트 기준 JSP 폴더"),
      checkDataAccess: z.boolean().default(true).describe("공식 wizard DataAccess 그룹 생성 여부"),
      checkService: z.boolean().default(true).describe("공식 wizard Service 그룹 생성 여부"),
      checkWeb: z.boolean().default(true).describe("공식 wizard Web 그룹 생성 여부"),
      includeJsp: z.boolean().optional().describe("classic 프로필의 JSP 2종 생성 여부(기본 true)"),
      withTest: z.boolean().default(false).describe("JUnit 5 서비스 계약 테스트 골격 생성"),
      dryRun: z.boolean().default(false).describe("true면 파일을 쓰지 않고 생성 계획만 반환"),
    }, annotations: toolAnnotations("generate_egovframe_crud") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = generateCrud(args);
      const head = r.dryRun
        ? `🔍 CRUD 생성 미리보기(dryRun): ${r.entityName} ← ${r.tableName}`
        : `✅ CRUD 생성 완료: ${r.entityName} ← ${r.tableName}`;
      const componentCounts = new Map<string, number>();
      for (const file of r.files) componentCounts.set(file.component, (componentCounts.get(file.component) ?? 0) + 1);
      const lines = [
        head,
        `- 프로젝트: ${r.projectDir}`,
        `- 프로필: ${r.profile}${r.fieldsFromDdl ? ` · DDL 에서 컬럼 ${r.fieldsFromDdl}개` : ""}${r.search?.length ? ` · 검색 ${r.search.join(", ")}` : ""}${r.paging ? ` · 페이징 ${r.paging.dialect}(${r.paging.style === "limit" ? "LIMIT/OFFSET" : "ROWNUM"}${r.paging.dialectFrom === "globals" ? ", Globals.DbType" : r.paging.dialectFrom === "jdbc-url" ? ", JDBC URL" : ""}) ${r.paging.pageUnit}행/${r.paging.pageSize}쪽` : ""}`,
        `- 파일: ${r.files.length}개 (${[...componentCounts].map(([name, count]) => `${name} ${count}`).join(" · ")})`,
        ...r.files.map((file) => `  · ${file.path} (${file.bytes} bytes)`),
      ];
      if (r.warnings.length) lines.push(``, `확인 사항:`, ...r.warnings.map((warning) => `  ! ${warning}`));
      if (r.dryRun) lines.push(``, `실제 생성하려면 dryRun=false로 다시 호출하세요.`);
      else lines.push(``, `다음 단계: 생성 프로젝트에서 컴파일·테스트를 실행해 의존성과 설정을 확인하세요.`);
      return { content: [{ type: "text", text: lines.join("\n") }] };
    },
  );
  // ── CI 설정 생성 도구 (v0.19.0) ────────────────────────
  server.registerTool(
    "generate_egovframe_ci",
    { title: t("generate_egovframe_ci"), description: d("generate_egovframe_ci", "프로젝트에 CI 설정을 생성합니다 — platform=github(.github/workflows/egovframe-ci.yml, 기본)·gitlab(.gitlab-ci.yml)·jenkins(Jenkinsfile, Declarative). 빌드도구(maven/gradle) 자동 감지, JDK 지정, 빌드·테스트(GitLab 은 JUnit 리포트). supplyChain=true 면 이 서버의 CLI(npx egovframe-scaffold-mcp)로 SBOM 생성 → 최소 요소 7종 점검(sbom-check --fail-on minimum) → 전환 준비도 평가서(failOn 기준, 기본 supplyChain:D)를 돌려 기준을 넘으면 실패하고 보고서·SBOM 을 아티팩트로 남기는 공급망 게이트를 추가합니다(GitHub 은 PR 요약에 등급, GitLab 은 CycloneDX 리포트). npmRegistry(사내 npm 레지스트리)·offlineBundle(러너에서 본 오프라인 번들 경로)은 환경 변수로 넣습니다. Maven 빌드 단계는 원격 저장소 일시 장애(5xx·연결 끊김)일 때만 -U 로 최대 3회 다시 실행하고, mavenMirror 로 사내 미러를 지정할 수 있습니다. dryRun으로 내용만 미리볼 수 있고, 실제 생성 시 기존 파일이 있으면 덮어쓰지 않고 거부합니다. delivery=true 면 게이트 끝에 납품 패키지 단계(deliver --write → egovframe-delivery/)를 더해 아티팩트로 남깁니다."), inputSchema: {
      projectDir: z.string().describe("프로젝트 디렉터리(절대경로 권장)"),
      platform: z.enum(["github", "gitlab", "jenkins"]).default("github").describe("CI 플랫폼: github(GitHub Actions, 기본) | gitlab(.gitlab-ci.yml) | jenkins(Jenkinsfile, Declarative)"),
      jdk: z.string().regex(CI_JDK_RE, "숫자와 점으로 된 버전만 허용 (예: 17, 21, 1.8)").default("17").describe("JDK 버전 (기본 17, 숫자·점만 허용)"),
      dryRun: z.boolean().default(false).describe("true면 파일 생성 없이 내용만 반환"),
      supplyChain: z.boolean().default(false).describe("true 면 공급망 게이트 추가: SBOM 생성 → 최소 요소 점검(--fail-on minimum) → 전환 준비도 평가서(failOn) → 아티팩트"),
      failOn: z.string().regex(CI_FAIL_ON_RE, "예: supplyChain:D 또는 migration:C,vulnerabilities").default("supplyChain:D").describe("공급망 게이트(평가서)의 --fail-on 식"),
      osv: z.boolean().default(true).describe("공급망 게이트에서 OSV 취약점 조회(--offline=false)"),
      supplier: z.string().regex(CI_SUPPLIER_RE, "문자·숫자·공백·.,&()_- 100자 이하").optional().describe("SBOM 공급자(pom <organization><name> 이 없으면 최소 요소 '공급자'가 빠져 게이트가 실패하므로 지정)"),
      npmRegistry: z.string().regex(CI_NPM_REGISTRY_RE, "http(s) URL").optional().describe("사내 npm 레지스트리 URL(NPM_CONFIG_REGISTRY 로 설정 — npx 가 이 서버를 받는 곳)"),
      offlineBundle: z.string().regex(CI_BUNDLE_PATH_RE, "러너에서 본 절대 경로").optional().describe("폐쇄망 러너·에이전트에서 본 오프라인 번들 경로(EGOVFRAME_OFFLINE_BUNDLE 로 설정)"),
      mavenMirror: z.string().regex(MAVEN_MIRROR_RE, "http(s) URL").optional().describe("v1.6: 사내 Maven 미러 URL(Nexus·Artifactory 프록시). 빌드 단계는 모든 저장소(*)를 이 미러로 보내는 settings 를 -gs 로 쓰고, 게이트의 CLI 단계는 EGOVFRAME_MAVEN_MIRROR 로 받습니다. Maven 빌드에만 적용"),
      secureCoding: z.boolean().default(false).describe("v0.44: 게이트에 보안약점 점검 단계 추가(secure --fail-on high, SARIF 를 GitHub code scanning 에 업로드·GitLab·Jenkins 는 보관)"),
      rulePacks: z.string().regex(CI_RULE_PACKS_RE, "저장소 상대 경로 또는 러너의 절대 경로").optional().describe("v1.23: 게이트에 적용할 기관 규칙 팩 디렉터리 — 저장소 안이면 상대 경로(예: .egovframe/rule-pack), 러너에 둔 것이면 절대 경로. 게이트 단계에 EGOVFRAME_RULE_PACKS 로 넘깁니다"),
      baselineDir: z.string().regex(CI_BASELINE_DIR_RE, "저장소 상대 경로").optional().describe("v1.26: 기준선 디렉터리(저장소 상대, 예: .egovframe/baseline). 주면 게이트에 운영·개인정보·접근 통제·정합성 점검 단계가 더해지고(secureCoding 이면 보안약점도) 각 단계가 <dir>/<ops|privacy|access|validate|secure>.json 과 비교해 새로 생긴 항목만 실패합니다(--fail-on \"new>0\"). 기준선을 만드는 명령은 결과의 안내에 나옵니다. supplyChain=true 필요"),
      delivery: z.boolean().default(false).describe("v1.1: 게이트 끝에 납품 패키지 단계 추가(deliver --write → egovframe-delivery/ 를 아티팩트로 보관, 실패 항목이 있으면 단계 실패). supplyChain=true 필요"),
    }, annotations: toolAnnotations("generate_egovframe_ci") },
    async (args) => {
      enforceAllowedRoots(args);
      const r = generateCiConfig(args);
      const head = r.dryRun
        ? `🔍 CI 설정 미리보기(dryRun): ${r.path} (${r.platform} · ${r.buildTool})`
        : `✅ CI 설정 생성: ${r.path} (${r.platform} · ${r.buildTool})`;
      const lang = r.platform === "jenkins" ? "groovy" : "yaml";
      const notes = r.notes.length ? `\n\n${r.notes.map((x) => `⚠️ ${x}`).join("\n")}` : "";
      return { content: [{ type: "text", text: `${head}\n\n\`\`\`${lang}\n${r.content}\`\`\`${notes}` }] };
    },
  );
  // ── 프로젝트 빌드 실행 도구 (v0.23.0) ────────────────────────
  // generate_egovframe_ci가 CI '설정'만 만들던 한계를 보완: 생성한 프로젝트를 실제로
  // 컴파일·테스트하고, 오류를 파일·라인 단위로 구조화해 생성→검증 루프를 닫는다.
  server.registerTool(
    "build_egovframe_project",
    { title: t("build_egovframe_project"), description: d("build_egovframe_project", "생성한 eGovFrame 프로젝트를 실제로 빌드(컴파일·테스트·패키지)하고 결과를 구조화해 반환합니다. 빌드도구(maven/gradle)와 래퍼(mvnw/gradlew)를 자동 감지하고, 컴파일·테스트 오류를 파일·라인 단위로 파싱합니다. 원격 저장소 일시 장애(5xx·연결 끊김)는 failureKind=repository-unavailable 로 구분하고 -U 로 다시 실행합니다(retryTransient). dryRun으로 실행 예정 명령만 미리볼 수 있습니다. (생성→검증 루프 완성)"), inputSchema: {
      projectDir: z.string().describe("빌드할 프로젝트 루트 디렉터리(pom.xml 또는 build.gradle 위치, 절대경로 권장)"),
      goal: z
        .enum(["compile", "test", "package"])
        .default("compile")
        .describe("빌드 작업: compile(컴파일만), test(테스트까지), package(패키징, 테스트 생략). 기본 compile"),
      timeoutSeconds: z
        .number()
        .int()
        .positive()
        .max(3600)
        .default(300)
        .describe("빌드 타임아웃(초). 초과 시 중단. 기본 300초"),
      maxLogLines: z
        .number()
        .int()
        .positive()
        .max(5000)
        .default(200)
        .describe("반환 로그의 최대 줄 수(마지막 N줄). 기본 200줄"),
      dryRun: z.boolean().default(false).describe("true면 실행 없이 감지된 빌드도구·명령만 반환"),
      retryTransient: z.number().int().min(0).max(3).default(1).describe("원격 저장소 일시 장애(503·연결 끊김)로 실패하면 갱신 인자(-U / --refresh-dependencies)를 붙여 다시 실행할 횟수(0–3). 컴파일·테스트 실패는 다시 실행하지 않음. 기본 1"),
    }, annotations: toolAnnotations("build_egovframe_project") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await runBuild({ progress: progressFromExtra(extra),
        projectDir: args.projectDir,
        goal: args.goal,
        timeoutMs: args.timeoutSeconds * 1000,
        maxLogLines: args.maxLogLines,
        dryRun: args.dryRun,
        retryTransient: args.retryTransient,
      });

      if (r.dryRun) {
        const text = [
          `🔍 빌드 미리보기(dryRun)`,
          `- 빌드도구: ${r.buildTool}${r.usedWrapper ? " (wrapper)" : ""}`,
          `- 작업(goal): ${r.goal}`,
          `- 실행 예정 명령: ${r.command}`,
          `- 작업 디렉터리: ${r.cwd}`,
          ``,
          `실제 실행하려면 dryRun=false로 다시 호출하세요.`,
        ].join("\n");
        return { content: [{ type: "text", text }] };
      }

      const secs = ((r.durationMs ?? 0) / 1000).toFixed(1);
      const head = r.success
        ? `✅ 빌드 성공: ${r.goal} (${r.buildTool}${r.usedWrapper ? ", wrapper" : ""}) — ${secs}s`
        : r.timedOut
          ? `⏱️ 빌드 시간 초과: ${r.goal} (${r.buildTool}) — ${secs}s 후 중단`
          : `❌ 빌드 실패: ${r.goal} (${r.buildTool}) — exit=${r.exitCode}, ${secs}s`;
      const lines = [head, `- 명령: ${r.command}`, `- 디렉터리: ${r.cwd}`, ...resilienceLines(r)];
      if (r.errors && r.errors.length) {
        lines.push(``, `발견된 오류 ${r.errors.length}개:`);
        for (const e of r.errors.slice(0, 50)) {
          lines.push(`  · ${e.file}:${e.line}${e.column ? ":" + e.column : ""} — ${e.message}`);
        }
        if (r.errors.length > 50) lines.push(`  … 외 ${r.errors.length - 50}개`);
      } else if (!r.success && r.failureKind !== "repository-unavailable") {
        lines.push(``, `구조화된 오류를 추출하지 못했습니다. 아래 로그를 확인하세요.`);
      }
      if (r.logTail) {
        const label = r.logTruncated ? `마지막 ${args.maxLogLines}/${r.totalLogLines}줄` : `전체 ${r.totalLogLines}줄`;
        lines.push(``, `로그(${label}):`, "```", r.logTail, "```");
      }
      return { content: [{ type: "text", text: lines.join("\n") }], isError: !r.success };
    },
  );

  // ── 테스트 실행 도구 (v0.25.0) ────────────────────────────────
  // build_egovframe_project(goal=test)는 종료 코드와 로그만 돌려줬다. 이 도구는 빌드도구가 남기는
  // JUnit XML 리포트를 읽어 스위트·케이스 단위로 결과를 구조화하고, 실패 케이스의 메시지와
  // 테스트 클래스 내 파일·라인까지 제공해 "어느 테스트가 왜 깨졌는가"에 바로 답한다.
  server.registerTool(
    "test_egovframe_project",
    { title: t("test_egovframe_project"), description: d("test_egovframe_project", "eGovFrame 프로젝트의 테스트를 실제로 실행하고 JUnit XML 리포트(surefire/gradle)를 읽어 결과를 구조화합니다. 스위트별 통과·실패·오류·건너뜀 수와, 실패 케이스의 메시지·예외 타입·테스트 파일/라인을 반환합니다. testFilter로 특정 클래스/메서드만 실행할 수 있고, 원격 저장소 일시 장애는 다시 실행합니다(retryTransient). dryRun으로 실행 예정 명령을 미리볼 수 있습니다. (build_egovframe_project 의 테스트 후속)"), inputSchema: {
      projectDir: z.string().describe("테스트할 프로젝트 루트 디렉터리(pom.xml 또는 build.gradle 위치, 절대경로 권장)"),
      testFilter: z
        .string()
        .optional()
        .describe("실행할 테스트 패턴(빌드도구 문법 그대로). maven: `FooTest`, `FooTest#bar`, `com.acme.*Test` / gradle: `com.acme.FooTest`, `*FooTest.bar`. 생략 시 전체"),
      timeoutSeconds: z
        .number()
        .int()
        .positive()
        .max(3600)
        .default(600)
        .describe("테스트 타임아웃(초). 초과 시 중단. 기본 600초"),
      maxLogLines: z
        .number()
        .int()
        .positive()
        .max(5000)
        .default(200)
        .describe("반환 로그의 최대 줄 수(마지막 N줄). 기본 200줄"),
      maxFailures: z
        .number()
        .int()
        .positive()
        .max(500)
        .default(50)
        .describe("반환할 실패·오류 케이스 최대 수. 기본 50"),
      dryRun: z.boolean().default(false).describe("true면 실행 없이 감지된 빌드도구·명령·리포트 위치만 반환"),
      retryTransient: z.number().int().min(0).max(3).default(1).describe("원격 저장소 일시 장애(503·연결 끊김)로 실패하면 갱신 인자(-U / --refresh-dependencies)를 붙여 다시 실행할 횟수(0–3). 컴파일·테스트 실패는 다시 실행하지 않음. 기본 1"),
    }, annotations: toolAnnotations("test_egovframe_project") },
    async (args, extra) => {
      enforceAllowedRoots(args);
      const r = await runTests({ progress: progressFromExtra(extra),
        projectDir: args.projectDir,
        testFilter: args.testFilter,
        timeoutMs: args.timeoutSeconds * 1000,
        maxLogLines: args.maxLogLines,
        maxFailures: args.maxFailures,
        dryRun: args.dryRun,
        retryTransient: args.retryTransient,
      });

      if (r.dryRun) {
        const text = [
          `🔍 테스트 미리보기(dryRun)`,
          `- 빌드도구: ${r.buildTool}${r.usedWrapper ? " (wrapper)" : ""}`,
          `- 실행 예정 명령: ${r.command}`,
          `- 작업 디렉터리: ${r.cwd}`,
          `- 리포트 위치: ${r.reportDir}`,
          ``,
          `실제 실행하려면 dryRun=false로 다시 호출하세요.`,
        ].join("\n");
        return { content: [{ type: "text", text }] };
      }

      const secs = ((r.durationMs ?? 0) / 1000).toFixed(1);
      const s = r.summary!;
      const counts = `${s.tests}건: 통과 ${s.passed} · 실패 ${s.failures} · 오류 ${s.errors} · 건너뜀 ${s.skipped} (스위트 ${s.suites})`;
      const head = r.success
        ? `✅ 테스트 통과 — ${counts} — ${secs}s`
        : r.timedOut
          ? `⏱️ 테스트 시간 초과 — ${secs}s 후 중단 — 집계 ${counts}`
          : `❌ 테스트 실패 — ${counts} — exit=${r.exitCode}, ${secs}s`;
      const lines = [head, `- 명령: ${r.command}`, `- 디렉터리: ${r.cwd}`, `- 리포트: ${r.reportDir}${r.reportsFound ? "" : " (리포트 없음)"}`, ...resilienceLines(r)];

      if (r.failures && r.failures.length) {
        lines.push(``, `실패·오류 케이스 ${r.failures.length}${r.failuresTruncated ? "+" : ""}개:`);
        for (const f of r.failures) {
          const where = f.file ? ` @ ${f.file}${f.line ? ":" + f.line : ""}` : "";
          const type = f.type ? ` [${f.type.split(".").pop()}]` : "";
          lines.push(`  · ${f.suite}#${f.name}${type}${where}${f.message ? " — " + f.message.split("\n")[0].slice(0, 300) : ""}`);
        }
        if (r.failuresTruncated) lines.push(`  … maxFailures(${args.maxFailures}) 초과분은 ${r.reportDir} 리포트에서 확인`);
      }
      if (r.suites && r.suites.length) {
        const bad = r.suites.filter((x) => x.failures || x.errors);
        const shown = (bad.length ? bad : r.suites).slice(0, 30);
        lines.push(``, bad.length ? `문제 스위트 ${bad.length}개:` : `스위트 ${r.suites.length}개:`);
        for (const x of shown) lines.push(`  · ${x.name} — ${x.tests}건 (실패 ${x.failures}, 오류 ${x.errors}, 건너뜀 ${x.skipped})`);
        if ((bad.length ? bad : r.suites).length > 30) lines.push(`  … 외 ${(bad.length ? bad : r.suites).length - 30}개`);
      }
      if (r.compileErrors && r.compileErrors.length) {
        lines.push(``, `컴파일 오류 ${r.compileErrors.length}개(테스트 이전 단계):`);
        for (const e of r.compileErrors.slice(0, 30)) {
          lines.push(`  · ${e.file}:${e.line}${e.column ? ":" + e.column : ""} — ${e.message}`);
        }
      }
      if (!r.success && !r.reportsFound && !(r.compileErrors && r.compileErrors.length) && r.failureKind !== "repository-unavailable") {
        lines.push(``, `리포트가 생성되지 않았습니다 — 컴파일 실패, testFilter 불일치, 테스트 없음, 또는 DB 등 외부 의존성 오류일 수 있습니다. 아래 로그를 확인하세요.`);
      }
      if (r.logTail) {
        const label = r.logTruncated ? `마지막 ${args.maxLogLines}/${r.totalLogLines}줄` : `전체 ${r.totalLogLines}줄`;
        lines.push(``, `로그(${label}):`, "```", r.logTail, "```");
      }
      return { content: [{ type: "text", text: lines.join("\n") }], isError: !r.success };
    },
  );
  return server;
}
