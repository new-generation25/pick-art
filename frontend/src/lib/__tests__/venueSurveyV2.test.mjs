// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/venueSurveyV2.test.mjs
// 공간 안내 설문 v2(판 2026-12-19): 개요 한 장(confirm_ui)·문항 고르기·검사·보낼 값
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
    TYPE_IDS, buildConfirm, buildPayload, checkPart, coveredIds, fixesFromConfirm, prefillRows, questionSections, rowGroups, serverErrorV2, typeFromAnswer, typeOption,
} from "../venueSurveyV2.ts";

const copy = readFileSync(new URL("../../content/venue_survey_items.json", import.meta.url), "utf8");
// docs 원본은 작업 브랜치에만 있다(main 에는 화면용 복사본만). 없으면 비교를 건너뛴다.
const originUrl = new URL("../../../../docs/partner/venue_survey_items.json", import.meta.url);
const origin = existsSync(originUrl) ? readFileSync(originUrl, "utf8") : null;
const def = JSON.parse(copy);
const ids = (secs) => secs.flatMap(s => s.items.map(i => i.id));

// 사전조사 값 모양(venue_survey_invites.prefill) — 값은 시험용
const prefill = {
    address: { value: "부산 수영구 광남로 1", kind: "공식" },
    ticket_pickup: { value: "현장 매표소에서 이름 확인", kind: "예매처" },
    seats_or_capacity: { value: "80석", kind: "KOPIS" },
    operator: { value: "극단 시험", kind: "공식" },
    open_year: { value: "2015", kind: "기사" },
    empty: { value: "" },
};

test("화면용 복사본이 docs 원본과 같다", { skip: origin === null && "docs 원본 없음" }, () => {
    assert.deepEqual(JSON.parse(copy), JSON.parse(origin));
});

test("화면의 문항이 모두 서버 문항표 마이그레이션에 있다(없으면 답을 적은 사람의 제출이 통째로 거절된다, 12/24 c_phone_public)", () => {
    const dir = new URL("../../../../supabase/migrations/", import.meta.url);
    const sql = readdirSync(dir).filter(f => f.endsWith(".sql")).map(f => readFileSync(new URL(f, dir), "utf8")).filter(t => t.includes("INSERT INTO public.venue_survey_items_v2")).join("\n");
    assert.deepEqual(ids(def.sections).filter(id => !sql.includes(`\n('${id}', `)), []);
});

test("판 2026-12-19b, 유형 7개, 유형 보기 ↔ 유형 id", () => {
    assert.equal(def.version, "2026-12-19b");
    assert.deepEqual(def.types.map(t => t.id), TYPE_IDS);
    for (const t of TYPE_IDS) assert.equal(typeFromAnswer(def, typeOption(def, t)), t);
    assert.equal(typeFromAnswer(def, "없는 값"), null);
});

test("개요 줄: 1부에는 찾아오기·예약·입장·공간 묶음, 2부 칸(운영 주체·문 연 해)은 2부에만", () => {
    const r1 = prefillRows(def, prefill, "theater", 1);
    assert.deepEqual(r1.map(r => r.key).sort(), ["address", "seats_or_capacity", "ticket_pickup"]);
    assert.deepEqual(rowGroups(def, r1).map(g => g.label), ["찾아오기", "예약·입장", "공간"]);
    const r2 = prefillRows(def, prefill, "theater", 2).map(r => r.key);
    assert.ok(r2.includes("operator") && r2.includes("open_year"));
    assert.ok(!r2.includes("address"));
    // 예매처에서 온 공연 단위 값만 «공연마다 달라요»
    assert.equal(r1.find(r => r.key === "ticket_pickup").perShow, true);
    assert.equal(r1.find(r => r.key === "seats_or_capacity").perShow, false);
    assert.deepEqual(prefillRows(def, null, "theater", 1), []);
});

test("줄이 맡은 문항은 아래 빈칸 질문에서 빠진다", () => {
    const rows = prefillRows(def, prefill, "theater", 1);
    const q = ids(questionSections(def, 1, "theater", { c_type: typeOption(def, "theater") }, coveredIds(rows)));
    assert.ok(!q.includes("t_ticket"));
    assert.ok(!q.includes("t_seats"));
    assert.ok(ids(questionSections(def, 1, "theater", {}, new Set())).includes("t_ticket"));
});

test("1부: «위 내용이 맞아요»가 필수, 고치기로 연 문항은 비우면 안 된다", () => {
    const rows = prefillRows(def, prefill, "theater", 1);
    const a = { c_type: typeOption(def, "theater") };
    const e0 = checkPart(def, 1, "theater", a, { rows, fixes: {}, allOk: false }).map(e => e.id);
    assert.ok(e0.includes("card-summary"));
    assert.ok(!e0.includes("t_ticket"));
    const e1 = checkPart(def, 1, "theater", a, { rows, fixes: { ticket_pickup: { status: "corrected" } }, allOk: true }).map(e => e.id);
    assert.ok(!e1.includes("card-summary"));
    assert.ok(e1.includes("t_ticket"));
    // 문항이 없는 줄(주소)을 고치면 글을 적어야 한다
    const e2 = checkPart(def, 1, "theater", a, { rows, fixes: { address: { status: "corrected", value: " " } }, allOk: true }).map(e => e.id);
    assert.ok(e2.includes("card-address"));
    // «이 줄은 모르겠어요»는 문항을 열지 않는다
    const e3 = checkPart(def, 1, "theater", a, { rows, fixes: { ticket_pickup: { status: "unknown" } }, allOk: true }).map(e => e.id);
    assert.ok(!e3.includes("t_ticket"));
});

