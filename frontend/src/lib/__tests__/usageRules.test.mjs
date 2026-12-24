// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/usageRules.test.mjs
// 이용 기록·숫자 세기 규칙 (2026-12-23): 로봇·해외 빼기, 머문 시간 시계·구간, 검색어 거르기, 로그인 권유 창 화면 수, 서버 길 값 검사
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    BOT, IDLE_MS, NUDGE_AT_SCREEN, NUDGE_SNOOZE_MS, cleanRegion, cleanSearchTerm, clockOnInput, clockOnVisible, clockStart, clockTake,
    countsFromCountry, dwellBucket, eventIdFromPath, isBotAgent, nudgeAdvance, nudgeExcluded, nudgeShouldShow, parseTrack, readNudgeScreens,
    waitsForPolicy,
} from "../usageRules.ts";
import { LOGIN_NUDGE, loginSmallText } from "../loginFlow.ts";
import { dailySeries } from "../eventCounts.ts";

const EV = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

test("로봇 이름: 검색 로봇·링크 미리보기·자동 브라우저는 빼고 보통 브라우저는 센다", () => {
    for (const ua of [
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)",
        "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
        "kakaotalk-scrap/1.0", "", null,
    ]) assert.equal(isBotAgent(ua), true, String(ua));
    for (const ua of [
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Instagram 350.0",
    ]) assert.equal(isBotAgent(ua), false, ua);
    assert.ok(BOT instanceof RegExp);
});

test("나라: 한국만 센다. 값이 없으면 세지 않는다", () => {
    assert.equal(countsFromCountry("KR"), true);
    assert.equal(countsFromCountry("kr"), true);
    for (const c of ["CN", "GB", "US", "", null, undefined]) assert.equal(countsFromCountry(c), false, String(c));
});

test("머문 시간 구간: 10초 미만 / 10~29 / 30~119 / 120 이상", () => {
    assert.equal(dwellBucket(0), "lt10");
    assert.equal(dwellBucket(9.9), "lt10");
    assert.equal(dwellBucket(10), "10_29");
    assert.equal(dwellBucket(29), "10_29");
    assert.equal(dwellBucket(30), "30_119");
    assert.equal(dwellBucket(119), "30_119");
    assert.equal(dwellBucket(120), "ge120");
    assert.equal(dwellBucket(-5), "lt10");
    assert.equal(dwellBucket(NaN), "lt10");
});

test("행사 화면 경로에서만 id 를 읽는다", () => {
    assert.equal(eventIdFromPath(`/events/${EV}`), EV);
    assert.equal(eventIdFromPath(`/events/${EV.toUpperCase()}/`), EV);
    assert.equal(eventIdFromPath("/events/abc"), null);
    assert.equal(eventIdFromPath(`/venues/${EV}`), null);
    assert.equal(eventIdFromPath("/"), null);
});

test("시계: 화면이 보이는 동안만 센다 — 가린 동안 초가 늘지 않는다", () => {
    let c = clockStart(0, true);
    c = clockOnInput(c, 5000);
    c = clockOnVisible(c, false, 20_000);   // 20초 보고 가림
    let s;
    [s, c] = clockTake(c, 600_000);          // 가린 채 10분
    assert.equal(s, 20);
    c = clockOnVisible(c, true, 600_000);
    [s, c] = clockTake(c, 615_500);
    assert.equal(s, 15);
    [s] = clockTake(c, 615_900);             // 남은 0.5초 + 0.4초 → 0초(1초가 안 됨)
    assert.equal(s, 0);
});

test("시계: 30분 동안 움직임이 없으면 멈추고, 다시 움직이면 이어 센다", () => {
    let c = clockStart(0, true);
    let s;
    [s, c] = clockTake(c, IDLE_MS + 3_600_000);   // 1시간 30분 열어 둠, 움직임 없음
    assert.equal(s, IDLE_MS / 1000);
    c = clockOnInput(c, IDLE_MS + 3_600_000);
    [s] = clockTake(c, IDLE_MS + 3_600_000 + 10_000);
    assert.equal(s, 10);
});

test("시계: 백그라운드로 열린 화면은 보이기 전까지 0초, 본 적 없음", () => {
    const c = clockStart(0, false);
    assert.equal(c.seen, false);
    assert.equal(clockTake(clockOnInput(c, 1000), 60_000)[0], 0);
});

