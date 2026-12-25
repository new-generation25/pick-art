// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/spaceEdit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FIELD_CASES } from "../../../../supabase/tests/space_edit_cases.mjs";
import { checkField, diffForm, fieldErrorText, formOf, openDraft, packDraft, rebase, spaceErrorText } from "../spaceEdit.ts";
import { EDIT_FACTS, EDIT_STEPS, applyEdits, buildVenueProfile, hasContent } from "../venuePublic.ts";
import { LATEST_PREVIOUS, LATEST_REVISED, SPACE_EFFECTIVE, SPACE_REVISED, spaceEditOpen } from "../privacyVersion.ts";

const at = "2026-12-25T03:00:00Z";
const base = () => ({
    kind: "갤러리", oneline: "가".repeat(83), intro: "소개 글", vary: "좌석은 행사마다 달라요.", photoPaths: ["a.jpg", "b.jpg"], entrance: 1, at: "2026.12.21",
    facts: [{ label: "주소", value: "김해시 시험로 2" }, { label: "운영 시간", value: "화–일 10:00–18:00", note: "12:00–13:00은 닫아요." }, { label: "관람료", value: "무료" }, { label: "예매", value: "현장" }, { label: "결제", value: "카드" }, { label: "전화", value: "055-123-4567", note: "평일", href: "tel:0551234567" }],
    steps: [{ title: "찾아올 때", lines: ["1층"], entrance: true }, { title: "안에서", lines: ["화장실 있음", "사진 됨"], entrance: false }], say: [{ title: "이 공간을 연 이유", text: "좋아서" }],
});
const form = p => formOf(p, EDIT_FACTS, EDIT_STEPS, n => `u/${n}`, null);

test("칸 규칙이 DB 함수와 같은 답을 낸다(같은 보기)", () => {
    for (const [k, v, want] of FIELD_CASES) assert.deepEqual(checkField(k, v), want?.error ? want : { value: want }, `${k} ${JSON.stringify(v).slice(0, 40)}`);
});

test("운영 시간 하나만 고치면 그 칸과 기준 날짜만 바뀐다", () => {
    const b = base(), p = applyEdits(b, { hours: { v: "매일 11:00–19:00\n월요일은 예약만", at } });
    assert.deepEqual(p.facts[1], { label: "운영 시간", value: "매일 11:00–19:00", note: "월요일은 예약만" });
    assert.equal(p.at, "2026.12.25");
    assert.deepEqual({ ...p, facts: 0, at: 0 }, { ...b, facts: 0, at: 0 });
    assert.deepEqual(p.facts.filter((_, i) => i !== 1), b.facts.filter((_, i) => i !== 1));
    assert.deepEqual(b, base(), "바탕을 바꾸지 않는다");
});

test("날짜는 더 나중 것. 되돌려 고친 값이 없으면 바탕 그대로", () => {
    assert.equal(applyEdits(base(), { fee: { v: "5,000원", at: "2026-12-01T00:00:00Z" } }).at, "2026.12.21");
    const b = base();
    assert.equal(applyEdits(b, {}), b);
    assert.equal(applyEdits(null, {}), null);
});

test("비운 칸은 숨고, 페이지가 장소 표의 휴관일로 다시 채우지 않게 알린다", () => {
    const p = applyEdits(base(), { closed: { v: null, at }, booking: { v: null, at }, oneline: { v: null, at }, words: { v: null, at }, come: { v: null, at } });
    assert.ok(p.hidden.includes("쉬는 날"));
    assert.ok(!p.facts.some(f => f.label === "예매"));
    assert.equal(p.oneline, null); assert.deepEqual(p.say, []);
    assert.deepEqual(p.steps[0], { title: "찾아올 때", lines: [], entrance: true }, "글을 비워도 입구 사진 자리는 남는다");
    assert.equal(formOf(p, EDIT_FACTS, EDIT_STEPS, String, "월요일").closed, "");
    assert.equal(formOf(base(), EDIT_FACTS, EDIT_STEPS, String, "월요일").closed, "월요일");
});

test("없던 칸은 제자리에, 전화는 휴대전화도, 누리집·인스타는 눌리는 칸으로", () => {
    const p = applyEdits(base(), { closed: { v: "월요일", at }, phone: { v: "010-1234-5678", at }, homepage: { v: "https://www.example.com/", at }, insta: { v: "test.hall", at } });
    assert.deepEqual(p.facts.map(f => f.label), ["주소", "운영 시간", "쉬는 날", "관람료", "예매", "결제", "누리집", "전화", "인스타그램"]);
    assert.deepEqual(p.facts.find(f => f.label === "전화"), { label: "전화", value: "010-1234-5678", note: "평일", href: "tel:01012345678" });
    assert.equal(p.facts.find(f => f.label === "누리집").value, "example.com");
    assert.equal(p.facts.find(f => f.label === "인스타그램").href, "https://www.instagram.com/test.hall/");
});

