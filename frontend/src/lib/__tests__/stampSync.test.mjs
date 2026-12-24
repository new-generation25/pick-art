// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/stampSync.test.mjs
// 기기 우표를 계정으로 옮기기 (specs/035 FR-007). DB 는 가짜로
import { test } from "node:test";
import assert from "node:assert/strict";
import { moveStamps, stampKey } from "../stamps.ts";

const S = (id, o = {}) => ({ id, eventId: `ev-${id}`, title: `t-${id}`, venue: "v", day: "2026-12-20", who: null, note: "", at: 1, thumb: null, venueId: null, start: null, end: null, ...o });
/** 같은 번호·같은 열쇠는 지나가고, 지워진 행사(gone)가 섞이면 전부 거절하는 DB */
function fake(rows = [], { gone = [], failInsert = false, failFill = false, listFail = () => false } = {}) {
    let lists = 0;
    return {
        rows,
        async list() { return listFail(++lists) ? null : rows.map(r => ({ ...r })); },
        async insert(add) {
            if (failInsert) return "fail";
            if (add.some(a => gone.includes(a.eventId))) return "noEvent";
            for (const a of add) if (!rows.some(r => r.id === a.id || (a.eventId && stampKey(r) === stampKey(a)))) rows.push({ ...a });
            return "ok";
        },
        async fill(id, p) { if (failFill) return false; Object.assign(rows.find(r => r.id === id), p); return true; },
    };
}

test("기기 3장 → 계정 3장, 모두 확인된 뒤 지울 수 있다", async () => {
    const db = fake(), r = await moveStamps([S("a"), S("b"), S("c")], db);
    assert.equal(db.rows.length, 3); assert.deepEqual(r.done, ["a", "b", "c"]); assert.equal(r.account.length, 3);
});
test("겹치는 우표는 1장. 계정에 비어 있는 것만 기기 값으로 채운다", async () => {
    const db = fake([S("old", { eventId: "ev-a", who: "together" })]);
    const r = await moveStamps([S("a", { who: "solo", note: "좋았다" })], db);
    assert.equal(db.rows.length, 1); assert.equal(db.rows[0].who, "together"); assert.equal(db.rows[0].note, "좋았다");
    assert.deepEqual(r.done, ["a"]); assert.equal(r.account[0].note, "좋았다");
});
test("두 번 해도 늘지 않는다", async () => {
    const db = fake(), dev = [S("a"), S("b", { eventId: null })];
    await moveStamps(dev, db); await moveStamps(dev, db);
    assert.equal(db.rows.length, 2);
});
test("넣지 못하면 기기에 그대로 남는다", async () => {
    const r = await moveStamps([S("a")], fake([], { failInsert: true }));
    assert.deepEqual(r.done, []);
});
test("넣은 뒤 다시 읽지 못하면 아무것도 지우지 않는다", async () => {
    const r = await moveStamps([S("a")], fake([], { listFail: n => n === 2 }));
    assert.deepEqual(r, { account: null, done: [] });
});
test("지워진 행사 한 장이 섞여도 나머지가 옮겨지고, 그 우표는 행사 없이 남는다", async () => {
    const db = fake([], { gone: ["ev-b"] }), r = await moveStamps([S("a"), S("b"), S("c")], db);
    assert.equal(db.rows.length, 3); assert.equal(db.rows.find(x => x.id === "b").eventId, null); assert.deepEqual(r.done, ["a", "b", "c"]);
});
test("한 줄을 채우지 못하면 그 우표는 기기에 남긴다", async () => {
    const r = await moveStamps([S("a", { note: "한 줄" })], fake([S("old", { eventId: "ev-a" })], { failFill: true }));
    assert.deepEqual(r.done, []);
});
test("기기가 비었으면 계정만 읽는다", async () => {
    const r = await moveStamps([], fake([S("x")])); assert.equal(r.account.length, 1); assert.deepEqual(r.done, []);
});
