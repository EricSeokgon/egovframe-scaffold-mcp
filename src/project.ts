// 프로젝트 생성 — 공식 템플릿 다운로드, 좌표·DB 타입 적용 (create_egovframe_project).
import AdmZip from "adm-zip";
import * as fs from "node:fs";
import * as path from "node:path";
import { withDirectoryTransaction } from "./file-transaction.js";
import { createHash } from "node:crypto";
import { COMPONENTS_DOWNLOAD_TIMEOUT_MS, DOWNLOAD_TIMEOUT_MS, fetchWithTimeout } from "./shared.js";
import { applyTextEdits, versionBelow } from "./migrate.js";
import { loadUpdateRules, planPomUpdate, provisionalOf, recommendedVersion } from "./update.js";
import { planJunit6Items } from "./request-matcher.js";

/** v0.46 alignParent: pom 텍스트의 5.x parent·RTE 버전을 최신 5.0.x 로 맞춘다(순수 함수). v1.18: target 으로 다른 5.x 버전(예: 5.1.0) */
export function alignPom(pom: string, target?: string): { text: string; aligned: { from: string; to: string }[] } {
  const rules = loadUpdateRules();
  const plan = planPomUpdate("pom.xml", pom, target ?? recommendedVersion(rules), rules);
  if (!plan.items.length) return { text: pom, aligned: [] };
  const { text } = applyTextEdits(pom, plan.items.flatMap((i) => i.edits ?? []));
  return { text, aligned: plan.items.map((i) => ({ from: i.from, to: i.to ?? "" })) };
}

/**
 * 저장소 아카이브가 아니라 "고정된 zip 파일"로 조달하는 템플릿의 출처.
 *
 * 공식 eGovFrame VSCode Initializr 는 단독 저장소가 없는 프로젝트(배치·모바일·빈 골격 등)를
 * `templates/projects/examples/*.zip`(Git LFS)로 배포한다. 브랜치는 움직이므로 commit 과
 * LFS 포인터의 sha256·크기를 함께 고정해, 내려받은 바이트가 조사 시점과 같은지 검증한다.
 */
export interface TemplateArchive {
  kind: "initializr-zip";
  /** 조사 시점의 Initializr 저장소 commit (다운로드 URL 을 이 commit 으로 고정) */
  commit: string;
  /** 저장소 내 zip 경로 */
  path: string;
  /** LFS 포인터의 oid — 내려받은 zip 의 SHA-256 */
  sha256: string;
  /** LFS 포인터의 size(bytes) */
  bytes: number;
}

/** 템플릿 고정 지점 하나 */
export interface TemplatePin { commit: string; rteVersion: string; surveyedAt: string }

export interface TemplateDefinition {
  repo: string;
  branch: string;
  /**
   * v1.26.2: 저장소 템플릿의 고정 커밋 — ref 를 주지 않으면 이 커밋을 받는다(공통컴포넌트·zip 템플릿과 같은 방식).
   * 기본 브랜치를 그대로 받으면 upstream 의 그날 상태가 들어와 같은 명령이 날마다 다른 프로젝트를 만든다.
   */
  commit?: string;
  /** v1.27: 고정한 템플릿의 표준프레임워크 실행환경(RTE) 버전 — 프런트엔드 전용 템플릿은 없음 */
  rteVersion?: string;
  /** v1.27: 고정 커밋·지문을 조사한 날 */
  surveyedAt?: string;
  /** v1.27: 이전 RTE 버전의 고정 커밋(그 버전으로 올라가기 직전) — rteVersion 으로 더 낮은 버전을 고르면 여기서 받는다 */
  previous?: TemplatePin[];
  description: string;
  multiProject?: boolean;
  /** 있으면 codeload 저장소 아카이브 대신 이 zip 을 내려받는다. */
  archive?: TemplateArchive;
}

export const INITIALIZR_REPO = "eGovFramework/egovframe-vscode-initializr";
/**
 * zip 지문을 조사한 Initializr commit. 갱신 절차: docs/design-initializr-zip-templates.md
 * 2026-12-02 재고정: upstream 이 12-01 에 저장소 이력을 다시 써(커밋 하나 "First Commit") 이전 고정 커밋 2fad921(v5.0.7 태그)과 모든 태그가 없어졌다.
 * 지금의 zip 은 5.1.0 내용이다. 고정 커밋이 다시 사라지면 createProject 가 기본 브랜치에서 받아 같은 지문으로 검증한다.
 */
export const INITIALIZR_COMMIT = "075a5248e2d82197b8364383709d99cd87bd70ec";

/** createProject 가 받는 고정 지점 */
export interface SelectedTemplatePin { commit: string | null; rteVersion: string | null; surveyedAt: string | null; /** 템플릿의 현재 고정이 아니라 이전 RTE 버전의 고정 커밋을 골랐다 */ previous: boolean; note?: string }

/**
 * v1.27: 템플릿의 고정 지점을 고른다. rteVersion 이 없거나 템플릿의 고정 버전 이상이면 현재 고정(필요하면 생성 뒤 pom 을 올린다),
 * 더 낮으면 그 버전 이하의 가장 새 이전 고정. 받을 곳이 없으면(zip 템플릿은 5.1.0 뿐) 조용히 5.1.0 을 만들지 않고 오류로 알린다.
 */