test("사진: 고른 순서와 입구, 모두 빼면 입구 자리도 없다", () => {
    const p = applyEdits(base(), { photos: { v: { names: ["c.jpg", "a.jpg"], entrance: "a.jpg" }, at } });
    assert.deepEqual([p.photoPaths, p.entrance], [["c.jpg", "a.jpg"], 1]);
    const gone = applyEdits(base(), { photos: { v: { names: ["c.jpg"], entrance: "a.jpg" }, at } });
    assert.equal(gone.entrance, null, "입구 사진이 빠졌으면 표시도 없다");
    const none = applyEdits(base(), { photos: { v: null, at } });
    assert.deepEqual([none.photoPaths, none.entrance, none.steps[0].entrance], [[], null, false]);
});

test("설문이 없던 공간도 고친 값만으로 나온다. 묶음은 정해진 순서", () => {
    const p = applyEdits(null, { after: { v: ["버스가 있어요"], at }, come: { v: ["1층"], at }, address: { v: "통영시 시험로 3", at } });
    assert.deepEqual(p.steps.map(s => s.title), ["찾아올 때", "끝나고"]);
    assert.equal(p.at, "2026.12.25"); assert.equal(p.facts.length, 1);
});

test("다듬은 표시값의 기준 날짜는 그 글을 고친 날(설문을 다시 내도 날짜만 바뀌지 않는다)", () => {
    const def = { sections: [], prefill_fields: [], types: [] }, table = { note: {}, steps: [], sentences: {}, vary_names: {} };
    const sv = { type: "gallery", answers: {}, confirm: {}, photos: [], photo_consent: false, part1_at: "2026-12-24T03:00:00Z", part2_at: null };
    assert.equal(buildVenueProfile(def, table, null, sv, { oneline: "한 줄" }, "2026-12-20T00:00:00Z").at, "2026.12.20");
    assert.equal(buildVenueProfile(def, table, null, sv, { oneline: "한 줄" }).at, "2026.12.24");
});

test("화면은 지금 보이는 값으로 채우고, 바꾼 칸만 보낸다", () => {
    const f = form(base());
    assert.equal(f.hours, "화–일 10:00–18:00\n12:00–13:00은 닫아요."); assert.equal(f.booking, "현장"); assert.equal(f.inside, "화장실 있음\n사진 됨");
    assert.deepEqual(diffForm(f, { ...f }), { changes: {}, errors: {}, photos: false });
    const d = diffForm(f, { ...f, fee: "  무료 ", closed: "월요일", inside: "화장실 있음\n\n", words: [] });
    assert.deepEqual(d.changes, { closed: "월요일", inside: ["화장실 있음"], words: null }, "띄어쓰기만 다른 칸은 보내지 않는다");
    assert.deepEqual(diffForm(f, { ...f, intro: "a@b.com" }).errors, { intro: "private_contact" });
    assert.deepEqual(diffForm(f, { ...f, oneline: f.oneline + "가" }).errors, { oneline: "too_long" });
    assert.equal(diffForm(f, { ...f, photos: [f.photos[1], f.photos[0]], entrance: 0 }).photos, true);
});

test("채운 값을 그대로 저장해도 페이지가 달라지지 않는다", () => {
    const b = base(), f = form(b), e = {};
    for (const k of ["address", "hours", "fee", "booking", "phone"]) e[k] = { v: checkField(k, f[k]).value, at };
    const plain = x => JSON.parse(JSON.stringify(x));   // 값이 없는 칸(note: undefined)은 없는 것과 같다
    assert.deepEqual(plain(applyEdits(b, e).facts), plain(b.facts));
});

test("그 사이 다른 사람이 고쳤으면 내가 바꾼 칸만 얹고, 함께 바뀐 칸을 알려 준다", () => {
    const first = form(base()), mine = { ...first, fee: "5,000원", hours: "내가 고친 시간" };
    const fresh = form(applyEdits(base(), { hours: { v: "남이 고친 시간", at }, closed: { v: "월요일", at } }));
    const r = rebase(first, mine, fresh);
    assert.deepEqual([r.form.fee, r.form.hours, r.form.closed, r.both], ["5,000원", "내가 고친 시간", "월요일", ["hours"]]);
});

test("그 사이 다른 사람이 뺀 사진은 내 목록에서도 빠지고, 입구는 그 사진을 따라간다", () => {
    const first = form(base()), [a, b] = first.photos, added = { file: {}, url: "blob:1" };
    const fresh = form(applyEdits(base(), { photos: { v: { names: ["b.jpg"], entrance: "b.jpg" }, at } }));
    const r = rebase(first, { ...first, photos: [added, a, b], entrance: 2 }, fresh);
    assert.deepEqual([r.form.photos.map(p => p.url), r.form.entrance, r.both], [["blob:1", "u/b.jpg"], 1, ["photos"]]);
    assert.equal(rebase(first, { ...first, photos: [b, a], entrance: 1 }, fresh).form.entrance, null, "입구로 고른 사진이 빠졌으면 표시도 없다");
});

