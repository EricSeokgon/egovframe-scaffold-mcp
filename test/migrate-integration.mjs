// 3.10 좌표·javax 를 쓰는 Maven 프로젝트에 전환을 적용한 뒤 JDK 17·21·25 에서 서비스 동작과 패키징을 검증한다.
import { applyMigration, migrateProject, verifyMigration } from "../dist/index.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { verifyMaven } from "./verify-maven.mjs";

let n = 0;
function assert(cond, msg) { n++; if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); }
const write = (root, rel, text) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text, "utf8"); };

const root = mkdtempSync(path.join(tmpdir(), "egov-migrate-compile-"));
write(root, "pom.xml", `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/maven-v4_0_0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>egovframework.example</groupId>
  <artifactId>legacy-migrate-smoke</artifactId>
  <version>1.0.0</version>
  <packaging>jar</packaging>
  <properties>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    <egovframework.rte.version>3.10.0</egovframework.rte.version>
  </properties>
  <repositories>
    <repository>
      <id>egovframe</id>
      <url>http://maven.egovframe.go.kr/maven/</url>
      <releases><enabled>true</enabled></releases>
      <snapshots><enabled>false</enabled></snapshots>
    </repository>
  </repositories>
  <dependencies>
    <dependency>
      <groupId>egovframework.rte</groupId>
      <artifactId>egovframework.rte.fdl.cmmn</artifactId>
      <version>\${egovframework.rte.version}</version>
    </dependency>
    <dependency>
      <groupId>egovframework.rte</groupId>
      <artifactId>egovframework.rte.psl.dataaccess</artifactId>
      <version>\${egovframework.rte.version}</version>
    </dependency>
    <dependency>
      <groupId>egovframework.rte</groupId>
      <artifactId>egovframework.rte.ptl.mvc</artifactId>
      <version>\${egovframework.rte.version}</version>
    </dependency>
    <dependency>
      <groupId>javax.servlet</groupId>
      <artifactId>javax.servlet-api</artifactId>
      <version>3.1.0</version>
      <scope>provided</scope>
    </dependency>
    <dependency>
      <groupId>javax.annotation</groupId>
      <artifactId>javax.annotation-api</artifactId>
      <version>1.3.2</version>
    </dependency>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>5.12.2</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.6.0</version>
      </plugin>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-compiler-plugin</artifactId>
        <version>3.13.0</version>
        <configuration>
          <source>1.8</source>
          <target>1.8</target>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>
`);
write(root, "src/main/java/egovframework/example/sample/service/SampleService.java", `package egovframework.example.sample.service;

import java.util.List;
import egovframework.rte.psl.dataaccess.util.EgovMap;

public interface SampleService {
  List<EgovMap> selectSampleList(String keyword) throws Exception;
}
`);
write(root, "src/main/java/egovframework/example/sample/service/impl/SampleServiceImpl.java", `package egovframework.example.sample.service.impl;

import java.util.ArrayList;
import java.util.List;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import egovframework.rte.fdl.cmmn.EgovAbstractServiceImpl;
import egovframework.rte.fdl.cmmn.exception.EgovBizException;
import egovframework.rte.psl.dataaccess.util.EgovMap;
import egovframework.rte.ptl.mvc.tags.ui.pagination.PaginationInfo;
import egovframework.example.sample.service.SampleService;
import org.springframework.stereotype.Service;

@Service("sampleService")
public class SampleServiceImpl extends EgovAbstractServiceImpl implements SampleService {

  @Resource(name = "sampleService")
  private SampleService self;

  @Override
  public List<EgovMap> selectSampleList(String keyword) throws Exception {
    if (keyword == null) throw new EgovBizException("keyword is required");
    List<EgovMap> list = new ArrayList<EgovMap>();
    EgovMap row = new EgovMap();
    row.put("keyword", keyword);
    list.add(row);
    return list;
  }

  public PaginationInfo paging(HttpServletRequest request) {
    PaginationInfo info = new PaginationInfo();
    info.setCurrentPageNo(request.getParameter("pageIndex") == null ? 1 : Integer.parseInt(request.getParameter("pageIndex")));
    info.setRecordCountPerPage(10);
    info.setPageSize(10);
    return info;
  }
}
`);

