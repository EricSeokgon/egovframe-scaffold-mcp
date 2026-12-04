// node test/catalog-drift-live.mjs — 규칙·의존성 기준 카탈로그 drift 감시 실제 조회 (네트워크, CI integration 전용)
// upstream 이 실제로 앞서 있을 수 있으므로 drift 유무는 단언하지 않고, 조회 자체(태그 목록·parent 탐침·pom sha256)가 전부 성공하는지와
// 고정 pom 이 아직 같은 내용인지(재배포 없음)만 확인한다. 새 태그·새 parent 가 있으면 경고를 출력해 사람이 보게 한다.
import { checkCatalogDrift, renderCatalogDriftLines, syncTemplateCatalog } from "../dist/index.js";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }

const r = await checkCatalogDrift();
console.log(renderCatalogDriftLines(r).join("\n"));
assert(r.errors === 0, `조회 실패 0건 (got ${r.errors})`);
assert(r.migrationRules.runtime.seen > 0 && r.migrationRules.runtime.source !== null, `egovframe-runtime 태그 ${r.migrationRules.runtime.seen}개 조회(${r.migrationRules.runtime.source})`);
assert(r.migrationRules.components && r.migrationRules.components.seen > 0, `egovframe-common-components 태그 ${r.migrationRules.components?.seen ?? 0}개 조회`);
assert(r.dependencyBaseline.parents.length === 2 && r.dependencyBaseline.parents.every((p) => p.sha256Changed === false), "고정 parent pom 2종 sha256 동일(재배포 없음)");
assert(r.dependencyBaseline.bootBom && r.dependencyBaseline.bootBom.sha256Changed === false, "spring-boot-dependencies pom sha256 동일");
// v1.27: 옮겨진 태그 — git 참조 목록으로 태그가 가리키는 커밋을 읽는다(옮겨졌으면 경고만, 실패는 아님)
assert(r.migrationRules.runtime.moved !== null && r.migrationRules.components?.moved !== null, `고정 태그의 지금 커밋 조회(runtime ${r.migrationRules.runtime.tagCommit?.slice(0, 7)} · components ${r.migrationRules.components?.tagCommit?.slice(0, 7)})`);
// v1.27: 저장소 템플릿의 고정 커밋 뒤 upstream 변화 — 움직였는지는 단언하지 않고(upstream 사정) 10종 모두 읽히는지만 본다
const sync = await syncTemplateCatalog({}, { catalogDrift: false });
assert(sync.repositories.length === 10 && sync.repositories.every((x) => /^[0-9a-f]{40}$/.test(x.headCommit ?? "") && x.moved !== null), `저장소 템플릿 10종의 기본 브랜치 커밋 조회 — 움직인 것 ${sync.repositories.filter((x) => x.moved).length}종`);
assert(sync.initializr.moved !== null && sync.initializr.pinReachable !== null, `Initializr 고정 커밋 ${sync.initializr.pinnedCommit?.slice(0, 7)}: ${sync.initializr.moved ? "upstream 이 움직임" : "그대로"} · 받을 수 있음 ${sync.initializr.pinReachable}`);
for (const x of sync.repositories.filter((y) => y.moved)) console.log(`  ${x.template}: ${x.pinnedCommit.slice(0, 7)} → ${x.headCommit.slice(0, 7)}${x.newCommits !== null ? ` (+${x.newCommits})` : ""}${x.headRteVersion ? ` · ${x.headRteVersion}` : ""}`);
if (sync.repositories.some((x) => x.moved) || sync.initializr.pinReachable === false) console.warn(`::warning::템플릿 고정 커밋 뒤 upstream 변화 — ${sync.warnings.filter((w) => /저장소 템플릿|고정 커밋|표준프레임워크 버전/.test(w)).join(" | ")}`);
if (!r.upToDate) console.warn(`::warning::카탈로그 drift 있음 — ${r.warnings.join(" | ")}`);
if (process.exitCode) console.error(`catalog-drift-live FAIL (${n})`); else console.log(`catalog-drift-live OK (${n})`);