export function selectTemplatePin(template: string, rteVersion?: string): SelectedTemplatePin {
  const tpl = TEMPLATES[template];
  if (!tpl) throw new Error(`알 수 없는 템플릿: ${template}`);
  const commit = tpl.archive?.commit ?? tpl.commit ?? null;
  const current: SelectedTemplatePin = { commit, rteVersion: tpl.rteVersion ?? null, surveyedAt: tpl.surveyedAt ?? null, previous: false };
  if (!rteVersion || !tpl.rteVersion || versionBelow(rteVersion, tpl.rteVersion) !== true) return current;
  const older = [...(tpl.previous ?? [])].sort((a, b) => (versionBelow(a.rteVersion, b.rteVersion) ? 1 : -1));
  if (!older.length) {
    const alt = Object.entries(TEMPLATES).filter(([, t]) => t.previous?.some((p) => versionBelow(rteVersion, p.rteVersion) !== true)).map(([k]) => k);
    throw new Error(`${template} 템플릿은 표준프레임워크 ${tpl.rteVersion} 로만 받을 수 있습니다(요청 rteVersion=${rteVersion}) — ${tpl.archive ? "Initializr 의 zip 은 5.1.0 판만 남아 있습니다" : "이전 버전의 고정 커밋이 없습니다"}. rteVersion 을 빼거나 "${tpl.rteVersion}" 로 주세요.${alt.length ? ` ${rteVersion} 프로젝트가 필요하면 이전 버전을 받을 수 있는 템플릿: ${alt.join(", ")}` : ""}`);
  }
  const hit = older.find((p) => versionBelow(rteVersion, p.rteVersion) !== true);
  const chosen = hit ?? older[older.length - 1];
  return { commit: chosen.commit, rteVersion: chosen.rteVersion, surveyedAt: chosen.surveyedAt, previous: true, ...(hit ? {} : { note: `이 템플릿의 가장 낮은 고정 버전은 ${chosen.rteVersion} 입니다 — ${rteVersion} 로 내리지는 않습니다` }) };
}

function pinNotes(tpl: TemplateDefinition, pin: SelectedTemplatePin, zip: boolean): string[] {
  const out: string[] = [];
  const rte = pin.rteVersion ? ` · 표준프레임워크 ${pin.rteVersion}` : "";
  const at = pin.surveyedAt ? ` · 조사 ${pin.surveyedAt}` : "";
  if (zip) { if (pin.rteVersion) out.push(`템플릿 표준프레임워크 ${pin.rteVersion}(Initializr zip${at})`); }
  else if (pin.commit) out.push(`템플릿 고정 커밋 ${pin.commit.slice(0, 7)}(${tpl.repo}${rte}${at})${pin.previous ? ` — ${tpl.rteVersion} 갱신 전의 고정 커밋입니다(rteVersion 요청)` : ` — 같은 버전의 서버는 항상 같은 템플릿을 받습니다. upstream 최신은 ref="${tpl.branch}"`}`);
  if (pin.note) out.push(pin.note);
  return out;
}

/** Git LFS 객체를 commit 기준으로 내려받는 URL. */
export function archiveDownloadUrl(repo: string, ref: string, filePath: string): string {
  return `https://media.githubusercontent.com/media/${repo}/${ref}/${filePath}`;
}

/**
 * 지원 템플릿 목록 (공식 eGovFramework 조직 저장소)
 * 저장소 템플릿의 commit 은 2026-11-27 의 5.1.0 갱신 커밋(조사 2026-11-30)이다 — upstream 이 그 뒤에도 날마다 고치고 있어
 * (11-30 DB 계정 제거 등) 기본 브랜치 대신 고정 커밋을 받는다. 갱신은 릴리스로 하고, 최신을 받으려면 ref="main".
 */
