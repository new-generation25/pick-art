// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/venuePublic.test.mjs
// 공간 페이지에 싣는 «공간이 알려 준 정보» 고르기 (2026-12-23)
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildVenueProfile, displayFact, food, orderPhotos, venuePhotoUrl, hasContact, pickSurvey, publicAnswers, rowTexts, topic } from "../venuePublic.ts";

const def = JSON.parse(readFileSync(new URL("../../content/venue_survey_items.json", import.meta.url), "utf8"));
const table = JSON.parse(readFileSync(new URL("../../content/venue_page_sentences.json", import.meta.url), "utf8"));
const iv = { token: "t1", handle: "@corner_theater", source: "target", target_name: "모퉁이극장", prefill: {}, no_page_note: null, revoked: false };
const sv = (o = {}) => ({ invite_token: "t1", venue_id: "v1", type: "special", answers: {}, confirm: {}, photos: [], photo_consent: false, self_name: null, self_insta: null, part1_at: "2026-12-23T01:00:00Z", part2_at: null, ...o });

// docs 원본은 작업 브랜치에만 있다. 없으면 비교를 건너뛴다
const originUrl = new URL("../../../../docs/partner/venue_page_sentences.json", import.meta.url);
const origin = existsSync(originUrl) ? readFileSync(originUrl, "utf8") : null;
test("문장 표 화면용 복사본이 docs 원본과 같다", { skip: origin === null && "docs 원본 없음" }, () => {
    assert.deepEqual(table, JSON.parse(origin));
});

test("비공개·통계 문항은 싣지 않는다 (담당자 연락처·답한 분·지역 통계 숫자·바라는 것)", () => {
    const a = { c_contact: "010-1111-2222", c_respondent: "홍길동 대표", sp_events: 30, n_operator: "개인", p_want: "홍보", c_programs: ["영화 상영"], c_publish_consent: true };
    const p = publicAnswers(def, "special", a);
    assert.deepEqual(Object.keys(p), ["c_programs"]);
});

test("소개 글·한마디는 싣는 데 동의했을 때만", () => {
    const a = { c_intro: "소개", s_oneline: "한 줄", s_story: "연 이유", sp_worry_answer: "괜찮아요", c_transit: "남포역 10분" };
    assert.deepEqual(Object.keys(publicAnswers(def, "special", a)).sort(), ["c_transit"]);
    assert.deepEqual(Object.keys(publicAnswers(def, "special", { ...a, c_publish_consent: true })).sort(), ["c_intro", "c_transit", "s_oneline", "s_story", "sp_worry_answer"]);
});

test("사진: 사용 동의가 있을 때만. 고른 순서·대표·입구가 있으면 그대로, 없으면 첫 사진이 대표이고 입구 표시 없음(12/23)", () => {
    const base = { answers: { c_parking: "주차 공간 없음" }, photos: ["a/entr.jpg", "a/in.jpg", "a/desk.jpg"] };
    assert.deepEqual(buildVenueProfile(def, table, iv, sv(base)).photoPaths, []);
    const p0 = buildVenueProfile(def, table, iv, sv({ ...base, photo_consent: true }));
    assert.deepEqual([p0.photoPaths, p0.entrance], [["a/entr.jpg", "a/in.jpg", "a/desk.jpg"], null]);
    const p = buildVenueProfile(def, table, iv, sv({ ...base, photo_consent: true, photo_meta: { cover: 1, entrance: 0, order: [1, 2, 0] } }));
    assert.deepEqual(p.photoPaths, ["a/in.jpg", "a/desk.jpg", "a/entr.jpg"]);
    assert.equal(p.entrance, 2);
    assert.equal(p.steps.find(s => s.title === "찾아올 때").entrance, true);
    assert.deepEqual(orderPhotos({ photos: base.photos, photo_consent: true, photo_meta: { cover: 2 } }).photoPaths, ["a/desk.jpg", "a/entr.jpg", "a/in.jpg"]);
    assert.deepEqual(orderPhotos({ photos: base.photos, photo_consent: true, photo_meta: { order: [9, 1] } }).photoPaths, ["a/in.jpg"], "없는 자리는 버린다");
});

