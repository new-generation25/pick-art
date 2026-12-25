"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { loginHref } from "@/lib/loginFlow";
import { supabase } from "@/lib/supabase";
import { EDIT_FACTS, EDIT_STEPS, venuePhotoUrl, type VenueProfile } from "@/lib/venuePublic";
import {
    FACT_FIELDS, FIELD_NAME, INTRO_FIELDS, MAX_PHOTOS, MAX_WORDS, STEP_FIELDS, WORD_TITLES, diffForm, fieldErrorText, formOf, isLoggedOut, openDraft, packDraft, rebase, spaceErrorText,
    type FieldError, type Form, type Photo, type TextKey,
} from "@/lib/spaceEdit";
import { PhotoEditor } from "./PhotoEditor";
import { dropPhotos, uploadPhotos } from "./photos";
import { bad, box, h1, h2, hint, label, main, side } from "./style";

export type EditVenue = { id: string; name: string; closedDays: string | null; region?: string | null; district?: string | null };
type Say = { tone: "ok" | "bad"; text: string; login?: boolean } | null;
const bothText = (keys: string[]) => (keys.length ? `그 사이 다른 분이 ${keys.map(k => `«${FIELD_NAME[k]}»`).join(", ")}도 고쳤어요. 지금 저장하면 여기 적은 내용으로 바뀌어요.` : "");
const keep = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* 저장 공간을 쓸 수 없으면 담아 두지 않는다 */ } } };

