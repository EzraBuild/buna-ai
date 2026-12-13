import { oauthCallbackQuery } from "@/lib/platforms/oauth-state";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { consumeOAuthState } from "@/lib/platforms/oauth-state";
import { connectMeta } from "@/lib/platforms/meta";
import { db } from "@/lib/db";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  // Untrusted query string: validated before use.
  const q = oauthCallbackQuery.safeParse(Object.fromEntries(url.searchParams));
  if (!q.success) redirect(`/app/setup?error=${encodeURIComponent("That connection link isn't valid. Please try again.")}#platforms`);
  const state = await consumeOAuthState(q.data.state, "meta");
  const session = await getSession();
  if (!state || !session || session.user.id !== state.userId) redirect(`/app/setup?error=${encodeURIComponent("The Facebook connection expired. Please try again.")}#platforms`);
  const owner = await db.member.findFirst({ where: { businessId: state.businessId, userId: state.userId, role: "OWNER", active: true } });
  if (!owner) redirect(`/app/setup?error=${encodeURIComponent("Only the owner can connect platforms.")}#platforms`);
  const err = q.data.error_description ?? q.data.error;
  if (err) redirect(`/app/setup?error=${encodeURIComponent(`Facebook said: ${err}`)}#platforms`);
  let message: string;
  try {
    const r = await connectMeta(state.businessId, q.data.code ?? "");
    message = `Facebook (${r.page})${r.instagram ? ` and Instagram (@${r.instagram})` : ""}`;
  } catch (e) {
    redirect(`/app/setup?error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}#platforms`);
  }
  redirect(`/app/setup?connected=${encodeURIComponent(message)}#platforms`);
}
