import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/access";
import { startOAuthState } from "@/lib/platforms/oauth-state";
import { metaAuthorizeUrl } from "@/lib/platforms/meta";
import { MissingConfigError } from "@/lib/env";

/** Starts "Connect Facebook and Instagram" (Facebook Login, manual flow). */
export async function GET(): Promise<Response> {
  const { business, user } = await requireOwner();
  let url: string;
  try {
    url = metaAuthorizeUrl(await startOAuthState({ businessId: business.id, userId: user.id, platform: "meta" }));
  } catch (e) {
    const msg = e instanceof MissingConfigError ? e.message : "Couldn't start the Facebook connection.";
    redirect(`/app/setup?error=${encodeURIComponent(msg)}#platforms`);
  }
  redirect(url);
}
