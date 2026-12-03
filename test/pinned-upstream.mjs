// 실자산(live) 테스트가 쓰는 upstream 표본을 **커밋으로 고정**해 받는다 (테스트가 아니라 도우미).
//   태그 이름으로 받으면 upstream 이 태그를 옮길 때 정답이 바뀐다 — 공통컴포넌트 v5.0.7 태그는 두 번 옮겨졌다
//   (2026-10-07, 2026-11-25: 7912e13 → 36abd0d "NCSC Security patch applied.", 370 파일).
//   "v5.0.7" 은 카탈로그가 고정한 커밋(catalog/components.json, v1.26.1 부터 36abd0d),
//   "v5.0.7@2026-10" 은 그 전의 태그 커밋 — 보안 패치 전후를 비교하는 표본으로 남긴다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { TEMPLATES } from "../dist/index.js";

export const COMMON_COMPONENTS_REPO = "https://github.com/eGovFramework/egovframe-common-components.git";
export const COMMON_COMPONENTS_COMMITS = {
  "v5.0.6": "23d01889e01fcfa486d28d7a2ec4adb51fbaf3ad",
  /** 카탈로그·재조립 목표가 고정한 v5.0.7 (2026-11-25 에 옮겨진 태그 — 보안 패치 포함) */
  "v5.0.7": "36abd0d5bcb22e58b366f8d5f1e8ccdccfe7d6da",
  /** 2026-10-07 ~ 2026-11-25 의 v5.0.7 태그(v1.26.0 까지 카탈로그가 고정하던 커밋) */
  "v5.0.7@2026-10": "7912e13ca5a064a4dc81d5772582f928e985e653",
};

/**
 * 공식 템플릿 저장소의 5.1.0 갱신 **전** 고정 커밋 — "고칠 것이 있는 실제 프로젝트"가 필요한 시나리오 테스트용(createProject 의 ref 로 준다).
 * v1.27: 값은 src/project.ts TEMPLATES 의 previous(카탈로그 catalog/templates.json 과 같은 값)에서 가져온다 —
 * 테스트가 받는 것과 사용자가 rteVersion 으로 5.0.x 를 골라 받는 것이 같다. 이름의 @뒤는 그 커밋의 프로젝트·parent 버전 표시일 뿐이다.
 *   msa-common-components@5.0.4: 2026-10-29(parent 5.0.1) — 취약 버전을 직접 고정한 모듈 pom 이 남아 있는 상태
 *   simple-backend@5.0.1: 2026-09-28 — 5.0.x 에서 5.1.0 으로 올리는 갱신 시나리오
 *   web-sample@5.0.1: 2026-09-29 — Classic war 의 5.0.x 갱신 시나리오
 *   msa-edu@5.0.0: 2026-09-29 — Gradle 독립 프로젝트 10개(라이브러리 1)
 */
const previousPin = (template) => {
  const pin = TEMPLATES[template]?.previous?.[0];
  if (!pin) throw new Error(`이전 고정 커밋이 없는 템플릿: ${template}`);
  return pin.commit;
};
export const TEMPLATE_COMMITS = {
  "msa-common-components@5.0.4": previousPin("msa-common-components"),
  "simple-backend@5.0.1": previousPin("simple-backend"),
  "web-sample@5.0.1": previousPin("web-sample"),
  "msa-edu@5.0.0": previousPin("msa-edu"),
};

/** 고정 커밋 하나만 얕게 받아 dest 에 풀어 놓는다(.git 은 남는다). */
export function clonePinned(dest, ref, repo = COMMON_COMPONENTS_REPO) {
  const sha = COMMON_COMPONENTS_COMMITS[ref] ?? ref;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`고정 커밋을 모르는 ref: ${ref}`);
  mkdirSync(dest, { recursive: true });
  const git = (args) => execFileSync("git", args, { cwd: dest, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  git(["init", "-q"]);
  git(["remote", "add", "origin", repo]);
  git(["-c", "advice.detachedHead=false", "fetch", "-q", "--depth", "1", "origin", sha]);
  git(["-c", "advice.detachedHead=false", "checkout", "-q", "FETCH_HEAD"]);
  return dest;
}
