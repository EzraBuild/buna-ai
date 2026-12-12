import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { verifyState } from "@/lib/platforms/oauth-state";
import { connectTikTok } from "@/lib/platforms/tiktok";
import { db } from "@/lib/db";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const state = verifyState(url.searchParams.get("state"), "tiktok");
  const session = await getSession();
  if (!state || !session || session.user.id !== state.userId) redirect(`/app/setup?error=${encodeURIComponent("The TikTok connection expired. Please try again.")}#platforms`);
  const owner = await db.member.findFirst({ where: { businessId: state.businessId, userId: state.userId, role: "OWNER", active: true } });
  if (!owner) redirect(`/app/setup?error=${encodeURIComponent("Only the owner can connect platforms.")}#platforms`);
  const err = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (err) redirect(`/app/setup?error=${encodeURIComponent(`TikTok said: ${err}`)}#platforms`);
  let name: string;
  try {
    name = await connectTikTok(state.businessId, url.searchParams.get("code") ?? "");
  } catch (e) {
    redirect(`/app/setup?error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}#platforms`);
  }
  redirect(`/app/setup?connected=${encodeURIComponent(`TikTok (${name})`)}#platforms`);
}