test("검색어: 정리(빈칸·대소문자·40자)", () => {
    assert.equal(cleanSearchTerm("  뮤지컬   Cats  "), "뮤지컬 cats");
    assert.equal(cleanSearchTerm("가".repeat(50)), "가".repeat(40));
    assert.equal(cleanSearchTerm("   "), null);
    assert.equal(cleanSearchTerm(null), null);
});

test("검색어: 전화번호·이메일·인터넷 주소는 저장하지 않는다", () => {
    for (const bad of [
        "010-1234-5678", "01012345678", "010 1234 5678", "(055) 123-4567", "055.123.4567", "+82 10-1234-5678",
        "hong@example.com", "문의 abc.def@naver.com", "https://picka.news", "www.example.com", "http://a.b",
    ]) assert.equal(cleanSearchTerm(bad), null, bad);
});

test("검색어: 도로명·지번 주소 모양은 저장하지 않는다", () => {
    for (const bad of [
        "가야로 12", "중앙대로 123", "김해대로2232", "가락로 45번길 6", "봉황동 34-5", "내외동 1004", "대동리 123", "해반천로 7 - 2",
        "부산 해운대구 우동 1408",
    ]) assert.equal(cleanSearchTerm(bad), null, bad);
});

test("검색어: 보통 검색어는 그대로 센다(동네 이름만, 연도·회차 숫자)", () => {
    for (const ok of ["봉황동", "가야로", "김해 문화의전당", "크리스마스 콘서트", "2026 송년", "라이온킹", "뮤지컬 2회", "광안리 불꽃"]) {
        assert.notEqual(cleanSearchTerm(ok), null, ok);
    }
});

test("지역 이름 정리", () => {
    assert.equal(cleanRegion("김해,양산"), "김해,양산");
    assert.equal(cleanRegion("부산<script>"), "부산script");
    assert.equal(cleanRegion(null), "");
});

test("로그인 권유 창: 빠지는 화면", () => {
    for (const p of ["/partners", "/partners/join", "/partner", "/venue-survey/abc", "/login", "/welcome", "/signup", "/privacy", "/privacy/2026-12-02", "/terms", "/admin", "/admin/inbox", "/auth/callback"]) {
        assert.equal(nudgeExcluded(p), true, p);
    }
    for (const p of ["/", `/events/${EV}`, "/region/김해", "/venues/x", "/tip", "/partnersx"]) assert.equal(nudgeExcluded(p), false, p);
});

test("로그인 권유 창: 두 화면까지는 그대로, 세 번째 화면에서 띄운다(검색 값만 바뀐 것·빠지는 화면은 세지 않음)", () => {
    let s = readNudgeScreens(null);
    const now = 1_000_000;
    s = nudgeAdvance(s, "/");
    assert.equal(nudgeShouldShow(s, "/", 0, now, false), false);
    s = nudgeAdvance(s, "/");                 // 같은 화면(필터만 바꿈)
    s = nudgeAdvance(s, "/login");            // 빠지는 화면
    s = nudgeAdvance(s, `/events/${EV}`);
    assert.equal(s.n, 2);
    assert.equal(nudgeShouldShow(s, `/events/${EV}`, 0, now, false), false);
    s = nudgeAdvance(s, "/region/김해");
    assert.equal(s.n, NUDGE_AT_SCREEN);
    assert.equal(nudgeShouldShow(s, "/region/김해", 0, now, false), true);
    assert.equal(nudgeShouldShow(s, "/region/김해", 0, now, true), false, "로그인했으면 띄우지 않는다");
});

test("로그인 권유 창: 한 번 띄우면 14일 쉰다", () => {
    const s = { n: 5, last: "/" };
    const shownAt = 1_000_000;
    const until = shownAt + NUDGE_SNOOZE_MS;
    assert.equal(nudgeShouldShow(s, "/", until, shownAt + 13 * 86400000, false), false);
    assert.equal(nudgeShouldShow(s, "/", until, shownAt + 14 * 86400000, false), true);
});

