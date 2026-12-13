import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/access";
import { startOAuthState } from "@/lib/platforms/oauth-state";
import { tiktokAuthorizeUrl } from "@/lib/platforms/tiktok";
import { MissingConfigError } from "@/lib/env";

/** Starts "Connect TikTok" (Login Kit for Web, scopes user.info.basic + video.upload). */
export async function GET(): Promise<Response> {
  const { business, user } = await requireOwner();
  let url: string;
  try {
    url = tiktokAuthorizeUrl(await startOAuthState({ businessId: business.id, userId: user.id, platform: "tiktok" }));
  } catch (e) {
    const msg = e instanceof MissingConfigError ? e.message : "Couldn't start the TikTok connection.";
    redirect(`/app/setup?error=${encodeURIComponent(msg)}#platforms`);
  }
  redirect(url);
}
