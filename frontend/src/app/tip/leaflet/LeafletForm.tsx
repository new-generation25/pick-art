"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ImagePlus, ScanText } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loginHref } from "@/lib/reports";
import {
    checkLeaflet, givenFields, DAILY_LIMIT, IMAGE_KINDS, PRIVACY_NOTE, RIGHTS_CHECKS, RIGHTS_ONE, RIGHTS_VERSION_SITE, type LeafletInput,
} from "@/lib/leaflets";
import { applyReading, type LeafletReading } from "@/lib/leafletRead";

const EMPTY: LeafletInput = { image_kind: "", group_name: "", official_url: "", title: "", date_text: "", venue: "", note: "", rights: [false] };

type Mine = { id: string; status: "uploaded" | "read" | "published" | "rejected"; created_at: string; group_name: string | null; given: Record<string, string>; event_id: string | null; ai_result: any };
const STATUS = { uploaded: "올림 — 글자 읽기 기다리는 중", read: "읽음 — 운영자 확인 중", published: "피카에 올라감", rejected: "반영하지 않음" } as const;

/** 이미지를 긴 변 2048px 안으로 줄여 JPEG로 다시 저장한다. 다시 그리면서 사진 위치(EXIF) 같은 정보가 빠진다 */
export async function shrink(file: File): Promise<Blob> {
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) throw new Error("decode");
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("encode");
    return blob;
}