test("기타: public 표시가 있는 것만 기본 정보 끝에(12/23 모퉁이극장)", () => {
    const p = buildVenueProfile(def, table, iv, sv({ answers: { c_parking: "주차 공간 없음" }, extra: [{ label: "대관료", value: "별도 문의", public: true }, { label: "메모", value: "비공개" }, { label: "연락", value: "010-1234-5678", public: true }] }));
    assert.ok(p.facts.some(f => f.label === "대관료" && f.value === "별도 문의"));
    assert.ok(!p.facts.some(f => f.label === "메모"));
    assert.ok(!p.facts.some(f => f.label === "연락"), "휴대전화 같은 연락처는 싣지 않는다");
});

test("고친 값이 미리 찾은 값보다 앞서고, 모르겠어요·확인 필요 메모·연락처가 든 값은 싣지 않는다", () => {
    const prefill = {
        address: { value: "부산 중구 광복중앙로 13 4층" }, hours: { value: "10:00–20:00", note: "2024년 기준 — 확인 필요" },
        booking: { value: "디트릭스 온라인, 전화 051-256-1895" }, transit: { value: "남포역에서 5~10분" }, parking: { value: "근처 유료 주차장" },
    };
    const confirm = {
        address: { status: "corrected", value: "부산 중구 광복중앙로 13 3층" }, hours: { status: "confirmed" }, booking: { status: "confirmed" },
        transit: { status: "unknown" }, parking: { status: "confirmed" },
    };
    const r = rowTexts(def, "special", prefill, confirm);
    assert.equal(r.text.get("address"), "부산 중구 광복중앙로 13 3층");
    assert.equal(r.text.has("hours"), false);
    assert.equal(r.text.has("booking"), false);
    assert.equal(r.text.has("transit"), false);
    assert.equal(r.unknown.has("transit"), true);
    const p = buildVenueProfile(def, table, { ...iv, prefill }, sv({ confirm, answers: { c_floor: "2층 이상" } }));
    assert.equal(p.facts[0].label, "주소");
    assert.equal(p.facts[0].value, "부산 중구 광복중앙로 13 3층");
    // 12/23: 다듬은 표시값이 없으면 미리 찾은(조사한) 글 값은 «맞아요»를 눌렀어도 싣지 않는다 — 조사 메모 모양이 그대로 나왔다
    assert.ok(!p.steps.some(st => st.lines.some(l => l.includes("근처 유료 주차장"))), "표시값 없이 미리 찾은 글 값은 싣지 않는다");
});

test("조사한 사람이 붙인 말(못 찾음·확인 필요)이 든 값은 맞다고 눌렀어도 싣지 않는다", () => {
    const r = rowTexts(def, "gallery", { hours: { value: "11:00~17:00 — 상시 운영시간은 못 찾음" } }, { hours: { status: "confirmed" } });
    assert.equal(r.text.has("hours"), false);
});

test("입구 글에 층이 있으면 «1층에 있어요»를 겹쳐 싣지 않는다", () => {
    const p = buildVenueProfile(def, table, iv, sv({ type: "gallery", answers: { c_entrance: "1층 정문", c_elevator: "1층이라 필요 없음", g_walkin: "네, 누구나" } }));
    assert.deepEqual(p.steps[0].lines, ["1층 정문"]);
});

test("공간이 직접 답한 값이 확인한 «찾은 값»보다 앞선다", () => {
    const prefill = { parking: { value: "근처 유료 주차장" } };
    const p = buildVenueProfile(def, table, { ...iv, prefill }, sv({ confirm: { parking: { status: "confirmed" } }, answers: { c_parking: "주차 공간 없음" } }));
    assert.deepEqual(p.steps[0].lines, ["주차할 곳이 없어요."]);
});

test("문장 표: 입구 글이 있으면 층 문장을 빼고, 계단이 나오면 «엘리베이터 없음»도 뺀다. 행사마다 다른 것은 한 줄로", () => {
    const a = { c_floor: "2층 이상", c_entrance: "부산은행 입구 안쪽 계단으로 3층", c_elevator: "없음(계단만)", c_wheelchair: "어려움", c_kids: "행사마다 다름", x_fee: "행사마다 다름", x_late: "들어갈 수 있음" };
    const p = buildVenueProfile(def, table, iv, sv({ answers: a }));
    assert.deepEqual(p.steps[0].lines, ["부산은행 입구 안쪽 계단으로 3층", "휠체어로 들어가기는 어려워요."]);
    assert.deepEqual(p.steps[1].lines, ["행사가 시작된 뒤에도 들어갈 수 있어요."]);
    assert.equal(p.vary, "관람료, 아이 입장은 행사마다 달라요. 보러 갈 행사의 안내를 확인해 주세요.");
});