/** 공간 고치기 양식. 지금 페이지에 보이는 값으로 채우고, 바꾼 칸만 저장한다. 비운 칸은 페이지에서 숨는다 */
export function SpaceForm({ venue, profile, rev }: { venue: EditVenue; profile: VenueProfile | null; rev: number }) {
    const router = useRouter();
    const fresh = () => formOf(profile, EDIT_FACTS, EDIT_STEPS, n => venuePhotoUrl(n), venue.closedDays);
    const [base, setBase] = useState(() => ({ form: fresh(), rev }));
    // 저장하지 않고 다른 화면에 갔다 왔으면 적던 글을 다시 채운다(이 양식은 로그인을 확인한 뒤 브라우저에서만 그린다)
    const draftKey = `space-edit:${venue.id}`;
    const [draft] = useState(() => openDraft(keep.get(draftKey), base.form));
    const [form, setForm] = useState<Form>(draft?.form || base.form);
    const [restored, setRestored] = useState(!!draft);
    const tried = useRef(new Set<string>());    // 이 화면에서 공개 사본을 올린 사진. 끝내 쓰이지 않으면 지운다
    const [seen, setSeen] = useState(rev);      // 서버가 마지막으로 준 판
    const [errors, setErrors] = useState<Record<string, FieldError | "photo_consent">>({});
    const [consent, setConsent] = useState(false);
    const [say, setSay] = useState<Say>(draft ? { tone: draft.both.length ? "bad" : "ok", text: ["저장하지 않은 내용을 다시 채웠어요.", draft.photos ? "사진은 다시 골라 주세요." : "", bothText(draft.both)].filter(Boolean).join(" ") } : null);
    const [busy, setBusy] = useState(false);
    const [pending, startRefresh] = useTransition();
    const [wrong, setWrong] = useState({ text: keep.get(`${draftKey}:wrong`) || "", say: null as Say });

    // 서버에서 새 판이 왔다(내가 저장했거나, 그 사이 다른 분이 저장했거나). 적던 칸은 남기고 나머지는 새 값으로
    if (rev !== seen) {
        setSeen(rev);
        if (rev >= base.rev) {
            const next = fresh(), r = rebase(base.form, form, next);
            setBase({ form: next, rev });
            setForm(r.form);
            if (r.both.length) setSay({ tone: "bad", text: bothText(r.both) });
        }
    }

    const d = diffForm(base.form, form);
    const dirty = d.photos || Object.keys(d.changes).length > 0 || Object.keys(d.errors).length > 0;
    const working = busy || pending, unsaved = dirty || !!wrong.text.trim();
    useEffect(() => {
        if (!unsaved) return;
        const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener("beforeunload", ask);
        return () => window.removeEventListener("beforeunload", ask);
    }, [unsaved]);
    useEffect(() => { keep.set(`${draftKey}:wrong`, wrong.text || null); }, [draftKey, wrong.text]);
    useEffect(() => { keep.set(draftKey, dirty ? packDraft(base.form, form) : null); }, [draftKey, dirty, base.form, form]);

    const set = (k: keyof Form, v: unknown) => {
        setForm(f => ({ ...f, [k]: v }));
        setSay(null);
        setErrors(e => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; });
    };
    const point = (k: string) => { const el = document.getElementById(`se-${k}`); el?.scrollIntoView({ block: "center" }); el?.focus({ preventScroll: true }); };

    const setPhotos = (photos: Photo[], entrance: number | null) => {
        // 올렸지만 저장된 적 없는 사진을 빼면 공개 사본을 바로 지운다
        const out = form.photos.flatMap(p => (p.name && tried.current.has(p.name) && !photos.includes(p) && !base.form.photos.some(b => b.name === p.name) ? [p.name] : []));
        out.forEach(n => tried.current.delete(n));
        void dropPhotos(out);
        setForm(f => ({ ...f, photos, entrance })); setSay(null);
    };
    const reset = () => { setPhotos(base.form.photos, base.form.entrance); setForm(base.form); setErrors({}); setConsent(false); setRestored(false); };

    const save = async () => {
        const errs: Record<string, FieldError | "photo_consent"> = { ...d.errors };
        if (d.photos && form.photos.some(p => p.file) && !consent) errs.photos = "photo_consent";
        setErrors(errs);
        const first = Object.keys(errs)[0];
        if (first) { setSay({ tone: "bad", text: `${Object.keys(errs).map(k => `«${FIELD_NAME[k]}»`).join(", ")} 칸을 확인해 주세요.` }); point(first); return; }
        setBusy(true); setSay(null);
        try {
            const changes: Record<string, unknown> = { ...d.changes };
            let mine = form;
            if (d.photos) {
                mine = { ...form, photos: await uploadPhotos(venue.id, form.photos, n => tried.current.add(n),
                    // 중간에 끊기거나 저장이 거절돼도 올린 사진을 다시 올리지 않는다
                    (url, name) => setForm(f => ({ ...f, photos: f.photos.map(p => (p.url === url ? { ...p, name } : p)) }))) };
                const names = mine.photos.map(p => p.name as string);
                changes.photos = names.length ? { names, entrance: mine.entrance === null ? null : names[mine.entrance], consent } : null;
            }
            const { data, error } = await supabase.rpc("save_space_edit", { p_venue: venue.id, p_rev: base.rev, p_changes: changes });
            if (error?.message.includes("stale")) {
                setSay({ tone: "bad", text: "그 사이 다른 분이 먼저 저장했어요. 적던 내용은 그대로 두었어요. 확인하고 다시 저장해 주세요." });
                startRefresh(() => router.refresh());
                return;
            }
            if (error) {
                setSay({ tone: "bad", text: spaceErrorText(error.message, error.details), login: isLoggedOut(error.message) });
                if (error.details && FIELD_NAME[error.details]) point(error.details);
                return;
            }
            const gone = d.photos ? base.form.photos.map(p => p.name).filter((n): n is string => !!n && !mine.photos.some(p => p.name === n)) : [];
            const done = { ...mine, photos: mine.photos.map(p => ({ name: p.name, url: p.url })) };
            setBase({ form: done, rev: (data as { rev: number }).rev });
            // 저장하는 사이 더한 사진은 남긴다
            setForm(f => ({ ...done, photos: [...done.photos, ...f.photos.filter(p => !mine.photos.some(m => m.url === p.url))].slice(0, MAX_PHOTOS) }));
            setConsent(false); setRestored(false);
            const loose = [...tried.current].filter(n => !gone.includes(n) && !done.photos.some(p => p.name === n));
            tried.current.clear();
            const cleared = await clearCache(venue.id);
            const [left] = await Promise.all([dropPhotos(gone), dropPhotos(loose)]);
            setSay({ tone: "ok", text: [cleared ? "저장했어요. 공간 페이지에 바로 보여요." : `저장했어요. 공간 페이지에는 한 시간 안에 보여요.${gone.length ? " 그때까지 뺀 사진 자리가 비어 보일 수 있어요." : ""}`, left ? "뺀 사진 파일을 지우지 못했어요. 아래 «다른 것이 달라요»로 알려 주시면 지울게요." : ""].filter(Boolean).join(" ") });
            startRefresh(() => router.refresh());
        } catch (e) {
            const x = e as { message?: string; details?: string };
            setSay({ tone: "bad", text: x.message === "photo_upload" ? "사진을 올리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요." : spaceErrorText(x.message, x.details), login: isLoggedOut(x.message) });
        } finally {
            setBusy(false);
        }
    };

    const tell = async () => {
        setBusy(true);
        const { error } = await supabase.rpc("tell_space_wrong", { p_venue: venue.id, p_body: wrong.text });
        setBusy(false);
        setWrong(error ? { ...wrong, say: { tone: "bad", text: error.message.includes("bad_value") ? "두 글자에서 500자 사이로 적어 주세요." : spaceErrorText(error.message) } } : { text: "", say: { tone: "ok", text: "보냈어요. 피카가 확인하고 고칠게요." } });
    };

    const text = (k: TextKey | (typeof STEP_FIELDS)[number]["key"], name: string, rows?: number, help?: string, mode?: "tel" | "url") => {
        const v = form[k], id = `se-${k}`, err = errors[k];
        const p = { id, value: v, "aria-invalid": !!err, "aria-describedby": `${id}-h`, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.currentTarget.value) };
        return (
            <div key={k}>
                <label htmlFor={id} className={label}>{name}</label>
                {rows ? <textarea {...p} rows={Math.max(rows, Math.min(14, v.split("\n").length))} className={`${box} py-3 leading-[1.6]`} />
                    : <input {...p} inputMode={mode} autoCapitalize="none" className={`${box} h-[52px]`} />}
                <div id={`${id}-h`}>{err ? <p role="alert" className={bad}>{fieldErrorText(k, err)}</p> : help && <p className={hint}>{help}</p>}</div>
            </div>
        );
    };

    return (
        <main className="mx-auto max-w-[720px] px-4 pb-6 pt-6">
            <p className="text-[14px] font-bold text-ink-soft">내 공간 고치기</p>
            <h1 className={h1}>{venue.name}</h1>
            <p className="mt-2 text-[15px] leading-[1.65] text-ink-soft">지금 공간 페이지에 보이는 내용이에요. 고치고 저장하면 바로 보여요. 비운 칸은 페이지에 나오지 않아요.</p>
            <form onSubmit={e => { e.preventDefault(); void save(); }}>
                <fieldset disabled={working} className="m-0 min-w-0 border-0 p-0">
                    <section className="mt-8 grid gap-5" aria-labelledby="se-s1">
                        <h2 id="se-s1" className={h2}>소개</h2>
                        {INTRO_FIELDS.map(f => text(f.key, f.label, f.rows, f.hint))}
                    </section>
                    <section className="mt-10 grid gap-5" aria-labelledby="se-s2">
                        <h2 id="se-s2" className={h2}>기본 정보</h2>
                        {FACT_FIELDS.map(f => text(f.key, f.label, f.rows, f.hint, f.mode))}
                    </section>
                    <section className="mt-10 grid gap-5" aria-labelledby="se-s3">
                        <div><h2 id="se-s3" className={h2}>처음 오시는 분께</h2><p className={hint}>한 줄에 하나씩 적어 주세요.</p></div>
                        {STEP_FIELDS.map(f => text(f.key, f.label, 3, f.hint))}
                        {profile?.vary && <p className={hint}>지금 페이지에는 «{profile.vary}»라고도 보여요. 달라졌으면 아래 «다른 것이 달라요»로 알려 주세요.</p>}
                    </section>
                    <section className="mt-10" aria-labelledby="se-s4">
                        <h2 id="se-s4" className={h2}>공간이 전하는 말</h2>
                        <div className="mt-4 grid gap-4">
                            {form.words.map((w, i) => (
                                <div key={i} className="rounded-[14px] bg-soft p-3">
                                    <div className="flex items-center gap-2">
                                        <input id={i === 0 ? "se-words" : undefined} aria-label={`${i + 1}번째 말의 제목`} list="se-titles" placeholder="제목" value={w.title} className={`${box} h-11 min-w-0 flex-1 font-bold`}
                                            onChange={e => { const title = e.currentTarget.value; set("words", form.words.map((x, j) => (j === i ? { ...x, title } : x))); }} />
                                        <button type="button" aria-label={`${i + 1}번째 말 빼기`} onClick={() => set("words", form.words.filter((_, j) => j !== i))} className="grid h-11 w-11 flex-none place-items-center text-ink"><X className="h-5 w-5" aria-hidden /></button>
                                    </div>
                                    <textarea aria-label={`${i + 1}번째 말`} rows={3} value={w.text} className={`${box} mt-2 py-3 leading-[1.6]`}
                                        onChange={e => { const t = e.currentTarget.value; set("words", form.words.map((x, j) => (j === i ? { ...x, text: t } : x))); }} />
                                </div>
                            ))}
                            <datalist id="se-titles">{WORD_TITLES.map(t => <option key={t} value={t} />)}</datalist>
                        </div>
                        {errors.words && <p role="alert" className={bad}>{fieldErrorText("words", errors.words)}</p>}
                        <button type="button" disabled={form.words.length >= MAX_WORDS} onClick={() => set("words", [...form.words, { title: WORD_TITLES.find(t => !form.words.some(w => w.title === t)) || "", text: "" }])} className={`${side} mt-3 gap-1.5`}>
                            <Plus className="h-[18px] w-[18px]" aria-hidden /> 한마디 더하기
                        </button>
                    </section>
                    <section className="mt-10" aria-labelledby="se-s5">
                        <h2 id="se-s5" className={h2}>사진</h2>
                        <PhotoEditor photos={form.photos} entrance={form.entrance} consent={consent} error={errors.photos ? spaceErrorText("photo_consent") : undefined}
                            onConsent={v => { setConsent(v); setErrors(e => { const n = { ...e }; delete n.photos; return n; }); }}
                            onChange={setPhotos}
                            onAdd={more => { setForm(f => ({ ...f, photos: [...f.photos, ...more].slice(0, MAX_PHOTOS) })); setSay(null); }} />
                    </section>
                </fieldset>
                <div className="sticky bottom-0 z-10 -mx-4 mt-10 border-t border-line/20 bg-paper px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
                    <p aria-live="polite" className={`text-[14px] font-semibold leading-[1.5] ${say?.tone === "bad" ? "text-bad" : "text-ink"} ${say ? "mb-2" : ""}`}>{say?.text}{say?.login && <> <Link href={loginHref(`/venues/${venue.id}/edit`, "space")} prefetch={false} className="text-ink underline">로그인하기</Link></>}</p>
                    {restored && dirty && <button type="button" disabled={working} onClick={() => { reset(); setSay(null); }} className="mb-2 min-h-11 text-[14px] font-semibold text-ink underline">적던 내용 지우고 처음부터</button>}
                    <div className="flex gap-2">
                        <button type="submit" disabled={working || !dirty} className={`${main} flex-1`}>{working ? "저장하고 있어요" : "저장하기"}</button>
                        <Link href={`/venues/${venue.id}`} className={`${side} h-[52px]`}>내 공간 보기</Link>
                    </div>
                </div>
            </form>
            <section className="mt-10 rounded-[14px] bg-soft p-4" aria-labelledby="se-wrong-h">
                <h2 id="se-wrong-h" className="text-[16px] font-bold text-ink">다른 것이 달라요</h2>
                <label htmlFor="se-wrong" className="mt-1 block text-[14px] leading-[1.6] text-ink-soft">공간 이름, 지도 위치, 행사처럼 여기서 고칠 수 없는 것은 적어 주세요. 피카가 고칠게요.</label>
                <textarea id="se-wrong" rows={3} maxLength={500} disabled={busy} value={wrong.text} onChange={e => setWrong({ text: e.currentTarget.value, say: null })} className={`${box} mt-2 py-3 leading-[1.6]`} />
                {wrong.say && <p role="status" className={wrong.say.tone === "bad" ? bad : "mt-1 text-[14px] font-semibold text-ink"}>{wrong.say.text}</p>}
                <button type="button" disabled={working || wrong.text.trim().length < 2} onClick={tell} className={`${side} mt-2`}>보내기</button>
            </section>
        </main>
    );
}

/** 공간 페이지의 캐시를 비운다. 휴대폰 통신이 잠깐 끊길 수 있어 세 번까지 해 본다 */
async function clearCache(venue: string, left = 3): Promise<boolean> {
    try {
        const { data } = await supabase.auth.getSession();
        const r = await fetch("/api/space/refresh", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token || ""}`, "Content-Type": "application/json" }, body: JSON.stringify({ venue }) });
        if (r.ok) return true;
    } catch { /* 아래에서 다시 */ }
    if (left <= 1) return false;
    await new Promise(done => setTimeout(done, 700));
    return clearCache(venue, left - 1);
}
