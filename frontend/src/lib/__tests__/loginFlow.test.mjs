// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/loginFlow.test.mjs
// 로그인 흐름 규칙 (2026-12-23 «로그인에서 놓치는 다섯 곳» ①②⑤)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    AFTER_LOGIN_KEY, AFTER_LOGIN_PUSH_ID, AFTER_LOGIN_TTL_MS, LOGIN_LEAD,
    loginHref, loginLead, loginWhy, nextFromSearch, nextPlace, peekAfterLogin, readAfterLogin, safeNext, saveAfterLogin, takeAfterLogin,
} from "../loginFlow.ts";

const memStore = () => {
    const m = new Map();
    return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};
const EV = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);

test("next: 같은 사이트 경로는 받는다(검색 값·# 포함)", () => {
    assert.equal(safeNext("/"), "/");
    assert.equal(safeNext(`/events/${EV}`), `/events/${EV}`);
    assert.equal(safeNext("/region/gimhae?category=공연&date=weekend"), "/region/gimhae?category=공연&date=weekend");
    assert.equal(safeNext("/partners#join"), "/partners#join");
    assert.equal(safeNext("/tip"), "/tip");
});

test("next: 바깥 주소·스킴·역슬래시·제어 문자는 거절(열린 리다이렉트 막기)", () => {
    for (const bad of [
        "https://evil.com", "http://evil.com/x", "//evil.com", "//evil.com/events", "javascript:alert(1)", "evil.com",
        "/\\evil.com", "\\\\evil.com", "/\t/evil.com", "/\n/evil.com", "/%0a", "", null, undefined,
    ]) {
        // "/%0a" 는 글자 그대로 경로라 받는다 — 아래에서 따로 본다
        if (bad === "/%0a") continue;
        assert.equal(safeNext(bad), null, JSON.stringify(bad));
    }
    assert.equal(safeNext("/%0a"), "/%0a");   // 인코딩된 채로는 같은 사이트 안 경로일 뿐
    assert.equal(safeNext("/" + "a".repeat(2100)), null);
});

test("next: 로그인·가입 화면으로는 돌려보내지 않는다", () => {
    for (const p of ["/login", "/login?next=/x", "/welcome", "/welcome?next=%2Ftip", "/auth/callback", "/signup"]) {
        assert.equal(safeNext(p), null, p);
    }
    assert.equal(safeNext("/loginfo"), "/loginfo");   // 비슷한 이름의 다른 경로는 그대로
});

test("loginHref: next 와 why 를 붙인다. 바깥 주소·«/» 는 next 없이", () => {
    assert.equal(loginHref(`/events/${EV}`, "fav"), `/login?next=%2Fevents%2F${EV}&why=fav`);
    assert.equal(loginHref("/region/gimhae?date=weekend", "push"), "/login?next=%2Fregion%2Fgimhae%3Fdate%3Dweekend&why=push");
    assert.equal(loginHref("/me"), "/login?next=%2Fme");
    assert.equal(loginHref("/partners#join"), "/login?next=%2Fpartners%23join");
    assert.equal(loginHref("/"), "/login");
    assert.equal(loginHref("/", "push"), "/login?why=push");
    assert.equal(loginHref("https://evil.com", "fav"), "/login?why=fav");
    assert.equal(loginHref(null), "/login");
    assert.equal(loginHref("/login?next=/x"), "/login");
});

test("loginHref 로 만든 주소를 다시 읽으면 같은 next·why", () => {
    const href = loginHref("/region/busan/haeundae?category=전시,공연", "push");
    const search = href.slice(href.indexOf("?"));
    assert.equal(nextFromSearch(search), "/region/busan/haeundae?category=전시,공연");
    assert.equal(loginWhy(search), "push");
});

test("loginWhy: ?why= 먼저, 없으면 next 로 제보·협약을 짐작, 모르면 null", () => {
    assert.equal(loginWhy("?why=fav"), "fav");
    assert.equal(loginWhy("?why=venue&next=%2Ftip"), "venue");
    assert.equal(loginWhy("?next=%2Ftip"), "tip");
    assert.equal(loginWhy("?next=%2Ftip%2Fleaflet"), "tip");
    assert.equal(loginWhy("?next=%2Fpartners%23join"), "partner");
    assert.equal(loginWhy("?next=%2Ftipping"), null);
    assert.equal(loginWhy("?why=hack"), null);
    assert.equal(loginWhy("?next=%2Fme"), null);
    assert.equal(loginWhy(""), null);
});

test("loginLead: 자리마다 한 줄, 모르면 기본. «같은 크기» 표현은 쓰지 않는다", () => {
    assert.equal(loginLead("push"), LOGIN_LEAD.push);
    assert.equal(loginLead(null), LOGIN_LEAD.default);
    for (const s of Object.values(LOGIN_LEAD)) {
        assert.ok(!s.includes("같은 크기"), s);
        assert.ok(s.endsWith("요."), s);   // 해요체
    }
});

