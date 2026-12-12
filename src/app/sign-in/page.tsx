import { redirect } from "next/navigation";

/** Old link: sign-in lives at /auth/sign-in (Better Auth UI). */
export default function SignInRedirect() {
  redirect("/auth/sign-in");
}
