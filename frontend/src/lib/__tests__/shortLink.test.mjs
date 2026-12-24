// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/shortLink.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { findShort, shortCode, shortTarget } from "../shortLink.ts";

const E = "9f27d516-a2ef-4095-9f64-e25b3e6f2e9c", V = "d3d07014-8ecf-4a2d-8c92-2e87d7fba3a3";
const finder = rows => { const calls = []; const f = async (t, a, b) => { calls.push(t); return (rows[t] || []).filter(id => id >= a && id <= b).slice(0, 2); }; f.calls = calls; return f; };

test("여덟 글자 16진수만 받는다", () => {
    assert.equal(shortCode("9f27d516"), "9f27d516");
    assert.equal(shortCode("9F27D516"), "9f27d516");
    for (const x of ["", "9f27d51", "9f27d5160", "9f27d51g", E, "9f27d516 ", "%2e%2e", "9f27d516\n"]) assert.equal(shortCode(x), null, x);
});

test("/e 는 행사만, /v 는 공간만, /f 는 행사 먼저 다음 공간", async () => {
    const rows = { events: [E], venues: [V] };
    assert.deepEqual(await findShort("e", "9f27d516", finder(rows)), { table: "events", id: E });
    assert.equal(await findShort("e", "d3d07014", finder(rows)), null);
    assert.equal(await findShort("v", "9f27d516", finder(rows)), null);
    const f = finder(rows);
    assert.deepEqual(await findShort("f", "9f27d516", f), { table: "events", id: E }); assert.deepEqual(f.calls, ["events"]);
    assert.deepEqual(await findShort("f", "d3d07014", finder(rows)), { table: "venues", id: V });
    assert.equal(await findShort("f", "00000000", finder(rows)), null);
});

test("두 건 이상 맞으면 보내지 않는다. 행사가 겹치면 공간으로도 보내지 않는다", async () => {
    const two = [E, "9f27d516-ffff-ffff-ffff-ffffffffffff"];
    assert.equal(await findShort("e", "9f27d516", finder({ events: two })), null);
    assert.equal(await findShort("f", "9f27d516", finder({ events: two, venues: ["9f27d516-0000-0000-0000-000000000000"] })), null);
});

test("읽지 못하면 없는 것으로 보지 않고 던진다", async () => {
    await assert.rejects(findShort("f", "9f27d516", async () => { throw new Error("끊김"); }), /끊김/);
});

test("이름표: 국내 사람 접속에만, 페이스북은 따로", () => {
    assert.equal(shortTarget("e", "events", E, true), `/events/${E}?utm_source=instagram&utm_medium=dm&utm_campaign=9f27d516`);
    assert.equal(shortTarget("v", "venues", V, true), `/venues/${V}?utm_source=instagram&utm_medium=dm&utm_campaign=d3d07014`);
    assert.equal(shortTarget("f", "venues", V, true), `/venues/${V}?utm_source=facebook&utm_medium=partner&utm_campaign=d3d07014`);
    assert.equal(shortTarget("f", "events", E, false), `/events/${E}`);
});

test("크롬으로 넘길 때 utm 은 빼고 나머지 검색 값은 그대로 둔다 (같은 방문을 두 번 세지 않게)", async () => {
    const { chromeIntent } = await import("../inApp.ts");
    assert.equal(chromeIntent("https://picka.news/venues/a?utm_source=instagram&utm_medium=dm&utm_campaign=d3d07014"),
        "intent://picka.news/venues/a#Intent;scheme=https;package=com.android.chrome;end");
    assert.equal(chromeIntent("https://picka.news/login?next=%2Fme&utm_source=x#top"),
        "intent://picka.news/login?next=%2Fme#Intent;scheme=https;package=com.android.chrome;end");
});