test("로그인 권유 창: 저장된 값이 깨졌으면 처음부터", () => {
    assert.deepEqual(readNudgeScreens("{bad"), { n: 0, last: null });
    assert.deepEqual(readNudgeScreens(JSON.stringify({ n: -1, last: "/" })), { n: 0, last: null });
    assert.deepEqual(readNudgeScreens(JSON.stringify({ n: 2, last: "/x" })), { n: 2, last: "/x" });
});

test("로그인 권유 창 글: 보통 브라우저는 카카오·구글, 앱 안 브라우저는 카카오만", () => {
    assert.equal(LOGIN_NUDGE.title, "더 둘러보려면 로그인해 주세요");
    assert.equal(LOGIN_NUDGE.body, "고른 지역과 관심 분야의 행사를 먼저 보여 드려요.");
    assert.equal(loginSmallText("both"), "아이디와 비밀번호를 만들지 않고, 사용하던 카카오나 구글 계정으로 바로 돼요.");
    assert.equal(loginSmallText("kakao"), "아이디와 비밀번호를 만들지 않고, 사용하던 카카오 계정으로 바로 돼요.");
});

test("서버 길 값 검사: 모양이 맞는 것만 받고 검색어는 한 번 더 거른다", () => {
    assert.deepEqual(parseTrack({ t: "event", e: EV, k: "view" }), { t: "event", e: EV, k: "view" });
    assert.equal(parseTrack({ t: "event", e: "x", k: "view" }), null);
    assert.equal(parseTrack({ t: "event", e: EV, k: "like" }), null);
    assert.deepEqual(parseTrack({ t: "dwell", e: EV, b: "30_119" }), { t: "dwell", e: EV, b: "30_119" });
    assert.equal(parseTrack({ t: "dwell", e: EV, b: "99" }), null);
    assert.deepEqual(parseTrack({ t: "site", k: "pick_done", where: "부산" }), { t: "site", k: "pick_done" }, "고른 조건은 받지 않는다");
    assert.equal(parseTrack({ t: "site", k: "install_click" }), null);
    assert.deepEqual(parseTrack({ t: "member", s: 99999 }), { t: "member", s: 14400 }, "한 번에 4시간까지");
    assert.equal(parseTrack({ t: "member", s: -1 }), null);
    assert.equal(parseTrack({ t: "member", s: 10, user_id: "남의 id" }).user_id, undefined, "남의 id 는 받지 않는다");
    assert.deepEqual(parseTrack({ t: "search", q: " 연극 ", r: "김해", n: 0 }), { t: "search", q: "연극", r: "김해", n: 0 });
    assert.equal(parseTrack({ t: "search", q: "010-1234-5678", r: "", n: 0 }), null);
    assert.equal(parseTrack({ t: "search", q: "가야로 12", r: "", n: 3 }), null);
    assert.deepEqual(parseTrack({ t: "nudge", k: "close" }), { t: "nudge", k: "close" });
    assert.deepEqual(parseTrack({ t: "skip", k: "left_fast" }), { t: "skip", k: "left_fast" });
    for (const bad of [null, 1, "x", {}, { t: "other" }, { t: "skip", k: "x" }]) assert.equal(parseTrack(bad), null);
});

test("시행일을 기다리는 것은 회원 방문 기록뿐(머문 시간·검색어·권유 창·뺀 수는 바로)", () => {
    assert.equal(waitsForPolicy({ t: "member", s: 1 }), true);
    for (const b of [{ t: "dwell", e: EV, b: "lt10" }, { t: "search", q: "a", r: "", n: 1 }, { t: "nudge", k: "shown" }, { t: "skip", k: "bot_ua" }, { t: "event", e: EV, k: "view" }]) {
        assert.equal(waitsForPolicy(b), false, b.t);
    }
});

test("행사 조회 추이: 빈 날은 0 으로 채운다", () => {
    const s = dailySeries([{ day: "2026-12-22", n: 2 }, { day: "2026-12-22", n: 3 }, { day: "2026-12-24", n: 1 }], "2026-12-21", "2026-12-24");
    assert.deepEqual(s, [{ day: "2026-12-21", n: 0 }, { day: "2026-12-22", n: 5 }, { day: "2026-12-23", n: 0 }, { day: "2026-12-24", n: 1 }]);
});
