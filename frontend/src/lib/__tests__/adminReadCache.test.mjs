// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/adminReadCache.test.mjs
// 관리자 화면 읽기 기억: 메뉴를 옮겨도 같은 읽기는 다시 받지 않고, 바꾸는 요청·새로고침 뒤에는 새로 받는다
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { adminCacheSize, clearAdminReadCache, isCacheableRead, makeAdminCachingFetch } from "../adminReadCache.ts";

const URL_EV = "https://x.supabase.co/rest/v1/events?select=id&limit=10";
let calls;
const base = async (input, init) => {
    calls.push({ url: String(input), method: init?.method || "GET" });
    return new Response(JSON.stringify([{ id: calls.length }]), { status: 200, headers: { "content-range": "0-0/1", "content-type": "application/json" } });
};
beforeEach(() => { calls = []; clearAdminReadCache(); });

test("관리자 화면에서 같은 읽기는 한 번만 받는다", async () => {
    const f = makeAdminCachingFetch(base, () => "/admin/inbox");
    const a = await (await f(URL_EV, { method: "GET", headers: new Headers() })).json();
    const b = await f(URL_EV, { method: "GET", headers: new Headers() });
    assert.equal(calls.length, 1);
    assert.deepEqual(await b.json(), a);
    assert.equal(b.headers.get("content-range"), "0-0/1");   // count 를 읽는 화면이 쓰는 머리말도 그대로
});

test("바꾸는 요청을 보내면 기억을 비워 다음 읽기는 새로 받는다", async () => {
    const f = makeAdminCachingFetch(base, () => "/admin/insta/queue");
    await f(URL_EV, { method: "GET" });
    await f("https://x.supabase.co/rest/v1/insta_queue?id=eq.1", { method: "PATCH", body: "{}" });
    assert.equal(adminCacheSize(), 0);
    await f(URL_EV, { method: "GET" });
    assert.equal(calls.filter(c => c.method === "GET").length, 2);
});

test("새로고침(clearAdminReadCache) 뒤에는 새로 받는다", async () => {
    const f = makeAdminCachingFetch(base, () => "/admin/status");
    await f(URL_EV, { method: "GET" });
    clearAdminReadCache();
    await f(URL_EV, { method: "GET" });
    assert.equal(calls.length, 2);
});

test("공개 화면·로그인 요청·실패 응답은 기억하지 않는다", async () => {
    assert.equal(isCacheableRead("GET", URL_EV, "/"), false);
    assert.equal(isCacheableRead("GET", "https://x.supabase.co/auth/v1/user", "/admin"), false);
    assert.equal(isCacheableRead("HEAD", URL_EV, "/admin/inbox"), true);
    const f = makeAdminCachingFetch(base, () => "/busan");
    await f(URL_EV); await f(URL_EV);
    assert.equal(calls.length, 2);
    const bad = makeAdminCachingFetch(async () => new Response("no", { status: 500 }), () => "/admin");
    await bad(URL_EV); await bad(URL_EV);
    assert.equal(adminCacheSize(), 0);
});

test("Range·Prefer 가 다르면 다른 읽기로 본다(쪽 나눠 읽기)", async () => {
    const f = makeAdminCachingFetch(base, () => "/admin/inbox");
    await f(URL_EV, { headers: { Range: "0-999" } });
    await f(URL_EV, { headers: { Range: "1000-1999" } });
    await f(URL_EV, { headers: { Range: "0-999" } });
    assert.equal(calls.length, 2);
});

test("읽기 전용 rpc 는 기억하고 기억을 비우지 않는다, 다른 rpc 는 비운다", async () => {
    const f = makeAdminCachingFetch(base, () => "/admin/storage");
    await f(URL_EV);
    const RPC = "https://x.supabase.co/rest/v1/rpc/";
    await f(RPC + "poster_dup_candidates", { method: "POST", body: JSON.stringify({ p_min: 4 }) });
    await f(RPC + "poster_dup_candidates", { method: "POST", body: JSON.stringify({ p_min: 4 }) });
    await f(RPC + "poster_dup_candidates", { method: "POST", body: JSON.stringify({ p_min: 5 }) });
    assert.equal(calls.length, 3);   // events 1 + 인자 다른 rpc 2
    await f(RPC + "admin_member_activity", { method: "POST", body: "{}" });   // 운영 현황의 이용자 숫자(STABLE 함수)
    assert.equal(adminCacheSize(), 4);
    await f(RPC + "purge_ended_events", { method: "POST", body: "{}" });
    assert.equal(adminCacheSize(), 0);
});
