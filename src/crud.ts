import * as fs from "node:fs";
import * as path from "node:path";
import { parseCreateTable } from "./ddl.js";

export const CRUD_PROFILES = ["classic", "boot"] as const;
export const CRUD_JAVA_TYPES = [
  "String",
  "Integer",
  "Long",
  "Double",
  "BigDecimal",
  "Boolean",
  "LocalDate",
  "LocalDateTime",
  "Instant",
  "byte[]",
] as const;

export type CrudProfile = (typeof CRUD_PROFILES)[number];
export type CrudJavaType = (typeof CRUD_JAVA_TYPES)[number];

export interface CrudFieldInput {
  columnName: string;
  propertyName?: string;
  javaType?: CrudJavaType;
  jdbcType?: string;
  primaryKey?: boolean;
  generated?: boolean;
  nullable?: boolean;
  /** v1.27: 테이블에 DEFAULT 가 정의된 컬럼 — 값이 없으면 INSERT 에서 빼 DEFAULT 가 적용되게 한다(공식 Initializr CRUD 템플릿과 같은 방식) */
  hasDefault?: boolean;
  label?: string;
}

export interface GenerateCrudOptions {
  projectDir: string;
  /** v1.4: ddl 을 주면 생략 가능(주면 DDL 의 테이블명과 같아야 함) */
  tableName?: string;
  entityName?: string;
  basePackage: string;
  /** v1.4: ddl 을 주면 생략(둘 다 주면 거부) */
  fields?: CrudFieldInput[];
  /** v1.4: CREATE TABLE 문 — 컬럼·타입·PK·NOT NULL·자동 증가·COMMENT 를 읽어 fields 를 만든다 */
  ddl?: string;
  /** v1.4: ddl 의 방언(oracle·tibero 면 DATE 를 날짜+시각으로) */
  dialect?: string;
  /** v1.4: 목록 검색 대상 컬럼(문자열 타입) — Mapper 에 방언 중립 LIKE(<bind>), 화면에 검색 조건 */
  search?: string[];
  /** v1.8: 목록 페이징 — 방언별 SQL(LIMIT/OFFSET 또는 ROWNUM), classic 은 PaginationInfo·<ui:pagination>, boot 는 page·size */
  paging?: boolean;
  /** v1.8: 한 페이지 행 수(1–100, 기본 10) */
  pageUnit?: number;
  /** v1.8: 페이지 목록에 보일 페이지 수(1–20, 기본 10) */
  pageSize?: number;
  profile?: CrudProfile;
  author?: string;
  createDate?: string;
  mapperFolder?: string;
  mapperPackage?: string;
  voPackage?: string;
  servicePackage?: string;
  implPackage?: string;
  controllerPackage?: string;
  jspFolder?: string;
  checkDataAccess?: boolean;
  checkService?: boolean;
  checkWeb?: boolean;
  includeJsp?: boolean;
  withTest?: boolean;
  dryRun?: boolean;
}

export interface CrudGeneratedFile {
  path: string;
  component: "data-access" | "service" | "web" | "test";
  bytes: number;
}

export interface GenerateCrudResult {
  projectDir: string;
  tableName: string;
  entityName: string;
  profile: CrudProfile;
  files: CrudGeneratedFile[];
  dryRun: boolean;
  warnings: string[];
  /** v1.4: ddl 로 만든 컬럼 수 */
  fieldsFromDdl?: number;
  /** v1.4: 검색 대상 컬럼 */
  search?: string[];
  /** v1.8: 페이징(방언·SQL 방식·기본 페이지 크기, 방언을 어디서 정했는지) */
  paging?: CrudPaging;
}

/** v1.8: 페이징 SQL 방식 — limit: LIMIT n OFFSET m(MySQL·MariaDB·PostgreSQL·HSQL), rownum: 공통컴포넌트와 같은 ROWNUM 감싸기(Oracle·Tibero·Altibase·CUBRID) */
export interface CrudPaging { dialect: string; style: "limit" | "rownum"; pageUnit: number; pageSize: number; dialectFrom: "dialect" | "globals" | "jdbc-url" }
export const PAGING_STYLE: Record<string, CrudPaging["style"]> = { mysql: "limit", mariadb: "limit", postgresql: "limit", hsql: "limit", oracle: "rownum", tibero: "rownum", altibase: "rownum", cubrid: "rownum", goldilocks: "rownum" };
/** Globals.DbType 값 → 방언 */
const DBTYPE_ALIAS: Record<string, string> = { maria: "mariadb", postgres: "postgresql", hsqldb: "hsql" };

interface NormalizedField {
  columnName: string;
  propertyName: string;
  className: string;
  javaType: CrudJavaType;
  jdbcType: string;
  primaryKey: boolean;
  generated: boolean;
  nullable: boolean;
  hasDefault: boolean;
  label: string;
}

interface CrudModel {
  projectDir: string;
  tableName: string;
  entityName: string;
  entityVariable: string;
  profile: CrudProfile;
  author: string;
  createDate: string;
  mapperFolder: string;
  mapperPackage: string;
  voPackage: string;
  servicePackage: string;
  implPackage: string;
  controllerPackage: string;
  jspFolder: string;
  checkDataAccess: boolean;
  checkService: boolean;
  checkWeb: boolean;
  includeJsp: boolean;
  withTest: boolean;
  fields: NormalizedField[];
  primaryKeys: NormalizedField[];
  /** v1.4: 검색 대상 필드(선언 순서) */
  searchFields: NormalizedField[];
  /** v1.4: DDL 해석 경고 */
  ddlWarnings: string[];
  /** v1.8: 페이징(없으면 v1.7 과 같은 출력) */
  paging: CrudPaging | null;
}

interface PlannedFile {
  relativePath: string;
  component: CrudGeneratedFile["component"];
  content: string;
}

const JAVA_CLASS_RE = /^[A-Z][A-Za-z0-9]*$/;
const JAVA_PROPERTY_RE = /^[a-z][A-Za-z0-9]*$/;
const JAVA_PACKAGE_RE = /^[a-z][A-Za-z0-9_]*(\.[a-z][A-Za-z0-9_]*)+$/;
const SQL_IDENTIFIER_RE = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;
const JDBC_TYPE_RE = /^[A-Z][A-Z0-9_]{0,31}$/;