test("담아 둔 글은 새 값 위에 내가 바꾼 칸만 얹고, 사진은 지금 것을 쓴다", () => {
    const first = form(base()), s = packDraft(first, { ...first, fee: "5,000원", photos: [] });
    const fresh = form(applyEdits(base(), { closed: { v: "월요일", at } })), d = openDraft(s, fresh);
    assert.deepEqual([d.form.fee, d.form.closed, d.form.photos.length, d.photos, d.both], ["5,000원", "월요일", 2, true, []]);
    for (const bad of [null, "", "{", "{}", JSON.stringify({ first: {}, now: {} }), packDraft(first, first)]) assert.equal(openDraft(bad, fresh), null);
});

test("직접 적은 칸은 «행사마다 달라요»에서 빠진다", () => {
    const b = { ...base(), varyNames: ["관람료", "촬영"], vary: "관람료, 촬영은 행사마다 달라요." };
    assert.match(applyEdits(b, { fee: { v: "무료", at } }).vary, /^촬영은 행사마다/);
    assert.equal(applyEdits({ ...b, varyNames: ["관람료"] }, { fee: { v: "무료", at } }).vary, null);
    assert.equal(applyEdits(b, { hours: { v: "매일", at } }).vary, b.vary);
});

test("모두 비운 공간은 내용이 없고, 운영자만 고친 공간은 «직접 알려 준 정보»가 아니다", () => {
    const empty = applyEdits(null, { closed: { v: null, at } });
    assert.equal(hasContent(empty), false); assert.ok(empty.hidden.includes("쉬는 날")); assert.equal(hasContent(base()), true); assert.equal(hasContent(null), false);
    const pica = applyEdits(null, { hours: { v: "매일", at, by: "pica" }, fee: { v: null, at } });
    assert.equal(pica.byPica, true); assert.equal(hasContent(pica), true);
    assert.equal(applyEdits(null, { hours: { v: "매일", at, by: "pica" }, fee: { v: "무료", at } }).byPica, undefined);
    for (const x of [applyEdits(base(), { hours: { v: "매일", at, by: "pica" } }), applyEdits(null, { hours: { v: "매일", at, by: "pica" }, fee: { v: "무료", at } })]) assert.deepEqual([x.partPica, x.byPica], [true, undefined], "섞여 있으면 따로 적는다");
    assert.equal(applyEdits(base(), { hours: { v: "매일", at } }).partPica, undefined);
    assert.equal(applyEdits(base(), { intro: { v: "글", at, by: "pica" } }).byPica, undefined); assert.equal(applyEdits(base(), { intro: { v: "글", at, by: "pica" } }).introByPica, true);
});

test("거절한 까닭을 칸 이름과 함께 말한다", () => {
    assert.match(spaceErrorText("private_contact", "intro"), /^«공간 소개» — 이메일이나 휴대전화/);
    assert.match(fieldErrorText("oneline", "too_long"), /^60자까지/);
    assert.match(spaceErrorText("stale?"), /다시 눌러/);
    for (const m of ["permission denied for function save_space_edit", "JWT expired", "login_required"]) assert.match(spaceErrorText(m), /로그인이 풀렸어요/);
    assert.match(spaceErrorText("not_allowed"), /고칠 수 있는 계정이 아니에요/);
});

test("시행일: 올리는 날 + 7일 이상이고 DB 의 space_edit_start() 와 같은 날", () => {
    assert.ok((Date.parse(SPACE_EFFECTIVE) - Date.parse(SPACE_REVISED)) / 86400000 >= 7);
    assert.ok(LATEST_REVISED >= SPACE_REVISED && (Date.parse(SPACE_EFFECTIVE) - Date.parse(LATEST_REVISED)) / 86400000 >= 7, "공간을 고칠 회원을 정하는 방법을 바꾼 판도 7일 전에 알린다");
    assert.ok(fs.existsSync(new URL(`../../app${LATEST_PREVIOUS.href}/page.tsx`, import.meta.url)));
    const sql = fs.readFileSync(new URL("../../../../supabase/migrations/20261225200000_space_edit.sql", import.meta.url), "utf8");
    assert.equal(sql.match(/FUNCTION public\.space_edit_start\(\)[\s\S]*?date '(\d{4}-\d{2}-\d{2})'/)?.[1], SPACE_EFFECTIVE);
    assert.equal(spaceEditOpen("2027-01-01", "2027-01-02"), false); assert.equal(spaceEditOpen("2027-01-02", "2027-01-02"), true); assert.equal(spaceEditOpen("2027-06-01", ""), false);
});
