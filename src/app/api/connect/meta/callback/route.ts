import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { verifyState } from "@/lib/platforms/oauth-state";
import { connectMeta } from "@/lib/platforms/meta";
import { db } from "@/lib/db";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const state = verifyState(url.searchParams.get("state"), "meta");
  const session = await getSession();
  if (!state || !session || session.user.id !== state.userId) redirect(`/app/setup?error=${encodeURIComponent("The Facebook connection expired. Please try again.")}#platforms`);
  const owner = await db.member.findFirst({ where: { businessId: state.businessId, userId: state.userId, role: "OWNER", active: true } });
  if (!owner) redirect(`/app/setup?error=${encodeURIComponent("Only the owner can connect platforms.")}#platforms`);
  const err = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (err) redirect(`/app/setup?error=${encodeURIComponent(`Facebook said: ${err}`)}#platforms`);
  let message: string;
  try {
    const r = await connectMeta(state.businessId, url.searchParams.get("code") ?? "");
    message = `Facebook (${r.page})${r.instagram ? ` and Instagram (@${r.instagram})` : ""}`;
  } catch (e) {
    redirect(`/app/setup?error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}#platforms`);
  }
  redirect(`/app/setup?connected=${encodeURIComponent(message)}#platforms`);
}
