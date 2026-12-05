// 멀티 모듈·다중 서비스 배포 산출물 (generate_egovframe_deploy, v0.47).
//   공식 MSA 템플릿처럼 서비스 모듈이 여럿이면 모듈마다 이미지(자체 Dockerfile 이 있으면 그대로)를 만들고
//   하나의 docker-compose 와 서비스별 Kubernetes 매니페스트로 묶는다.
//   핵심은 설정 안의 localhost 참조다 — 서비스가 http://localhost:8888(설정 서버)·:8761(디스커버리)·jdbc:mysql://localhost:3306·
//   spring.rabbitmq.host=localhost 를 보면 컨테이너에서는 자기 자신을 가리킨다. 포트로 대상 서비스를 찾아
//   (1) 모듈 자신의 설정은 Spring 환경 변수로 덮어쓰고, (2) 설정 서버가 내주는 설정 파일은 사본을 만들어 바꾼 뒤 설정 서버에 붙인다.
import * as fs from "node:fs";
import * as path from "node:path";
import { analyzeDeploy, loadDeployRules, parseProperties, parseJdbcUrl, renderDockerfile, renderDockerignore, renderKubernetes, type DeployProfile, type DeployRenderOptions } from "./deploy.js";
import { detectWorkspace, flattenYaml, type Workspace, type WorkspaceModule } from "./workspace.js";
import { SERVER_VERSION } from "./version.js";
import { L, tr } from "./lang.js";

const read = (p: string) => { try { return fs.readFileSync(p, "utf8"); } catch { return ""; } };
export const serviceName = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "svc";
/** Spring Boot 의 환경 변수 이름(완화 바인딩): 점 → _, 대시 제거, 대문자 — search-locations → SEARCHLOCATIONS */
export const springEnvName = (key: string) => key.replace(/-/g, "").replace(/\./g, "_").replace(/\[|\]/g, "_").toUpperCase();
const LOCAL_RE = /\b(localhost|127\.0\.0\.1)(?=:(\d{2,5})\b)/g;

export interface HostTarget { host: string; kind: "service" | "db" | "infra" }
export interface ServiceRef { key: string; from: string; to: string; line: number; file: string }
export interface WorkspaceService {
  name: string; module: WorkspaceModule; profile: DeployProfile;
  /** 자체 Dockerfile(모듈 상대) — 있으면 그대로 쓰고 새로 만들지 않는다 */
  ownDockerfile: string | null;
  /** 빌드 컨텍스트(작업공간 상대)·Dockerfile(컨텍스트 상대) */
  context: string; dockerfile: string;
  /** 모듈이 server.port=0(임의 포트)이면 컨테이너 포트를 고정 */
  fixedPort: boolean;
  /** 모듈 설정의 localhost 참조 → 환경 변수(compose 값) */
  env: { name: string; value: string; secret: boolean }[];
  refs: ServiceRef[];
  dependsOn: string[];
  /** 설정 서버면 설정 저장소 사본 */
  configRepo?: { source: string; mount: string; files: { rel: string; content: string; changed: number }[] };
  /** 발행할 호스트 포트(설정된 고정 포트만) */
  publish: boolean;
}
export interface WorkspaceDeployPlan {
  appName: string; version: string; ws: Workspace;
  services: WorkspaceService[];
  infra: { name: string; kind: "db" | "infra"; image: string; port: number; env: Record<string, string>; command: string[]; healthcheck: string; volumes: string[]; dataPath?: string }[];
  skipped: { module: string; reason: string }[];
  unresolved: { service: string; key: string; value: string }[];
  notes: string[];
  /** DB 컨테이너 비밀번호 기본값(.env.example) */
  dbPassword?: string | null;
}

function moduleConfig(abs: string): { file: string; map: Map<string, { value: string; line: number }> }[] {
  const out: { file: string; map: Map<string, { value: string; line: number }> }[] = [];
  for (const f of ["application.yml", "application.yaml", "bootstrap.yml", "bootstrap.yaml", "application.properties", "bootstrap.properties"]) {
    const p = path.join(abs, "src/main/resources", f);
    if (!fs.existsSync(p)) continue;
    out.push({ file: `src/main/resources/${f}`, map: f.endsWith(".properties") ? parseProperties(read(p)) : flattenYaml(read(p)) });
  }
  return out;
}

/** ${ENV:기본값} 이면 기본값, 아니면 그대로 */
const unwrapDefault = (v: string): string => v.trim().replace(/^\$\{[\w.\-]+:(.*)\}$/, "$1");

