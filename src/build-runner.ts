// build-runner: eGovFrame 프로젝트를 실제로 빌드(컴파일·테스트)하고 결과를 구조화한다.
//
// 순수 헬퍼(빌드도구 감지·명령 구성·오류 파싱·로그 상한)는 프로세스 실행 없이 단위 테스트가 가능하며,
// 실제 실행은 주입 가능한 runner(기본: child_process.spawn)로 분리한다.
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { AbortError, throwIfAborted, type Progress } from "./progress.js";
import { classifyFailure, mavenResilienceEnv, repositoryFailureHint, type FailureKind, type RepositoryFailure } from "./maven-resilience.js";

export type BuildTool = "maven" | "gradle";
export type BuildGoal = "compile" | "test" | "package";

export interface BuildError {
  file: string;
  line: number;
  column?: number;
  message: string;
  /** javac 의 후속 줄 "symbol: class Foo" (v0.33, 있을 때만) */
  symbol?: string;
  /** javac 의 후속 줄 "location: package x.y" (v0.33, 있을 때만) */
  location?: string;
}

export interface ResolvedCommand {
  command: string;
  args: string[];
  cwd: string;
  usedWrapper: boolean;
  /** v0.41: 추가 환경 변수(예: JDK_JAVAC_OPTIONS) */
  env?: Record<string, string>;
}

export interface RunnerResult {
  exitCode: number | null;
  timedOut: boolean;
  /** v1.2: 취소(AbortSignal)로 프로세스 트리를 끝냈음 */
  aborted?: boolean;
}

/** 실제 실행 추상화. 테스트에서는 가짜 runner를 주입한다. */
export type Runner = (
  cmd: ResolvedCommand,
  opts: { timeoutMs: number; onData: (chunk: string) => void; /** v1.2: 취소 신호 — 받으면 프로세스 트리를 끝내고 aborted 로 돌려준다 */ signal?: AbortSignal },
) => Promise<RunnerResult>;

export interface BuildRunResult {
  buildTool: BuildTool;
  goal: BuildGoal;
  command: string;
  cwd: string;
  usedWrapper: boolean;
  dryRun: boolean;
  success?: boolean;
  exitCode?: number | null;
  timedOut?: boolean;
  durationMs?: number;
  errors?: BuildError[];
  logTail?: string;
  logTruncated?: boolean;
  totalLogLines?: number;
  /** v1.6: 실패 종류 — repository-unavailable 이면 코드가 아니라 원격 저장소 일시 장애 */
  failureKind?: FailureKind;
  /** v1.6: 실패한 원격 저장소 요청(repository-unavailable 일 때) */
  repository?: RepositoryFailure;
  /** v1.6: 실패 안내(repository-unavailable 일 때) */
  failureHint?: string;
  /** v1.6: 실행 횟수(일시 장애로 다시 실행했으면 2 이상) */
  attempts?: number;
}

/** pom.xml → maven, build.gradle(.kts) → gradle, 없으면 null. */
export function detectBuildToolAt(projectDir: string): BuildTool | null {
  if (fs.existsSync(path.join(projectDir, "pom.xml"))) return "maven";
  if (
    fs.existsSync(path.join(projectDir, "build.gradle")) ||
    fs.existsSync(path.join(projectDir, "build.gradle.kts"))
  ) {
    return "gradle";
  }
  return null;
}

/** 논리적 goal을 빌드도구별 인자로 매핑한다. */
export function resolveGoals(buildTool: BuildTool, goal: BuildGoal): string[] {
  if (buildTool === "maven") {
    if (goal === "compile") return ["-B", "-e", "compile"];
    if (goal === "test") return ["-B", "-e", "test"];
    return ["-B", "-e", "package", "-DskipTests"];
  }
  // gradle
  if (goal === "compile") return ["--console=plain", "compileJava"];
  if (goal === "test") return ["--console=plain", "test"];
  return ["--console=plain", "assemble"];
}

/**
 * 실행 명령을 구성한다. 래퍼(mvnw/gradlew)가 있으면 우선 사용하고, 없으면 시스템 mvn/gradle을 쓴다.
 * Windows(win32)에서는 .cmd/.bat 래퍼와 확장자를 사용한다.
 */