const DEFAULT_JDBC_TYPES: Record<CrudJavaType, string> = {
  String: "VARCHAR",
  Integer: "INTEGER",
  Long: "BIGINT",
  Double: "DOUBLE",
  BigDecimal: "DECIMAL",
  Boolean: "BOOLEAN",
  LocalDate: "DATE",
  LocalDateTime: "TIMESTAMP",
  Instant: "TIMESTAMP",
  "byte[]": "BLOB",
};

const JAVA_IMPORTS: Partial<Record<CrudJavaType, string>> = {
  BigDecimal: "java.math.BigDecimal",
  LocalDate: "java.time.LocalDate",
  LocalDateTime: "java.time.LocalDateTime",
  Instant: "java.time.Instant",
};

function words(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

function toClassName(value: string): string {
  return words(value).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
}

function toPropertyName(value: string): string {
  const className = toClassName(value);
  return className.charAt(0).toLowerCase() + className.slice(1);
}

function packagePath(packageName: string): string {
  return packageName.replace(/\./g, "/");
}

function safeRelativePath(value: string, label: string): string {
  const normalized = value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized))
    throw new Error(`${label}는 프로젝트 기준 상대경로여야 합니다: ${value}`);
  if (normalized.split("/").some((part) => part === ".." || part === ""))
    throw new Error(`${label}에 허용되지 않는 경로 구간이 있습니다: ${value}`);
  return normalized;
}

function validatePackage(packageName: string, label: string): string {
  if (!JAVA_PACKAGE_RE.test(packageName))
    throw new Error(`${label}는 자바 패키지 형식이어야 합니다: ${packageName}`);
  return packageName;
}

