// 수집기 collector/tools/venue_region.py 가 raw_posts.content.venue_check 에 적는 «장소 검색 결과»의 단서(hint)를 사람이 읽는 한 줄로.
// hint 는 객체다: { in: 글에 나온 부산·경남 지명[], out: 부산·경남 밖 지명[], gn_word: «경남» 낱말이 있는지, account_region: 계정으로 본 지역 }.
// 예전 화면은 문자열로 여겨 그대로 그렸다가 React 오류(#31)로 «사람 판단» 자세히 보기가 통째로 «화면을 불러오지 못했어요»가 됐다(2026-12-01).

type Hint = { in?: unknown; out?: unknown; gn_word?: unknown; account_region?: unknown };

const names = (v: unknown) => (Array.isArray(v) ? v.filter(x => typeof x === "string" && x.trim()) as string[] : []);

/** venue_check.hint(객체 또는 문자열) → 한 줄. 보일 것이 없으면 "" */
export function venueHintText(hint: unknown): string {
    if (hint == null) return "";
    if (typeof hint === "string") return hint.trim();
    if (typeof hint !== "object" || Array.isArray(hint)) return "";
    const h = hint as Hint;
    const parts: string[] = [];
    const inside = names(h.in), outside = names(h.out);
    if (inside.length) parts.push(`글에 나온 부산·경남 지명: ${inside.join(", ")}`);
    if (outside.length) parts.push(`밖 지명: ${outside.join(", ")}`);
    if (h.gn_word === true) parts.push("«경남» 낱말 있음");
    if (typeof h.account_region === "string" && h.account_region.trim()) parts.push(`계정 지역: ${h.account_region.trim()}`);
    return parts.join(" · ");
}

/** venue_check.note(문자열만) */
export function venueNoteText(note: unknown): string {
    return typeof note === "string" ? note.trim() : "";
}
