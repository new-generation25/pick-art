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
ok("시행일 전: 등록한 공간도 아직 못 고친다", (await rpc(PARTNER, "open_space_edit", V.hall)).value.state === "before" && await err(rpc(PARTNER, "save_space_edit", V.hall, 0, { hours: "x" }), "not_allowed"));
ok("시행일 전: 관리자는 쓸 수 있다", (await rpc(ADMIN, "open_space_edit", V.hall)).value.state === "edit");
await setStart("2020-01-01");

// ── 권한
ok("비로그인은 열거나 저장할 수 없다", await err(rpc("", "open_space_edit", V.hall), "permission denied") && await err(rpc("", "save_space_edit", V.hall, 0, { hours: "x" }), "permission denied"));
const open1 = async (uid, v) => (await rpc(uid, "open_space_edit", v)).value.state, can = async (uid, v) => (await rpc(uid, "can_edit_space", v)).value;
const deal = (uid, set) => db.query(`UPDATE partner_agreements SET ${set} WHERE user_id = $1`, [uid]);
const reg = (uid, name, o = {}) => db.query("INSERT INTO partner_agreements (user_id, org_name, insta_handle, region, status, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [uid, name, o.insta ?? null, o.region ?? null, o.status ?? "confirmed", o.at ?? "2026-12-10"]);
ok("등록한 계정은 로그인만으로 바로 열린다(신청·링크·따로 확인 없음)", await open1(PARTNER, V.hall) === "edit" && await can(PARTNER, V.hall) === true);
ok("먼저 보냈어도 확정되지 않은 등록으로는 권한이 없고, 다른 계정이 확정돼 있으면 그렇게 알린다", await open1(STRANGER, V.hall) === "taken" && await can(STRANGER, V.hall) === false);
ok("권한 없는 회원의 저장은 거절", await err(rpc(STRANGER, "save_space_edit", V.hall, 0, { hours: "x" }), "not_allowed"));
ok("이름이 같아도 계정이 다르면 먼저 등록했어도 권한이 생기지 않는다", await open1(NAMESAKE, V.hall) === "taken" && await can(NAMESAKE, V.hall) === false);
ok("공간이 스스로 적어 낸 초대의 계정으로는 권한이 생기지 않는다. 등록이 없으면 등록 안내", await open1(PARTNER, V.self) === "join");
ok("다른 공간은 열리지도 저장되지도 않는다", await open1(PARTNER, V.other) === "taken" && await err(rpc(PARTNER, "save_space_edit", V.other, 0, { hours: "x" }), "not_allowed"));
await deal(PARTNER, "status = 'new'");
ok("등록을 확인하는 중이면 기다림", await open1(PARTNER, V.hall) === "wait" && await can(PARTNER, V.hall) === false);
await deal(PARTNER, "status = 'rejected'");
ok("반려되면 등록 안내로", await open1(PARTNER, V.hall) === "join");
await deal(PARTNER, "status = 'confirmed'");
await deal(PARTNER, "official_url = 'https://my.example/?from=instagram.com/other_space', insta_handle = NULL, org_name = '다른 이름', created_at = '2026-01-01'");
ok("내 누리집 주소 뒤에 붙인 남의 계정은 읽지 않는다", await can(PARTNER, V.other) === false && await can(PARTNER, V.hall) === false);
await deal(PARTNER, "official_url = 'https://www.instagram.com/test.hall/', org_name = '시험 소극장', created_at = '2026-12-01'");
await deal(STRANGER, "status = 'confirmed', created_at = '2026-12-05'");
ok("두 번째로 등록한 계정은 고치지 못한다", await can(PARTNER, V.hall) === true && await can(STRANGER, V.hall) === false && await open1(STRANGER, V.hall) === "taken");
await deal(PARTNER, "withdraw_requested_at = now()");
ok("처음 등록한 계정이 협약을 거두면 다음에 등록한 계정이 고친다", await can(PARTNER, V.hall) === false && await can(STRANGER, V.hall) === true);
await deal(PARTNER, "withdraw_requested_at = NULL");
ok("관리자가 끊고 여는 것은 관리자만", await err(rpc(PARTNER, "admin_space_account", V.hall, STRANGER, true), "admin_only"));
await rpc(ADMIN, "admin_space_account", V.hall, PARTNER, true); await rpc(ADMIN, "admin_space_account", V.hall, PARTNER, true);
{
    const a = (await rpc(ADMIN, "admin_space_board")).value.accounts.filter(x => x.venue_id === V.hall);
    ok("끊으면 다음에 등록한 계정이 고치고, 끊긴 계정은 그렇게 알린다", await open1(PARTNER, V.hall) === "cut" && await can(STRANGER, V.hall) === true && a.map(x => `${x.who}:${x.state}`).join() === "협약한 분:cut,지나가는 회원:owner");
}
await rpc(ADMIN, "admin_space_account", V.hall, PARTNER, false);
ok("다시 열면 처음 등록한 계정으로 돌아온다. 관리자에게 차례가 보인다", await can(PARTNER, V.hall) === true && await can(STRANGER, V.hall) === false
    && (await rpc(ADMIN, "admin_space_board")).value.accounts.map(x => `${x.name}/${x.who}:${x.state}`).join() === "시험 갤러리/공간지기:owner,시험 소극장/협약한 분:owner,시험 소극장/지나가는 회원:later");
await db.query("UPDATE venue_survey_invites SET revoked = true WHERE venue_id = $1", [V.hall]);
ok("설문 링크를 끊어도 공식 계정은 그대로라 권한이 바뀌지 않는다", await can(PARTNER, V.hall) === true && await can(NAMESAKE, V.hall) === false);
await db.query("UPDATE venue_survey_invites SET revoked = false WHERE venue_id = $1", [V.hall]);
ok("회원이 등록한 날짜를 스스로 정해 신청 표에 직접 넣을 수 없다", (await as(STRANGER, "INSERT INTO partner_agreements (user_id, org_name, insta_handle, status, created_at) VALUES ($1, '시험 소극장', 'test.hall', 'new', '2026-01-01')", [STRANGER])).error?.code === "42501");
await reg(STRANGER, "시험빈공간", { region: "부산", insta: "empty.kr" });
ok("이름만 같을 때는 지역이 어긋나면 잇지 않는다", await can(STRANGER, V.empty) === false);
await db.query("INSERT INTO venues VALUES ($1, '시험 빈 공간', '부산', NULL, NULL, 'confirmed')", ["7".repeat(8) + "-0000-4000-8000-000000000001"]);
await reg(NAMESAKE, "시험 빈 공간");
ok("지역을 적지 않았고 다른 지역에 같은 이름이 있으면 어느 곳인지 몰라 잇지 않는다", await can(NAMESAKE, V.empty) === false);
await db.query("DELETE FROM venues WHERE id = $1", ["7".repeat(8) + "-0000-4000-8000-000000000001"]);
ok("피카가 공식 계정을 모르는 공간은 이름으로 잇는다", await can(NAMESAKE, V.empty) === true && await can(STRANGER, V.empty) === false);
await db.query("DELETE FROM partner_agreements WHERE org_name IN ('시험빈공간', '시험 빈 공간')"); await deal(STRANGER, "status = 'new'");
for (const t of ["space_account_cuts", "space_requests", "space_page_edits", "space_edits", "space_photos"]) {
    ok(`${t}: 회원·비로그인이 직접 읽거나 쓸 수 없다`, (await as(PARTNER, `SELECT * FROM ${t}`)).rows.length === 0 && (await as("", `SELECT * FROM ${t}`)).error?.code === "42501"
        && (await as(PARTNER, `DELETE FROM ${t}`)).error?.code === "42501" && (await as(PARTNER, `INSERT INTO ${t} DEFAULT VALUES`)).error?.code === "42501");
}
const inner = (await db.query("SELECT p.oid::regprocedure::text f FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_space%' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))")).rows;
ok("안에서만 쓰는 함수는 밖에서 부를 수 없다", inner.length === 0);
const anonOk = (await db.query("SELECT proname FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND proname ~ 'space' AND has_function_privilege('anon', p.oid, 'EXECUTE') ORDER BY 1")).rows.map(r => r.proname);
ok("비로그인이 부를 수 있는 것은 공개 읽기 둘뿐", anonOk.join() === "public_space_edits,public_space_list");
for (const [f, ...a] of [["admin_space_board"], ["admin_space_todo"], ["admin_space_revert", 1], ["admin_space_seen", V.hall, 1], ["admin_space_account", V.hall, PARTNER, true], ["admin_space_request_close", V.hall]])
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

ok("페이지를 원하지 않는 공간·좌표를 확인하지 않은 공간은 닫혀 있다", await open1(ADMIN, V.nopage) === "closed" && (await edits(V.nopage)).open === false && await open1(ADMIN, V.pending) === "closed" && await can(ADMIN, V.pending) === false);
ok("«다른 것이 달라요»는 권한이 있는 사람만", !(await rpc(OWNER, "tell_space_wrong", V.other, "이름이 바뀌었어요")).error && await err(rpc(STRANGER, "tell_space_wrong", V.other, "이름이요"), "not_allowed"));
{
    const q = (await rpc(ADMIN, "admin_space_board")).value.requests;
    ok("알려 준 글이 관리자에게 보이고 숫자에 든다. 확인하면 빠진다", q.length === 1 && q[0].body === "이름이 바뀌었어요" && (await rpc(ADMIN, "admin_space_todo")).value.count === 1
        && !(await rpc(ADMIN, "admin_space_request_close", q[0].id)).error && (await rpc(ADMIN, "admin_space_board")).value.requests.length === 0 && (await rpc(ADMIN, "admin_space_todo")).value.count === 0);
}
{
    const old = (await db.query("SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~ 'space_links|space_editors|space_partner_handles|_space_partner|_space_editor_ok|_space_link|_space_handle'")).rows;
    ok("없앤 표와 함수를 부르는 함수가 없다", old.length === 0 && (await db.query("SELECT 1 FROM pg_tables WHERE tablename IN ('space_links', 'space_editors', 'space_partner_handles')")).rows.length === 0);
}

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
await reg(NAMESAKE, "시험 빈 공간"); await rpc(NAMESAKE, "save_space_edit", V.empty, 1, { fee: "무료" });
ok("공간이 고치면 들어가고, 모두 비우면 빠진다", (await told(V.empty)) === true && !("by" in (await edits(V.empty)).data.fee) && !(await rpc(NAMESAKE, "save_space_edit", V.empty, 2, { fee: "" })).error && (await told(V.empty)) === false);
ok("고친 글이 있는 공간은 지워지지 않고, 없는 공간은 지워진다", await db.query("DELETE FROM venues WHERE id = $1", [V.empty]).then(() => false, e => /foreign key/.test(e.message)) && (await db.query("DELETE FROM venues WHERE id = $1", [V.pending])).affectedRows === 1);
await rpc(ADMIN, "admin_space_account", V.hall, OWNER, true);
// ── 중복 장소 합치기 (A 를 B 에). 막히면 아무것도 바뀌지 않는다
const A = "8".repeat(8) + "-0000-4000-8000-000000000001", B = "8".repeat(8) + "-0000-4000-8000-000000000002";
const merge = async (a, b) => { const r = await rpc(ADMIN, "admin_space_merge", a, b, "op"); return r.error ? r.error.message : r.value ?? "합침"; };
const row = async (q, ...p) => (await db.query(q, p)).rows;
async function twins({ a = "시험 봄 소극장", b = "시험 공간 봄", geo = "confirmed" } = {}) {
    await db.query("DELETE FROM partner_agreements WHERE user_id = ANY($1)", [[STRANGER, NAMESAKE]]);
    for (const t of ["space_requests", "space_page_edits", "space_edits", "space_photos", "venue_surveys", "venue_survey_invites"]) await db.query(`DELETE FROM ${t} WHERE venue_id = ANY($1)`, [[A, B]]);
    await db.query("DELETE FROM events"); await db.query("DELETE FROM venues WHERE id = ANY($1)", [[A, B]]);
    await db.query("INSERT INTO venues (id, name, region, geo_status, aliases) VALUES ($1, $3, '부산', $5, '{옛 이름}'), ($2, $4, '부산', 'confirmed', NULL)", [A, B, a, b, geo]);
    await db.query("INSERT INTO events VALUES (1, $1), (2, $2)", [A, B]);
}
const whole = async () => (await row("SELECT 1 FROM venues WHERE id = ANY($1)", [A, B])).length === 2 && (await row("SELECT 1 FROM events WHERE venue_id = $1", A)).length === 1;
await twins();
ok("관리자만 합친다", !!(await rpc(STRANGER, "admin_space_merge", A, B, "op")).error && await whole());
await db.query("INSERT INTO venue_survey_invites (token, venue_id, handle, source) VALUES ('m1', $1, 'spring.hall', 'target')", [A]);
await db.query("INSERT INTO venue_surveys (invite_token, venue_id, part1_at) VALUES ('m1', $1, now())", [A]);
await db.query("INSERT INTO venue_page_text VALUES ($1, '{\"x\": 1}')", [A]);
await db.query("INSERT INTO venue_follows (user_id, venue_id) VALUES ($1, $3), ($2, $3), ($2, $4)", [STRANGER, NAMESAKE, A, B]);
ok("행사·설문·다듬은 글·장소 찜·이름이 남는 쪽으로 간다", await merge(A, B) === "합침" && (await row("SELECT 1 FROM venue_follows WHERE venue_id = $1", B)).length === 2 && (await row("SELECT 1 FROM events WHERE venue_id = $1", B)).length === 2
    && (await row("SELECT 1 FROM venue_survey_invites i JOIN venue_surveys s ON s.invite_token = i.token JOIN venue_page_text t ON t.venue_id = i.venue_id WHERE i.venue_id = $1 AND s.venue_id = $1", B)).length === 1
    && (await row("SELECT aliases, checked_by FROM venues WHERE id = $1", B)).map(x => x.aliases.join() + x.checked_by).join() === "시험 봄 소극장,옛 이름op" && (await row("SELECT 1 FROM venues WHERE id = $1", A)).length === 0);
for (const geo of ["confirmed", "pending"]) {
    await twins({ geo }); await reg(STRANGER, "시험 봄 소극장", { status: "new" });
    ok(`확인 중인 등록이 이어지지 않으면 막는다(${geo})`, await merge(A, B) === "wait" && await whole());
    await db.query("UPDATE partner_agreements SET status = 'confirmed' WHERE user_id = $1", [STRANGER]);
    ok(`고치는 계정이 있는 쪽은 지우지 못한다(${geo})`, await merge(A, B) === "owner" && await whole());
}
await twins(); await reg(STRANGER, "시험 봄 소극장");
ok("반대로는 합치고 권한이 그대로다", await merge(B, A) === "합침" && await can(STRANGER, A) === true);
await twins(); await reg(STRANGER, "시험 봄 소극장"); await reg(NAMESAKE, "시험 공간 봄");
ok("두 쪽의 계정이 다르면 양쪽 다 막는다", await merge(A, B) === "owner" && await merge(B, A) === "owner" && await whole());
await rpc(ADMIN, "admin_space_account", A, STRANGER, true);
ok("잘못 등록한 계정을 끊으면 합치고, 끊은 표시도 간다", await merge(A, B) === "합침" && (await row("SELECT 1 FROM space_account_cuts WHERE venue_id = $1 AND user_id = $2", B, STRANGER)).length === 1 && await can(NAMESAKE, B) === true);
await twins({ a: "시험 봄극장", b: "시험 봄 극장" }); await reg(STRANGER, "시험 봄 극장"); await rpc(ADMIN, "admin_space_account", A, STRANGER, true);
ok("한쪽에서만 끊은 계정이 남는 쪽을 고치고 있으면 막고, 둘 다 끊으면 합친다", await merge(A, B) === "cut" && await whole() && !(await rpc(ADMIN, "admin_space_account", B, STRANGER, true)).error && await merge(A, B) === "합침" && await can(STRANGER, B) === false);
await twins({ a: "시험 봄극장", b: "시험 봄 극장" }); await reg(STRANGER, "시험 봄 극장", { insta: "spring.hall" }); await reg(NAMESAKE, "시험 봄 극장", { insta: "other.spring", at: "2026-01-01" });
await db.query("INSERT INTO venue_survey_invites (token, venue_id, handle, source) VALUES ('m2', $1, 'spring.hall', 'target')", [A]);
ok("공식 계정이 옮겨 와 남는 쪽을 고치던 계정이 바뀌면 모두 되돌린다", await can(NAMESAKE, B) === true && await merge(A, B) === "keep" && await whole() && (await row("SELECT 1 FROM venue_survey_invites WHERE token = 'm2' AND venue_id = $1", A)).length === 1);
await db.query("UPDATE partner_agreements SET status = 'new' WHERE user_id = $1", [NAMESAKE]); await db.query("DELETE FROM partner_agreements WHERE user_id = $1", [STRANGER]);
ok("남는 쪽의 확인 중인 등록이 끊어져도 되돌린다", await merge(A, B) === "wait" && await whole());
await twins(); await rpc(ADMIN, "save_space_edit", A, 0, { fee: "무료" });
ok("공간 글을 고친 쪽은 지우지 못한다", await merge(A, B) === "edited" && await whole());
await db.query("DELETE FROM auth.users WHERE id = $1", [OWNER]);
ok("탈퇴하면 끊은 표시는 지워지고 기록에서 계정 번호가 비워진다", (await db.query("SELECT 1 FROM space_account_cuts WHERE user_id = $1", [OWNER])).rows.length === 0 && (await db.query("SELECT 1 FROM space_edits WHERE venue_id = $1 AND user_id IS NULL", [V.other])).rows.length >= 30 && (await edits(V.other)).data.photos.v.names.length === 1);
console.log(`${n}개 통과`);