test("공용 링크: 이름·주소 필수, 유형을 골라야 한다", () => {
    const e = checkPart(def, 1, null, {}, { venue: { name: "", address: "" } }).map(e => e.id);
    assert.ok(e.includes("v_name") && e.includes("v_address") && e.includes("c_type"));
});

test("유형을 안 고르면 c_type 오류는 한 번만(«공간 유형을 골라 주세요»)", () => {
    const e = checkPart(def, 1, null, {}, {}).filter(x => x.id === "c_type");
    assert.equal(e.length, 1);
    assert.equal(e[0].msg, "공간 유형을 골라 주세요.");
});

test("c_kids 는 라이브클럽·재즈바에서 안 보인다", () => {
    const show = (t) => ids(questionSections(def, 1, t, { c_type: typeOption(def, t) }, new Set())).includes("c_kids");
    assert.equal(show("theater"), true);
    assert.equal(show("live_club"), false);
    assert.equal(show("music_bar"), false);
});

test("확인 상태: 맞아요를 누르면 고치지 않은 줄은 confirmed, 문항 없는 줄은 고친 글을 함께", () => {
    const rows = prefillRows(def, prefill, "theater", 1);
    const c = buildConfirm(rows, { ticket_pickup: { status: "varies" }, address: { status: "corrected", value: "부산 수영구 광남로 2" } }, true);
    assert.deepEqual(c.ticket_pickup, { status: "varies" });
    assert.deepEqual(c.address, { status: "corrected", value: "부산 수영구 광남로 2" });
    assert.deepEqual(c.seats_or_capacity, { status: "confirmed" });
    assert.deepEqual(buildConfirm(rows, {}, false), {});
});

test("보낼 값: 줄이 맡은 문항은 고쳤을 때만, 숫자는 숫자로", () => {
    const rows = prefillRows(def, prefill, "theater", 1);
    const a = { c_type: typeOption(def, "theater"), t_seats: "80", t_ticket: "현장 매표소" };
    const p0 = buildPayload(def, 1, "theater", a, rows, {});
    assert.equal(p0.t_seats, undefined);
    assert.equal(p0.t_ticket, undefined);
    const p1 = buildPayload(def, 1, "theater", a, rows, { seats_or_capacity: { status: "corrected" } });
    assert.equal(p1.t_seats, 80);
});

test("저장한 줄 확인 상태 → 고치기 상태(이어서 고칠 때)", () => {
    const { fixes, allOk } = fixesFromConfirm({ address: { status: "confirmed" }, ticket_pickup: { status: "corrected" }, hours: { status: "unknown" }, x: { status: "corrected", value: "새 값" } });
    assert.equal(allOk, true);
    assert.deepEqual(fixes, { ticket_pickup: { status: "corrected" }, hours: { status: "unknown" }, x: { status: "corrected", value: "새 값" } });
    assert.deepEqual(fixesFromConfirm(null), { fixes: {}, allOk: false });
    // 저장했다 다시 읽어도 같은 확인 상태가 나온다
    const conf = buildConfirm([{ key: "a", label: "", field: { value: "v" }, items: [], perShow: false }, { key: "b", label: "", field: { value: "v" }, items: ["t_ticket"], perShow: false }],
        { b: { status: "unknown" } }, true);
    assert.deepEqual(fixesFromConfirm(conf), { fixes: { b: { status: "unknown" } }, allOk: true });
});

test("서버 오류 글: 형식 오류는 그 칸을 가리킨다", () => {
    assert.equal(serverErrorV2("bad_value:t_ticket").field, "t_ticket");
    assert.equal(serverErrorV2("contact_required").field, "c_contact");
    assert.match(serverErrorV2("invalid_token").error, /링크/);
    assert.match(serverErrorV2("bad_photos").error, /사진/);
    assert.match(serverErrorV2("???").error, /보내지 못했어요/);
});

test("고친 줄은 연결 문항이 있어도 글칸 값을 남기고, 글칸만 적어도 보낼 수 있다(12/23 봄날의책방·모퉁이극장)", () => {
    const row = { key: "b", label: "관람료", field: { value: "8,000원" }, items: ["t_ticket"], perShow: false };
    const fx = { b: { status: "corrected", value: "조조·경로 5,000원" } };
    assert.deepEqual(buildConfirm([row], fx, true).b, { status: "corrected", value: "조조·경로 5,000원" });
    const a = { c_type: typeOption(def, "theater") };
    const errs = checkPart(def, 1, "theater", a, { rows: [row], fixes: fx, allOk: true }).map(e => e.id);
    assert.ok(!errs.includes("t_ticket"), "글칸을 적었으면 연결 문항은 꼭 답하지 않아도 된다");
    assert.ok(!errs.includes("card-b"));
    const long = checkPart(def, 1, "theater", a, { rows: [row], fixes: { b: { status: "corrected", value: "가".repeat(301) } }, allOk: true });
    assert.ok(long.some(e => e.id === "card-b" && /300자/.test(e.msg)), "300자를 넘으면 자르지 않고 알린다");
});

test("공개 전화번호는 숫자·- 로만(12/23)", () => {
    const a = { c_type: typeOption(def, "theater") };
    const ids = (v) => checkPart(def, 1, "theater", { ...a, c_phone_public: v }).map(e => e.id);
    assert.ok(!ids("051-256-1895").includes("c_phone_public"));
    assert.ok(ids("문의는 DM").includes("c_phone_public"));
    assert.ok(ids("123").includes("c_phone_public"));
});