export const TEMPLATES: Record<string, TemplateDefinition> = {
  "simple-backend": {
    repo: "eGovFramework/egovframe-template-simple-backend",
    branch: "main",
    commit: "8194e04822d439e204f0a21f2d2840c7ec0ec807",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "dc30c90f0c6ebbb731e8e50f37d511585456909c", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "심플홈페이지 백엔드 (Spring Boot 기반, REST API + 게시판/로그인 예제)",
  },
  "simple-react": {
    repo: "eGovFramework/egovframe-template-simple-react",
    branch: "main",
    commit: "48520d5c729f63f8a6a908067de4c97fe3bb39ba",
    surveyedAt: "2026-11-30",
    description: "심플홈페이지 프론트엔드 (React)",
  },
  "simple-homepage": {
    repo: "eGovFramework/egovframe-simple-homepage-template",
    branch: "main",
    commit: "04b9e2e55f40a107c2dadec205d1632db497db8d",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "3e8716547cdbefde53a4c7d6be96dd23df7ab826", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "심플홈페이지 템플릿 (Spring MVC + JSP 올인원, DATABASE/ 초기화 스크립트 포함)",
  },
  "portal-site": {
    repo: "eGovFramework/egovframe-portal-site-template",
    branch: "main",
    commit: "b1f8a97f42e913d75fa2b30fbc550ed39a4983d0",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "333736ef44655905634e09390718ade988aad50c", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "포털사이트 템플릿 (Spring MVC + JSP, 포털 구성 기능, DATABASE/ 스크립트 포함)",
  },
  "enterprise-business": {
    repo: "eGovFramework/egovframe-enterprise-business-template",
    branch: "main",
    commit: "e45d38d69e68315718f81a13fad6ad76f42a352f",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "8714bb4482934b4ced0ba4446855abbc6c75d7c6", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "엔터프라이즈 비즈니스 템플릿 (Spring MVC + JSP, Docker/컨테이너 지원 포함)",
  },
  "web-sample": {
    repo: "eGovFramework/egovframe-web-sample",
    branch: "main",
    commit: "6e2493d4854118c4e36887424a53c361cc6a77f5",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "9dc46fdf8cc5c792e11d76da40c92b665a9e7309", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "웹 기반 심플 게시판 샘플 (XML 설정, Docker/k8s 예시 포함)",
  },
  "msa-edu": {
    repo: "eGovFramework/egovframe-msa-edu",
    branch: "main",
    commit: "e9189d46643ec94b0b0521c7dfdebf69f18820e9",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "8767ea12eca32647ef363adee252ed6e0b466adc", rteVersion: "5.0.0", surveyedAt: "2026-12-03" }],
    description: "MSA 템플릿 (클라우드 네이티브 — backend/frontend/k8s/docker-compose 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
  },
  "msa-common-components": {
    repo: "eGovFramework/egovframe-msa-common-components",
    branch: "main",
    commit: "74fa45a85e786cdb1ab8e4477091d61f5dc451b0",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "d4c57063d26668a5b1fb4f19a8b9fbdc980b3021", rteVersion: "5.0.1", surveyedAt: "2026-12-03" }],
    description: "MSA 공통컴포넌트 (KRDS — 게시판·로그인·권한·코드 등 서비스별 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
  },
  "mobile-device-api": {
    repo: "eGovFramework/egovframe-mobile-device-api",
    branch: "main",
    commit: "98972afa50d74b95bfb851e3dcf31d88446a1044",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "a2c73f3cd2f2139b7d4d3bbad24ce9d1c42feb9a", rteVersion: "5.0.0", surveyedAt: "2026-12-03" }],
    description: "모바일 디바이스 API (device-api-web + device-api-app 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
  },
  "ai-rag": {
    repo: "eGovFramework/egovframe-ai-rag",
    branch: "main",
    commit: "9fec32d2bdf5f20d1e8744cfd44c12bb73b10160",
    rteVersion: "5.1.0",
    surveyedAt: "2026-11-30",
    previous: [{ commit: "9195736cb3c56afd13152d43ba5aaf1cad02a7c5", rteVersion: "5.0.0", surveyedAt: "2026-12-03" }],
    description: "AI RAG 예제 (Spring AI · LangChain4j 2종 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
  },
  // ── Initializr zip 조달 (v0.27.0) — 단독 저장소가 없는 공식 프로젝트 ──
  "web": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "웹 프로젝트 빈 골격 (Spring MVC + JSP, 공통 설정만 포함 — 게시판 샘플이 필요하면 web-sample)",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-web.zip",
      sha256: "b3445cef88d434cf776066f6ad867bcbe84fd0c30b5b4c93f91f7d61425ff32f",
      bytes: 1268408,
    },
  },
  "boot-web": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 웹 프로젝트 빈 골격 (Spring Boot 기반)",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-web.zip",
      sha256: "40b6993f7bf29c5e466f42fdd211987830c66c90fc6a4a3413b5bbb10764d123",
      bytes: 1238967,
    },
  },
  "batch-file-scheduler": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — 파일(SAM) 기반, 스케줄러 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-file-scheduler.zip",
      sha256: "ec6972b4f298247c68e2fc0532bbe50b4ae4da83ef31fd89854772cec157e78a",
      bytes: 42744,
    },
  },
  "batch-file-commandline": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — 파일(SAM) 기반, 커맨드라인 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-file-commandline.zip",
      sha256: "a1a9468a55d8401c084bbcc5ff3d12c402457964a9e22dce2ab04bf75ab15cad",
      bytes: 41036,
    },
  },
  "batch-file-web": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — 파일(SAM) 기반, 웹 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-file-web.zip",
      sha256: "c5edb9dc968c2a5e2001e3ff198c77d9e960241f3e3857825afbc85f1b7aa94c",
      bytes: 57104,
    },
  },
  "batch-db-scheduler": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — DB 기반, 스케줄러 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-db-scheduler.zip",
      sha256: "776b513e7f5031d057521e4e59bf6387fa614f596b74e6b8f7bb47f9e4e95fa4",
      bytes: 41796,
    },
  },
  "batch-db-commandline": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — DB 기반, 커맨드라인 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-db-commandline.zip",
      sha256: "6b764339b9f715a5d8232e8ca2ffc13d8d2775b3ab5e33ee5b2ffffcbe4c4b94",
      bytes: 40134,
    },
  },
  "batch-db-web": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "Boot 배치 템플릿 — DB 기반, 웹 실행",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-boot-batch-db-web.zip",
      sha256: "c4a0600e2ffc587f118c6400ecc2d200e21f1a4fe9299a79797b713dab6a2e5d",
      bytes: 62119,
    },
  },
  "mobile-web": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "모바일 웹 프로젝트 빈 골격",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-mobile-web.zip",
      sha256: "81309ef214bd4c5570ab594f6b2d3d810e36277fb939fe769b902adb971c9c03",
      bytes: 1270604,
    },
  },
  "mobile-common-components": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "모바일 공통컴포넌트 올인원 프로젝트",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-mobile-common-components.zip",
      sha256: "d6e983925a86d1f75b11cb60f0ff6da3f6c2e2c5977b14f6f9d59077664150e3",
      bytes: 6999225,
    },
  },
  "modulith-common-components": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-03",
    description: "모듈리스 공통컴포넌트 (Spring Modulith 기반 모듈형 모놀리스, Boot jar 단일 모듈 — DB 접속은 application.yml)",
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-modulith-common-components.zip",
      sha256: "8e9b29677eca44cda2a7ed247b548f62f762605f4d218a77c396998efdf40549",
      bytes: 10101763,
    },
  },
  "msa-portal-backend": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "MSA 포털 백엔드 (apigateway·config·discovery·서비스별 Gradle 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-msa-portal-backend.zip",
      sha256: "628f7344aa34d40a6056bd6c2f5cfcc490aaa176ba6ff4b4f8f4804f9b6b966a",
      bytes: 1064185,
    },
  },
  "msa-portal-frontend": {
    repo: INITIALIZR_REPO,
    branch: "main",
    rteVersion: "5.1.0",
    surveyedAt: "2026-12-02",
    description: "MSA 포털 프론트엔드 (portal·admin 멀티 프로젝트, 좌표·DB 자동 적용 없음)",
    multiProject: true,
    archive: {
      kind: "initializr-zip",
      commit: INITIALIZR_COMMIT,
      path: "templates/projects/examples/egovframe-msa-portal-frontend.zip",
      sha256: "b711fec0ed550c39e1a345f7b878ba8152d458457a5e46a255a40d8d081631fc",
      bytes: 6474315,
    },
  },
};

