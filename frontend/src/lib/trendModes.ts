// 현황 추이 그래프의 «누적 / 날짜별» 바꿔 보기 계산 (운영자 2026-12-07 «누적으로 볼 수 있는 데이터와, 날짜별 데이터를 볼 수 있는 항목들은
// 전환해서 볼 수 있는 버튼들을 넣어. 그래야 실제 추이를 볼 수 있지. 예로 오늘은 아예 협약 건수가 없잖아»). 화면과 떼어 두어 테스트한다.
export type Pt = { day: string; v: number | null };

/** 누적·수준 값 → 그날 늘어난 수(바로 앞 날과의 차이). 앞 날 값이 없으면 비운다 */
export function toDaily(points: Pt[]): Pt[] {
    return points.map((p, i) => {
        const prev = i > 0 ? points[i - 1].v : null;
        return { day: p.day, v: typeof p.v === "number" && typeof prev === "number" ? p.v - prev : null };
    });
}

/** 날짜별 값 → 기간 첫날부터 더해 온 수. 값이 없는 날은 비우고 더하지 않는다 */
export function toCumulative(points: Pt[]): Pt[] {
    let sum = 0;
    return points.map(p => {
        if (typeof p.v !== "number") return { day: p.day, v: null };
        sum += p.v;
        return { day: p.day, v: sum };
    });
}
