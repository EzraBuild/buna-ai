"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, LogOut, Plus, Store } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { authClient } from "@/lib/auth-client";
import { switchBusiness } from "./actions";

export function UserMenu({ name, email, businesses, compact = false }: { name: string; email: string; businesses: { id: string; name: string; current: boolean; owner: boolean }[]; compact?: boolean }) {
  const ownsOne = businesses.some((b) => b.owner);
  const router = useRouter();
  const [pending, start] = useTransition();
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "B";
  return (
    <Popover>
      <PopoverTrigger className="flex h-9 w-full min-w-0 items-center gap-2 px-2 text-left text-[13px] transition-colors hover:bg-accent max-lg:justify-center" aria-label={`Account: ${name}`}>
        <span className="grid size-6 shrink-0 place-items-center border border-line-strong font-mono text-[10px]">{initials}</span>
        {!compact && (
          <span className="min-w-0 flex-1 max-lg:hidden">
            <span className="block truncate">{name}</span>
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-64 rounded-none border-line-strong p-1">
        <div className="border-b border-line px-2 py-2">
          <div className="truncate text-sm font-medium">{name}</div>
          <div className="truncate font-mono text-[11px] text-dim">{email}</div>
        </div>
        {businesses.length > 1 && (
          <div className="border-b border-line py-1">
            <div className="label-mono px-2 py-1">Cafés</div>
            {businesses.map((b) => (
              <button key={b.id} type="button" disabled={pending} onClick={() => start(async () => { await switchBusiness(b.id); router.refresh(); })} className="flex h-8 w-full items-center gap-2 px-2 text-left text-[13px] hover:bg-accent">
                <Store className="size-3.5 text-dim" aria-hidden />
                <span className="flex-1 truncate">{b.name}</span>
                {b.current && <Check className="size-3.5 text-crema" aria-label="current" />}
              </button>
            ))}
          </div>
        )}
        {!ownsOne && (
          <a href="/welcome?new=1" className="mt-1 flex h-8 w-full items-center gap-2 px-2 text-left text-[13px] hover:bg-accent">
            <Plus className="size-3.5" aria-hidden /> Hire Buna for your café
          </a>
        )}
        <button
          type="button"
          className="mt-1 flex h-8 w-full items-center gap-2 px-2 text-left text-[13px] hover:bg-accent"
          onClick={async () => {
            await authClient.signOut();
            router.push("/");
          }}
        >
          <LogOut className="size-3.5" aria-hidden /> Sign out
        </button>
      </PopoverContent>
    </Popover>
  );
}
