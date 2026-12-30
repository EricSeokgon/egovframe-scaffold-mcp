import { createProject, generateCrud } from "../dist/index.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { verifyMaven } from "./verify-maven.mjs";

const root = mkdtempSync(path.join(tmpdir(), "egov-crud-compile-"));
const fields = [
  { columnName: "BOARD_ID", javaType: "Long", jdbcType: "BIGINT", primaryKey: true, generated: true, nullable: false },
  { columnName: "TITLE", javaType: "String", jdbcType: "VARCHAR", nullable: false },
  { columnName: "CREATED_AT", javaType: "LocalDateTime", jdbcType: "TIMESTAMP" },
];

async function verifyTemplate({ projectName, template, profile, expectedFiles }) {
  const created = await createProject({
    projectName,
    groupId: "egovframework.example",
    database: "hsql",
    template,
    outputDir: root,
  });

  const generated = generateCrud({
    projectDir: created.projectPath,
    tableName: "SAMPLE_BOARD",
    entityName: "Board",
    basePackage: "egovframework.example.board",
    profile,
    withTest: true,
    fields,
  });
  // v1.4: 같은 프로젝트에 DDL + 검색 조건으로 하나 더(COMMENT 안 콤마·괄호·'primary key' 문구, <bind> LIKE) — 함께 컴파일
  const fromDdl = generateCrud({
    projectDir: created.projectPath,
    entityName: "Notice",
    basePackage: "egovframework.example.notice",
    profile,
    withTest: true,
    ddl: `CREATE TABLE SAMPLE_NOTICE (\n  NOTICE_ID BIGINT NOT NULL AUTO_INCREMENT COMMENT '공지 ID, 기본키',\n  SUBJECT VARCHAR(200) NOT NULL COMMENT '제목 (필수)',\n  WRITER VARCHAR(50) DEFAULT 'anon, (guest)' COMMENT 'not the primary key',\n  AMOUNT DECIMAL(12,2),\n  CREATED_AT DATETIME,\n  PRIMARY KEY (NOTICE_ID)\n);`,
    search: ["SUBJECT", "WRITER"],
  });
  if (fromDdl.files.length !== expectedFiles || fromDdl.fieldsFromDdl !== 5) throw new Error(`${template}/${profile} ddl CRUD: files ${fromDdl.files.length}, fields ${fromDdl.fieldsFromDdl}`);
  // v1.8: 페이징 CRUD 도 함께 컴파일(classic 은 PaginationInfo·<ui:pagination>, boot 는 page·size) — 방언은 프로젝트의 Globals.DbType(hsql)
  const paged = generateCrud({
    projectDir: created.projectPath,
    entityName: "Faq",
    basePackage: "egovframework.example.faq",
    profile,
    withTest: true,
    ddl: "CREATE TABLE SAMPLE_FAQ (FAQ_ID INT NOT NULL, QUESTION VARCHAR(200), PRIMARY KEY (FAQ_ID))",
    search: ["QUESTION"],
    paging: true,
    pageUnit: 5,
  });
  if (paged.files.length !== expectedFiles || paged.paging?.style !== "limit") throw new Error(`${template}/${profile} paged CRUD: files ${paged.files.length}, paging ${JSON.stringify(paged.paging)}`);

  if (generated.files.length !== expectedFiles)
    throw new Error(`${template}/${profile} generated ${generated.files.length} files, expected ${expectedFiles}`);
  // web-sample의 context-mapper.xml과 달리 simple-backend는 추가한 @EgovMapper를 스캔하지 않는다.
  if (profile === "boot") {
    writeFileSync(path.join(created.projectPath, "src/main/java/egovframework/example/CrudMapperConfig.java"), `package egovframework.example;

import org.egovframe.rte.psl.dataaccess.mapper.EgovMapper;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.context.annotation.Configuration;

@Configuration
@MapperScan(basePackages = "egovframework.example", annotationClass = EgovMapper.class)
class CrudMapperConfig {}
`);
  }
  await verifyMaven(created.projectPath, `${template}/${profile}`, [
    "egovframework.example.board.service.BoardServiceTest",
    "egovframework.example.notice.service.NoticeServiceTest",
    "egovframework.example.faq.service.FaqServiceTest",
  ]);
}

try {
  await verifyTemplate({ projectName: "crud-boot-smoke", template: "simple-backend", profile: "boot", expectedFiles: 8 });
  await verifyTemplate({ projectName: "crud-classic-smoke", template: "web-sample", profile: "classic", expectedFiles: 10 });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
