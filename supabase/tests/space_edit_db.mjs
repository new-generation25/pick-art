// 공간 고치기 시험용 DB: 메모리 Postgres(PGlite)에 운영과 같은 모양의 표 몇 개와 진짜 migration 을 올린다. space_edit.mjs 와 화면 시험이 같이 쓴다.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const id = (c, n) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ADMIN = id("a", 1), PARTNER = id("b", 1), OWNER = id("c", 1), STRANGER = id("d", 1), NAMESAKE = id("e", 1);
export const V = { hall: id("1", 1), other: id("2", 1), empty: id("3", 1), nopage: id("4", 1), pending: id("5", 1), self: id("6", 1) };
const file = n => fs.readFileSync(new URL(`../migrations/${n}`, import.meta.url), "utf8");

export async function open(pgl) {
    const need = createRequire(path.resolve(pgl || ".", "x.js"));
    const { PGlite } = await import(pathToFileURL(need.resolve("@electric-sql/pglite")).href);
    const db = new PGlite();
    await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, nickname text, role text);
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') $$;
CREATE TABLE public.venues (id uuid PRIMARY KEY, name text, region text, district text, address text, geo_status text, aliases text[], checked_by text, checked_at timestamptz);
CREATE TABLE public.events (id int PRIMARY KEY, venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL);
CREATE TABLE public.venue_follows (user_id uuid, venue_id uuid REFERENCES public.venues(id) ON DELETE CASCADE, created_at timestamptz DEFAULT now(), PRIMARY KEY (user_id, venue_id));
CREATE TABLE public.venue_page_text (venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE, data jsonb);
CREATE TABLE public.venue_survey_invites (token text PRIMARY KEY, venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL, target_name text, handle text, source text DEFAULT 'target', created_at timestamptz DEFAULT now(), revoked boolean DEFAULT false, no_page_note text);
CREATE TABLE public.venue_surveys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invite_token text, venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL, part1_at timestamptz, photo_consent boolean, public_photos text[]);
CREATE TABLE public.partner_agreements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, org_name text, insta_handle text, official_url text, region text, status text, withdraw_requested_at timestamptz, created_at timestamptz DEFAULT now());
ALTER TABLE public.partner_agreements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Member insert own agreement" ON public.partner_agreements FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'new');
CREATE TABLE storage.objects (bucket_id text, name text, PRIMARY KEY (bucket_id, name)); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated; GRANT ALL ON storage.objects TO anon, authenticated;`);
    // 운영에 이미 있는 계정 맞추기 함수와 공간 목록 함수는 그 migration 에서 그대로 가져온다
    const link = file("20261224210000_space_survey_partner_link.sql");
    await db.exec(link.slice(0, link.indexOf("-- confirmed(맺음)")));
    await db.exec(file("20261224240000_public_space_list.sql"));
    const sql = file("20261225200000_space_edit.sql");
    await db.exec(sql); await db.exec(sql);   // 두 번 적용해도 된다
    const own = file("20261225230000_space_owner.sql");
    await db.exec(own); await db.exec(own);
    for (const u of [ADMIN, PARTNER, OWNER, STRANGER, NAMESAKE]) await db.query("INSERT INTO auth.users VALUES ($1)", [u]);
    await db.exec(`
INSERT INTO profiles VALUES ('${ADMIN}', '운영자', 'admin'), ('${PARTNER}', '협약한 분', 'user'), ('${OWNER}', '공간지기', 'user'), ('${STRANGER}', '지나가는 회원', 'user'), ('${NAMESAKE}', '이름만 같은 분', 'user');
INSERT INTO venues VALUES ('${V.hall}', '시험 소극장', '부산', '중구', '부산 중구 시험로 1', 'confirmed'), ('${V.other}', '시험 갤러리', '김해', NULL, '김해시 시험로 2', 'confirmed'), ('${V.empty}', '시험 빈 공간', '통영', NULL, NULL, 'confirmed'),
  ('${V.nopage}', '시험 원하지 않는 곳', '부산', NULL, NULL, 'confirmed'), ('${V.pending}', '시험 확인 전', '부산', NULL, NULL, 'pending'), ('${V.self}', '시험 스스로 적은 곳', '부산', NULL, NULL, 'confirmed');
INSERT INTO venue_survey_invites (token, venue_id, target_name, handle, source, no_page_note) VALUES
  ('t1', '${V.hall}', '시험 소극장', '@Test.Hall', 'target', NULL), ('t2', '${V.other}', '시험 갤러리', '@other_space', 'target', NULL),
  ('t3', '${V.nopage}', '시험 원하지 않는 곳', '@nopage', 'target', '원하지 않음'), ('t4', '${V.self}', '시험 스스로 적은 곳', '@test.hall', 'self', NULL);
INSERT INTO venue_surveys (invite_token, venue_id, part1_at, photo_consent, public_photos) VALUES ('t2', '${V.other}', now(), true, ARRAY['survey-a.jpg', 'survey-b.jpg']);
INSERT INTO partner_agreements (user_id, org_name, insta_handle, official_url, region, status, created_at) VALUES
  ('${PARTNER}', '시험 소극장', NULL, 'https://www.instagram.com/test.hall/', NULL, 'confirmed', '2026-12-01'), ('${NAMESAKE}', '시험 소극장', 'another_hall', '', '부산', 'confirmed', '2026-11-01'),
  ('${STRANGER}', '시험 소극장', 'test.hall', '', '부산', 'new', '2026-10-01'), ('${OWNER}', '시험 갤러리', 'other_space', '', '김해', 'confirmed', '2026-12-02');`);
    let queue = Promise.resolve();   // 한 연결이라 역할 바꾸기가 섞이지 않게 차례로
    const as = (uid, q, args) => (queue = queue.then(async () => {
        await db.exec(`SELECT set_config('test.uid', '${uid || ""}', false); SET ROLE ${uid ? "authenticated" : "anon"}`);
        try { const r = await db.query(q, args); return { rows: r.rows, n: r.affectedRows }; }
        catch (e) { return { error: { message: e.message, code: e.code, detail: e.detail } }; }
        finally { await db.exec("RESET ROLE"); }
    }));
    const rpc = async (uid, fn, ...args) => {
        const r = await as(uid, `SELECT ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) AS v`, args.map(a => (a !== null && typeof a === "object" ? JSON.stringify(a) : a)));
        return r.error ? r : { value: r.rows[0].v };
    };
    const setStart = d => db.exec(`CREATE OR REPLACE FUNCTION public.space_edit_start() RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT date '${d}' $$`);
    return { db, as, rpc, setStart };
}
