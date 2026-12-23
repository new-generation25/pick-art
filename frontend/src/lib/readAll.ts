// DB(PostgREST)는 한 번에 1,000행까지만 준다 — .limit(3000) 을 적어도 1,000행에서 끊긴다(12/23 점검: 출처 1,390곳 중 1,000곳만 보였다).
// 1,000행씩 .range() 로 나눠 끝까지 받는다. 순서가 흔들리지 않게 부르는 쪽이 유일한 열(id)까지 정렬해야 한다.
export async function readAll<T>(
    page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
    max = 20000,
): Promise<{ data: T[]; error: string }> {
    const out: T[] = [];
    for (let from = 0; from < max; from += 1000) {
        const { data, error } = await page(from, from + 999);
        if (error) return { data: out, error: error.message };
        out.push(...((data || []) as T[]));
        if (!data || data.length < 1000) break;
    }
    return { data: out, error: "" };
}