export function resolveCommand(
  projectDir: string,
  buildTool: BuildTool,
  goal: BuildGoal,
  opts?: { platform?: NodeJS.Platform | string },
): ResolvedCommand {
  const platform = opts?.platform ?? process.platform;
  const isWin = platform === "win32";
  const args = resolveGoals(buildTool, goal);

  if (buildTool === "maven") {
    const wrapperName = isWin ? "mvnw.cmd" : "mvnw";
    const hasWrapper = fs.existsSync(path.join(projectDir, wrapperName));
    const command = hasWrapper
      ? isWin
        ? wrapperName
        : "./" + wrapperName
      : isWin
        ? "mvn.cmd"
        : "mvn";
    // v1.6: Maven 3.9 의 MAVEN_ARGS 로 요청 재시도·미러(EGOVFRAME_MAVEN_MIRROR)를 더한다 — 명령 문자열은 그대로
    return { command, args, cwd: projectDir, usedWrapper: hasWrapper, env: mavenResilienceEnv() };
  }

  const wrapperName = isWin ? "gradlew.bat" : "gradlew";
  const hasWrapper = fs.existsSync(path.join(projectDir, wrapperName));
  const command = hasWrapper
    ? isWin
      ? wrapperName
      : "./" + wrapperName
    : isWin
      ? "gradle.bat"
      : "gradle";
  return { command, args, cwd: projectDir, usedWrapper: hasWrapper };
}

