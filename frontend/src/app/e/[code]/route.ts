// 짧은 주소 /e/<id 앞 8자> → 행사. lib/shortLinkServer
import { shortResponse } from "@/lib/shortLinkServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
    return shortResponse(req, "e", (await params).code);
}
