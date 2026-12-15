"use client";

import { Bell, Menu } from "lucide-react";
import { useNavDrawer } from "./NavDrawerContext";
import { UserMenu } from "./UserMenu";
import { GarageSwitcher } from "./GarageSwitcher";
import { GlobalSearch } from "./GlobalSearch";

export function TopBar({ title, subtitle }: { title: string; subtitle?: string }) {
  const { open } = useNavDrawer();

  return (
    <header className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:gap-3 sm:px-6 sm:py-4">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={open}
          aria-label="Open menu"
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 md:hidden"
        >
          <Menu size={18} />
        </button>
        <div className="min-w-0">
          <h1 className="break-words text-sm font-semibold leading-4 text-slate-900 sm:truncate sm:text-lg sm:leading-normal">
            {title}
          </h1>
          {subtitle ? (
            <p className="hidden truncate text-xs text-slate-500 sm:block sm:text-sm">{subtitle}</p>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        <GlobalSearch />
        <button className="hidden rounded-lg border border-slate-200 p-2 text-slate-500 hover:border-accent-500/40 hover:bg-accent-50 hover:text-accent-600 sm:block">
          <Bell size={16} />
        </button>
        <div className="hidden sm:block"><GarageSwitcher /></div>
        <UserMenu />
      </div>
    </header>
  );
}
