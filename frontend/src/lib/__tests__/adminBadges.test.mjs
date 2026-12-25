// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/adminBadges.test.mjs
// 메뉴 숫자는 그 내용이 있는 메뉴에만 붙는다 (운영자 2026-12-25 «받은것이 1인데, 실제 들어가보면 내용이 없어»)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("받은 것·행사·출처 숫자마다, 같은 메뉴 안에 그 숫자와 주소를 가진 화면이 있다", () => {
    const items = [...read("../adminCounts.ts").matchAll(/\{ key: "(\w+)", group: "(\w+)".*href: "([^"#?]+)/g)].map(m => ({ key: m[1], group: m[2], href: m[3] }));
    assert.ok(items.length >= 11);
    const shell = read("../../components/admin/AdminShell.tsx");
    const menu = shell.slice(shell.indexOf("ADMIN_SECTIONS"), shell.indexOf("const pagePaths"));
    const section = key => menu.split(/\n    \{\n/).find(s => s.includes(`key: "${key}",`)) || "";
    assert.notEqual(section("received"), section("sources"));   // 메뉴가 칸별로 나뉘어 읽혔는지
    const place = { received: "received", refine: "events", sources: "sources" };
    for (const i of items.filter(x => place[x.group])) {
        const line = section(place[i.group]).split("\n").find(l => l.includes(`href: "${i.href}"`)) || "";
        assert.ok(line.includes(`"${i.key}"`), `${i.key}: «${place[i.group]}» 메뉴에 이 숫자를 붙인 화면이 없다`);
    }
});