test("로그인 뒤 할 일: 적고 → 돌아와 같은 것이면 한 번만 꺼낸다", () => {
    const s = memStore();
    saveAfterLogin(s, "fav", EV, T0);
    assert.ok(s.m.has(AFTER_LOGIN_KEY));
    assert.equal(takeAfterLogin(s, "fav", EV, T0 + 60_000), true);
    assert.equal(s.m.has(AFTER_LOGIN_KEY), false);
    // 새로 고침(같은 것을 다시 꺼냄) → 없다
    assert.equal(takeAfterLogin(s, "fav", EV, T0 + 61_000), false);
});

test("로그인 뒤 할 일: 다른 행사·다른 종류면 꺼내지 않고 남겨 둔다", () => {
    const s = memStore();
    saveAfterLogin(s, "fav", EV, T0);
    assert.equal(takeAfterLogin(s, "fav", "00000000-0000-4000-8000-000000000000", T0 + 1000), false);
    assert.equal(takeAfterLogin(s, "venue", EV, T0 + 1000), false);
    assert.ok(s.m.has(AFTER_LOGIN_KEY));
    assert.equal(takeAfterLogin(s, "fav", EV, T0 + 2000), true);
});

test("로그인 뒤 할 일: 보기만 하면 지우지 않는다(화면이 옮겨 가도 다음 화면이 꺼낸다)", () => {
    const s = memStore();
    saveAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0);
    assert.equal(peekAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 100), true);
    assert.equal(peekAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 200), true);
    assert.equal(peekAfterLogin(s, "fav", EV, T0 + 200), false);
    assert.equal(peekAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + AFTER_LOGIN_TTL_MS + 1), false);
    assert.equal(takeAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 300), true);
    assert.equal(peekAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 400), false);
    assert.equal(peekAfterLogin(null, "push", AFTER_LOGIN_PUSH_ID, T0), false);
});

test("로그인 뒤 할 일: 10분이 지나면 버린다(꺼내지 않고 지운다)", () => {
    const s = memStore();
    saveAfterLogin(s, "venue", EV, T0);
    assert.equal(takeAfterLogin(s, "venue", EV, T0 + AFTER_LOGIN_TTL_MS + 1), false);
    assert.equal(s.m.has(AFTER_LOGIN_KEY), false);
    assert.equal(AFTER_LOGIN_TTL_MS, 10 * 60 * 1000);
});

test("로그인 뒤 할 일: 마지막에 누른 것 하나만 남는다", () => {
    const s = memStore();
    saveAfterLogin(s, "fav", EV, T0);
    saveAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 5);
    assert.equal(takeAfterLogin(s, "fav", EV, T0 + 10), false);
    assert.equal(takeAfterLogin(s, "push", AFTER_LOGIN_PUSH_ID, T0 + 10), true);
});

test("로그인 뒤 할 일: 깨진 값·이상한 종류·미래 시각은 받지 않는다", () => {
    assert.equal(readAfterLogin("{", T0), null);
    assert.equal(readAfterLogin(JSON.stringify({ kind: "delete", id: EV, at: T0 }), T0), null);
    assert.equal(readAfterLogin(JSON.stringify({ kind: "fav", id: "", at: T0 }), T0), null);
    assert.equal(readAfterLogin(JSON.stringify({ kind: "fav", id: EV, at: "x" }), T0), null);
    assert.equal(readAfterLogin(JSON.stringify({ kind: "fav", id: EV, at: T0 + 10 * 60_000 }), T0), null);
    assert.deepEqual(readAfterLogin(JSON.stringify({ kind: "fav", id: EV, at: T0 }), T0 + 1), { kind: "fav", id: EV, at: T0 });
    const s = memStore();
    s.setItem(AFTER_LOGIN_KEY, "깨짐");
    assert.equal(takeAfterLogin(s, "fav", EV, T0), false);
    assert.equal(s.m.has(AFTER_LOGIN_KEY), false);
});

test("로그인 뒤 할 일: 저장소를 못 쓰면 조용히 넘어간다", () => {
    const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
    assert.doesNotThrow(() => saveAfterLogin(broken, "fav", EV, T0));
    assert.equal(takeAfterLogin(broken, "fav", EV, T0), false);
    assert.equal(takeAfterLogin(null, "fav", EV, T0), false);
});

test("nextPlace: 돌아갈 주소에서 지역 단서", () => {
    assert.deepEqual(nextPlace(`/events/${EV}`), { pathname: `/events/${EV}`, regionParam: null, eventId: EV, venueId: null });
    assert.deepEqual(nextPlace(`/venues/${EV}?x=1`), { pathname: `/venues/${EV}`, regionParam: null, eventId: null, venueId: EV });
    assert.deepEqual(nextPlace("/?region=김해&date=weekend"), { pathname: "/", regionParam: "김해", eventId: null, venueId: null });
    assert.equal(nextPlace("/region/gimhae").pathname, "/region/gimhae");
    assert.equal(nextPlace("/events/not-a-uuid").eventId, null);
    assert.deepEqual(nextPlace("https://evil.com/events/" + EV), { pathname: "/", regionParam: null, eventId: null, venueId: null });
    assert.deepEqual(nextPlace(null), { pathname: "/", regionParam: null, eventId: null, venueId: null });
});
