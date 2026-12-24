// 짧은 주소 (2026-12-25 운영자 «행사페이지 안내에 너무 주소가 긴데 줄임주소 만들 수 있지 않아?»). 단체 DM·페이스북에 넣는다.
//   /e/<8자> 행사 · /v/<8자> 공간 · /f/<8자> 페이스북에 붙이는 용도(행사에서 먼저, 없으면 공간)
// 8자는 id 의 맨 앞 여덟 글자(16진수). 두 건 이상 맞으면 아무 데나 보내지 않고 못 찾은 것으로 본다.
export type Door = "e" | "v" | "f";
export type Table = "events" | "venues";
/** id 가 from~to 사이인 공개된 것의 id 를 두 개까지. 읽지 못하면 던진다(없는 것과 구분해야 한다) */
export type Finder = (table: Table, from: string, to: string) => Promise<string[]>;

const TABLES: Record<Door, Table[]> = { e: ["events"], v: ["venues"], f: ["events", "venues"] };

/** 주소에서 온 글자 → 여덟 글자. 휴대폰이 첫 글자를 대문자로 바꾼 것은 받아 준다. 모양이 다르면 null(DB 를 읽지 않는다) */
export function shortCode(raw: string): string | null {
    const c = raw.toLowerCase();
    return /^[0-9a-f]{8}$/.test(c) ? c : null;
}

export async function findShort(door: Door, code: string, find: Finder): Promise<{ table: Table; id: string } | null> {
    for (const table of TABLES[door]) {
        const ids = await find(table, `${code}-0000-0000-0000-000000000000`, `${code}-ffff-ffff-ffff-ffffffffffff`);
        if (ids.length > 1) return null;
        if (ids.length === 1) return { table, id: ids[0] };
    }
    return null;
}

/** 보낼 곳. tag: 이름표(utm)를 붙일 접속인지 — 국내의 사람 접속만(/partner 와 같은 까닭, 아래 shortLinkServer) */
export function shortTarget(door: Door, table: Table, id: string, tag: boolean): string {
    const path = `/${table}/${id}`;
    if (!tag) return path;
    const [source, medium] = door === "f" ? ["facebook", "partner"] : ["instagram", "dm"];
    return `${path}?utm_source=${source}&utm_medium=${medium}&utm_campaign=${id.slice(0, 8)}`;
}
