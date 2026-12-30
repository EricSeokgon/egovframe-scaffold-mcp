import { spawnSync } from "node:child_process";
import path from "node:path";
import { readJUnitReports, reportDirFor, summarizeReports } from "../dist/index.js";

const isWin = process.platform === "win32";
const maven = process.env.MAVEN_CMD || (isWin ? "mvn.cmd" : "mvn");
const executable = isWin ? (process.env.ComSpec || "cmd.exe") : maven;
const args = isWin ? ["/d", "/s", "/c", maven] : [];
args.push("-q", "-B", "-DfailIfNoTests=true", "verify");

// 저장소의 일시 장애로 의존성을 못 받은 경우에만 -U 로 재시도한다.
const REPO_FAILURE = /Non-resolvable parent POM|Could not transfer artifact|could not be resolved|Could not find artifact|\(absent\)|Connection (reset|timed out)|\b50[234]\b/;

export async function verifyMaven(projectDir, label, requiredSuites) {
  for (let attempt = 1; ; attempt++) {
    const result = spawnSync(executable, attempt === 1 ? args : [...args, "-U"], {
      cwd: projectDir,
      encoding: "utf-8",
      timeout: 600_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.status === 0) break;
    const out = `${result.stdout}\n${result.stderr}`;
    if (attempt === 3 || /COMPILATION ERROR|There are test failures/.test(out) || !REPO_FAILURE.test(out)) {
      throw new Error(`${label} Maven verify failed\n${out}`);
    }
    console.log(`info: ${label} 저장소 내려받기 실패로 보여 ${attempt * 30}초 뒤 -U 로 다시 시도(${attempt}/2)`);
    await new Promise((r) => setTimeout(r, attempt * 30_000));
  }

  const reports = readJUnitReports(path.join(projectDir, reportDirFor("maven")));
  const { summary, suites } = summarizeReports(reports);
  console.log(`${label} Maven verify: ${JSON.stringify(summary)}`);
  if (summary.failures || summary.errors) throw new Error(`${label}: JUnit failures`);
  // 템플릿 자체의 테스트만 통과하고 생성·전환한 예제의 테스트가 누락되는 경우도 실패로 처리한다.
  for (const name of requiredSuites) {
    const suite = suites.find((s) => s.name === name);
    if (!suite || !suite.tests || suite.skipped) throw new Error(`${label}: missing or skipped ${name}`);
    console.log(`${label}: ${name} passed ${suite.tests}`);
  }
}