/** 값 하나의 localhost:포트 참조를 대상 호스트로. 바뀐 것이 없으면 null */
export function rewriteLocal(value: string, ports: Map<number, HostTarget>): { value: string; hosts: string[]; unknown: number[] } | null {
  const hosts: string[] = [], unknown: number[] = [];
  const out = value.replace(LOCAL_RE, (h, _1, port) => { const t = ports.get(Number(port)); if (!t) { unknown.push(Number(port)); return h; } hosts.push(t.host); return t.host; });
  return hosts.length || unknown.length ? { value: out, hosts, unknown } : null;
}

const LOGBACK_PROVIDER = "ch.qos.logback.classic.spi.LogbackServiceProvider";
/** log4j-slf4j(2)-impl 을 선언했는데 spring-boot-starter-logging 을 빼지 않은 모듈 — SLF4J 공급자가 logback·log4j 둘이 된다 */
export function slf4jProviderConflict(moduleDir: string): boolean {
  const text = ["pom.xml", "build.gradle", "build.gradle.kts"].map((f) => { try { return fs.readFileSync(path.join(moduleDir, f), "utf8"); } catch { return ""; } }).join("\n").replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  if (!/log4j-slf4j2?-impl/.test(text)) return false;
  return !/spring-boot-starter-logging/.test(text) || !/<exclusion>[\s\S]*?spring-boot-starter-logging|exclude\s*\(?\s*(group|module)[^\n]*spring-boot-starter-logging/.test(text);
}

/** 작업공간을 서비스·인프라로 나눈다(읽기 전용). */
export function planWorkspaceDeploy(projectDir: string, opts: { appName?: string } = {}): WorkspaceDeployPlan {
  const rules = loadDeployRules();
  const ws = detectWorkspace(projectDir);
  const root = ws.root;
  const notes: string[] = [...ws.notes];
  const skipped: WorkspaceDeployPlan["skipped"] = [];
  const services: WorkspaceService[] = [];
  for (const m of ws.modules) {
    if (m.library) { skipped.push({ module: m.dir, reason: L("라이브러리 모듈(실행 단위 아님) — 다른 서비스 이미지 안에 들어갑니다", "library module (not a runnable unit) — bundled into other service images") }); continue; }
    const a = analyzeDeploy(path.join(root, m.dir));
    if (!a.profile) { skipped.push({ module: m.dir, reason: a.unsupported?.reason ?? L("분석 실패", "analysis failed") }); continue; }
    const name = serviceName(m.name);
    const rootCtx = m.buildTool === "maven" && m.inheritsFrom !== null;
    services.push({
      name, module: m, profile: a.profile, ownDockerfile: m.dockerfile,
      context: rootCtx ? "" : m.dir, dockerfile: rootCtx ? `${m.dir}/Dockerfile` : "Dockerfile",
      fixedPort: a.notes.some((n) => n.startsWith("server.port=0")), env: [], refs: [], dependsOn: [], publish: false,
    });
  }
  // 포트 → 대상
  const ports = new Map<number, HostTarget>();
  const configured = new Map<string, number>(); // 서비스 → 설정에 적힌 포트
  for (const s of services) {
    const cfg = moduleConfig(path.join(root, s.module.dir));
    const p = cfg.map((c) => c.map.get("server.port")?.value).find((v) => v && /^\d+$/.test(v));
    if (p && p !== "0") { ports.set(Number(p), { host: s.name, kind: "service" }); configured.set(s.name, Number(p)); s.publish = true; }
  }
  // v1.28: 서비스가 내장한 DB 서버(5.1.0 msa-common-components 의 ConfigServer 가 띄우는 공유 HSQLDB, hsql.port 9001) — 그 서비스를 대상으로,
  //        바인딩 주소 기본값(127.0.0.1)은 컨테이너 밖(다른 서비스)에서 닿지 않으므로 0.0.0.0 으로 연다
  for (const s of services) {
    for (const c of moduleConfig(path.join(root, s.module.dir))) for (const [key, { value }] of c.map) {
      const m = key.match(/^(hsql|hsqldb|h2)(\.server)?\.port$/i);
      const port = Number(unwrapDefault(value));
      if (!m || !port || ports.has(port)) continue;
      const prefix = key.replace(/\.port$/i, "");
      if (/^(false|no|off)$/i.test(unwrapDefault(c.map.get(`${prefix}.enabled`)?.value ?? "true"))) continue;
      ports.set(port, { host: s.name, kind: "service" });
      const addr = c.map.get(`${prefix}.address`);
      if (addr && /^(localhost|127\.0\.0\.1)$/.test(unwrapDefault(addr.value))) s.env.push({ name: springEnvName(`${prefix}.address`), value: "0.0.0.0", secret: false });
      notes.push(L(`${s.name} 가 내장 DB 서버(${key}=${port})를 띄웁니다 — 다른 서비스의 localhost:${port} 참조를 ${s.name} 로 바꾸고, DB 컨테이너는 따로 두지 않습니다.`, `${s.name} runs an embedded DB server (${key}=${port}) — localhost:${port} references in other services point to ${s.name}, and no separate DB container is added.`));
    }
  }
  for (const [type, db] of Object.entries(rules.databases)) if (!ports.has(db.port)) ports.set(db.port, { host: "db", kind: "db" });
  for (const [name, inf] of Object.entries(rules.infra ?? {})) if (!ports.has(inf.port)) ports.set(inf.port, { host: name, kind: "infra" });

  // 설정 서버의 저장소 위치(native)
  const configServer = services.find((s) => moduleConfig(path.join(root, s.module.dir)).some((c) => [...c.map.keys()].some((k) => k.startsWith("spring.cloud.config.server."))));
  const used = new Set<string>(); // 참조된 db·infra
  const unresolved: WorkspaceDeployPlan["unresolved"] = [];
  const dbCreds: { user?: string; password?: string; database?: string; type?: string } = {};
  const scanRefs = (svc: WorkspaceService | null, file: string, map: Map<string, { value: string; line: number }>, sink: (r: ServiceRef & { name: string }) => void) => {
    for (const [key, { value, line }] of map) {
      // 자격 증명·DB 이름 수집(DB 컨테이너를 같은 값으로)
      if (/datasource\.username$/i.test(key)) dbCreds.user ??= value.replace(/^\$\{[\w.\-]+:(.*)\}$/, "$1");
      if (/datasource\.password$/i.test(key)) dbCreds.password ??= value.replace(/^\$\{[\w.\-]+:(.*)\}$/, "$1");
      if (/datasource\.url$/i.test(key)) { const j = parseJdbcUrl(value.replace(/^\$\{[\w.\-]+:(.*)\}$/, "$1")); if (j?.database) dbCreds.database ??= j.database; dbCreds.type ??= value.match(/jdbc:(?:log4jdbc:)?(\w+):/)?.[1]; }
      const r0 = rewriteLocal(value, ports);
      // 자기 자신을 가리키는 참조(문서·브라우저용 URL 등)는 그대로 둔다 — 컨테이너 밖에서 쓰는 주소다
      const r = r0 && svc && r0.hosts.length && r0.hosts.every((h) => h === svc.name) ? null : r0;
      if (r) {
        for (const h of r.hosts) { const t = [...ports.values()].find((x) => x.host === h); if (t && t.kind !== "service") used.add(h); if (svc && t?.kind === "service" && h !== svc.name && !svc.dependsOn.includes(h)) svc.dependsOn.push(h); }
        for (const u of r.unknown) unresolved.push({ service: svc?.name ?? "config-repo", key, value });
        if (r.hosts.length) sink({ key, from: value, to: r.value, line, file, name: springEnvName(key) });
        continue;
      }
      // host 만 따로 적은 키(spring.rabbitmq.host: localhost + port: 5672)
      // v1.28: 자리표시자 기본값도(5.1.0: host: ${RABBITMQ_HOST:localhost}, port: ${RABBITMQ_PORT:5672})
      if (/(^|\.)host$/.test(key) && /^(localhost|127\.0\.0\.1)$/.test(unwrapDefault(value))) {
        const port = Number(unwrapDefault(map.get(key.replace(/host$/, "port"))?.value ?? ""));
        const t = ports.get(port);
        if (!t) { unresolved.push({ service: svc?.name ?? "config-repo", key, value: `${value}${port ? `:${port}` : ""}` }); continue; }
        if (t.kind !== "service") used.add(t.host);
        sink({ key, from: value, to: t.host, line, file, name: springEnvName(key) });
      }
    }
  };
  for (const s of services) {
    for (const c of moduleConfig(path.join(root, s.module.dir))) scanRefs(s, `${s.module.dir}/${c.file}`, c.map, (r) => { s.refs.push(r); if (!s.env.some((e) => e.name === r.name)) s.env.push({ name: r.name, value: r.to, secret: false }); });
    if (s.fixedPort) s.env.push({ name: "SERVER_PORT", value: String(s.profile.port), secret: false });
    if (slf4jProviderConflict(path.join(root, s.module.dir))) s.env.push({ name: "JAVA_TOOL_OPTIONS", value: `-Dslf4j.provider=${LOGBACK_PROVIDER}`, secret: false });
  }
  const pinned = services.filter((s) => s.env.some((e) => e.name === "JAVA_TOOL_OPTIONS"));
  if (pinned.length) notes.push(L(`${pinned.length}개 서비스(${pinned.slice(0, 4).map((s) => s.name).join("·")}${pinned.length > 4 ? " 등" : ""})는 log4j-slf4j2-impl 을 선언하면서 spring-boot-starter-logging(logback·log4j-to-slf4j)도 함께 실어 SLF4J 공급자가 둘입니다. 어느 쪽이 잡히는지는 실행 환경에 따라 달라지고, log4j 쪽이 잡히면 "log4j-slf4j2-impl cannot be present with log4j-to-slf4j" 로 기동에 실패합니다(GitHub Actions 실측). 그래서 JAVA_TOOL_OPTIONS=-Dslf4j.provider 로 logback 을 고정했습니다 — 근본 해결은 둘 중 하나를 빼는 것입니다.`, `${pinned.length} services (${pinned.slice(0, 4).map((s) => s.name).join("·")}${pinned.length > 4 ? " etc." : ""}) declare log4j-slf4j2-impl while also shipping spring-boot-starter-logging (logback, log4j-to-slf4j), so there are two SLF4J providers. Which one wins depends on the runtime, and if log4j wins, startup fails with "log4j-slf4j2-impl cannot be present with log4j-to-slf4j" (observed on GitHub Actions). logback is therefore pinned via JAVA_TOOL_OPTIONS=-Dslf4j.provider — the real fix is to drop one of the two.`));
  if (configServer) {
    const cfg = moduleConfig(path.join(root, configServer.module.dir));
    const loc = cfg.map((c) => c.map.get("spring.cloud.config.server.native.search-locations")?.value).find(Boolean) ?? null;
    const dirOf = (l: string): string | null => {
      const first = l.split(",")[0].trim().replace(/^\$\{[\w.\-]+:(.*)\}$/, "$1");
      const cp = first.match(/^classpath:\/?(.*)$/);
      const cands = cp ? [path.join(root, configServer.module.dir, "src/main/resources", cp[1])]
        : first.startsWith("file:") ? [path.join(root, configServer.module.dir, first.slice(5)), path.join(root, first.slice(5).replace(/^\.\//, ""))] : [];
      return cands.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory()) ?? null;
    };
    const src = loc ? dirOf(loc) : null;
    if (src) {
      const files: NonNullable<WorkspaceService["configRepo"]>["files"] = [];
      for (const f of fs.readdirSync(src).filter((x) => /\.(ya?ml|properties)$/.test(x)).sort()) {
        const text = read(path.join(src, f));
        const map = f.endsWith(".properties") ? parseProperties(text) : flattenYaml(text);
        const lines = text.split(/\r?\n/);
        let changed = 0;
        scanRefs(null, f, map, (r) => { const i = r.line - 1; if (lines[i]?.includes(r.from)) { lines[i] = lines[i].replace(r.from, r.to); changed++; } });
        files.push({ rel: f, content: lines.join("\n"), changed });
      }
      configServer.configRepo = { source: path.relative(root, src).split(path.sep).join("/"), mount: "/config-repo", files };
      configServer.env.push({ name: "SPRING_CLOUD_CONFIG_SERVER_NATIVE_SEARCHLOCATIONS", value: "file:/config-repo/", secret: false });
      notes.push(L(`설정 서버(${configServer.name})의 저장소 ${configServer.configRepo.source} 를 deploy/config-repo/ 사본으로 붙입니다(localhost 참조 ${files.reduce((n, f) => n + f.changed, 0)}곳을 서비스 이름으로 바꿈).`, `The config server (${configServer.name}) repository ${configServer.configRepo.source} is attached as a copy under deploy/config-repo/ (${files.reduce((n, f) => n + f.changed, 0)} localhost references rewritten to service names).`));
    } else if (loc) notes.push(L(`설정 서버 저장소 위치(${loc})를 작업공간에서 찾지 못했습니다 — 설정 서버가 내주는 설정의 localhost 참조는 바꾸지 않았습니다.`, `Config server repository location (${loc}) not found in the workspace — localhost references in the configuration served by the config server were left unchanged.`));
  }
  // 설정 서버를 참조하는 서비스는 설정 서버 뒤에, 디스커버리를 참조하는 서비스는 디스커버리 뒤에 뜨게(이미 dependsOn)
  // 인프라
  const infra: WorkspaceDeployPlan["infra"] = [];
  let dbPassword: string | null = null;
  if (used.has("db")) {
    const type = rules.dbAliases[(dbCreds.type ?? "mysql").toLowerCase()] ?? (dbCreds.type ?? "mysql").toLowerCase();
    const db = rules.databases[type];
    if (db) {
      const env: Record<string, string> = {};
      const user = dbCreds.user ?? db.rootUser;
      // 앱은 설정에 적힌 비밀번호를 그대로 쓰므로(설정 서버가 내줌) DB 컨테이너 기본값을 그 값에 맞춘다 — 운영 값은 .env·설정에서 바꿀 것
      const pw = dbCreds.password && !/\$\{/.test(dbCreds.password) ? dbCreds.password : "CHANGE_ME";
      dbPassword = pw;
      if (type === "postgres") { env[db.env.user] = user; env[db.env.password] = `\${DB_PASSWORD:-${pw}}`; }
      else { env[db.env.rootPassword] = "${DB_ROOT_PASSWORD:-CHANGE_ME}"; if (user !== db.rootUser) { env[db.env.user] = user; env[db.env.password] = `\${DB_PASSWORD:-${pw}}`; } }
      if (dbCreds.database) env[db.env.database] = dbCreds.database;
      env.TZ = rules.timezone;
      // 템플릿이 둔 초기화 SQL 디렉터리(docker-compose/<db>/init 등)
      const initDirs = ["docker-compose/mysql/init", "docker-compose/mariadb/init", "docker-compose/postgres/init", "docker-compose/postgresql/init", "init", "sql"].map((d) => path.join(root, d)).filter((d) => fs.existsSync(d) && fs.readdirSync(d).some((f) => f.endsWith(".sql")));
      const volumes = ["db-data:" + db.data, ...(initDirs[0] ? [`../${path.relative(root, initDirs[0]).split(path.sep).join("/")}:${db.initdb}:ro`] : [])];
      infra.push({ name: "db", kind: "db", image: db.image, port: db.port, env, command: db.command, healthcheck: db.healthcheck, volumes, dataPath: db.data });
      if (dbPassword !== "CHANGE_ME") notes.push(L(`DB 계정·비밀번호는 설정 파일에 적힌 값(${user} 계정)을 앱이 그대로 쓰므로 DB 컨테이너 기본값을 같게 두었습니다 — 운영에서는 설정과 .env 의 DB_PASSWORD 를 함께 바꾸세요.`, `The app uses the DB account and password from the config files (account ${user}), so the DB container defaults were set to match — in production change both the configuration and DB_PASSWORD in .env.`));
      if (!initDirs.length) notes.push(L("DB 초기화 SQL 디렉터리를 찾지 못해 빈 DB 로 띄웁니다.", "No DB init SQL directory found — the DB starts empty."));
    } else notes.push(L(`DB(${type})는 공개 이미지 규칙이 없어 컨테이너로 띄우지 않습니다 — 연결 정보를 바꾸세요.`, `DB (${type}) has no public image rule and is not started as a container — change the connection settings.`));
  }
  for (const [name, inf] of Object.entries(rules.infra ?? {})) {
    if (!used.has(name)) continue;
    const env: Record<string, string> = {};
    if (inf.env && inf.user) { env[inf.env.user] = inf.user; env[inf.env.password] = `\${${name.toUpperCase()}_PASSWORD:-CHANGE_ME}`; }
    let command: string[] = [], healthcheck = inf.healthcheck;
    // v1.28: Redis 비밀번호를 쓰는 서비스(5.1.0 EgovLogin: spring.data.redis.password) — 인증 없는 Redis 에 AUTH 를 보내면 연결이 실패하므로 같은 비밀번호로 띄운다
    const redisPw = name === "redis" ? services.filter((s) => s.refs.some((r) => r.to === name) && moduleConfig(path.join(root, s.module.dir)).some((c) => [...c.map.keys()].some((k) => /redis\.password$/.test(k)))) : [];
    if (redisPw.length) {
      env.REDIS_PASSWORD = "${REDIS_PASSWORD:-CHANGE_ME}";
      command = ["sh", "-c", 'exec redis-server --requirepass "$$REDIS_PASSWORD"'];
      healthcheck = 'redis-cli -a "$$REDIS_PASSWORD" --no-auth-warning ping';
      for (const s of redisPw) s.env.push({ name: "SPRING_DATA_REDIS_PASSWORD", value: "${REDIS_PASSWORD:-CHANGE_ME}", secret: true });
    }
    infra.push({ name, kind: "infra", image: inf.image, port: inf.port, env, command, healthcheck, volumes: [] });
    if (inf.user) for (const s of services) if (s.refs.some((r) => r.to === name)) {
      // 브로커 계정: guest 는 원격 접속 불가 → 만든 계정으로
      if (name === "rabbitmq") s.env.push({ name: "SPRING_RABBITMQ_USERNAME", value: inf.user, secret: false }, { name: "SPRING_RABBITMQ_PASSWORD", value: `\${RABBITMQ_PASSWORD:-CHANGE_ME}`, secret: true });
    }
    notes.push(redisPw.length ? L(`redis: 서비스(${redisPw.map((x) => x.name).join("·")})가 Redis 비밀번호를 쓰므로 같은 비밀번호(.env 의 REDIS_PASSWORD)로 띄웁니다 — 인증 없는 Redis 에 AUTH 를 보내면 연결이 실패합니다`, `redis: services (${redisPw.map((x) => x.name).join(", ")}) use a Redis password, so Redis starts with the same password (REDIS_PASSWORD in .env) — sending AUTH to a Redis without a password fails the connection`) : `${name}: ${tr(inf, "note")}`);
  }
  for (const s of services) for (const r of s.refs) { const t = [...ports.values()].find((x) => x.host === r.to || r.to.includes(`${x.host}:`) || r.to.includes(`//${x.host}`)); if (t && t.kind !== "service" && !s.dependsOn.includes(t.host)) s.dependsOn.push(t.host); }
  if (configServer) for (const s of services) if (s !== configServer && (s.configRepo === undefined) && s.refs.some((r) => r.to.includes(configServer.name)) && !s.dependsOn.includes(configServer.name)) s.dependsOn.push(configServer.name);
  if (unresolved.length) notes.push(L(`대상을 모르는 localhost 참조 ${unresolved.length}건(포트 ${[...new Set(unresolved.map((u) => u.value.match(/:(\d+)/)?.[1]).filter(Boolean))].join("·") || "-"}) — 외부 서비스(검색 엔진 등)는 직접 연결하세요: ${unresolved.slice(0, 4).map((u) => `${u.service} ${u.key}`).join(", ")}`, `${unresolved.length} localhost references with unknown targets (ports ${[...new Set(unresolved.map((u) => u.value.match(/:(\d+)/)?.[1]).filter(Boolean))].join("·") || "-"}) — connect external services (search engines etc.) yourself: ${unresolved.slice(0, 4).map((u) => `${u.service} ${u.key}`).join(", ")}`));
  const rootPom = read(path.join(root, "pom.xml"));
  const appName = opts.appName ?? serviceName(rootPom.replace(/<parent>[\s\S]*?<\/parent>/, "").match(/<artifactId>\s*([^<\s]+)/)?.[1] ?? path.basename(root));
  const version = rootPom.replace(/<parent>[\s\S]*?<\/parent>/, "").match(/<version>\s*([^<\s$]+)\s*<\/version>/)?.[1] ?? services[0]?.profile.version ?? "1.0.0";
  return { appName, version, ws, services, infra, skipped, unresolved, notes, dbPassword };
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** compose 값: 우리가 만든 변수(${NAME:-기본})만 치환되게 두고, 설정에서 온 Spring 자리표시자(${a.b:기본})는 $$ 로 막는다 */
const composeEscape = (s: string) => s.replace(/\$\{(?![A-Z][A-Z0-9_]*:-)/g, "$$${");
const dq = (s: string) => { const v = composeEscape(s); return /\$\{/.test(v) ? `"${v}"` : q(v); };

export function renderWorkspaceCompose(plan: WorkspaceDeployPlan, o: { imageRegistry: string; image: (s: WorkspaceService) => string }): string {
  const out: string[] = [
    L(`# eGovFrame 다중 서비스 로컬 실행 — egovframe-scaffold-mcp ${SERVER_VERSION} generate_egovframe_deploy`, `# eGovFrame multi-service local run — egovframe-scaffold-mcp ${SERVER_VERSION} generate_egovframe_deploy`),
    L(`# 사용: cd deploy && cp .env.example .env && docker compose up --build`, `# Usage: cd deploy && cp .env.example .env && docker compose up --build`),
    `name: ${plan.appName}`, "services:",
  ];
  const healthy = new Set([...plan.infra.map((i) => i.name), ...plan.services.filter((s) => s.profile.web).map((s) => s.name)]);
  for (const s of plan.services) {
    out.push(`  ${s.name}:`, "    build:", `      context: ../${s.context || "."}`.replace(/\/\.$/, ""), `      dockerfile: ${s.ownDockerfile ?? s.dockerfile}`, "      args:", `        BASE_REGISTRY: \${BASE_REGISTRY:-${o.imageRegistry}}`, `    image: ${o.image(s)}`);
    if (s.publish && s.profile.web) out.push("    ports:", `      - "\${${s.name.replace(/-/g, "_").toUpperCase()}_PORT:-${s.profile.port}}:${s.profile.port}"`);
    if (s.env.length) { out.push("    environment:"); for (const e of s.env) out.push(`      ${e.name}: ${e.secret ? `"${e.value}"` : dq(e.value)}`); }
    if (s.configRepo) out.push("    volumes:", `      - ./config-repo:${s.configRepo.mount}:ro`);
    if (s.ownDockerfile && s.profile.web) out.push("    healthcheck:", `      test: ["CMD-SHELL", "curl -fsS -o /dev/null http://127.0.0.1:${s.profile.port}${s.profile.liveness} || exit 1"]`, "      interval: 15s", "      timeout: 5s", "      retries: 20", "      start_period: 60s");
    if (s.dependsOn.length) { out.push("    depends_on:"); for (const d of s.dependsOn) out.push(`      ${d}:`, `        condition: ${healthy.has(d) ? "service_healthy" : "service_started"}`); }
    out.push("    restart: unless-stopped");
  }
  for (const i of plan.infra) {
    out.push(`  ${i.name}:`, `    image: \${BASE_REGISTRY:-${o.imageRegistry}}/${i.image}`);
    if (Object.keys(i.env).length) { out.push("    environment:"); for (const [k, v] of Object.entries(i.env)) out.push(`      ${k}: ${dq(v)}`); }
    if (i.command.length) out.push("    command:", ...i.command.map((c) => `      - ${q(c)}`));
    if (i.volumes.length) out.push("    volumes:", ...i.volumes.map((v) => `      - ${v}`));
    out.push("    healthcheck:", `      test: ["CMD-SHELL", ${JSON.stringify(i.healthcheck)}]`, "      interval: 10s", "      timeout: 5s", "      retries: 30", "      start_period: 30s", "    restart: unless-stopped");
  }
  const vols = plan.infra.filter((i) => i.dataPath).map((i) => `  ${i.name}-data: {}`);
  if (vols.length) out.push("volumes:", ...vols);
  return out.join("\n").replace(/db-data:/g, "db-data:") + "\n";
}

export function renderWorkspaceEnv(plan: WorkspaceDeployPlan, imageRegistry: string): string {
  return [
    L("# docker compose 변수 — .env 로 복사해 값을 바꾸세요(.env 는 저장소에 넣지 않음)", "# docker compose variables — copy to .env and change the values (do not commit .env)"), `BASE_REGISTRY=${imageRegistry}`,
    ...plan.services.filter((s) => s.publish && s.profile.web).map((s) => `${s.name.replace(/-/g, "_").toUpperCase()}_PORT=${s.profile.port}`),
    ...(plan.infra.some((i) => i.kind === "db") ? ["DB_ROOT_PASSWORD=CHANGE_ME", `DB_PASSWORD=${plan.dbPassword ?? "CHANGE_ME"}`] : []),
    ...plan.infra.filter((i) => i.kind === "infra" && Object.keys(i.env).length).map((i) => `${i.name.toUpperCase()}_PASSWORD=CHANGE_ME`), "",
  ].join("\n");
}

/** 서비스 하나의 Kubernetes 매니페스트 — localhost 참조는 같은 이름의 Service DNS 로(인프라는 CHANGE_ME 자리표시자) */
export function renderWorkspaceK8s(root: string, plan: WorkspaceDeployPlan, s: WorkspaceService, o: DeployRenderOptions): string {
  const infraNames = new Set(plan.infra.map((i) => i.name));
  const env = s.env.map((e) => ({ name: e.name, secret: e.secret, value: e.secret ? "CHANGE_ME" : e.value.replace(/\b(db|rabbitmq|redis)(?=[:/]|$)/g, (h) => (infraNames.has(h) ? `CHANGE_ME_${h.toUpperCase()}_HOST` : h)) }));
  return renderKubernetes(path.join(root, s.module.dir), { ...s.profile, appName: s.name }, o, { env, ...(s.configRepo ? { configMapMount: { name: `${plan.appName}-config-repo`, mountPath: s.configRepo.mount } } : {}) });
}

export function renderConfigRepoConfigMap(plan: WorkspaceDeployPlan, s: WorkspaceService): string {
  const out = ["apiVersion: v1", "kind: ConfigMap", "metadata:", `  name: ${plan.appName}-config-repo`, "  labels:", "    app.kubernetes.io/managed-by: egovframe-scaffold-mcp", "data:"];
  for (const f of s.configRepo!.files) { out.push(`  ${f.rel}: |`); for (const l of f.content.split("\n")) out.push(l ? `    ${l}` : ""); }
  return [L(`# 설정 서버(${s.name}) 저장소 — ${s.configRepo!.source} 사본(localhost 참조를 Service 이름으로). 인프라 호스트 CHANGE_ME 를 바꾸세요`, `# Config server (${s.name}) repository — copy of ${s.configRepo!.source} (localhost references rewritten to Service names). Replace the CHANGE_ME infra hosts`), "---", ...out].join("\n").replace(/\b(db|rabbitmq|redis):(\d+)/g, (all, h, p) => (plan.infra.some((i) => i.name === h) ? `CHANGE_ME_${h.toUpperCase()}_HOST:${p}` : all)) + "\n";
}

export interface WorkspaceDeployFile { path: string; target: "docker" | "compose" | "k8s"; content: string }
/** 다중 서비스 산출물 파일 목록(쓰지 않음). */
export function workspaceDeployFiles(plan: WorkspaceDeployPlan, o: { jdk: string; imageRegistry: string; buildInImage: boolean; image?: string; targets: string[] }): { files: WorkspaceDeployFile[]; images: Record<string, string> } {
  const files: WorkspaceDeployFile[] = [];
  const images: Record<string, string> = {};
  const tag = plan.version.toLowerCase().replace(/[^\w.-]/g, "-");
  const imageOf = (s: WorkspaceService) => (images[s.name] ??= `${plan.appName}-${s.name}:${tag}`);
  for (const s of plan.services) {
    const ro: DeployRenderOptions = { jdk: o.jdk, imageRegistry: o.imageRegistry, buildInImage: o.buildInImage, image: imageOf(s), ...(s.context === "" && s.module.dir ? { moduleDir: s.module.dir } : {}) };
    if ((o.targets.includes("docker") || o.targets.includes("compose")) && !s.ownDockerfile) {
      const dfPath = s.context === "" ? `${s.module.dir}/Dockerfile` : `${s.module.dir}/Dockerfile`;
      files.push({ path: dfPath, target: "docker", content: renderDockerfile(s.profile, ro) });
      files.push({ path: s.context === "" ? `${s.module.dir}/Dockerfile.dockerignore` : `${s.module.dir}/.dockerignore`, target: "docker", content: renderDockerignore(s.profile, ro) });
    }
    if (o.targets.includes("k8s")) files.push({ path: `deploy/k8s/${s.name}.yaml`, target: "k8s", content: renderWorkspaceK8s(plan.ws.root, plan, s, ro) });
  }
  if (o.targets.includes("compose")) {
    files.push({ path: "deploy/docker-compose.yml", target: "compose", content: renderWorkspaceCompose(plan, { imageRegistry: o.imageRegistry, image: imageOf }) });
    files.push({ path: "deploy/.env.example", target: "compose", content: renderWorkspaceEnv(plan, o.imageRegistry) });
    const cs = plan.services.find((s) => s.configRepo);
    if (cs) for (const f of cs.configRepo!.files) files.push({ path: `deploy/config-repo/${f.rel}`, target: "compose", content: f.content });
  }
  if (o.targets.includes("k8s")) { const cs = plan.services.find((s) => s.configRepo); if (cs) files.push({ path: `deploy/k8s/${plan.appName}-config-repo.yaml`, target: "k8s", content: renderConfigRepoConfigMap(plan, cs) }); }
  return { files, images };
}
