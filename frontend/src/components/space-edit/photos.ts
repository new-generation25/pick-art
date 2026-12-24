import { supabase } from "@/lib/supabase";
import type { Photo } from "@/lib/spaceEdit";

/** 고른 사진을 긴 쪽 1600px JPEG 로 다시 그린다(사진 위치 정보가 빠진다). 읽을 수 없는 파일이면 오류 — 원본을 그대로 올리지 않는다 */
export async function toJpeg(file: File): Promise<Blob> {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d");
    if (!g) throw new Error("no_canvas");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);   // 투명한 그림의 바탕
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.85));
    if (!out) throw new Error("no_jpeg");
    return out;
}

/** 새로 고른 사진을 올린다: DB 가 내준 이름으로 비공개 원본과 공개 사본 두 곳에. 이미 올린 것(name 있음)은 건너뛴다.
 *  onTry: 공개 사본을 올리기 직전(끝내 쓰이지 않으면 지울 이름). onDone: 한 장을 다 올렸을 때(중간에 끊겨도 다시 올리지 않게) */
export async function uploadPhotos(venueId: string, photos: Photo[], onTry: (name: string) => void, onDone: (url: string, name: string) => void): Promise<Photo[]> {
    const todo = photos.filter(p => !p.name && p.file);
    if (!todo.length) return photos;
    const done = new Map<Photo, string>();
    for (const p of todo) {
        // 이름은 한 장씩 받는다(중간에 끊겨 다시 눌러도 하루 한도를 헛되이 쓰지 않게)
        const { data, error } = await supabase.rpc("space_photo_slots", { p_venue: venueId, p_n: 1 });
        if (error) throw error;
        const name = (data as string[])[0];
        const opt = { contentType: "image/jpeg", cacheControl: "86400" };
        const a = await supabase.storage.from("venue-survey-photos").upload(`space/${name}`, p.file as Blob, opt);
        if (!a.error) onTry(name);
        const b = a.error ? a : await supabase.storage.from("venue-photos").upload(name, p.file as Blob, opt);
        if (b.error) throw new Error("photo_upload");
        done.set(p, name);
        onDone(p.url, name);
    }
    return photos.map(p => (done.has(p) ? { ...p, name: done.get(p) } : p));
}

/** 페이지에서 뺀 사진의 공개 사본을 지운다. 지우지 못한 장수를 돌려준다 */
export async function dropPhotos(names: string[]): Promise<number> {
    if (!names.length) return 0;
    const { data, error } = await supabase.storage.from("venue-photos").remove(names);
    return error ? names.length : names.length - (data?.length || 0);
}
