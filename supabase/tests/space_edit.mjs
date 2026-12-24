// 공간 고치기 규칙 시험 (specs/036). 운영 DB 를 쓰지 않는다: 메모리에서 도는 Postgres(PGlite)에 migration 을 그대로 적용한다.
// 실행: node supabase/tests/space_edit.mjs <@electric-sql/pglite 가 있는 폴더>
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { ADMIN, OWNER, PARTNER, STRANGER, NAMESAKE, V, open } from "./space_edit_db.mjs";
import { FIELD_CASES } from "./space_edit_cases.mjs";

const { db, as, rpc, setStart } = await open(process.argv[2]);
let n = 0; const ok = (name, v) => { assert.ok(v, name); n++; console.log("✔", name); };
const err = async (p, msg) => { const r = await p; return !!r.error && r.error.message.includes(msg); };
const edits = async v => (await rpc("", "public_space_edits", v)).value;

await setStart("2999-01-01");
ok("시행일 전: 협약한 공간도 아직 못 고친다", (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "before" && await err(rpc(PARTNER, "save_space_edit", V.hall, 0, { hours: "x" }), "not_allowed"));
ok("시행일 전: 관리자는 쓸 수 있다", (await rpc(ADMIN, "open_space_edit", V.hall)).value.state === "edit");
await setStart("2020-01-01");

// ── 권한
ok("비로그인은 열거나 저장할 수 없다", await err(rpc("", "open_space_edit", V.hall), "permission denied") && await err(rpc("", "save_space_edit", V.hall, 0, { hours: "x" }), "permission denied"));
ok("협약하지 않은 회원은 신청 화면", (await rpc(STRANGER, "open_space_edit", V.hall)).value.state === "ask");
ok("권한 없는 회원의 저장은 거절", await err(rpc(STRANGER, "save_space_edit", V.hall, 0, { hours: "x" }), "not_allowed"));
ok("이름만 같고 계정이 다른 협약으로는 권한이 생기지 않는다", (await rpc(NAMESAKE, "open_space_edit", V.hall)).value.state === "ask");
ok("공간이 스스로 적어 낸 초대의 계정으로는 권한이 생기지 않는다", (await rpc(PARTNER, "open_space_edit", V.self)).value.state === "ask");
const deal = async uid => (await db.query("SELECT id FROM partner_agreements WHERE user_id = $1", [uid])).rows[0].id, dp = await deal(PARTNER);
ok("협약이 확인됐어도 운영자가 계정을 확인하지 않았으면 신청 화면", (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "ask");
await rpc(PARTNER, "ask_space_link", V.hall);
{
    const p = (await rpc(ADMIN, "admin_space_board")).value.partners;
    ok("관리자에게 계정을 확인할 협약이 나온다(신청 중·계정이 다른 협약은 없다)", p.length === 1 && p[0].id === dp && p[0].venue_id === V.hall && p[0].handle === "test.hall" && p[0].ok === null && p[0].editor === null);
    ok("확인할 협약과 신청이 관리자 숫자에 든다", (await rpc(ADMIN, "admin_space_todo")).value.count === 2);
    ok("협약 계정 확인은 관리자만, 화면에 보인 계정과 같을 때만", await err(rpc(PARTNER, "admin_space_partner", dp, "test.hall", true), "admin_only") && await err(rpc(ADMIN, "admin_space_partner", dp, "other_space", true), "handle_changed") && await err(rpc(ADMIN, "admin_space_partner", await deal(STRANGER), "test.hall", true), "handle_changed"));
    await db.query("UPDATE partner_agreements SET official_url = 'https://my.example/?from=instagram.com/other_space' WHERE user_id = $1", [PARTNER]);
    ok("내 누리집 주소 뒤에 붙인 남의 계정은 읽지 않는다", (await rpc(ADMIN, "admin_space_board")).value.partners.length === 0 && await err(rpc(ADMIN, "admin_space_partner", dp, "other_space", true), "handle_changed"));
    await db.query("UPDATE partner_agreements SET official_url = 'https://www.instagram.com/test.hall/' WHERE user_id = $1", [PARTNER]);
    await rpc(ADMIN, "admin_space_partner", dp, "test.hall", false);
    ok("«아닙니다»라고 답하면 할 일에서 빠지고 신청 화면 그대로", (await rpc(ADMIN, "admin_space_todo")).value.count === 1 && (await rpc(ADMIN, "admin_space_board")).value.partners[0].ok === false && (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "ask");
    ok("관리자가 계정을 확인한다", !(await rpc(ADMIN, "admin_space_partner", dp, "test.hall", true)).error && (await rpc(ADMIN, "admin_space_board")).value.partners[0].ok === true);
}
ok("운영자가 확인한 협약의 계정은 바로 열린다", (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "edit" && (await rpc(ADMIN, "admin_space_todo")).value.count === 0);
ok("다른 공간은 열리지도 저장되지도 않는다", (await rpc(PARTNER, "open_space_edit", V.other)).value.state === "ask" && await err(rpc(PARTNER, "save_space_edit", V.other, 0, { hours: "x" }), "not_allowed"));
for (const t of ["space_editors", "space_requests", "space_links", "space_page_edits", "space_edits", "space_photos"]) {
    ok(`${t}: 회원·비로그인이 직접 읽거나 쓸 수 없다`, (await as(PARTNER, `SELECT * FROM ${t}`)).rows.length === 0 && (await as("", `SELECT * FROM ${t}`)).error?.code === "42501"
        && (await as(PARTNER, `DELETE FROM ${t}`)).error?.code === "42501" && (await as(PARTNER, `INSERT INTO ${t} DEFAULT VALUES`)).error?.code === "42501");
}
const inner = (await db.query("SELECT p.oid::regprocedure::text f FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_space%' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))")).rows;
ok("안에서만 쓰는 함수는 밖에서 부를 수 없다", inner.length === 0);
const anonOk = (await db.query("SELECT proname FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND proname ~ 'space' AND has_function_privilege('anon', p.oid, 'EXECUTE') ORDER BY 1")).rows.map(r => r.proname);
ok("비로그인이 부를 수 있는 것은 공개 읽기 셋뿐", anonOk.join() === "public_space_edits,public_space_list,space_link_state");
for (const [f, ...a] of [["admin_space_board"], ["admin_space_todo"], ["admin_space_link", V.hall, null, null], ["admin_space_revert", 1], ["admin_space_seen", V.hall, 1], ["admin_space_partner", V.hall, "x", true], ["admin_space_editor_off", V.hall], ["admin_space_link_off", V.hall], ["admin_space_request_close", V.hall, "taken"]])
    ok(`${f}: 관리자만`, await err(rpc(PARTNER, f, ...a), "admin_only"));

// ── 저장
let r = await rpc(PARTNER, "save_space_edit", V.hall, 0, { hours: "화–일 10:00–18:00" });
ok("저장하면 판 번호가 오르고 공개 읽기에 나온다", r.value.rev === 1 && r.value.saved === 1 && (await edits(V.hall)).data.hours.v === "화–일 10:00–18:00");
ok("누가 고쳤는지는 공개 읽기에 없다", !JSON.stringify(await edits(V.hall)).includes(PARTNER));
ok("그 사이 바뀌었으면 stale", await err(rpc(PARTNER, "save_space_edit", V.hall, 0, { fee: "무료" }), "stale"));
ok("같은 값이면 기록하지 않는다", (await rpc(PARTNER, "save_space_edit", V.hall, 1, { hours: "화–일  10:00–18:00 " })).value.saved === 0);
r = await rpc(PARTNER, "save_space_edit", V.hall, 1, { hours: "매일 10:00–20:00", closed: "" });
ok("비우면 숨김으로 남는다", (await edits(V.hall)).data.closed.v === null && "closed" in (await edits(V.hall)).data);
ok("모르는 칸·모양이 틀린 것은 거절", await err(rpc(PARTNER, "save_space_edit", V.hall, 2, { name: "새 이름" }), "bad_field") && await err(rpc(PARTNER, "save_space_edit", V.hall, 2, []), "bad_value") && await err(rpc(PARTNER, "save_space_edit", V.hall, 2, {}), "bad_value"));
for (const [k, v, want] of FIELD_CASES) {
    const x = await db.query("SELECT _space_clean($1, $2::jsonb) v", [k, JSON.stringify(v)]).then(q => ({ v: q.rows[0].v }), e => ({ e: e.message, d: e.detail }));
    ok(`칸 규칙 ${k} ${JSON.stringify(v).slice(0, 44)}`, want?.error ? x.e === want.error && x.d === k : !x.e && isDeepStrictEqual(x.v, want));
}

// ── 되돌리기
const log = (await rpc(ADMIN, "admin_space_board")).value.edits;
ok("기록에 전 값과 새 값이 남는다", log.length === 2 && log[0].changes.find(c => c.k === "hours").old.v === "화–일 10:00–18:00" && log[1].changes[0].old === null);
ok("뒤에 또 고친 것이 있으면 먼저 것은 되돌리지 못한다", await err(rpc(ADMIN, "admin_space_revert", log[1].id), "changed_since"));
const at1 = log[1].changes[0].new.at;
ok("되돌리면 전 값과 전 날짜가 나온다", !(await rpc(ADMIN, "admin_space_revert", log[0].id)).error && (await edits(V.hall)).data.hours.v === "화–일 10:00–18:00" && (await edits(V.hall)).data.hours.at === at1 && !("closed" in (await edits(V.hall)).data));
ok("이어서 처음 것도 되돌리면 고친 값이 없다", !(await rpc(ADMIN, "admin_space_revert", log[1].id)).error && JSON.stringify((await edits(V.hall)).data) === "{}");
ok("되돌린 것을 다시 되돌릴 수 있다", !(await rpc(ADMIN, "admin_space_revert", (await rpc(ADMIN, "admin_space_board")).value.edits[0].id)).error && (await edits(V.hall)).data.hours.v === "화–일 10:00–18:00");
ok("아직 보지 않은 고침이 관리자 숫자에 나오고, 봤다고 하면 빠진다", await (async () => { await rpc(PARTNER, "save_space_edit", V.hall, 5, { fee: "무료" }); const a = (await rpc(ADMIN, "admin_space_todo")).value.count; const last = (await rpc(ADMIN, "admin_space_board")).value.edits[0].id;
    await rpc(PARTNER, "save_space_edit", V.hall, 6, { fee: "무료예요" }); await rpc(ADMIN, "admin_space_seen", V.hall, last); const mid = (await rpc(ADMIN, "admin_space_todo")).value.count;   // 화면을 연 뒤 새로 고친 것은 남는다
    await rpc(ADMIN, "admin_space_seen", V.hall, last + 1); return a === 1 && mid === 1 && (await rpc(ADMIN, "admin_space_todo")).value.count === 0; })());

// ── 협약 철회·권한 끊기
await db.query("UPDATE partner_agreements SET withdraw_requested_at = now() WHERE user_id = $1", [PARTNER]);
ok("협약을 거두면 협약으로 얻은 권한도 멈춘다", await err(rpc(PARTNER, "save_space_edit", V.hall, 7, { fee: "유료" }), "not_allowed"));
await db.query("UPDATE partner_agreements SET withdraw_requested_at = NULL WHERE user_id = $1", [PARTNER]);
await rpc(ADMIN, "admin_space_partner", dp, "test.hall", false);
ok("계정이 아니라고 바꾸면 협약으로 얻은 권한이 멈춘다", await err(rpc(PARTNER, "save_space_edit", V.hall, 7, { fee: "유료" }), "not_allowed") && (await rpc(ADMIN, "admin_space_board")).value.editors[0].ok === false);
await rpc(ADMIN, "admin_space_partner", dp, "test.hall", true);
await db.query("UPDATE partner_agreements SET insta_handle = 'changed_acct' WHERE user_id = $1", [PARTNER]);
ok("협약의 계정이 바뀌면 전에 한 확인은 효력이 없다", (await rpc(PARTNER, "can_edit_space", V.hall)).value === false);
await db.query("UPDATE partner_agreements SET insta_handle = NULL WHERE user_id = $1", [PARTNER]);
const ed = (await rpc(ADMIN, "admin_space_board")).value.editors.find(e => e.venue_id === V.hall);
await rpc(ADMIN, "admin_space_editor_off", ed.id);
await db.query("DELETE FROM space_partner_handles");
ok("권한을 끊은 회원은 «끊음»으로 나오고 다시 묻지 않는다", (await rpc(ADMIN, "admin_space_board")).value.partners[0].editor === "cut" && (await rpc(ADMIN, "admin_space_todo")).value.count === 0);
await rpc(ADMIN, "admin_space_partner", dp, "test.hall", true);
ok("운영자가 끊은 권한은 협약으로 되살아나지 않는다", (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "ask");

// ── 신청과 링크
ok("신청할 때 보낼 계정이 보인다", (await rpc(STRANGER, "open_space_edit", V.other)).value.handle === "other_space");
await rpc(STRANGER, "ask_space_link", V.other); await rpc(STRANGER, "ask_space_link", V.other);
let b = (await rpc(ADMIN, "admin_space_board")).value;
ok("두 번 눌러도 신청은 하나", b.requests.length === 1 && (await rpc(STRANGER, "open_space_edit", V.other)).value.request.status === "new");
ok("아는 계정과 다른 계정으로는 만들 수 없다", await err(rpc(ADMIN, "admin_space_link", V.other, "fake_acct", null), "handle_mismatch"));
ok("계정을 모르는 공간은 계정을 넣어야 한다", await err(rpc(ADMIN, "admin_space_link", V.empty, null, null), "handle_required") && (await rpc(ADMIN, "admin_space_link", V.empty, "@Empty.Space", null)).value.handle === "empty.space");
let l1 = (await rpc(ADMIN, "admin_space_link", V.other, null, b.requests[0].id)).value;
ok("링크 토큰은 24자, DB 에는 해시만", /^[A-Za-z0-9_-]{24}$/.test(l1.token) && !JSON.stringify((await db.query("SELECT * FROM space_links")).rows).includes(l1.token));
ok("여는 것만으로는 쓰이지 않는다", (await rpc("", "space_link_state", l1.token)).value.state === "ok" && (await rpc("", "space_link_state", l1.token)).value.state === "ok");
let l2 = (await rpc(ADMIN, "admin_space_link", V.other, null, b.requests[0].id)).value;
ok("새로 만들면 전 링크는 끊긴다", await err(rpc(OWNER, "use_space_link", l1.token), "link_revoked") && (await rpc("", "space_link_state", l1.token)).value.state === "revoked");
ok("관리자는 링크를 써 버리지 않는다", await err(rpc(ADMIN, "use_space_link", l2.token), "admin_account"));
await db.query("UPDATE space_links SET expires_at = now() - interval '1 minute' WHERE id = $1", [l2.id]);
ok("기한이 지난 링크는 거절", await err(rpc(OWNER, "use_space_link", l2.token), "link_expired") && (await rpc("", "space_link_state", l2.token)).value.state === "expired");
ok("링크가 지나면 신청한 사람이 다시 신청할 수 있다", (await rpc(STRANGER, "open_space_edit", V.other)).value.request.status === "expired" && !(await rpc(STRANGER, "ask_space_link", V.other)).error && (await rpc(STRANGER, "open_space_edit", V.other)).value.request.status === "new");
let l3 = (await rpc(ADMIN, "admin_space_link", V.other, null, b.requests[0].id)).value;
ok("링크로 들어온 계정에 권한이 생긴다", (await rpc(OWNER, "use_space_link", l3.token)).value === V.other && (await rpc(OWNER, "open_space_edit", V.other)).value.state === "edit");
ok("같은 사람이 두 번 눌러도 된다", (await rpc(OWNER, "use_space_link", l3.token)).value === V.other);
ok("쓴 링크는 다른 사람에게 거절", await err(rpc(STRANGER, "use_space_link", l3.token), "link_used"));
ok("없는 링크·빈 링크는 거절", await err(rpc(OWNER, "use_space_link", "x".repeat(24)), "link_invalid") && (await rpc("", "space_link_state", null)).value.state === "invalid");
const l4 = (await rpc(ADMIN, "admin_space_link", V.hall, null, null)).value; await rpc(ADMIN, "admin_space_link_off", l4.id);
ok("끊은 링크는 거절", await err(rpc(OWNER, "use_space_link", l4.token), "link_revoked"));
const l5 = (await rpc(ADMIN, "admin_space_link", V.hall, null, null)).value;
ok("끊긴 계정도 새 링크로는 다시 권한을 얻는다", (await rpc(PARTNER, "use_space_link", l5.token)).value === V.hall && (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "edit");
await rpc(NAMESAKE, "ask_space_link", V.other); b = (await rpc(ADMIN, "admin_space_board")).value;
await rpc(ADMIN, "admin_space_request_close", b.requests.find(q => q.status === "new").id, "taken");
ok("보내지 못하는 까닭이 신청한 사람에게 보인다", (await rpc(NAMESAKE, "open_space_edit", V.other)).value.request.reason === "taken");
ok("페이지를 원하지 않는 공간·좌표를 확인하지 않은 공간은 닫혀 있다", (await rpc(ADMIN, "open_space_edit", V.nopage)).value.state === "closed" && (await edits(V.nopage)).open === false && await err(rpc(ADMIN, "admin_space_link", V.nopage, "x", null), "space_closed") && (await rpc(ADMIN, "open_space_edit", V.pending)).value.state === "closed");
ok("«다른 것이 달라요»는 권한이 있는 사람만", !(await rpc(OWNER, "tell_space_wrong", V.other, "이름이 바뀌었어요")).error && await err(rpc(STRANGER, "tell_space_wrong", V.other, "이름이요"), "not_allowed"));

// ── 사진
const put = (uid, bucket, name) => as(uid, "INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)", [bucket, name]);
ok("내주지 않은 이름으로는 올릴 수 없다", !!(await put(OWNER, "venue-photos", "a".repeat(32) + ".jpg")).error);
ok("남의 공간 사진 이름은 받을 수 없다", await err(rpc(OWNER, "space_photo_slots", V.hall, 1), "not_allowed"));
const [p1, p2] = (await rpc(OWNER, "space_photo_slots", V.other, 2)).value;
ok("내준 이름은 받은 사람만 올린다", !!(await put(STRANGER, "venue-photos", p1)).error && !(await put(OWNER, "venue-photos", p1)).error && !(await put(OWNER, "venue-survey-photos", "space/" + p1)).error && !!(await put(OWNER, "venue-survey-photos", p2)).error);
ok("올리지 않은 사진·동의 없는 사진은 저장되지 않는다", await err(rpc(OWNER, "save_space_edit", V.other, 0, { photos: { names: [p2], consent: true } }), "bad_value") && await err(rpc(OWNER, "save_space_edit", V.other, 0, { photos: { names: [p1] } }), "photo_consent"));
ok("다른 공간의 사진은 넣을 수 없다", await err(rpc(PARTNER, "save_space_edit", V.hall, 7, { photos: { names: [p1], consent: true } }), "bad_value"));
await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('venue-photos', 'survey-a.jpg'), ('venue-photos', 'survey-b.jpg')");
ok("저장한 순서대로, 설문 사진과 섞어 나온다", !(await rpc(OWNER, "save_space_edit", V.other, 0, { photos: { names: [p1, "survey-a.jpg"], entrance: "survey-a.jpg", consent: true } })).error && (await edits(V.other)).data.photos.v.names.join() === `${p1},survey-a.jpg`);
const del = (uid, name) => as(uid, "DELETE FROM storage.objects WHERE bucket_id = 'venue-photos' AND name = $1", [name]);
ok("쓰고 있는 사진의 공개 사본은 지워지지 않는다", (await del(OWNER, p1)).n === 0 && (await del(OWNER, "survey-a.jpg")).n === 0);
ok("뺀 사진은 그 공간 사람만 지운다", (await del(STRANGER, "survey-b.jpg")).n === 0 && (await del(PARTNER, "survey-b.jpg")).n === 0 && (await del(OWNER, "survey-b.jpg")).n === 1);
ok("공개 사본이 없는 사진은 실을 수 없다", await err(rpc(OWNER, "save_space_edit", V.other, 1, { photos: { names: [p1, "survey-a.jpg", "survey-b.jpg"], consent: true } }), "bad_value"));
const [p3] = (await rpc(OWNER, "space_photo_slots", V.other, 1)).value; await put(OWNER, "venue-photos", p3);
ok("방금 올린 사진은 치울 목록에 없다", (await rpc(OWNER, "open_space_edit", V.other)).value.loose.length === 0);
await db.query("UPDATE space_photos SET created_at = now() - interval '2 hours'");
ok("올리고 저장하지 않은 사진만 치울 목록에 나오고 지울 수 있다", (await rpc(OWNER, "open_space_edit", V.other)).value.loose.join() === p3 && (await del(OWNER, p3)).n === 1 && (await rpc(OWNER, "open_space_edit", V.other)).value.loose.length === 0);
await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('venue-photos', 'survey-b.jpg')");
ok("뺀 뒤 화면이 닫혀 공개 사본이 남은 설문 사진도 다음에 열 때 치운다. 쓰는 사진과 고친 적 없는 공간은 두고", (await rpc(OWNER, "open_space_edit", V.other)).value.loose.join() === "survey-b.jpg");
await del(OWNER, "survey-b.jpg");
await db.query("UPDATE venue_surveys SET photo_consent = false WHERE venue_id = $1", [V.other]);
ok("사용 동의를 거두면 고친 값에 남아 있어도 싣지 않는다", (await edits(V.other)).data.photos.v.names.join() === p1 && (await edits(V.other)).data.photos.v.entrance === null);

// ── 하루 한도, 탈퇴
await db.query("INSERT INTO space_edits (venue_id, user_id, changes) SELECT $1, $2, '[]' FROM generate_series(1, 30)", [V.other, OWNER]);
ok("한 공간 하루 30번까지", await err(rpc(OWNER, "save_space_edit", V.other, 1, { fee: "무료" }), "daily_limit") && !(await rpc(ADMIN, "save_space_edit", V.other, 1, { fee: "무료" })).error);
ok("공간 목록에 «직접 알려 준 공간»으로 들어간다", (await rpc("", "public_space_list")).value.find(x => x.id === V.hall).told === true && (await rpc("", "public_space_list")).value.find(x => x.id === V.empty).told === false);
await rpc(ADMIN, "save_space_edit", V.empty, 0, { closed: "", hours: "매일" });
const told = async v => (await rpc("", "public_space_list")).value.find(x => x.id === v).told;
ok("운영자만 고친 공간은 «직접 알려 준 공간»이 아니다", (await told(V.empty)) === false && (await edits(V.empty)).data.hours.by === "pica");
const l6 = (await rpc(ADMIN, "admin_space_link", V.empty, null, null)).value; await rpc(NAMESAKE, "use_space_link", l6.token); await rpc(NAMESAKE, "save_space_edit", V.empty, 1, { fee: "무료" });
ok("공간이 고치면 들어가고, 모두 비우면 빠진다", (await told(V.empty)) === true && !("by" in (await edits(V.empty)).data.fee) && !(await rpc(NAMESAKE, "save_space_edit", V.empty, 2, { fee: "" })).error && (await told(V.empty)) === false);
ok("고친 글이 있는 공간은 지워지지 않고, 없는 공간은 지워진다", await db.query("DELETE FROM venues WHERE id = $1", [V.empty]).then(() => false, e => /foreign key/.test(e.message)) && (await db.query("DELETE FROM venues WHERE id = $1", [V.pending])).affectedRows === 1);
await setStart("2999-01-01");
ok("시행일 전에 만든 링크의 14일은 시행일부터 센다", (await rpc(ADMIN, "admin_space_link", V.hall, null, null)).value.expires_at.startsWith("2999-01-1"));
await setStart("2020-01-01");
await db.query("DELETE FROM auth.users WHERE id = $1", [OWNER]);
ok("탈퇴하면 권한은 지워지고 기록에서 계정 번호가 비워진다", (await db.query("SELECT 1 FROM space_editors WHERE user_id = $1", [OWNER])).rows.length === 0 && (await db.query("SELECT 1 FROM space_edits WHERE venue_id = $1 AND user_id IS NULL", [V.other])).rows.length >= 30 && (await edits(V.other)).data.photos.v.names.length === 1);
console.log(`${n}개 통과`);