/** Initializr zip 의 pom.xml 이 쓰는 자리표시자. */
const POM_PLACEHOLDER_RE = /###(GROUP_ID|ARTIFACT_ID|NAME|VERSION|URL)###/g;

/** Initializr 방식 pom 자리표시자(###GROUP_ID### 등)를 실제 값으로 바꾼다. 자리표시자가 없으면 원문 그대로. */
export function applyPomPlaceholders(pom: string, groupId: string, projectName: string): { pom: string; replaced: number } {
  const values: Record<string, string> = {
    GROUP_ID: groupId,
    ARTIFACT_ID: projectName,
    NAME: projectName,
    VERSION: "1.0.0",
    URL: "https://www.egovframe.go.kr",
  };
  let replaced = 0;
  const out = pom.replace(POM_PLACEHOLDER_RE, (_m, key: string) => {
    replaced++;
    return values[key];
  });
  return { pom: out, replaced };
}

/** zip 항목 중 DbType 설정을 가진 globals.properties 후보(템플릿마다 경로가 다르다). */
export function isGlobalsPropertiesPath(relPath: string): boolean {
  return /^src\/main\/resources\/.+\/globals\.properties$/.test(relPath);
}

/** 레거시 템플릿의 DB 설정 파일 경로 */
export const GLOBALS_PROPS_REL = "src/main/resources/egovframework/egovProps/globals.properties";

/** 템플릿의 application.properties가 지원하는 DB 타입 */
export const DB_TYPES = ["hsql", "mysql", "oracle", "altibase", "tibero"] as const;

const NAME_RE = /^[a-z][a-z0-9-]{1,63}$/;

const GROUP_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

// 브랜치/태그 이름에 허용할 안전 문자 (경로 주입·URL 오염 방지)
const REF_RE = /^[A-Za-z0-9._\/-]{1,128}$/;

export interface CreateOptions {
  projectName: string;
  groupId: string;
  database: (typeof DB_TYPES)[number];
  template: keyof typeof TEMPLATES;
  outputDir: string;
  /** 내려받을 브랜치 또는 태그(미지정 시 템플릿 기본 브랜치). 예: "main", "v4.3.0" */
  ref?: string;
  /** true면 디스크에 쓰지 않고 수행 예정 내용만 미리보기로 반환한다. */
  dryRun?: boolean;
  /** v0.46: true 면 생성 직후 pom 의 5.x parent·RTE 버전을 최신 5.0.x 로 맞춘다(기본 false = 공식 템플릿 그대로) */
  alignParent?: boolean;
  /** v1.18: 생성 직후 pom 의 5.x parent·RTE 버전을 이 버전으로(update-rules 의 versions 중 하나, 예: "5.1.0"). alignParent 를 함의 */
  rteVersion?: string;
  /** fault-injection 회귀 테스트 전용. MCP 스키마에는 노출하지 않는다. */
  faultInjection?: "after-extract" | "after-customize";
}

export interface CreateResult {
  projectPath: string;
  /** v0.46 alignParent: pom 에서 바꾼(dryRun 이면 바꿀) 항목 */
  aligned?: { from: string; to: string }[];
  filesExtracted: number;
  customized: string[];
  nextSteps: string[];
  ref: string;
  dryRun: boolean;
  /** zip 조달 템플릿: 고정 지문(sha256·크기) 검증 결과. ref 를 직접 지정하면 검증을 건너뛰어 false. */
  archiveVerified?: boolean;
  /** v1.27: 받은 템플릿의 고정 지점 — ref 를 직접 주면 pinned=false 이고 버전은 알 수 없다(null) */
  template?: { pinned: boolean; commit: string | null; rteVersion: string | null; surveyedAt: string | null };
}

