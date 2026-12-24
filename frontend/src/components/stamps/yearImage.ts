import type { YearCard } from "@/lib/stamps";

/**
 * «올해 한 장» 그림 그리기 (specs/035 FR-009). 1080×1350(4:5) PNG.
 * 받는 값(YearCard)에 숫자·날짜·색만 있으므로 행사 이름·장소·한 줄·포스터는 그릴 수 없다.
 */
const W = 1080, H = 1350, K = W / 343;   // 시안의 폭 343px 을 1080 으로
const GREEN = "#2E6B4E", SERIF = '"Gowun Batang", serif', NUM = '"Space Grotesk", "Pretendard Variable", sans-serif', TEXT = '"Pretendard Variable", Pretendard, sans-serif';

export async function yearImage(c: YearCard): Promise<string | null> {
    const lines = [`${c.year}년에`, "내가 본 무대"], tally = c.solo || c.together ? `혼자 ${c.solo}번, 같이 ${c.together}번` : "";   // 아무도 고르지 않았으면 «0번»을 적지 않는다
    // 글꼴을 다 받은 뒤 그린다. 3초가 지나면 있는 글꼴로
    await Promise.race([
        Promise.all([document.fonts.load(`700 40px ${SERIF}`, lines.join("")), document.fonts.load(`700 40px ${NUM}`, "0123456789.picka.news"), document.fonts.load(`600 40px ${TEXT}`, tally)]).catch(() => undefined),
        new Promise(r => setTimeout(r, 3000)),
    ]);
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    if (!g) return null;
    const pad = 20 * K, top = 24 * K;
    g.fillStyle = GREEN; g.fillRect(0, 0, W, H);
    g.fillStyle = "#fff"; g.textBaseline = "alphabetic";
    g.font = `700 ${27 * K}px ${SERIF}`;
    lines.forEach((t, i) => g.fillText(t, pad, top + (24 + i * 35) * K));
    g.textAlign = "right"; g.font = `700 ${74 * K}px ${NUM}`;
    g.fillText(String(c.count), W - pad, top + 56 * K);

    const foot = H - 22 * K;
    g.font = `600 ${13.5 * K}px ${NUM}`; g.fillText("picka.news", W - pad, foot);
    g.textAlign = "left"; g.font = `600 ${13.5 * K}px ${TEXT}`; g.fillText(tally, pad, foot);

    const n = c.columns, gapX = 10 * K, gapY = 9 * K, edge = 4 * K;
    const w = (W - 2 * pad - (n - 1) * gapX) / n, h = (w - 2 * edge) * 1.25 + 2 * edge;
    const rows = Math.ceil(c.cells.length / n), y0 = top + 74 * K, y1 = foot - 24 * K;
    const start = y0 + Math.max(0, (y1 - y0 - (rows * h + (rows - 1) * gapY)) / 2);
    g.textAlign = "center"; g.textBaseline = "middle";
    c.cells.forEach((cell, i) => {
        const x = pad + (i % n) * (w + gapX), y = start + Math.floor(i / n) * (h + gapY);
        g.fillStyle = "#fff"; g.fillRect(x, y, w, h);
        // 톱니: 네 변을 따라 바탕색 동그라미로 뚫는다
        g.fillStyle = GREEN;
        const r = 1.7 * K, along = (len: number, at: (d: number) => void) => { const m = Math.round(len / (4.8 * K)); for (let k = 0; k <= m; k++) at((len * k) / m); };
        const hole = (a: number, b: number) => { g.beginPath(); g.arc(a, b, r, 0, Math.PI * 2); g.fill(); };
        along(w, d => { hole(x + d, y); hole(x + d, y + h); });
        along(h, d => { hole(x, y + d); hole(x + w, y + d); });
        g.fillStyle = cell.ink; g.fillRect(x + edge, y + edge, w - 2 * edge, h - 2 * edge);
        g.fillStyle = "#fff"; g.font = `700 ${Math.min(13 * K, (w - 2 * edge) * 0.36)}px ${NUM}`;
        g.fillText(cell.text, x + w / 2, y + h / 2);
    });
    return cv.toDataURL("image/png");
}
