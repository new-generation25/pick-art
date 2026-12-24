// 짧은 주소 /v/<id 앞 8자> → 공간. lib/shortLinkServer
import { shortResponse } from "@/lib/shortLinkServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
    return shortResponse(req, "v", (await params).code);
}