try {
  const before = migrateProject({ projectDir: root });
  assert(before.sourceEra === "3.x" && before.summary.auto >= 8, `치환 전 진단: 3.x, auto ${before.summary.auto}건`);
  assert(before.items.every((i) => i.action === "auto" || i.kind === "parent"), `픽스처는 auto 항목(+parent 권고)만 가진다 (manual: ${before.items.filter((i) => i.action === "manual").map((i) => i.kind).join(",")})`);

  const r = await applyMigration({ projectDir: root, dryRun: false });
  assert(r.applied.files === 3 && r.remaining?.auto === 0 && r.remaining?.manual === 1, `적용 파일 3개(pom·java 2), 재진단 auto 0·manual 1(parent 권고) (got files ${r.applied.files}, auto ${r.remaining?.auto}, manual ${r.remaining?.manual})`);
  const pom = readFileSync(path.join(root, "pom.xml"), "utf8");
  assert(pom.includes("<artifactId>egovframe-rte-fdl-cmmn</artifactId>") && pom.includes("<org.egovframe.rte.version>5.0.2</org.egovframe.rte.version>") && pom.includes("jakarta.servlet-api") && pom.includes("<source>17</source>"), "pom 치환 내용");
  assert(existsSync(r.backupDir) && existsSync(r.planPath), "백업 디렉터리·migration-plan.json");

  write(root, "src/test/java/egovframework/example/sample/service/impl/SampleServiceImplTest.java", `package egovframework.example.sample.service.impl;

import org.egovframe.rte.fdl.cmmn.exception.EgovBizException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SampleServiceImplTest {
  private final SampleServiceImpl service = new SampleServiceImpl();

  @Test
  void returnsKeywordInEgovMap() throws Exception {
    var rows = service.selectSampleList("검색어");
    assertEquals(1, rows.size());
    assertEquals("검색어", rows.get(0).get("keyword"));
  }

  @Test
  void rejectsMissingKeyword() {
    assertThrows(EgovBizException.class, () -> service.selectSampleList(null));
  }
}
`);
  await verifyMaven(root, "legacy-migrate-smoke", ["egovframework.example.sample.service.impl.SampleServiceImplTest"]);
  assert(existsSync(path.join(root, "target/classes/egovframework/example/sample/service/impl/SampleServiceImpl.class")), "SampleServiceImpl.class 생성");

  // ── 3단계 검증 (v0.33): 제거 클래스를 참조하는 파일을 추가하고 실제 mvn compile 오류를 수동 항목과 연결 ──
  write(root, "src/main/java/egovframework/example/sample/LegacyMapper.java", `package egovframework.example.sample;

import egovframework.rte.psl.dataaccess.mapper.Mapper;
import egovframework.rte.fdl.cmmn.AbstractServiceImpl;

@Mapper("legacyMapper")
public interface LegacyMapper {}
`);
  const v = await verifyMigration({ projectDir: root, timeoutMs: 600_000 });
  assert(v.build.ran && v.build.success === false && v.build.errors >= 2, `verify: 실제 컴파일 오류 ${v.build.errors}건`);
  const linked = v.links.filter((l) => l.itemIndex !== null);
  assert(linked.length === v.links.length && v.unlinked.length === 0, `오류 전부 수동 항목과 연결 (연결 ${linked.length}/${v.links.length})`);
  const top = v.worklist.filter((w) => w.errors > 0);
  assert(top.length === 2 && top.every((w) => w.item.kind === "class-removed" && w.item.file.endsWith("LegacyMapper.java")), `작업 목록: 제거 클래스 2건 (${top.map((w) => `${w.item.from.split(".").pop()}:${w.errors}`).join(", ")})`);
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (process.exitCode) console.error(`migrate-integration FAIL (${n} assertions)`); else console.log(`migrate-integration OK (${n} assertions)`);
