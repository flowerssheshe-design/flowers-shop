import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A round icon button with its own small, tidy label on hover / keyboard focus
 * (owner, 2026-12-10: icons save space; the browser's plain tooltip looked messy).
 */
export function IconButton({
  label,
  className,
  children,
  ...rest
}: { label: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title">) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn("group relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:opacity-70", className)}
      {...rest}
    >
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 hidden [@media(hover:hover)]:block mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-1 text-xs font-normal leading-none text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}