/** 컴파일·테스트 오류를 파일·라인 단위로 파싱한다(중복 제거). */
export function parseBuildErrors(buildTool: BuildTool, output: string): BuildError[] {
  const errors: BuildError[] = [];
  const seen = new Set<string>();

  if (buildTool === "maven") {
    // 예) [ERROR] /abs/Foo.java:[12,5] cannot find symbol
    //     /abs/Foo.java:[12,5] cannot find symbol
    //     [ERROR] C:\work\Foo.java:[12,5] cannot find symbol  (Windows 드라이브 문자는 경로의 일부)
    //     [ERROR] /abs/Foo.java:[12,5] error: cannot find symbol  (maven.compiler.fork=true 면 javac 형식 "error:" 접두)
    //     [WARNING] /abs/Foo.java:[3,1] [removal] …  ← 경고는 오류가 아니다(v0.41 수정: 예전에는 "WARNING] /abs/…" 를 파일로 읽었다)
    const re = /(?:\[ERROR\]\s*)?((?:[A-Za-z]:)?[^\s\[:][^:\n]*?\.(?:java|kt|xml)):\[(\d+)(?:,(\d+))?\]\s*(.+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(output)) !== null) {
      const lineStart = output.lastIndexOf("\n", m.index) + 1;
      const prefix = output.slice(lineStart, m.index + m[1].length);
      if (/^\s*\[(WARNING|WARN|INFO|DEBUG)\]/.test(prefix) || /^(WARNING|WARN|INFO|DEBUG)\]/.test(m[1])) continue;
      // javac 린트 경고(예: "[removal] X has been deprecated")는 [WARNING] 접두가 앞 줄에 붙어 나오기도 한다
      if (/^(\[[a-z-]+\]|warning:)/.test(m[4].trim())) continue;
      const key = `${m[1]}:${m[2]}:${m[3] ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const err: BuildError = {
        file: m[1].trim(),
        line: Number(m[2]),
        column: m[3] ? Number(m[3]) : undefined,
        message: m[4].trim().replace(/^error:\s*/, ""),
      };
      attachJavacDetails(err, output.slice(m.index + m[0].length, m.index + m[0].length + 400));
      errors.push(err);
    }
  } else {
    // 예) /abs/Foo.java:12: error: cannot find symbol  (gradle/javac)
    //     C:\work\Foo.java:12: error: cannot find symbol
    const re = /((?:[A-Za-z]:)?[^\s:][^:\n]*?\.(?:java|kt)):(\d+):\s*(?:error:)?\s*(.+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(output)) !== null) {
      const key = `${m[1]}:${m[2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const err: BuildError = { file: m[1].trim(), line: Number(m[2]), message: m[3].trim() };
      attachJavacDetails(err, output.slice(m.index + m[0].length, m.index + m[0].length + 400));
      errors.push(err);
    }
  }
  return errors;
}

/** 오류 줄 바로 뒤의 javac 후속 줄에서 symbol:/location: 을 읽는다 (Maven 은 "[ERROR]   symbol:" 접두 포함). */
function attachJavacDetails(err: BuildError, tail: string): void {
  const lines = tail.split(/\r?\n/).slice(1, 4);
  for (const raw of lines) {
    const l = raw.replace(/^\s*\[ERROR\]\s*/, "").trim();
    const sym = l.match(/^symbol:\s*(.+)$/);
    const loc = l.match(/^location:\s*(.+)$/);
    if (sym && !err.symbol) err.symbol = sym[1].trim();
    else if (loc && !err.location) err.location = loc[1].trim();
    else if (!sym && !loc && !/^(symbol|location)/.test(l) && l.length && !l.startsWith("[ERROR]") && /:\[\d+/.test(l)) break;
  }
}

/** 출력이 maxLines를 넘으면 마지막 maxLines줄만 남긴다(응답·메모리 상한). */
export function capOutput(
  output: string,
  maxLines: number,
): { text: string; truncated: boolean; totalLines: number } {
  const lines = output.split(/\r?\n/);
  if (lines.length <= maxLines) return { text: output, truncated: false, totalLines: lines.length };
  return { text: lines.slice(lines.length - maxLines).join("\n"), truncated: true, totalLines: lines.length };
}

/**
 * 자식 프로세스와 그 하위 트리를 함께 종료한다.
 *
 * mvnw/gradlew 는 셸 스크립트라 실제 빌드는 손자 프로세스(JVM)에서 돈다. 직접 자식에게만
 * 신호를 보내면 JVM 이 살아남아 stdout 파이프를 붙잡고, `close` 이벤트가 오지 않아
 * 타임아웃이 걸려도 호출이 끝나지 않는다.
 *  - POSIX: detached 로 띄운 프로세스 그룹 전체(-pid)에 SIGKILL
 *  - Windows: taskkill /T /F 로 트리 종료
 */
export function killProcessTree(pid: number | undefined, platform: NodeJS.Platform | string = process.platform): void {
  if (!pid) return;
  if (platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
    } catch {
      /* taskkill 을 쓸 수 없는 환경 */
    }
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* 이미 종료됨 */
    }
  }
}

/** 타임아웃으로 트리를 종료한 뒤에도 close 가 오지 않을 때 강제로 결과를 돌려주기까지의 유예. */
export const KILL_GRACE_MS = 2_000;

/** child_process.spawn 기반 기본 runner(타임아웃·스트리밍·프로세스 트리 종료). */
export const defaultRunner: Runner = (cmd, opts) =>
  new Promise<RunnerResult>((resolve) => {
    const isWin = process.platform === "win32";
    const child = spawn(cmd.command, cmd.args, {
      cwd: cmd.cwd,
      ...(cmd.env ? { env: { ...process.env, ...cmd.env } } : {}),
      shell: isWin,
      // POSIX: 새 프로세스 그룹의 리더로 띄워 그룹 단위로 종료할 수 있게 한다.
      detached: !isWin,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let graceTimer: NodeJS.Timeout | undefined;
    const onAbort = () => { aborted = true; killTree(); };
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ exitCode, timedOut, ...(aborted ? { aborted: true } : {}) });
    };
    // 타임아웃·취소 공통: 트리를 끝내고, 그룹 밖으로 빠져나간 프로세스가 파이프를 붙잡아도 호출이 끝나도록 보장한다.
    const killTree = () => {
      if (settled || graceTimer) return;
      killProcessTree(child.pid);
      graceTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null);
      }, KILL_GRACE_MS);
    };
    const timer = setTimeout(() => { timedOut = true; killTree(); }, opts.timeoutMs);
    if (opts.signal?.aborted) onAbort();
    else opts.signal?.addEventListener("abort", onAbort, { once: true });
    // 청크 경계에서 나뉜 한글도 스트림별로 완성한 뒤 로그 분석기에 전달합니다.
    child.stdout?.setEncoding("utf8").on("data", opts.onData);
    child.stderr?.setEncoding("utf8").on("data", opts.onData);
    child.on("error", () => finish(null));
    child.on("close", (code) => finish(code));
  });