export function customizePomCoordinates(pom: string, groupId: string, projectName: string): string {
  const parents: string[] = [];
  let masked = pom.replace(/<parent\b[^>]*>[\s\S]*?<\/parent>/g, (block) => {
    const token = `@@EGOV_PARENT_${parents.length}@@`;
    parents.push(block);
    return token;
  });

  const artifactLine = /^([ \t]*)<artifactId>[^<]+<\/artifactId>/m.exec(masked);
  if (!artifactLine || artifactLine.index === undefined)
    throw new Error("pom.xml에서 프로젝트 artifactId를 찾지 못했습니다");
  const indent = artifactLine[1];
  const beforeArtifact = masked.slice(0, artifactLine.index);
  const groupMatches = [...beforeArtifact.matchAll(/^([ \t]*)<groupId>[^<]+<\/groupId>/gm)];
  const directGroup = groupMatches.at(-1);
  if (directGroup?.index !== undefined) {
    const start = directGroup.index;
    masked = masked.slice(0, start) + `${directGroup[1]}<groupId>${groupId}</groupId>` + masked.slice(start + directGroup[0].length);
  } else {
    masked = masked.slice(0, artifactLine.index) + `${indent}<groupId>${groupId}</groupId>\n` + masked.slice(artifactLine.index);
  }

  masked = masked.replace(/^([ \t]*)<artifactId>[^<]+<\/artifactId>/m, `$1<artifactId>${projectName}</artifactId>`);
  if (/^([ \t]*)<name>[^<]*<\/name>/m.test(masked)) {
    masked = masked.replace(/^([ \t]*)<name>[^<]*<\/name>/m, `$1<name>${projectName}</name>`);
  } else {
    masked = masked.replace(
      /^([ \t]*)<artifactId>[^<]+<\/artifactId>/m,
      `$&\n${indent}<name>${projectName}</name>`,
    );
  }

  return parents.reduce((result, block, index) => result.replace(`@@EGOV_PARENT_${index}@@`, block), masked);
}