function cleanMetadata(value: string, label: string, maxLength: number): string {
  const cleaned = value.trim().replace(/\*\//g, "* /");
  if (!cleaned || cleaned.length > maxLength || /[\r\n\0]/.test(cleaned))
    throw new Error(`${label} 값이 비어 있거나 허용 길이를 초과했습니다`);
  return cleaned;
}

function normalizeModel(opts: GenerateCrudOptions): CrudModel {
  const projectDir = path.resolve(opts.projectDir);
  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory())
    throw new Error(`프로젝트 디렉터리가 없습니다: ${projectDir}`);
  if (!["pom.xml", "build.gradle", "build.gradle.kts"].some((file) => fs.existsSync(path.join(projectDir, file))))
    throw new Error(`빌드 파일(pom.xml·build.gradle)을 찾지 못했습니다: ${projectDir}`);
  // v1.4: DDL 입력 — fields 와 함께 줄 수 없고, tableName 을 주면 DDL 의 테이블명과 같아야 한다
  let ddlWarnings: string[] = [];
  let inputFields = opts.fields;
  let tableName = opts.tableName;
  if (opts.ddl !== undefined) {
    if (opts.fields !== undefined) throw new Error("ddl 과 fields 는 함께 줄 수 없습니다(둘 중 하나)");
    const parsed = parseCreateTable(opts.ddl, { dialect: opts.dialect });
    if (tableName !== undefined && tableName.toLowerCase() !== parsed.tableName.toLowerCase())
      throw new Error(`tableName(${tableName})이 DDL 의 테이블명(${parsed.tableName})과 다릅니다`);
    tableName = tableName ?? parsed.tableName;
    inputFields = parsed.fields;
    ddlWarnings = parsed.warnings.map((w) => `DDL: ${w}`);
  }
  if (tableName === undefined) throw new Error("tableName 이 필요합니다(또는 ddl)");
  if (!SQL_IDENTIFIER_RE.test(tableName))
    throw new Error(`tableName은 단일 SQL 식별자여야 합니다: ${tableName}`);

  const entityName = opts.entityName?.trim() || toClassName(tableName);
  if (!JAVA_CLASS_RE.test(entityName))
    throw new Error(`entityName은 대문자로 시작하는 자바 클래스명이어야 합니다: ${entityName}`);
  const entityVariable = entityName.charAt(0).toLowerCase() + entityName.slice(1);
  const basePackage = validatePackage(opts.basePackage.trim(), "basePackage");
  const profile = opts.profile ?? "classic";
  const checkDataAccess = opts.checkDataAccess !== false;
  const checkService = opts.checkService !== false;
  const checkWeb = opts.checkWeb !== false;
  const includeJsp = opts.includeJsp ?? (profile === "classic" && checkWeb);
  const withTest = opts.withTest === true;

  if (!checkDataAccess && checkService)
    throw new Error("checkService=true는 checkDataAccess=true가 필요합니다");
  if (!checkService && checkWeb)
    throw new Error("checkWeb=true는 checkService=true가 필요합니다");
  if (includeJsp && (!checkWeb || profile !== "classic"))
    throw new Error("includeJsp=true는 profile=classic 및 checkWeb=true에서만 지원합니다");
  if (withTest && !checkService)
    throw new Error("withTest=true는 checkService=true가 필요합니다");
  if (!checkDataAccess && !checkService && !checkWeb)
    throw new Error("DataAccess·Service·Web 중 하나 이상을 생성해야 합니다");
  if (!Array.isArray(inputFields) || inputFields.length === 0 || inputFields.length > 100)
    throw new Error("fields는 1~100개여야 합니다(또는 ddl)");

  const columnNames = new Set<string>();
  const propertyNames = new Set<string>();
  const fields = inputFields.map((field, index): NormalizedField => {
    if (!SQL_IDENTIFIER_RE.test(field.columnName))
      throw new Error(`fields[${index}].columnName은 단일 SQL 식별자여야 합니다: ${field.columnName}`);
    const columnKey = field.columnName.toLowerCase();
    if (columnNames.has(columnKey)) throw new Error(`중복 columnName: ${field.columnName}`);
    columnNames.add(columnKey);

    const propertyName = field.propertyName?.trim() || toPropertyName(field.columnName);
    if (!JAVA_PROPERTY_RE.test(propertyName))
      throw new Error(`fields[${index}].propertyName이 자바 프로퍼티 형식이 아닙니다: ${propertyName}`);
    if (propertyNames.has(propertyName)) throw new Error(`중복 propertyName: ${propertyName}`);
    propertyNames.add(propertyName);

    const javaType = field.javaType ?? "String";
    if (!(CRUD_JAVA_TYPES as readonly string[]).includes(javaType))
      throw new Error(`지원하지 않는 javaType: ${javaType}`);
    const jdbcType = (field.jdbcType ?? DEFAULT_JDBC_TYPES[javaType]).toUpperCase();
    if (!JDBC_TYPE_RE.test(jdbcType)) throw new Error(`허용되지 않는 jdbcType: ${jdbcType}`);
    return {
      columnName: field.columnName,
      propertyName,
      className: propertyName.charAt(0).toUpperCase() + propertyName.slice(1),
      javaType,
      jdbcType,
      primaryKey: field.primaryKey === true,
      generated: field.generated === true,
      nullable: field.nullable !== false,
      hasDefault: field.hasDefault === true && field.generated !== true && field.primaryKey !== true,
      label: cleanMetadata(field.label ?? propertyName, `fields[${index}].label`, 100),
    };
  });
  const primaryKeys = fields.filter((field) => field.primaryKey);
  if (primaryKeys.length === 0)
    throw new Error("안전한 update/delete 생성을 위해 primaryKey=true인 필드가 하나 이상 필요합니다");
  if (primaryKeys.filter((field) => field.generated).length > 1)
    throw new Error("generated=true인 기본키는 하나만 지원합니다");
  if (fields.filter((field) => !field.primaryKey && !field.generated).length === 0)
    throw new Error("update 문을 생성할 일반 필드가 하나 이상 필요합니다");
  if (fields.filter((field) => !field.generated).length === 0)
    throw new Error("insert 문을 생성할 필드가 하나 이상 필요합니다");

  // v1.4: 검색 대상 — 문자열 컬럼만(LIKE), 최대 10개
  const search = opts.search ?? [];
  if (!Array.isArray(search) || search.length > 10) throw new Error("search 는 최대 10개 컬럼입니다");
  const searchFields = search.map((col) => {
    const f = fields.find((x) => x.columnName.toLowerCase() === String(col).toLowerCase() || x.propertyName === col);
    if (!f) throw new Error(`search 컬럼이 fields 에 없습니다: ${col}`);
    if (f.javaType !== "String") throw new Error(`search 는 문자열 컬럼만 지원합니다(LIKE): ${col}(${f.javaType})`);
    return f;
  }).filter((f, i, all) => all.indexOf(f) === i);

  // v1.8: 페이징 — 방언은 dialect, 없으면 프로젝트의 Globals.DbType
  let paging: CrudPaging | null = null;
  if (opts.paging) {
    const pageUnit = opts.pageUnit ?? 10, pageSize = opts.pageSize ?? 10;
    if (!Number.isInteger(pageUnit) || pageUnit < 1 || pageUnit > 100) throw new Error("pageUnit 은 1–100 정수입니다");
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 20) throw new Error("pageSize 는 1–20 정수입니다");
    let dialect = opts.dialect?.toLowerCase();
    let dialectFrom: CrudPaging["dialectFrom"] = "dialect";
    if (!dialect) {
      dialect = detectDbType(projectDir) ?? undefined;
      dialectFrom = "globals";
    }
    if (!dialect) {
      dialect = detectJdbcDialect(projectDir) ?? undefined;
      dialectFrom = "jdbc-url";
    }
    if (!dialect || !PAGING_STYLE[dialect])
      throw new Error(`paging 에는 DB 방언이 필요합니다 — dialect 를 주거나 Globals.DbType 을 설정하세요(${dialect ? `알 수 없는 방언: ${dialect}` : "Globals.DbType·JDBC URL 을 찾지 못함"}; 가능: ${Object.keys(PAGING_STYLE).join(", ")})`);
    paging = { dialect, style: PAGING_STYLE[dialect], pageUnit, pageSize, dialectFrom };
  } else if (opts.pageUnit !== undefined || opts.pageSize !== undefined) {
    throw new Error("pageUnit·pageSize 는 paging=true 일 때만 씁니다");
  }

  const mapperPackage = validatePackage(opts.mapperPackage?.trim() || `${basePackage}.service.impl`, "mapperPackage");
  const voPackage = validatePackage(opts.voPackage?.trim() || `${basePackage}.service`, "voPackage");
  const servicePackage = validatePackage(opts.servicePackage?.trim() || `${basePackage}.service`, "servicePackage");
  const implPackage = validatePackage(opts.implPackage?.trim() || `${basePackage}.service.impl`, "implPackage");
  const controllerPackage = validatePackage(opts.controllerPackage?.trim() || `${basePackage}.web`, "controllerPackage");
  const mapperFolder = safeRelativePath(
    opts.mapperFolder || `src/main/resources/egovframework/mapper/${packagePath(basePackage)}`,
    "mapperFolder",
  );
  const jspFolder = safeRelativePath(
    opts.jspFolder || `src/main/webapp/WEB-INF/jsp/${packagePath(basePackage)}`,
    "jspFolder",
  );

  return {
    projectDir,
    tableName,
    entityName,
    entityVariable,
    profile,
    author: cleanMetadata(opts.author ?? "egovframe-scaffold-mcp", "author", 100),
    createDate: cleanMetadata(opts.createDate ?? new Date().toISOString().slice(0, 10), "createDate", 40),
    mapperFolder,
    mapperPackage,
    voPackage,
    servicePackage,
    implPackage,
    controllerPackage,
    jspFolder,
    checkDataAccess,
    checkService,
    checkWeb,
    includeJsp,
    withTest,
    fields,
    primaryKeys,
    searchFields,
    ddlWarnings,
    paging,
  };
}