/** v1.6: 일시 장애로 다시 실행할 때 붙이는 갱신 인자(실패 기록·캐시를 무시하고 다시 받음) */
export const refreshArgs = (buildTool: BuildTool): string[] => (buildTool === "maven" ? ["-U"] : ["--refresh-dependencies"]);
/** 다시 실행하기 전 대기(시도 n 회차 뒤 n × 이 값) */
export const TRANSIENT_RETRY_DELAY_MS = 20_000;

/**
 * runner 를 실행하고, 실패가 원격 저장소 일시 장애(컴파일 오류 없음 + 저장소 문구)면 retryTransient 회까지 갱신 인자를 붙여 다시 실행한다.
 * 컴파일·테스트 실패는 다시 실행하지 않는다. 출력은 마지막 시도의 것.
 */
export async function runWithTransientRetry(input: {
  resolved: ResolvedCommand;
  buildTool: BuildTool;
  runner: Runner;
  timeoutMs: number;
  signal?: AbortSignal;
  retryTransient?: number;
  retryDelayMs?: number;
  onRetry?: (attempt: number, repo: RepositoryFailure | undefined) => void;
}): Promise<{ result: RunnerResult; buffer: string; attempts: number }> {
  const max = 1 + Math.max(0, Math.min(3, Math.floor(input.retryTransient ?? 1)));
  const delay = input.retryDelayMs ?? TRANSIENT_RETRY_DELAY_MS;
  for (let attempt = 1; ; attempt++) {
    let buffer = "";
    const cmd = attempt === 1 ? input.resolved : { ...input.resolved, args: [...input.resolved.args, ...refreshArgs(input.buildTool)] };
    const result = await input.runner(cmd, { timeoutMs: input.timeoutMs, onData: (chunk) => (buffer += chunk), signal: input.signal });
    if (result.aborted || input.signal?.aborted || (result.exitCode === 0 && !result.timedOut) || attempt >= max) return { result, buffer, attempts: attempt };
    const c = classifyFailure({ output: buffer, timedOut: result.timedOut, compileErrors: parseBuildErrors(input.buildTool, buffer).length });
    if (c.kind !== "repository-unavailable") return { result, buffer, attempts: attempt };
    input.onRetry?.(attempt, c.repository);
    if (delay > 0) await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, delay * attempt);
      input.signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
    });
    if (input.signal?.aborted) return { result: { ...result, aborted: true }, buffer, attempts: attempt };
  }
}

/** 실패한 실행 결과에 붙일 v1.6 필드(성공이면 빈 객체) */
export function failureFields(input: { success: boolean; output: string; timedOut?: boolean; compileErrors: number; testFailures?: number; goal?: string; attempts: number }): Pick<BuildRunResult, "failureKind" | "repository" | "failureHint" | "attempts"> {
  const att = input.attempts > 1 ? { attempts: input.attempts } : {};
  if (input.success) return att;
  const c = classifyFailure({ output: input.output, timedOut: input.timedOut, compileErrors: input.compileErrors, testFailures: input.testFailures, goal: input.goal });
  return { failureKind: c.kind, ...(c.repository ? { repository: c.repository, failureHint: repositoryFailureHint(c.repository, input.attempts) } : {}), attempts: input.attempts };
}

/** v1.6: 다른 도구의 검증 결과(build·compile 절)에 넣을 실패 요약 */
export function failureSummary(b: BuildRunResult): Pick<BuildRunResult, "failureKind" | "failureHint" | "attempts"> {
  return { ...(b.failureKind ? { failureKind: b.failureKind } : {}), ...(b.failureHint ? { failureHint: b.failureHint } : {}), ...(b.attempts && b.attempts > 1 ? { attempts: b.attempts } : {}) };
}

