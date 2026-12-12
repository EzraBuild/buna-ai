"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, LogOut, Store } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { authClient } from "@/lib/auth-client";
import { switchBusiness } from "./actions";

export function UserMenu({ name, email, businesses }: { name: string; email: string; businesses: { id: string; name: string; current: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "B";
  return (
    <Popover>
      <PopoverTrigger className="grid size-9 place-items-center rounded-full bg-roast text-sm font-semibold text-cream" aria-label={`Account: ${name}`}>
        {initials}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="px-2 py-1.5">
          <div className="truncate text-sm font-semibold">{name}</div>
          <div className="truncate text-xs text-muted-foreground">{email}</div>
        </div>
        {businesses.length > 1 && (
          <div className="mt-1 border-t border-border pt-1">
            {businesses.map((b) => (
              <button key={b.id} type="button" disabled={pending} onClick={() => start(async () => { await switchBusiness(b.id); router.refresh(); })} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary">
                <Store className="size-4 text-mocha" aria-hidden />
                <span className="flex-1 truncate">{b.name}</span>
                {b.current && <Check className="size-4 text-good" aria-label="current" />}
              </button>
            ))}
          </div>
        )}
        <div className="mt-1 border-t border-border pt-1">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary"
            onClick={async () => {
              await authClient.signOut();
              router.push("/");
            }}
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
