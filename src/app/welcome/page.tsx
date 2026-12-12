import { requireUser } from "@/lib/auth";
import { getAccess } from "@/lib/access";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Card, Field, inputClass, buttonClass, Notice } from "@/components/base";
import { createCafe, exploreDemo } from "./actions";

export default async function Welcome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  if (await getAccess()) redirect("/app");
  const { error } = await searchParams;
  const demo = await db.business.findFirst({ where: { isDemo: true } });
  return (
    <main className="mx-auto max-w-lg px-5 py-12">
      <div className="text-2xl font-semibold text-roast">☕ Buna</div>
      <h1 className="mt-6 text-xl font-semibold">Welcome, {user.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Set up your café, or look around the demo café first.</p>
      {error === "name" && <div className="mt-4"><Notice tone="bad">Please enter a café name (2 to 60 characters).</Notice></div>}
      {error === "nodemo" && <div className="mt-4"><Notice tone="warn">The demo café isn&apos;t seeded on this deployment yet.</Notice></div>}
      <Card className="mt-6" title="Hire Buna for your café">
        <form action={createCafe} className="space-y-3">
          <Field label="Café name">
            <input name="name" required minLength={2} maxLength={60} className={inputClass} placeholder="e.g. Tomoca Bole" />
          </Field>
          <Field label="Language for your briefs and approvals">
            <select name="language" className={inputClass} defaultValue="en">
              <option value="en">English</option>
              <option value="am">አማርኛ (Amharic)</option>
            </select>
          </Field>
          <button className={buttonClass.primary}>Create my café</button>
        </form>
      </Card>
      {demo && (
        <Card className="mt-4" title={`Explore ${demo.name}`}>
          <p className="mb-3 text-sm text-muted-foreground">A seeded café with a goal, a plan, a simulated month of posts, codes and a replan. Read-only.</p>
          <form action={exploreDemo}>
            <button className={buttonClass.secondary}>Open the demo café</button>
          </form>
        </Card>
      )}
    </main>
  );
}