/**
 * 프로젝트를 빌드한다. dryRun이면 실행 없이 감지된 명령만 반환한다.
 * runner를 주입하면(테스트) 실제 프로세스 없이 검증할 수 있다.
 */
export async function runBuild(opts: {
  projectDir: string;
  goal?: BuildGoal;
  timeoutMs?: number;
  maxLogLines?: number;
  dryRun?: boolean;
  runner?: Runner;
  platform?: NodeJS.Platform | string;
  now?: () => number;
  /** v0.41: 빌드 도구 인자 추가(예: -Dmaven.compiler.fork=true) */
  extraArgs?: string[];
  /** v0.41: 빌드 프로세스 환경 변수 추가 */
  env?: Record<string, string>;
  /** v1.2: 진행 알림·취소(signal). 취소되면 프로세스 트리를 끝내고 AbortError 를 던진다 */
  progress?: Progress;
  /** v1.6: 원격 저장소 일시 장애로 실패하면 다시 실행할 횟수(0–3, 기본 1) */
  retryTransient?: number;
  /** v1.6: 다시 실행 전 대기 기준(ms, 테스트용) */
  retryDelayMs?: number;
}): Promise<BuildRunResult> {
  throwIfAborted(opts.progress?.signal);
  const projectDir = path.resolve(opts.projectDir);
  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
    throw new Error(`프로젝트 디렉터리가 없습니다: ${projectDir}`);
  }
  const buildTool = detectBuildToolAt(projectDir);
  if (!buildTool) {
    throw new Error(
      `빌드 파일(pom.xml·build.gradle)을 찾지 못했습니다: ${projectDir} — eGovFrame 프로젝트 루트인지 확인하세요.`,
    );
  }
  const goal: BuildGoal = opts.goal ?? "compile";
  const base = resolveCommand(projectDir, buildTool, goal, { platform: opts.platform });
  const resolved: ResolvedCommand = { ...base, args: [...base.args, ...(opts.extraArgs ?? [])], ...(opts.env || base.env ? { env: { ...base.env, ...opts.env } } : {}) };
  const command = [resolved.command, ...resolved.args].join(" ");

  if (opts.dryRun) {
    return { buildTool, goal, command, cwd: resolved.cwd, usedWrapper: resolved.usedWrapper, dryRun: true };
  }

  const runner = opts.runner ?? defaultRunner;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 300_000;
  const started = now();
  opts.progress?.report(`${buildTool} ${goal}: ${command}`, 0, 1);
  const { result, buffer, attempts } = await runWithTransientRetry({
    resolved, buildTool, runner, timeoutMs, signal: opts.progress?.signal, retryTransient: opts.retryTransient, retryDelayMs: opts.retryDelayMs,
    onRetry: (n, repo) => opts.progress?.report(`${buildTool} ${goal}: repository unavailable${repo?.status ? ` (HTTP ${repo.status})` : ""} — retry ${n + 1}`, 0, 1),
  });
  const durationMs = now() - started;
  if (result.aborted || opts.progress?.signal?.aborted) throw new AbortError(`${buildTool} ${goal} cancelled after ${durationMs}ms`);
  opts.progress?.report(`${buildTool} ${goal}: exit ${result.exitCode ?? "-"}${result.timedOut ? " (timeout)" : ""}`, 1, 1);

  const errors = parseBuildErrors(buildTool, buffer);
  const capped = capOutput(buffer, opts.maxLogLines ?? 200);
  const success = result.exitCode === 0 && !result.timedOut;

  return {
    buildTool,
    goal,
    command,
    cwd: resolved.cwd,
    usedWrapper: resolved.usedWrapper,
    dryRun: false,
    success,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    durationMs,
    errors,
    logTail: capped.text,
    logTruncated: capped.truncated,
    totalLogLines: capped.totalLines,
    ...failureFields({ success, output: buffer, timedOut: result.timedOut, compileErrors: errors.length, goal, attempts }),
  };
}