test("답이 null 인 선택지는 문장을 만들지 않는다 (오프닝 열지 않음)", () => {
    const p = buildVenueProfile(def, table, iv, sv({ type: "gallery", answers: { g_opening: "열지 않음", g_walkin: "네, 누구나" } }));
    assert.deepEqual(p.steps.map(s => s.lines), [["문이 열린 시간에는 누구나 그냥 들어가도 돼요."]]);
});

test("음료·음식 문장", () => {
    assert.deepEqual(food(["안에서 사서 마실 수 있음", "음료·음식 모두 들고 들어올 수 없음"]), ["음료는 안에서 사서 마실 수 있고, 밖에서 산 것은 들고 들어갈 수 없어요."]);
    assert.deepEqual(food(["뚜껑 있는 음료는 들고 들어와도 됨", "음식은 들고 들어올 수 없음"]), ["뚜껑 있는 음료는 들고 들어가도 돼요. 음식은 안 돼요."]);
    assert.deepEqual(food(["안에서 사서 마실 수 있음"]), ["음료를 안에서 사서 마실 수 있어요."]);
});

test("기본 정보: 전화는 공개 전화번호 문항만 tel: 로, 누리집·인스타는 새 창 링크, 여러 개 고른 답 정리", () => {
    const a = { c_phone_public: "051-256-1895", c_booking_url: "https://brickhall.co.kr", c_payment: ["계좌이체", "현장 결제 없음", "현금"], t_discount: ["학생·청소년", "공연마다 다름"], m_capacity: 60 };
    const p = buildVenueProfile(def, table, { ...iv, handle: "@bley_hall_" }, sv({ type: "live_club", answers: a }));
    const f = Object.fromEntries(p.facts.map(x => [x.label, x]));
    assert.deepEqual(f["전화"], { label: "전화", value: "051-256-1895", href: "tel:0512561895" });
    assert.equal(f["예약 안내"].href, "https://brickhall.co.kr");
    assert.equal(f["예약 안내"].external, true);
    assert.equal(f["결제"].value, "계좌이체, 현금");
    assert.equal(f["할인"].value, "학생·청소년 (공연마다 다름)");
    assert.equal(f["수용 인원"].value, "60명");
    assert.equal(f["인스타그램"].href, "https://www.instagram.com/bley_hall_/");
    assert.equal(p.facts.at(-1).label, "인스타그램");
});

test("연락처가 든 글 알아보기", () => {
    assert.equal(hasContact("공연·대관 문의 전화 010-3285-3207 또는 인스타 DM"), true);
    assert.equal(hasContact("협업 제안 nestoryent@gmail.com"), true);
    assert.equal(hasContact("문의 01032853207"), true);
    assert.equal(hasContact("09:00-22:00, 2026-12-18 조회, 성인 8,000원"), false);
});

test("실을 응답 고르기: 시험·회수 빼고 최근 것, 페이지를 원하지 않으면 없음", () => {
    const test1 = { ...iv, token: "t0", source: "test", target_name: "시험공간" };
    const s0 = sv({ invite_token: "t0", part1_at: "2026-12-24T00:00:00Z" });
    const s1 = sv();
    assert.equal(pickSurvey([iv, test1], [s0, s1]).survey, s1);
    assert.equal(pickSurvey([iv], [sv({ invite_token: null, self_name: "ㅇ" })]), null);
    assert.equal(pickSurvey([{ ...iv, revoked: true }], [s1]), null);
    assert.equal(pickSurvey([{ ...iv, no_page_note: "12/20 DM: 페이지 원하지 않음" }], [s1]), null);
    assert.equal(pickSurvey([iv], [sv({ part1_at: null })]), null);
});