/** 템플릿 zip 다운로드 → 지정 staging에 압축 해제 → 사용자 값 적용. */
export async function createProjectInternal(opts: CreateOptions, transactionStagingPath?: string): Promise<CreateResult> {
  const tpl = TEMPLATES[opts.template];
  if (!tpl) throw new Error(`알 수 없는 템플릿: ${opts.template}`);
  if (!NAME_RE.test(opts.projectName))
    throw new Error(`projectName은 소문자/숫자/하이픈 2~64자여야 합니다: ${opts.projectName}`);
  if (!GROUP_RE.test(opts.groupId))
    throw new Error(`groupId는 자바 패키지 형식이어야 합니다 (예: egovframework.example): ${opts.groupId}`);
  if (!DB_TYPES.includes(opts.database))
    throw new Error(`database는 ${DB_TYPES.join("|")} 중 하나여야 합니다: ${opts.database}`);
  // v1.18: rteVersion(예: 5.1.0) — alignParent 를 함의
  const updateRules = loadUpdateRules();
  if (opts.rteVersion !== undefined && !updateRules.versions.includes(opts.rteVersion)) throw new Error(`rteVersion 은 ${updateRules.versions.join("·")} 중 하나여야 합니다: ${opts.rteVersion}`);
  const alignTo: string | null = opts.rteVersion ?? (opts.alignParent ? recommendedVersion(updateRules) : null);

  // v1.27: rteVersion 이 템플릿의 고정 버전보다 낮으면 그 버전의 고정 커밋(5.1.0 갱신 전)을 받는다. ref 를 직접 주면 고르지 않는다.
  const pin = opts.ref ? null : selectTemplatePin(String(opts.template), opts.rteVersion);
  const ref = (opts.ref ?? pin?.commit ?? tpl.branch).trim();
  const templateInfo = { pinned: !!pin, commit: pin?.commit ?? null, rteVersion: pin?.rteVersion ?? null, surveyedAt: pin?.surveyedAt ?? null };
  if (!REF_RE.test(ref))
    throw new Error(`ref(브랜치/태그)에 허용되지 않는 문자가 있습니다: ${ref}`);
  const dryRun = opts.dryRun === true;

  const projectPath = path.resolve(opts.outputDir, opts.projectName);
  if (!dryRun && fs.existsSync(projectPath))
    throw new Error(`대상 디렉터리가 이미 존재합니다: ${projectPath}`);

  // 1) 공식 템플릿 다운로드
  //    - 저장소 템플릿: codeload 아카이브 (branch/tag/SHA 모두 허용)
  //    - zip 조달 템플릿: 고정 commit 의 LFS 객체 + sha256·크기 검증 (ref 를 직접 주면 검증 생략)
  const archive = tpl.archive;
  const effectiveRef = archive ? (opts.ref ? ref : archive.commit) : ref;
  const zipUrl = archive
    ? archiveDownloadUrl(tpl.repo, effectiveRef, archive.path)
    : `https://codeload.github.com/${tpl.repo}/zip/${ref}`;
  let res = await fetchWithTimeout(zipUrl, archive ? COMPONENTS_DOWNLOAD_TIMEOUT_MS : DOWNLOAD_TIMEOUT_MS);
  // v1.26.3: 고정 커밋이 upstream 에서 사라진 경우(2026-12-01 Initializr 저장소가 이력을 다시 써 모든 커밋·태그가 없어짐).
  //   zip 템플릿은 기본 브랜치에서 받아 **같은 고정 지문으로 검증**한다 — 내용이 같으면 그대로 쓰고, 다르면 아래 지문 검사에서 멈춘다.
  let pinFallback = false;
  if (res.status === 404 && !opts.ref && archive) {
    const alt = await fetchWithTimeout(archiveDownloadUrl(tpl.repo, tpl.branch, archive.path), COMPONENTS_DOWNLOAD_TIMEOUT_MS);
    if (alt.ok) { res = alt; pinFallback = true; }
  }
  if (!res.ok) {
    if (res.status === 404 && !opts.ref && (archive || tpl.commit))
      throw new Error(`템플릿 다운로드 실패 (404) — 이 서버 버전이 고정한 커밋(${effectiveRef.slice(0, 7)})이 upstream 저장소(${tpl.repo})에 없습니다. upstream 이 이력을 다시 썼을 수 있습니다 — 서버를 최신 버전으로 올리거나, 검증 없이 최신을 받으려면 ref="${tpl.branch}" 를 주세요: ${zipUrl}`);
    throw new Error(`템플릿 다운로드 실패 (${res.status}) — ref='${effectiveRef}'가 존재하는지 확인하세요: ${zipUrl}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());

  const customized: string[] = [];
  const aligned: { from: string; to: string }[] = [];
  let archiveVerified: boolean | undefined;
  if (archive) {
    if (opts.ref) {
      archiveVerified = false;
      customized.push(`⚠️ ref='${effectiveRef}' 지정 — 고정 지문(sha256) 검증을 건너뜁니다`);
    } else {
      // shared.sha256() 은 매니페스트용 "sha256:" 접두 표기라, LFS oid 와 비교할 순수 hex 를 따로 계산한다.
      const actual = createHash("sha256").update(buf).digest("hex");
      if (buf.length !== archive.bytes || actual !== archive.sha256)
        throw new Error(
          `템플릿 zip 지문이 고정값과 다릅니다 (${opts.template}) — 크기 ${buf.length}/${archive.bytes}, sha256 ${actual.slice(0, 12)}…/${archive.sha256.slice(0, 12)}…\n` +
            (pinFallback ? `고정 커밋(${archive.commit.slice(0, 7)})이 upstream 에서 사라져 기본 브랜치(${tpl.branch})의 파일을 받았는데 내용이 다릅니다 — upstream 이 이력을 다시 쓰고 템플릿도 바꿨습니다. 서버를 최신 버전으로 올리거나, 검증 없이 받으려면 ref="${tpl.branch}" 를 주세요` : `upstream 이 바뀌었는지 sync_egovframe_templates 로 확인하세요: ${zipUrl}`),
        );
      archiveVerified = true;
      if (pinFallback) customized.push(`⚠️ 고정 커밋(${archive.commit.slice(0, 7)})이 upstream 에서 사라져 기본 브랜치(${tpl.branch})에서 받았습니다 — 고정 지문(sha256)과 같은 파일임을 확인했습니다`);
    }
  }

  const zip = new AdmZip(buf);
  const entries = zip.getEntries();
  if (entries.length === 0) throw new Error(`템플릿 zip 이 비어 있습니다: ${zipUrl}`);
  // codeload 아카이브는 `<repo>-<ref>/` 최상위 폴더가 있지만, Initializr zip 은 프로젝트 루트가 곧 zip 루트다.
  const rootPrefix = archive ? "" : entries[0].entryName.split("/")[0] + "/";
  const rel = (name: string) => (rootPrefix && name.startsWith(rootPrefix) ? name.slice(rootPrefix.length) : name);

  // 2) 미리보기(dryRun): 쓰지 않고 수행 예정 내용만 계산
  if (dryRun) {
    const fileCount = entries.filter((e) => !e.isDirectory && rel(e.entryName)).length;
    const hasPom = entries.some((e) => rel(e.entryName) === "pom.xml");
    const hasProps = entries.some((e) => rel(e.entryName) === "src/main/resources/application.properties");
    const hasPkg = entries.some((e) => rel(e.entryName) === "package.json");
    const hasGlobals = entries.some((e) => rel(e.entryName) === GLOBALS_PROPS_REL);
    const extraGlobals = archive
      ? entries.map((e) => rel(e.entryName)).filter((r) => r !== GLOBALS_PROPS_REL && isGlobalsPropertiesPath(r))
      : [];
    if (pin) customized.push(...pinNotes(tpl, pin, !!archive));
    if (archive && archiveVerified) customized.push(`zip 지문 검증 통과 (sha256 ${archive.sha256.slice(0, 12)}…, ${archive.bytes} bytes)`);
    if (tpl.multiProject) {
      customized.push("멀티 프로젝트 템플릿 — 좌표/DB 설정 자동 적용 없음 (하위 프로젝트별 README 참조)");
    } else {
      if (hasPom) customized.push(`pom.xml (groupId=${opts.groupId}, artifactId/name=${opts.projectName}) — 적용 예정`);
      if (hasPom && alignTo) {
        const pomEntry = entries.find((e) => rel(e.entryName) === "pom.xml");
        const plan = pomEntry ? alignPom(pomEntry.getData().toString("utf8"), alignTo) : null;
        if (plan?.aligned.length) {
          aligned.push(...plan.aligned);
          customized.push(`pom.xml 5.x 버전 맞춤(${alignTo}): ${plan.aligned.map((x) => `${x.from} → ${x.to}`).join(", ")} — 적용 예정`);
        } else if (plan) customized.push(pin?.rteVersion && versionBelow(alignTo, pin.rteVersion) === true ? `pom.xml 5.x 버전 맞춤(${alignTo}): 템플릿이 이미 ${pin.rteVersion} 입니다 — 내리지 않습니다` : `pom.xml 5.x 버전 맞춤(${alignTo}): 이미 최신 — 바꿀 항목 없음`);
      }
      if (hasProps) customized.push(`src/main/resources/application.properties (Globals.DbType=${opts.database}) — 적용 예정`);
      if (hasGlobals) customized.push(`${GLOBALS_PROPS_REL} (Globals.DbType=${opts.database}) — 적용 예정`);
      for (const g of extraGlobals) customized.push(`${g} (Globals.DbType=${opts.database}) — 파일에 설정이 있으면 적용 예정`);
      if (hasPkg) customized.push(`package.json (name=${opts.projectName}) — 적용 예정`);
    }
    return {
      projectPath,
      filesExtracted: fileCount,
      customized,
      ref: effectiveRef,
      dryRun: true,
      archiveVerified,
      template: templateInfo,
      ...(alignTo ? { aligned } : {}),
      nextSteps: [`미리보기 모드입니다. 실제 생성하려면 dryRun 없이 다시 호출하세요.`],
    };
  }

  const populate = async (stagingPath: string): Promise<number> => {
    // 3) 최상위 폴더를 제거하며 sibling staging에 압축 해제
    let extracted = 0;
    for (const e of entries) {
      if (e.isDirectory) continue;
      const r = rel(e.entryName);
      if (!r) continue;
      const dest = path.join(stagingPath, r);
      // zip slip 방지
      if (!dest.startsWith(stagingPath + path.sep)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
      extracted++;
    }

    if (opts.faultInjection === "after-extract")
      throw new Error("createProject fault injection: after-extract");

    // 4) pom.xml: 프로젝트 좌표 적용 (parent 좌표는 유지) — 멀티 프로젝트 템플릿은 건너뜀
    const pomPath = path.join(stagingPath, "pom.xml");
    if (!tpl.multiProject && fs.existsSync(pomPath)) {
      let pom = fs.readFileSync(pomPath, "utf-8");
      // Initializr zip 은 좌표가 ###GROUP_ID### 같은 자리표시자다 — 먼저 채운 뒤 공통 좌표 적용을 거친다.
      const filled = applyPomPlaceholders(pom, opts.groupId, opts.projectName);
      pom = customizePomCoordinates(filled.pom, opts.groupId, opts.projectName);
      customized.push(`pom.xml (groupId=${opts.groupId}, artifactId/name=${opts.projectName})`);
      if (alignTo) {
        const plan = alignPom(pom, alignTo);
        if (plan.aligned.length) {
          pom = plan.text;
          aligned.push(...plan.aligned);
          customized.push(`pom.xml 5.x 버전 맞춤(${alignTo}): ${plan.aligned.map((x) => `${x.from} → ${x.to}`).join(", ")}`);
          if (provisionalOf(alignTo, updateRules)) customized.push(`${alignTo} 은 공식 템플릿·Initializr 가 이미 쓰는 버전이지만 실행환경 저장소(egovframe-runtime)에 Final 태그가 아직 없습니다(규칙 근거: 저장소 배포본·5.1.x 브랜치). 보안·접근·암호화 스타터는 이 버전부터 자동구성입니다(check_egovframe_operations 의 egov-security-* 규칙)`);
        } else customized.push(pin?.rteVersion && versionBelow(alignTo, pin.rteVersion) === true ? `pom.xml 5.x 버전 맞춤(${alignTo}): 템플릿이 이미 ${pin.rteVersion} 입니다 — 내리지 않습니다` : `pom.xml 5.x 버전 맞춤(${alignTo}): 이미 최신 — 바꿀 항목 없음`);
        // v1.18: 목표 parent 가 JUnit Jupiter 6 이면 템플릿 테스트의 MediaType 모호성(와일드카드 import 겹침)을 함께 고친다(simple-backend 실측)
        const kind = /egovframe-web-config-parent/.test(pom) ? "web" : "boot";
        const jv = updateRules.parents.find((x) => x.kind === kind)?.versions[alignTo]?.properties["junit-jupiter.version"];
        if (jv && Number(jv.split(".")[0]) >= 6) {
          const testRoot = path.join(stagingPath, "src", "test", "java");
          const stack = fs.existsSync(testRoot) ? [testRoot] : [];
          let fixed = 0;
          while (stack.length) {
            const dir = stack.pop()!;
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
              const p = path.join(dir, e.name);
              if (e.isDirectory()) { stack.push(p); continue; }
              if (!e.name.endsWith(".java")) continue;
              const t = fs.readFileSync(p, "utf8");
              const its = planJunit6Items(e.name, t);
              if (its.length) { fs.writeFileSync(p, applyTextEdits(t, its.flatMap((i) => i.edits ?? [])).text); fixed++; }
            }
          }
          if (fixed) customized.push(`JUnit Jupiter ${jv}(${alignTo} parent): 테스트 ${fixed}개에 MediaType 단일 import 추가(와일드카드 import 겹침)`);
        }
      }
      fs.writeFileSync(pomPath, pom);
    }

    // v1.11: HSQL 인메모리로 바꾸면 스키마·기초데이터 자동 적재(Globals.Hsql.AutoInit)도 켠다 — 포털·업무 템플릿은 false 가 기본이라
    //        DbType 만 hsql 로 바꾸면 빈 DB 로 떠서 보안 설정(LETTNROLES_HIERARCHY 조회)에서 기동이 실패한다(verify_egovframe_startup 실측)
    const applyDbType = (props: string, sep: string): string => {
      let out = props.replace(sep === "=" ? /^Globals\.DbType=.*$/m : /^Globals\.DbType\s*=.*$/m, sep === "=" ? `Globals.DbType=${opts.database}` : `Globals.DbType = ${opts.database}`);
      if (opts.database === "hsql" && /^Globals\.Hsql\.AutoInit\s*=\s*false\s*$/m.test(out)) { out = out.replace(/^(Globals\.Hsql\.AutoInit\s*=\s*)false\s*$/m, "$1true"); customized.push("Globals.Hsql.AutoInit=true (HSQL 인메모리 스키마·기초데이터 자동 적재)"); }
      return out;
    };
    // 5) application.properties: DB 타입 적용
    const appProps = path.join(stagingPath, "src/main/resources/application.properties");
    if (!tpl.multiProject && fs.existsSync(appProps)) {
      let props = fs.readFileSync(appProps, "utf-8");
      if (/^Globals\.DbType=.*$/m.test(props)) {
        props = applyDbType(props, "=");
        fs.writeFileSync(appProps, props);
        customized.push(`src/main/resources/application.properties (Globals.DbType=${opts.database})`);
      }
    }

    // 5b) 레거시 템플릿(egovProps/globals.properties): DB 타입 적용
    const globalsProps = path.join(stagingPath, GLOBALS_PROPS_REL);
    if (!tpl.multiProject && fs.existsSync(globalsProps)) {
      let props = fs.readFileSync(globalsProps, "utf-8");
      if (/^Globals\.DbType\s*=.*$/m.test(props)) {
        props = applyDbType(props, " = ");
        fs.writeFileSync(globalsProps, props);
        customized.push(`${GLOBALS_PROPS_REL} (Globals.DbType=${opts.database})`);
      }
    }

    // 5c) zip 조달 템플릿: globals.properties 위치가 템플릿마다 다르다(batch/properties 등)
    if (archive && !tpl.multiProject) {
      for (const e of entries) {
        if (e.isDirectory) continue;
        const r = rel(e.entryName);
        if (r === GLOBALS_PROPS_REL || !isGlobalsPropertiesPath(r)) continue;
        const target = path.join(stagingPath, r);
        if (!target.startsWith(stagingPath + path.sep) || !fs.existsSync(target)) continue;
        const props = fs.readFileSync(target, "utf-8");
        if (!/^Globals\.DbType\s*=.*$/m.test(props)) continue;
        fs.writeFileSync(target, applyDbType(props, " = "));
        customized.push(`${r} (Globals.DbType=${opts.database})`);
      }
    }

    // 6) package.json: 프론트엔드 템플릿의 프로젝트명 적용
    const pkgPath = path.join(stagingPath, "package.json");
    if (!tpl.multiProject && fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
        if (typeof pkg.name === "string") {
          pkg.name = opts.projectName;
          fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
          customized.push(`package.json (name=${opts.projectName})`);
        }
      } catch {
        // package.json 파싱 실패 시 건너뜀 (원본 유지)
      }
    }

    if (tpl.multiProject)
      customized.push("멀티 프로젝트 템플릿 — 좌표/DB 설정 자동 적용 없음 (하위 프로젝트별 README 참조)");

    if (opts.faultInjection === "after-customize")
      throw new Error("createProject fault injection: after-customize");

    return extracted;
  };

  let count: number;
  if (transactionStagingPath !== undefined) {
    const stagingPath = path.resolve(transactionStagingPath);
    if (!fs.existsSync(stagingPath) || !fs.statSync(stagingPath).isDirectory())
      throw new Error(`내부 staging 디렉터리가 없습니다: ${stagingPath}`);
    if (fs.readdirSync(stagingPath).length > 0)
      throw new Error(`내부 staging 디렉터리가 비어 있지 않습니다: ${stagingPath}`);
    count = await populate(stagingPath);
  } else {
    count = await withDirectoryTransaction(
      path.resolve(opts.outputDir),
      opts.projectName,
      "프로젝트 생성",
      populate,
    );
  }

  if (pin) customized.unshift(...pinNotes(tpl, pin, !!archive));
  if (archive && archiveVerified) customized.unshift(`zip 지문 검증 통과 (sha256 ${archive.sha256.slice(0, 12)}…, ${archive.bytes} bytes)`);

  const buildStep = tpl.multiProject
    ? "README.md 참조 — backend/frontend/k8s/docker-compose 하위 프로젝트별 기동 안내"
    : opts.template === "simple-react"
      ? "npm install && npm start"
      : archive
        ? "mvn -B package   # 빌드 (실행 방식·DB 준비는 프로젝트의 readme·DATABASE/·설정 파일 참조)"
      : opts.template === "simple-backend"
        ? "mvn -B verify   # 빌드/테스트 (JDK 17, hsql 외 DB는 접속정보를 application-*.properties에 설정)"
        : "mvn -B package   # WAR 빌드 (DB 초기화는 DATABASE/ 또는 README의 스크립트 참조)";
  const nextSteps = [
    `cd ${projectPath}`,
    buildStep,
    "자바 패키지 구조 변경(groupId에 맞춘 소스 이동)은 PoC 범위 밖입니다 — IDE의 rename refactoring 사용을 권장합니다.",
  ];

  return { projectPath, filesExtracted: count, customized, nextSteps, ref: effectiveRef, dryRun: false, archiveVerified, template: templateInfo, ...(alignTo ? { aligned } : {}) };
}

/** 템플릿 zip 다운로드 → 압축 해제 → 사용자 값 적용 (dryRun이면 미리보기만) */
export async function createProject(opts: CreateOptions): Promise<CreateResult> {
  return createProjectInternal(opts);
}