export function LeafletForm() {
    const [userId, setUserId] = useState<string | null | undefined>(undefined);
    const [form, setForm] = useState<LeafletInput>(EMPTY);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [errors, setErrors] = useState<string[]>([]);
    const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
    const [mine, setMine] = useState<Mine[]>([]);
    // 이미지 자동인식(운영자 2026-12-02): 사진을 고르면 바로 서버(/api/leaflet/read, Claude)가 인쇄된 글자를 읽어 빈 칸만 채운다
    const [readState, setReadState] = useState<"idle" | "reading" | "done" | "error">("idle");
    const [readMsg, setReadMsg] = useState("");
    const [moreOpen, setMoreOpen] = useState(false);
    const formRef = useRef(form);   // 읽기가 끝난 때의 양식(그사이 적은 칸은 덮지 않는다)
    useEffect(() => { formRef.current = form; }, [form]);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => setUserId(session?.user?.id ?? null));
    }, []);

    const loadMine = useCallback(async () => {
        const { data } = await supabase.from("leaflet_submissions")
            .select("id,status,created_at,group_name,given,event_id,ai_result").order("created_at", { ascending: false }).limit(20);
        setMine((data || []) as Mine[]);
    }, []);
    useEffect(() => { if (userId) loadMine(); }, [userId, loadMine]);

    const set = (k: "group_name" | "official_url" | "title" | "date_text" | "venue" | "note") =>
        (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { const value = e.currentTarget.value; setForm(f => ({ ...f, [k]: value })); };

    const readImage = async (f: File) => {
        setReadState("reading"); setReadMsg("");
        try {
            let blob: Blob;
            try { blob = await shrink(f); } catch { throw new Error("이 이미지를 열지 못했어요. jpg·png 파일로 바꿔 주세요."); }
            const image = await new Promise<string>((ok, bad) => {
                const r = new FileReader();
                r.onload = () => ok(String(r.result || "").replace(/^data:[^,]+,/, ""));
                r.onerror = () => bad(new Error("이미지를 읽지 못했어요."));
                r.readAsDataURL(blob);
            });
            const { data: { session } } = await supabase.auth.getSession();
            const res = await fetch("/api/leaflet/read", {
                method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token || ""}` },
                body: JSON.stringify({ image, media_type: "image/jpeg" }),
            });
            const out = await res.json().catch(() => ({})) as { reading?: LeafletReading; error?: string };
            if (!res.ok || !out.reading) throw new Error(out.error || "이미지를 읽지 못했어요. 칸을 직접 적어 주셔도 됩니다.");
            const reading = out.reading;
            if (!reading.readable) { setReadState("done"); setReadMsg("행사 안내 글자를 찾지 못했어요. 칸을 직접 적어 주세요."); return; }
            const r = applyReading(formRef.current, reading);
            setForm(r.form); setReadState("done"); setMoreOpen(true);
            setReadMsg(r.filled.length ? `이미지에서 읽어 ${r.filled.join(" · ")} 칸을 채웠어요. 맞는지 확인하고 고쳐 주세요.`
                : "읽었지만 비어 있는 칸이 없어 그대로 두었어요.");
        } catch (err) {
            setReadState("error"); setReadMsg((err as Error).message);
        }
    };

    const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.currentTarget.files?.[0] ?? null;
        setFile(f);
        setPreview(p => { if (p) URL.revokeObjectURL(p); return f ? URL.createObjectURL(f) : null; });
        if (f) readImage(f); else { setReadState("idle"); setReadMsg(""); }
    };

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs = checkLeaflet(form, file);
        setErrors(errs);
        if (errs.length || !file || !userId) return;
        setState("sending");
        try {
            const { data: today } = await supabase.rpc("my_leaflets_today");
            if (typeof today === "number" && today >= DAILY_LIMIT) throw new Error(`limit`);
            let blob: Blob;
            try { blob = await shrink(file); } catch { throw new Error("decode"); }
            if (blob.size > 10 * 1024 * 1024) throw new Error("big");
            const id = crypto.randomUUID();
            const path = `${userId}/${id}.jpg`;
            const up = await supabase.storage.from("leaflets").upload(path, blob, { contentType: "image/jpeg", upsert: false });
            if (up.error) throw new Error("upload");
            const { error } = await supabase.from("leaflet_submissions").insert({
                id, image_path: path, image_kind: form.image_kind, group_name: form.group_name.trim(),
                official_url: form.official_url.trim() || null, given: givenFields(form), note: form.note.trim() || null,
                rights_version: RIGHTS_VERSION_SITE,
            });
            if (error) throw new Error(error.message.includes("row-level security") ? "limit" : "insert");
            setState("sent");
            setForm(EMPTY); setFile(null); setPreview(null); setReadState("idle"); setReadMsg(""); setMoreOpen(false);
            loadMine();
        } catch (err) {
            const m = (err as Error).message;
            setErrors([
                m === "limit" ? `오늘은 더 올릴 수 없어요(하루 ${DAILY_LIMIT}장). 내일 다시 올려 주세요.`
                    : m === "decode" ? "이 이미지를 열지 못했어요. jpg·png 파일로 바꿔 올려 주세요(아이폰 HEIC는 «호환성 우선»으로 저장)."
                    : m === "big" ? "줄여도 10MB가 넘어요. 더 작은 이미지로 올려 주세요."
                    : "올리지 못했습니다. 잠시 뒤 다시 해 주세요.",
            ]);
            setState("idle");
        }
    };

    if (userId === undefined) return null;
    // 모양은 /tip 제보 양식·/partners 양식과 같게 (운영자 2026-11-29 «접수 페이지 디자인을 약간 수정해야 겠어, 버튼도 입력칸도»):
    //   흰 카드(모서리 14px·옅은 그림자), 입력칸 흰 바탕·1px 선·모서리 10px·높이 44px·글자 16px(아이폰이 화면을 확대하지 않게),
    //   먹색 테두리 없음. 주 버튼은 짙은 초록 꽉 찬 알약(폭 100%·높이 52px), 보조 버튼은 흰 알약 + 1.5px 선
    const card = "rounded-[14px] bg-card p-5 text-[15px] shadow-[0_1px_4px_rgba(30,26,21,.08)]";
    const primary = "flex h-[52px] w-full items-center justify-center rounded-full bg-accent px-6 text-[17px] font-bold text-on-accent no-underline disabled:opacity-50";
    const secondary = "flex h-12 items-center justify-center rounded-full bg-card px-5 text-[15px] font-semibold text-ink no-underline shadow-[inset_0_0_0_1.5px_#CFC5B4]";
    if (userId === null) {
        return (
            <div className={card}>
                <p className="leading-relaxed text-ink">리플렛은 로그인한 뒤 올릴 수 있어요. 누가 보냈는지 알아야 확인할 때 다시 여쭐 수 있습니다. 로그인하면 이 화면으로 돌아와요.</p>
                <Link href={loginHref("/tip/leaflet")} className={`${primary} mt-4`}>로그인하고 올리기</Link>
            </div>
        );
    }

    const field = "w-full rounded-[10px] border border-line bg-card px-3 py-2.5 text-[16px] text-ink";
    const line = `${field} h-11`;   // 한 줄 입력칸
    const label = "mb-1 block text-[15px] font-bold text-ink";
    const hint = "mt-1 text-[13px] leading-relaxed text-ink-soft";
    const kindHint = IMAGE_KINDS.find(k => k.value === form.image_kind)?.hint;
    return (
        <div className="flex flex-col gap-10">
            {state === "sent" ? (
                <div className={card} role="status">
                    <p className="pica-display text-[22px] text-ink">고맙습니다. 리플렛을 받았어요.</p>
                    <p className="mt-2 leading-relaxed text-ink-soft">글자를 읽어 행사 칸을 채운 뒤 운영자가 확인하고 올립니다. 진행 상황은 아래 «내가 보낸 리플렛»에서 볼 수 있어요.</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <button type="button" onClick={() => setState("idle")} className={secondary}>하나 더 올리기</button>
                    </div>
                </div>
            ) : (
                <form onSubmit={send} className="flex flex-col gap-3" noValidate>
                    <fieldset>
                        <legend className={label}>이미지 종류</legend>
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="이미지 종류">
                            {IMAGE_KINDS.map(k => {
                                const on = form.image_kind === k.value;
                                return (
                                    <button key={k.value} type="button" role="radio" aria-checked={on} onClick={() => setForm(f => ({ ...f, image_kind: k.value }))}
                                        className={`h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold ${on ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4]"}`}>
                                        {k.label}
                                    </button>
                                );
                            })}
                        </div>
                        <p className={hint}>{kindHint || "어떤 이미지인지 골라 주세요. 파일은 포스터로도 쓰고, 찍은 사진은 글자만 읽습니다."}</p>
                    </fieldset>

                    <div>
                        <span className={label}>리플렛·포스터 이미지</span>
                        {/* 기본 파일 버튼은 숨기고 알약으로 연다. sr-only 라 아이폰 사진 고르기는 그대로 동작한다(/tip 과 같은 방식) */}
                        <input id="leaflet-photo" type="file" accept="image/jpeg,image/png,image/webp,image/*" onChange={pick} className="peer sr-only" />
                        <label htmlFor="leaflet-photo" className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-card px-4 text-[15px] font-semibold text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--pk-accent)]">
                            <ImagePlus size={18} aria-hidden />{file ? "다른 사진으로 바꾸기" : "포스터·리플렛 사진 고르기"}
                        </label>
                        {preview && <img src={preview} alt="올릴 이미지 미리보기" className="mt-2 max-h-72 w-auto rounded-[8px] border border-line" />}
                        {file && (
                            <div className="mt-2 flex flex-col gap-1.5">
                                <button type="button" onClick={() => readImage(file)} disabled={readState === "reading"} className={`${secondary} gap-2 disabled:opacity-60`}>
                                    <ScanText size={18} aria-hidden />{readState === "reading" ? "이미지에서 글자 읽는 중…" : "이미지 자동인식"}
                                </button>
                                {readMsg && <p className={`text-[13.5px] leading-relaxed ${readState === "error" ? "font-semibold text-[#8f2218]" : "text-ink-soft"}`} role="status">{readMsg}</p>}
                            </div>
                        )}
                    </div>

                    <div>
                        <label htmlFor="leaflet-group" className={label}>단체 이름</label>
                        <input id="leaflet-group" value={form.group_name} onChange={set("group_name")} maxLength={80} className={line} placeholder="예) 극단 ○○, ○○ 갤러리" />
                    </div>
                    <div>
                        <label htmlFor="leaflet-url" className={label}>공식 안내 주소 <span className="font-normal text-ink-soft">(있으면)</span></label>
                        <input id="leaflet-url" value={form.official_url} onChange={set("official_url")} inputMode="url" autoCapitalize="none" autoCorrect="off" className={line} placeholder="누리집·인스타그램 게시물·예매 페이지 주소" />
                        <p className={hint}>적어 주시면 행사 화면의 «원본 안내»가 이 주소로 이어집니다. 없으면 «단체 제공»으로 표시합니다.</p>
                    </div>

                    <details open={moreOpen} onToggle={e => setMoreOpen(e.currentTarget.open)} className="rounded-[12px] border border-line bg-card px-3.5 py-2.5">
                        <summary className="cursor-pointer text-[15px] font-bold text-ink">아는 내용 먼저 적기 <span className="font-normal text-ink-soft">(선택 — 비우면 이미지에서 읽습니다)</span></summary>
                        <div className="mt-2.5 flex flex-col gap-2.5">
                            <input value={form.title} onChange={set("title")} maxLength={200} className={line} placeholder="행사 이름" aria-label="행사 이름" />
                            <input value={form.date_text} onChange={set("date_text")} maxLength={200} className={line} placeholder="날짜·시간 (예: 2026.12.5(토) 19:30)" aria-label="날짜·시간" />
                            <input value={form.venue} onChange={set("venue")} maxLength={200} className={line} placeholder="장소" aria-label="장소" />
                            <textarea value={form.note} onChange={set("note")} maxLength={1000} rows={2} className={field} placeholder="더 알려 줄 것 (예매 방법, 바뀐 내용 등)" aria-label="더 알려 줄 것" />
                        </div>
                    </details>

                    {/* 권리 확인: /partners 동의 상자처럼 흰 카드 + 맨 위 «모두 동의해요» 하나 + 항목 한 줄씩. 저장 값(rights_version)은 그대로 */}
                    <fieldset className={`${card} !p-4`}>
                        <legend className="sr-only">권리 확인</legend>
                        <label className="flex cursor-pointer items-start gap-2.5 text-[15.5px] font-bold leading-relaxed text-ink">
                            <input type="checkbox" checked={form.rights[0]} className="mt-1 h-5 w-5 flex-none accent-[var(--pk-accent)]"
                                onChange={e => { const v = e.currentTarget.checked; setForm(f => ({ ...f, rights: [v] })); }} />
                            <span>모두 동의해요 <span className="block text-[13.5px] font-semibold text-ink-soft">{RIGHTS_ONE}</span></span>
                        </label>
                        <ul className="mt-2.5 flex list-none flex-col gap-1.5 border-t border-line p-0 pt-2.5 text-[13.5px] leading-relaxed text-ink">
                            {RIGHTS_CHECKS.map(text => (
                                <li key={text} className="flex items-start gap-2"><Check size={15} className="mt-[3px] flex-none text-accent" aria-hidden /><span>{text}</span></li>
                            ))}
                        </ul>
                        <p className="mt-2.5 text-[13px] leading-relaxed text-ink-soft">{PRIVACY_NOTE} 이미지는 1년 동안 보관한 뒤 지웁니다.</p>
                    </fieldset>

                    {errors.length > 0 && (
                        <ul className="list-disc rounded-[10px] bg-[var(--pk-accent-soft)] py-3 pl-8 pr-4 text-[14.5px] font-semibold leading-relaxed text-ink" role="alert">
                            {errors.map(e => <li key={e}>{e}</li>)}
                        </ul>
                    )}
                    <button type="submit" disabled={state === "sending"} className={primary}>
                        {state === "sending" ? "올리는 중…" : "리플렛 올리기"}
                    </button>
                </form>
            )}

            {mine.length > 0 && (
                <section>
                    <h2 className="pica-display text-[22px] text-ink">내가 보낸 리플렛</h2>
                    <ul className="mt-3 divide-y divide-line border-y border-line">
                        {mine.map(m => (
                            <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-[14px]">
                                <span className="min-w-0 font-semibold text-ink">
                                    {m.given?.title || m.ai_result?.title?.value || m.group_name || "제목 읽는 중"}
                                    <span className="ml-2 font-normal text-ink-soft">{new Date(m.created_at).toLocaleDateString("ko-KR")}</span>
                                </span>
                                {m.status === "published" && m.event_id
                                    ? <Link href={`/events/${m.event_id}`} className="font-bold text-accent underline underline-offset-4">{STATUS.published} →</Link>
                                    : <span className="text-ink-soft">{STATUS[m.status]}</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