test("주소·인스타만 있으면 싣지 않는다", () => {
    assert.equal(buildVenueProfile(def, table, { ...iv, prefill: { address: { value: "부산 중구" } } }, sv({ confirm: { address: { status: "confirmed" } } })), null);
});

test("은/는", () => {
    assert.equal(topic("아이 입장"), "은");
    assert.equal(topic("촬영"), "은");
    assert.equal(topic("자리"), "는");
});

test("DB 함수 public_venue_profile 의 공개 문항 목록이 문항 파일과 같다(문항이 바뀌면 함수도 다시 만든다)", () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261224030000_venue_page_text.sql", import.meta.url), "utf8");
    const arrays = [...sql.matchAll(/ARRAY\[([^\]]*)\]::text\[\]/g)].map(m => m[1].split(",").map(x => x.trim().replace(/^'|'$/g, "")).sort());
    const open = [], story = [];
    for (const s of def.sections) for (const it of s.items) {
        if (it.publish !== "public" || it.kind === "photo") continue;
        (it.kind === "text" && (s.id === "intro" || s.id === "story" || s.part === 2) ? story : open).push(it.id);
    }
    const o = [...new Set(open)].sort(), st = [...new Set(story)].filter(x => !o.includes(x)).sort();
    assert.deepEqual(arrays[0], o, "공개 문항");
    assert.deepEqual(arrays[1], st, "동의가 있어야 싣는 글 문항");
});

test("사진에 설문 링크 토큰이 새지 않는다: 함수는 공개 사본(public_photos)만, 주소는 무작위 이름만(12/23)", () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261224030000_venue_page_text.sql", import.meta.url), "utf8");
    const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.public_venue_profile"));
    assert.match(fn, /'photos', CASE WHEN sv\.photo_consent THEN coalesce\(to_jsonb\(sv\.public_photos\)/);
    assert.doesNotMatch(fn, /to_jsonb\(sv\.photos\)/, "원본 경로(<설문 토큰>/<파일>)를 돌려주지 않는다");
    assert.doesNotMatch(fn, /'token', (inv\.)?token\b/, "초대 토큰을 돌려주지 않는다");
    assert.equal(venuePhotoUrl("Zd5OcanVRr-q2VmY.jpg", "https://x.supabase.co"), "https://x.supabase.co/storage/v1/object/public/venue-photos/Zd5OcanVRr-q2VmY.jpg");
    assert.equal(venuePhotoUrl("UUku4t/mxzz9tap0t8qo2.jpg", "https://x"), "", "원본 경로 모양은 쓰지 않는다");
});

test("다듬은 표시값이 있으면 그것을 싣는다: 전화 tel·인스타·누리집 링크, 메모, 기타는 겹치지 않음(12/23)", () => {
    const display = { kind: "문화공간", oneline: "한 줄", intro: "소개", facts: [{ label: "관람료", value: "일반 8,000원", note: "상영작 기준" }, { label: "전화", value: "051-256-1895" }, { label: "누리집", value: "brickhall.co.kr" }, { label: "인스타그램", value: "@corner_theater" }, { label: "연락", value: "010-1234-5678" }],
        steps: [{ title: "찾아올 때", lines: ["남포역 1번 출구에서 10분"] }], varies: ["아이 입장"], words: [{ title: "처음 온 분이 가장 많이 묻는 말: 화장실이 어디에요?", text: "같은 층" }] };
    const p = buildVenueProfile(def, table, iv, sv({ answers: { s_oneline: "설문 한 줄" }, extra: [{ label: "대관료", value: "별도 문의", public: true }] }), display);
    assert.equal(p.oneline, "한 줄");
    assert.deepEqual(p.facts.map(f => f.label), ["관람료", "전화", "누리집", "인스타그램"], "휴대전화 칸은 빼고, 기타 줄은 겹쳐 싣지 않는다");
    assert.equal(p.facts[0].note, "상영작 기준");
    assert.equal(p.facts[1].href, "tel:0512561895");
    assert.equal(p.facts[2].href, "https://brickhall.co.kr");
    assert.match(p.vary, /^아이 입장은 행사마다 달라요/);
    assert.equal(p.say[0].text, "같은 층");
    assert.equal(displayFact({ label: "메일", value: "a@b.com" }), null);
});
