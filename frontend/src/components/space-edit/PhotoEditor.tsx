"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, X } from "lucide-react";
import { MAX_PHOTOS, type Photo } from "@/lib/spaceEdit";
import { toJpeg } from "./photos";
import { bad, hint, side } from "./style";

/** 사진 올리기·빼기·순서·입구 표시. 여기서는 고르기만 하고, 올리는 것은 저장을 누를 때 */
export function PhotoEditor({ photos, entrance, consent, onChange, onAdd, onConsent, error }: {
    photos: Photo[]; entrance: number | null; consent: boolean; error?: string;
    onChange: (photos: Photo[], entrance: number | null) => void; onConsent: (v: boolean) => void;
    /** 새로 고른 사진을 끝에 더한다. 읽는 동안 순서를 바꾸거나 뺀 것을 되돌리지 않게 목록째 주지 않는다 */
    onAdd: (photos: Photo[]) => void;
}) {
    const pick = useRef<HTMLInputElement>(null);
    const [note, setNote] = useState("");
    const [reading, setReading] = useState(false);
    // 자리를 옮기거나 빼도 입구 표시는 그 사진을 따라간다
    const put = (next: Photo[], ent: Photo | null) => { const i = ent ? next.indexOf(ent) : -1; onChange(next, i < 0 ? null : i); };
    const now = entrance === null ? null : photos[entrance] || null;
    const move = (i: number, d: number) => { const next = [...photos]; [next[i], next[i + d]] = [next[i + d], next[i]]; put(next, now); };

    const add = async (files: File[]) => {
        if (!files.length) return;
        setReading(true);
        const room = MAX_PHOTOS - photos.length, ok: Photo[] = [];
        let failed = 0;
        for (const f of files.slice(0, room)) {
            try { const b = await toJpeg(f); ok.push({ file: b, url: URL.createObjectURL(b) }); } catch { failed++; }
        }
        setReading(false);
        setNote([failed ? `${failed}장은 읽을 수 없는 파일이라 빼 두었어요. JPG나 PNG로 다시 골라 주세요.` : "", files.length > room ? `사진은 ${MAX_PHOTOS}장까지 실을 수 있어요.` : ""].filter(Boolean).join(" "));
        if (ok.length) onAdd(ok);
    };

    return (
        <div>
            <p className={hint}>첫 사진이 맨 위에 크게 보여요. {MAX_PHOTOS}장까지 실을 수 있어요.</p>
            {photos.length > 0 && (
                <ul className="mt-3 grid grid-cols-2 gap-3 min-[900px]:grid-cols-3">
                    {photos.map((p, i) => (
                        <li key={p.name || p.url} className="overflow-hidden rounded-[14px] bg-card shadow-[0_0_0_1px_var(--pk-line)]">
                            {/* eslint-disable-next-line @next/next/no-img-element -- 방금 고른 사진(blob)과 저장소의 공개 사본 */}
                            <img src={p.url} alt={`사진 ${i + 1}`} className="aspect-[4/3] w-full object-cover" />
                            <div className="flex items-center justify-between px-1">
                                <button type="button" aria-label={`사진 ${i + 1} 앞으로`} disabled={i === 0} onClick={() => move(i, -1)} className="grid h-11 w-11 place-items-center text-ink disabled:opacity-30"><ArrowLeft className="h-5 w-5" aria-hidden /></button>
                                <button type="button" aria-label={`사진 ${i + 1} 뒤로`} disabled={i === photos.length - 1} onClick={() => move(i, 1)} className="grid h-11 w-11 place-items-center text-ink disabled:opacity-30"><ArrowRight className="h-5 w-5" aria-hidden /></button>
                                <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => { setNote(""); put(photos.filter(x => x !== p), now === p ? null : now); }} className="grid h-11 w-11 place-items-center text-ink"><X className="h-5 w-5" aria-hidden /></button>
                            </div>
                            <label className="flex min-h-11 cursor-pointer items-center gap-2 border-t border-line/20 px-3 text-[14px] text-ink">
                                <input type="checkbox" checked={i === entrance} onChange={e => onChange(photos, e.currentTarget.checked ? i : null)} className="h-[18px] w-[18px] accent-[var(--pk-accent)]" /> 입구 사진
                            </label>
                        </li>
                    ))}
                </ul>
            )}
            <input ref={pick} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-label="사진 고르기"
                onChange={e => { const files = [...(e.currentTarget.files || [])]; e.currentTarget.value = ""; void add(files); }} />
            <button type="button" disabled={reading || photos.length >= MAX_PHOTOS} onClick={() => pick.current?.click()} className={`${side} mt-3 gap-1.5`}>
                <ImagePlus className="h-[18px] w-[18px]" aria-hidden /> {reading ? "사진을 읽고 있어요" : "사진 더하기"}
            </button>
            {photos.some(p => p.file) && (
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[14.5px] leading-[1.6] text-ink">
                    <input id="se-photos" type="checkbox" checked={consent} onChange={e => onConsent(e.currentTarget.checked)} className="mt-[3px] h-[18px] w-[18px] flex-none accent-[var(--pk-accent)]" />
                    우리 공간이 쓸 수 있는 사진이고, 피카가 공간 페이지와 공간 소개에 쓰는 데 동의해요.
                </label>
            )}
            {(error || note) && <p role="alert" className={bad}>{error || note}</p>}
        </div>
    );
}