/** v1.8: 설정 파일의 JDBC URL(·Spring 내장 HSQL)이 한 방언만 가리키면 그 방언(여럿이거나 없으면 null) */
export function detectJdbcDialect(projectDir: string): string | null {
  const MAP: Record<string, string> = { mysql: "mysql", mariadb: "mariadb", postgresql: "postgresql", oracle: "oracle", tibero: "tibero", altibase: "altibase", cubrid: "cubrid", hsqldb: "hsql" };
  const found = new Set<string>();
  const stack = ["src/main/resources", "src/main/webapp/WEB-INF"].map((d) => path.join(projectDir, d));
  let seen = 0;
  while (stack.length && seen < 2000) {
    const d = stack.pop()!;
    let ents: fs.Dirent[];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      if (!/\.(xml|properties|ya?ml)$/i.test(e.name)) continue;
      seen++;
      let t: string;
      try { t = fs.readFileSync(p, "utf8"); } catch { continue; }
      const clean = t.replace(/<!--[\s\S]*?-->/g, "");
      for (const m of clean.matchAll(/jdbc:(?:log4jdbc:)?([A-Za-z]+)[:@]/g)) { const v = MAP[m[1].toLowerCase()]; if (v) found.add(v); }
      // Spring 내장 DB(<jdbc:embedded-database type="HSQL">, 공식 web-sample)
      if (/embedded-database\b[^>]*\btype\s*=\s*["']HSQL["']/i.test(clean)) found.add("hsql");
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/** v1.8: 프로젝트 설정의 Globals.DbType(공식 템플릿의 globals.properties·application 설정) → 방언 */
export function detectDbType(projectDir: string): string | null {
  const files = [
    "src/main/resources/egovframework/egovProps/globals.properties",
    "src/main/resources/globals.properties",
    "src/main/resources/application.properties",
    "src/main/resources/application.yml",
    "src/main/resources/application.yaml",
  ];
  for (const f of files) {
    let t: string;
    try { t = fs.readFileSync(path.join(projectDir, f), "utf8"); } catch { continue; }
    const m = t.match(/^\s*Globals\.DbType\s*[:=]\s*["']?([A-Za-z]+)/m);
    if (m) { const v = m[1].toLowerCase(); return DBTYPE_ALIAS[v] ?? v; }
  }
  return null;
}

function javaDoc(model: CrudModel, description: string): string {
  return [
    "/**",
    ` * ${description}`,
    " *",
    ` * @author ${model.author}`,
    ` * @since ${model.createDate}`,
    " * @version 1.0",
    " */",
  ].join("\n");
}

function renderDefaultVo(model: CrudModel): string {
  return `package ${model.voPackage};

import java.io.Serializable;

${javaDoc(model, `${model.entityName} 검색·페이징 기본 VO`)}
public class ${model.entityName}DefaultVO implements Serializable {

    private static final long serialVersionUID = 1L;

    private String searchCondition = "";
    private String searchKeyword = "";
    private int pageIndex = 1;
    private int pageUnit = ${model.paging?.pageUnit ?? 10};
    private int pageSize = ${model.paging?.pageSize ?? 10};
    private int firstIndex;
    private int lastIndex;
    private int recordCountPerPage = ${model.paging?.pageUnit ?? 10};

    public String getSearchCondition() { return searchCondition; }
    public void setSearchCondition(String searchCondition) { this.searchCondition = searchCondition; }
    public String getSearchKeyword() { return searchKeyword; }
    public void setSearchKeyword(String searchKeyword) { this.searchKeyword = searchKeyword; }
    public int getPageIndex() { return pageIndex; }
    public void setPageIndex(int pageIndex) { this.pageIndex = pageIndex; }
    public int getPageUnit() { return pageUnit; }
    public void setPageUnit(int pageUnit) { this.pageUnit = pageUnit; }
    public int getPageSize() { return pageSize; }
    public void setPageSize(int pageSize) { this.pageSize = pageSize; }
    public int getFirstIndex() { return firstIndex; }
    public void setFirstIndex(int firstIndex) { this.firstIndex = firstIndex; }
    public int getLastIndex() { return lastIndex; }
    public void setLastIndex(int lastIndex) { this.lastIndex = lastIndex; }
    public int getRecordCountPerPage() { return recordCountPerPage; }
    public void setRecordCountPerPage(int recordCountPerPage) { this.recordCountPerPage = recordCountPerPage; }
}
`;
}

function renderVo(model: CrudModel): string {
  const imports = [...new Set(model.fields.map((field) => JAVA_IMPORTS[field.javaType]).filter(Boolean))] as string[];
  const importBlock = imports.length ? `${imports.map((item) => `import ${item};`).join("\n")}\n\n` : "";
  const fields = model.fields.map((field) => `    /** ${field.label} */\n    private ${field.javaType} ${field.propertyName};`).join("\n\n");
  const accessors = model.fields.map((field) => [
    `    public ${field.javaType} get${field.className}() { return ${field.propertyName}; }`,
    `    public void set${field.className}(${field.javaType} ${field.propertyName}) { this.${field.propertyName} = ${field.propertyName}; }`,
  ].join("\n")).join("\n\n");
  return `package ${model.voPackage};

${importBlock}${javaDoc(model, `${model.entityName} VO`)}
public class ${model.entityName}VO extends ${model.entityName}DefaultVO {

    private static final long serialVersionUID = 1L;

${fields}

${accessors}
}
`;
}

function renderMapperInterface(model: CrudModel): string {
  return `package ${model.mapperPackage};

import java.util.List;

import org.egovframe.rte.psl.dataaccess.mapper.EgovMapper;

import ${model.voPackage}.${model.entityName}VO;

${javaDoc(model, `${model.entityName} 데이터 처리 매퍼`)}
@EgovMapper("${model.entityVariable}Mapper")
public interface ${model.entityName}Mapper {

    void insert${model.entityName}(${model.entityName}VO vo) throws Exception;
    void update${model.entityName}(${model.entityName}VO vo) throws Exception;
    void delete${model.entityName}(${model.entityName}VO vo) throws Exception;
    ${model.entityName}VO select${model.entityName}(${model.entityName}VO vo) throws Exception;
    List<${model.entityName}VO> select${model.entityName}List(${model.entityName}VO vo) throws Exception;
    int select${model.entityName}ListTotCnt(${model.entityName}VO vo);
}
`;
}

function xmlValue(field: NormalizedField): string {
  return `#{${field.propertyName},jdbcType=${field.jdbcType}}`;
}

/**
 * v1.4: 목록·건수 공통 검색 조건. LIKE 패턴은 <bind> 로 만들어 방언에 따른 문자열 결합(|| · CONCAT)을 쓰지 않는다
 * (공식 Initializr v5.0.7 이 고친 문제: MySQL 기본 설정에서 || 는 논리 OR 라 검색어와 무관하게 전체 행이 나옴).
 */
function renderSearchWhere(model: CrudModel): string {
  if (!model.searchFields.length) return "";
  const like = (f: NormalizedField) => `${f.columnName} LIKE #{searchKeywordLike}`;
  const cond = model.searchFields.length === 1
    ? `                ${like(model.searchFields[0])}`
    : [
      "                <choose>",
      ...model.searchFields.map((f) => `                    <when test="searchCondition == '${f.columnName}'">${like(f)}</when>`),
      `                    <otherwise>(${model.searchFields.map(like).join(" OR ")})</otherwise>`,
      "                </choose>",
    ].join("\n");
  return `
        <where>
            <if test="searchKeyword != null and searchKeyword != ''">
                <bind name="searchKeywordLike" value="'%' + searchKeyword + '%'" />
${cond}
            </if>
        </where>`;
}

/** 목록 SELECT. v1.8 페이징이면 방언별로 감싼다(공통컴포넌트 매퍼와 같은 꼴). */
function renderListSelect(model: CrudModel): string {
  const base = [
    `SELECT ${model.fields.map((field) => field.columnName).join(", ")}`,
    `FROM ${model.tableName}${renderSearchWhere(model)}`,
    `ORDER BY ${model.primaryKeys.map((field) => field.columnName).join(", ")}`,
  ];
  if (!model.paging) return base.map((l) => `        ${l}`).join("\n");
  if (model.paging.style === "limit") return [...base, "LIMIT #{recordCountPerPage} OFFSET #{firstIndex}"].map((l) => `        ${l}`).join("\n");
  return [
    "        SELECT * FROM ( SELECT rownum rn, TB.* FROM (",
    ...base.map((l) => `            ${l.replace(/\n/g, "\n    ")}`),
    "        ) TB ) Z WHERE rn BETWEEN #{firstIndex} + 1 AND #{firstIndex} + #{recordCountPerPage}",
  ].join("\n");
}

function renderMapperXml(model: CrudModel): string {
  const namespace = `${model.mapperPackage}.${model.entityName}Mapper`;
  const voType = `${model.voPackage}.${model.entityName}VO`;
  const insertFields = model.fields.filter((field) => !field.generated);
  // v1.27: DEFAULT 가 있는 컬럼은 값이 없을 때 INSERT 에서 빼 테이블의 DEFAULT 가 적용되게 한다(없으면 NULL 을 명시해 DEFAULT 를 덮어쓴다).
  // DEFAULT 컬럼이 없으면 예전과 같은 정적 INSERT 다.
  const hasValue = (field: NormalizedField) => `${field.propertyName} != null${field.javaType === "String" ? ` and ${field.propertyName} != ''` : ""}`;
  const insertPart = (field: NormalizedField, text: string) => (field.hasDefault ? `<if test="${hasValue(field)}">${text},</if>` : `${text},`);
  const insertBody = insertFields.some((field) => field.hasDefault)
    ? `        <!-- DEFAULT 가 정의된 컬럼은 값이 없으면 INSERT 에서 제외해 테이블의 DEFAULT 가 적용되게 한다 -->
        INSERT INTO ${model.tableName}
        <trim prefix="(" suffix=")" suffixOverrides=",">
            ${insertFields.map((field) => insertPart(field, field.columnName)).join("\n            ")}
        </trim>
        <trim prefix="VALUES (" suffix=")" suffixOverrides=",">
            ${insertFields.map((field) => insertPart(field, xmlValue(field))).join("\n            ")}
        </trim>`
    : `        INSERT INTO ${model.tableName} (
            ${insertFields.map((field) => field.columnName).join(",\n            ")}
        ) VALUES (
            ${insertFields.map(xmlValue).join(",\n            ")}
        )`;
  const updateFields = model.fields.filter((field) => !field.primaryKey && !field.generated);
  const generatedKey = model.primaryKeys.find((field) => field.generated);
  const keyWhere = model.primaryKeys.map((field, index) => `        ${index ? "AND " : ""}${field.columnName} = ${xmlValue(field)}`).join("\n");
  const resultMappings = model.fields.map((field) =>
    `        <${field.primaryKey ? "id" : "result"} property="${field.propertyName}" column="${field.columnName}" jdbcType="${field.jdbcType}" />`,
  ).join("\n");
  const generatedAttrs = generatedKey
    ? ` useGeneratedKeys="true" keyProperty="${generatedKey.propertyName}" keyColumn="${generatedKey.columnName}"`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN" "https://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="${namespace}">

    <resultMap id="${model.entityVariable}ResultMap" type="${voType}">
${resultMappings}
    </resultMap>

    <insert id="insert${model.entityName}" parameterType="${voType}"${generatedAttrs}>
${insertBody}
    </insert>

    <update id="update${model.entityName}" parameterType="${voType}">
        UPDATE ${model.tableName}
        SET ${updateFields.map((field) => `${field.columnName} = ${xmlValue(field)}`).join(",\n            ")}
        WHERE
${keyWhere}
    </update>

    <delete id="delete${model.entityName}" parameterType="${voType}">
        DELETE FROM ${model.tableName}
        WHERE
${keyWhere}
    </delete>

    <select id="select${model.entityName}" parameterType="${voType}" resultMap="${model.entityVariable}ResultMap">
        SELECT ${model.fields.map((field) => field.columnName).join(", ")}
        FROM ${model.tableName}
        WHERE
${keyWhere}
    </select>

    <select id="select${model.entityName}List" parameterType="${voType}" resultMap="${model.entityVariable}ResultMap">
${renderListSelect(model)}
    </select>

    <select id="select${model.entityName}ListTotCnt" parameterType="${voType}" resultType="int">
        SELECT COUNT(*)
        FROM ${model.tableName}${renderSearchWhere(model)}
    </select>

</mapper>
`;
}

function renderService(model: CrudModel): string {
  return `package ${model.servicePackage};

import java.util.List;

${model.servicePackage === model.voPackage ? "" : `import ${model.voPackage}.${model.entityName}VO;\n\n`}${javaDoc(model, `${model.entityName} 비즈니스 서비스`)}
public interface ${model.entityName}Service {

    void insert${model.entityName}(${model.entityName}VO vo) throws Exception;
    void update${model.entityName}(${model.entityName}VO vo) throws Exception;
    void delete${model.entityName}(${model.entityName}VO vo) throws Exception;
    ${model.entityName}VO select${model.entityName}(${model.entityName}VO vo) throws Exception;
    List<${model.entityName}VO> select${model.entityName}List(${model.entityName}VO vo) throws Exception;
    int select${model.entityName}ListTotCnt(${model.entityName}VO vo);
}
`;
}

function renderServiceImpl(model: CrudModel): string {
  return `package ${model.implPackage};

import java.util.List;

import org.egovframe.rte.fdl.cmmn.EgovAbstractServiceImpl;
import org.springframework.stereotype.Service;

import ${model.mapperPackage}.${model.entityName}Mapper;
import ${model.servicePackage}.${model.entityName}Service;
import ${model.voPackage}.${model.entityName}VO;

${javaDoc(model, `${model.entityName} 비즈니스 서비스 구현`)}
@Service("${model.entityVariable}Service")
public class ${model.entityName}ServiceImpl extends EgovAbstractServiceImpl implements ${model.entityName}Service {

    private final ${model.entityName}Mapper ${model.entityVariable}Mapper;

    public ${model.entityName}ServiceImpl(${model.entityName}Mapper ${model.entityVariable}Mapper) {
        this.${model.entityVariable}Mapper = ${model.entityVariable}Mapper;
    }

    @Override
    public void insert${model.entityName}(${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Mapper.insert${model.entityName}(vo);
    }

    @Override
    public void update${model.entityName}(${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Mapper.update${model.entityName}(vo);
    }

    @Override
    public void delete${model.entityName}(${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Mapper.delete${model.entityName}(vo);
    }

    @Override
    public ${model.entityName}VO select${model.entityName}(${model.entityName}VO vo) throws Exception {
        ${model.entityName}VO result = ${model.entityVariable}Mapper.select${model.entityName}(vo);
        if (result == null) {
            throw processException("info.nodata.msg");
        }
        return result;
    }

    @Override
    public List<${model.entityName}VO> select${model.entityName}List(${model.entityName}VO vo) throws Exception {
        return ${model.entityVariable}Mapper.select${model.entityName}List(vo);
    }

    @Override
    public int select${model.entityName}ListTotCnt(${model.entityName}VO vo) {
        return ${model.entityVariable}Mapper.select${model.entityName}ListTotCnt(vo);
    }
}
`;
}

function renderClassicController(model: CrudModel): string {
  const basePath = `/${model.entityVariable}`;
  return `package ${model.controllerPackage};

${model.paging ? "import org.egovframe.rte.ptl.mvc.tags.ui.pagination.PaginationInfo;\n" : ""}import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;

import ${model.servicePackage}.${model.entityName}Service;
import ${model.voPackage}.${model.entityName}VO;

${javaDoc(model, `${model.entityName} Spring MVC 컨트롤러`)}
@Controller
public class ${model.entityName}Controller {

    private final ${model.entityName}Service ${model.entityVariable}Service;

    public ${model.entityName}Controller(${model.entityName}Service ${model.entityVariable}Service) {
        this.${model.entityVariable}Service = ${model.entityVariable}Service;
    }

    @GetMapping("${basePath}/${model.entityVariable}List.do")
    public String select${model.entityName}List(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo, Model model) throws Exception {
${model.paging ? `        // 요청 값으로 큰 페이지를 만들지 않도록 범위를 제한한다
        vo.setPageIndex(Math.max(vo.getPageIndex(), 1));
        vo.setPageUnit(Math.min(Math.max(vo.getPageUnit(), 1), 100));
        vo.setPageSize(Math.min(Math.max(vo.getPageSize(), 1), 20));

        PaginationInfo paginationInfo = new PaginationInfo();
        paginationInfo.setCurrentPageNo(vo.getPageIndex());
        paginationInfo.setRecordCountPerPage(vo.getPageUnit());
        paginationInfo.setPageSize(vo.getPageSize());
        vo.setFirstIndex(paginationInfo.getFirstRecordIndex());
        vo.setLastIndex(paginationInfo.getLastRecordIndex());
        vo.setRecordCountPerPage(paginationInfo.getRecordCountPerPage());

        model.addAttribute("resultList", ${model.entityVariable}Service.select${model.entityName}List(vo));
        int totCnt = ${model.entityVariable}Service.select${model.entityName}ListTotCnt(vo);
        paginationInfo.setTotalRecordCount(totCnt);
        model.addAttribute("resultCount", totCnt);
        model.addAttribute("paginationInfo", paginationInfo);
` : `        model.addAttribute("resultList", ${model.entityVariable}Service.select${model.entityName}List(vo));
        model.addAttribute("resultCount", ${model.entityVariable}Service.select${model.entityName}ListTotCnt(vo));
`}        return "${model.entityVariable}/${model.entityVariable}List";
    }

    @PostMapping("${basePath}/add${model.entityName}View.do")
    public String add${model.entityName}View(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo) {
        return "${model.entityVariable}/${model.entityVariable}Register";
    }

    @PostMapping("${basePath}/add${model.entityName}.do")
    public String add${model.entityName}(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.insert${model.entityName}(vo);
        return "redirect:${basePath}/${model.entityVariable}List.do";
    }

    @PostMapping("${basePath}/update${model.entityName}View.do")
    public String update${model.entityName}View(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo, Model model) throws Exception {
        model.addAttribute("${model.entityVariable}VO", ${model.entityVariable}Service.select${model.entityName}(vo));
        return "${model.entityVariable}/${model.entityVariable}Register";
    }

    @PostMapping("${basePath}/update${model.entityName}.do")
    public String update${model.entityName}(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.update${model.entityName}(vo);
        return "redirect:${basePath}/${model.entityVariable}List.do";
    }

    @PostMapping("${basePath}/delete${model.entityName}.do")
    public String delete${model.entityName}(@ModelAttribute("${model.entityVariable}VO") ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.delete${model.entityName}(vo);
        return "redirect:${basePath}/${model.entityVariable}List.do";
    }
}
`;
}

function renderBootController(model: CrudModel): string {
  return `package ${model.controllerPackage};

${model.paging ? "import java.util.LinkedHashMap;\nimport java.util.Map;\n" : "import java.util.List;\n"}
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
${model.paging ? "import org.springframework.web.bind.annotation.RequestParam;\n" : ""}import org.springframework.web.bind.annotation.RestController;

import ${model.servicePackage}.${model.entityName}Service;
import ${model.voPackage}.${model.entityName}VO;

${javaDoc(model, `${model.entityName} REST 컨트롤러`)}
@RestController
@RequestMapping("/api/${model.entityVariable}")
public class ${model.entityName}Controller {

    private final ${model.entityName}Service ${model.entityVariable}Service;

    public ${model.entityName}Controller(${model.entityName}Service ${model.entityVariable}Service) {
        this.${model.entityVariable}Service = ${model.entityVariable}Service;
    }

${model.paging ? `    /** 목록(페이징): page 는 1부터, size 는 1–100 */
    @GetMapping
    public Map<String, Object> list(${model.entityName}VO vo, @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "${model.paging.pageUnit}") int size) throws Exception {
        int p = Math.max(page, 1);
        int s = Math.min(Math.max(size, 1), 100);
        vo.setFirstIndex((p - 1) * s);
        vo.setRecordCountPerPage(s);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("content", ${model.entityVariable}Service.select${model.entityName}List(vo));
        result.put("totalCount", ${model.entityVariable}Service.select${model.entityName}ListTotCnt(vo));
        result.put("page", p);
        result.put("size", s);
        return result;
    }` : `    @GetMapping
    public List<${model.entityName}VO> list(${model.entityName}VO vo) throws Exception {
        return ${model.entityVariable}Service.select${model.entityName}List(vo);
    }`}

    @PostMapping("/detail")
    public ${model.entityName}VO detail(@RequestBody ${model.entityName}VO vo) throws Exception {
        return ${model.entityVariable}Service.select${model.entityName}(vo);
    }

    @PostMapping
    public void create(@RequestBody ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.insert${model.entityName}(vo);
    }

    @PutMapping
    public void update(@RequestBody ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.update${model.entityName}(vo);
    }

    @DeleteMapping
    public void delete(@RequestBody ${model.entityName}VO vo) throws Exception {
        ${model.entityVariable}Service.delete${model.entityName}(vo);
    }
}
`;
}

function jspExpression(value: string): string {
  return "${" + value + "}";
}

function renderListJsp(model: CrudModel): string {
  const headers = model.fields.map((field) => `                    <th scope="col">${field.label}</th>`).join("\n");
  const cells = model.fields.map((field) => `                    <td><c:out value="${jspExpression(`item.${field.propertyName}`)}" /></td>`).join("\n");
  return `<%@ page contentType="text/html; charset=utf-8" pageEncoding="utf-8" %>
<%@ taglib prefix="c" uri="http://java.sun.com/jsp/jstl/core" %>
<%@ taglib prefix="form" uri="http://www.springframework.org/tags/form" %>
${model.paging ? `<%@ taglib prefix="ui" uri="http://egovframework.gov/ctl/ui" %>\n` : ""}<!DOCTYPE html>
<html lang="ko">
<head>
    <meta charset="utf-8" />
    <title>${model.entityName} 목록</title>
</head>
<body>
<main>
    <h1>${model.entityName} 목록</h1>
    <form:form ${model.paging ? `id="listForm" ` : ""}modelAttribute="${model.entityVariable}VO" method="get" action="${model.entityVariable}List.do">${model.searchFields.length > 1 ? `
        <form:select path="searchCondition">
            <form:option value="">전체</form:option>
${model.searchFields.map((f) => `            <form:option value="${f.columnName}">${f.label}</form:option>`).join("\n")}
        </form:select>` : ""}
        <form:input path="searchKeyword" />${model.paging ? `
        <form:hidden path="pageIndex" />
        <button type="submit" onclick="this.form.pageIndex.value = 1;">검색</button>` : `
        <button type="submit">검색</button>`}
    </form:form>
    <table>
        <thead>
            <tr>
${headers}
            </tr>
        </thead>
        <tbody>
            <c:forEach var="item" items="${jspExpression("resultList")}">
                <tr>
${cells}
                </tr>
            </c:forEach>
        </tbody>
    </table>${model.paging ? `
    <%-- 렌더러 빈(paginationManager)이 없으면 RTE 기본 텍스트 렌더러를 쓴다. 이미지 렌더러는 type="image" 와 imageRenderer 빈 설정 --%>
    <div class="pagination">
        <ui:pagination paginationInfo="${jspExpression("paginationInfo")}" type="text" jsFunction="fn_egov_link_page" />
    </div>
    <script>
        function fn_egov_link_page(pageNo) {
            var f = document.getElementById("listForm");
            f.pageIndex.value = pageNo;
            f.submit();
        }
    </script>` : ""}
    <form method="post" action="add${model.entityName}View.do">
        <button type="submit">등록</button>
    </form>
</main>
</body>
</html>
`;
}

function renderRegisterJsp(model: CrudModel): string {
  const controls = model.fields.map((field) => `        <div>
            <label for="${field.propertyName}">${field.label}</label>
            <form:input path="${field.propertyName}"${field.generated ? " readonly=\"true\"" : ""} />
            <form:errors path="${field.propertyName}" />
        </div>`).join("\n");
  return `<%@ page contentType="text/html; charset=utf-8" pageEncoding="utf-8" %>
<%@ taglib prefix="form" uri="http://www.springframework.org/tags/form" %>
<!DOCTYPE html>
<html lang="ko">
<head>
    <meta charset="utf-8" />
    <title>${model.entityName} 등록·수정</title>
</head>
<body>
<main>
    <h1>${model.entityName} 등록·수정</h1>
    <form:form id="detailForm" modelAttribute="${model.entityVariable}VO" method="post">
${controls}${model.searchFields.length ? `
        <%-- 목록 검색 조건 유지: form:hidden 은 값을 HTML 이스케이프한다 --%>
        <form:hidden path="searchCondition" />
        <form:hidden path="searchKeyword" />` : ""}
        <button type="submit" formaction="add${model.entityName}.do">등록</button>
        <button type="submit" formaction="update${model.entityName}.do">수정</button>
        <button type="submit" formaction="delete${model.entityName}.do">삭제</button>
    </form:form>
</main>
</body>
</html>
`;
}

function renderServiceTest(model: CrudModel): string {
  return `package ${model.servicePackage};

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

class ${model.entityName}ServiceTest {

    @Test
    void generatedCrudContractContainsExpectedMethods() {
        Set<String> methods = Stream.of(${model.entityName}Service.class.getDeclaredMethods())
            .map(method -> method.getName())
            .collect(Collectors.toSet());

        assertEquals(Set.of(
            "insert${model.entityName}",
            "update${model.entityName}",
            "delete${model.entityName}",
            "select${model.entityName}",
            "select${model.entityName}List",
            "select${model.entityName}ListTotCnt"
        ), methods);
    }
}
`;
}

function planCrudFiles(model: CrudModel): PlannedFile[] {
  const planned: PlannedFile[] = [];
  const add = (relativePath: string, component: PlannedFile["component"], content: string) => {
    planned.push({ relativePath: relativePath.replace(/\\/g, "/"), component, content });
  };
  if (model.checkDataAccess) {
    const voRoot = `src/main/java/${packagePath(model.voPackage)}`;
    add(`${voRoot}/${model.entityName}DefaultVO.java`, "data-access", renderDefaultVo(model));
    add(`${voRoot}/${model.entityName}VO.java`, "data-access", renderVo(model));
    add(
      `src/main/java/${packagePath(model.mapperPackage)}/${model.entityName}Mapper.java`,
      "data-access",
      renderMapperInterface(model),
    );
    add(`${model.mapperFolder}/${model.entityVariable}/${model.entityVariable}_mapper.xml`, "data-access", renderMapperXml(model));
  }
  if (model.checkService) {
    add(
      `src/main/java/${packagePath(model.servicePackage)}/${model.entityName}Service.java`,
      "service",
      renderService(model),
    );
    add(
      `src/main/java/${packagePath(model.implPackage)}/${model.entityName}ServiceImpl.java`,
      "service",
      renderServiceImpl(model),
    );
  }
  if (model.checkWeb) {
    add(
      `src/main/java/${packagePath(model.controllerPackage)}/${model.entityName}Controller.java`,
      "web",
      model.profile === "classic" ? renderClassicController(model) : renderBootController(model),
    );
    if (model.includeJsp) {
      add(`${model.jspFolder}/${model.entityVariable}/${model.entityVariable}List.jsp`, "web", renderListJsp(model));
      add(`${model.jspFolder}/${model.entityVariable}/${model.entityVariable}Register.jsp`, "web", renderRegisterJsp(model));
    }
  }
  if (model.withTest) {
    add(
      `src/test/java/${packagePath(model.servicePackage)}/${model.entityName}ServiceTest.java`,
      "test",
      renderServiceTest(model),
    );
  }
  return planned;
}

export function generateCrud(opts: GenerateCrudOptions): GenerateCrudResult {
  const model = normalizeModel(opts);
  const planned = planCrudFiles(model);
  const files = planned.map((file) => ({
    path: file.relativePath,
    component: file.component,
    bytes: Buffer.byteLength(file.content, "utf-8"),
  }));
  const warnings: string[] = [...model.ddlWarnings];
  if (model.fields.some((field) => field.generated))
    warnings.push("generated=true 기본키는 MyBatis useGeneratedKeys를 사용합니다. 대상 DB·드라이버 지원을 확인하세요.");
  if (model.profile === "classic")
    warnings.push("생성 JSP는 최소 골격입니다. 프로젝트의 KRDS 레이아웃·메시지·검증 규칙에 맞게 조정하세요.");
  if (!model.withTest)
    warnings.push("withTest=false: 테스트 골격을 생성하지 않았습니다.");

  const destinations = planned.map((file) => ({ file, absolutePath: path.resolve(model.projectDir, file.relativePath) }));
  for (const destination of destinations) {
    const rel = path.relative(model.projectDir, destination.absolutePath);
    if (rel.startsWith("..") || path.isAbsolute(rel))
      throw new Error(`생성 경로가 프로젝트 밖을 가리킵니다: ${destination.file.relativePath}`);
  }
  const conflicts = destinations.filter((destination) => fs.existsSync(destination.absolutePath));
  if (conflicts.length > 0)
    throw new Error(
      `기존 파일과 충돌하여 중단합니다(총 ${conflicts.length}건, 아무것도 쓰지 않았습니다):\n` +
      conflicts.slice(0, 10).map((item) => `  - ${item.file.relativePath}`).join("\n") +
      (conflicts.length > 10 ? `\n  … 외 ${conflicts.length - 10}건` : ""),
    );

  const dryRun = opts.dryRun === true;
  if (!dryRun) {
    const written: string[] = [];
    try {
      for (const destination of destinations) {
        fs.mkdirSync(path.dirname(destination.absolutePath), { recursive: true });
        fs.writeFileSync(destination.absolutePath, destination.file.content, { encoding: "utf-8", flag: "wx" });
        written.push(destination.absolutePath);
      }
    } catch (error) {
      for (const writtenPath of written.reverse()) fs.rmSync(writtenPath, { force: true });
      throw new Error(`CRUD 파일 생성 중 오류가 발생해 생성 파일을 롤백했습니다: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return {
    projectDir: model.projectDir,
    tableName: model.tableName,
    entityName: model.entityName,
    profile: model.profile,
    files,
    dryRun,
    warnings,
    ...(opts.ddl !== undefined ? { fieldsFromDdl: model.fields.length } : {}),
    ...(model.searchFields.length ? { search: model.searchFields.map((f) => f.columnName) } : {}),
    ...(model.paging ? { paging: model.paging } : {}),
  };
}
