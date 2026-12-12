"use client";

import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A panel that slides in from the right: logs, traces, details and setup forms live here, so the
 * pages themselves stay short and only show what you look at every time.
 * Open it with the trigger, or open it from the URL (defaultOpen + closeHref, e.g. ?run=…).
 */
export function Drawer({
  title,
  description,
  trigger,
  triggerClassName,
  defaultOpen = false,
  closeHref,
  width = "max-w-2xl",
  hash,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  trigger?: ReactNode;
  triggerClassName?: string;
  defaultOpen?: boolean;
  closeHref?: string;
  width?: string;
  /** Opens when the URL hash matches, e.g. /app/setup#menu. */
  hash?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // A new ?run=… in the URL opens it again (state adjusted during render, not in an effect).
  const [lastDefault, setLastDefault] = useState(defaultOpen);
  if (lastDefault !== defaultOpen) {
    setLastDefault(defaultOpen);
    setOpen(defaultOpen);
  }
  const router = useRouter();
  const id = useId();
  // Rendered into <body>, so no animated or sticky parent can paint over it.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const close = () => {
    setOpen(false);
    if (hash && window.location.hash === `#${hash}`) history.replaceState(null, "", window.location.pathname + window.location.search);
    if (closeHref) router.push(closeHref, { scroll: false });
  };

  useEffect(() => {
    if (!hash) return;
    const check = () => {
      if (window.location.hash === `#${hash}`) setOpen(true);
    };
    const t = setTimeout(check, 0); // after hydration
    window.addEventListener("hashchange", check);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", check);
    };
  }, [hash]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {trigger && (
        <button type="button" onClick={() => setOpen(true)} className={triggerClassName} aria-haspopup="dialog" aria-expanded={open} aria-controls={id}>
          {trigger}
        </button>
      )}
      {open &&
        mounted &&
        createPortal(
        <div className="fixed inset-0 z-50" role="presentation">
          <button type="button" aria-label="Close" className="absolute inset-0 animate-fade bg-foreground/20 backdrop-blur-[1px]" onClick={close} />
          <aside id={id} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} className={cn("absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-card shadow-2xl animate-in slide-in-from-right duration-200", width)}>
            <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
              <div className="min-w-0">
                <h2 className="text-lg tracking-tight">{title}</h2>
                {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
              </div>
              <button type="button" onClick={close} className="grid size-8 shrink-0 place-items-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" aria-label="Close">
                <X className="size-4" aria-hidden />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          </aside>
        </div>,
          document.body,
        )}
    </>
  );
}

/** A small "i" that explains a screen in a line or two, on hover or focus. */
export function InfoHint({ children, label = "About this screen" }: { children: ReactNode; label?: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" className="grid size-6 place-items-center border border-line text-[12px] font-semibold text-muted-foreground transition-colors hover:border-line-strong hover:text-foreground focus-visible:text-foreground" aria-label={label}>
        i
      </button>
      <span role="tooltip" className="pointer-events-none invisible absolute left-0 top-8 z-40 w-72 border border-line bg-popover p-3 text-[13px] leading-relaxed text-muted-foreground opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
        {children}
      </span>
    </span>
  );
}
