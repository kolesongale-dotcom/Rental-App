"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Bell, Building, Check, ChevronDown, LogOut, Menu, Palette, Shield, User } from "lucide-react";
import { AppLogo } from "@/components/app/app-logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { initials } from "@/components/shared/format";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/(auth)/actions";
import { setPropertyFilterAction } from "@/app/(staff)/actions";

export type ModuleLink = { key: "lt" | "st" | "admin"; label: string; href: string };
type PropertyOption = { id: string; name: string };

function activeModule(pathname: string) {
  const seg = pathname.split("/")[1];
  return seg === "lt" || seg === "st" || seg === "admin" ? seg : null;
}

function usePropertySwitch(selectedId: string | null) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, start] = useTransition();
  const select = (id: string) =>
    start(async () => {
      await setPropertyFilterAction(id);
      const qs = new URLSearchParams(searchParams.toString());
      if (id === "all") qs.delete("property");
      else qs.set("property", id);
      qs.delete("page");
      const s = qs.toString();
      router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
      router.refresh();
    });
  const fromUrl = searchParams.get("property");
  return { select, pending, current: fromUrl && fromUrl !== "all" ? fromUrl : selectedId };
}

function PropertySwitcher({ properties, selectedId, className }: { properties: PropertyOption[]; selectedId: string | null; className?: string }) {
  const { select, pending, current } = usePropertySwitch(selectedId);
  const multiple = properties.length > 1;
  const active = properties.find((p) => p.id === current) ?? (multiple ? null : properties[0]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("h-9 max-w-64 gap-1.5 font-normal", className)} aria-busy={pending}>
          <Building className="size-4 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">Property:</span>
          <span className="truncate font-medium">{active ? active.name : "All properties"}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Show data for</DropdownMenuLabel>
        {multiple && (
          <DropdownMenuItem onSelect={() => select("all")}>
            <Check className={cn("size-4", active ? "opacity-0" : "")} aria-hidden />
            All properties
          </DropdownMenuItem>
        )}
        {properties.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => select(p.id)}>
            <Check className={cn("size-4", active?.id === p.id ? "" : "opacity-0")} aria-hidden />
            <span className="truncate">{p.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: { user: { name: string; email: string } }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2" aria-label={`Account menu for ${user.name}`}>
          <Avatar className="size-7">
            <AvatarFallback className="bg-muted text-xs font-medium">{initials(user.name)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{user.name.split(" ")[0]}</span>
          <ChevronDown className="hidden size-3.5 text-muted-foreground sm:inline" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="grid text-sm leading-tight">
            <span className="truncate font-medium">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/me/profile">
            <User className="size-4" /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/me/security">
            <Shield className="size-4" /> Security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/me/appearance">
            <Palette className="size-4" /> Appearance
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut className="size-4" /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationsBell() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="size-9" aria-label="Notifications">
          <Bell className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="border-b px-4 py-3 text-sm font-medium">Notifications</div>
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
      </PopoverContent>
    </Popover>
  );
}

/** Shared landlord top bar (DECISIONS D-007, Option A neutral). Same look in every module. */
export function TopBar({
  user,
  modules,
  properties,
  selectedPropertyId,
}: {
  user: { name: string; email: string };
  modules: ModuleLink[];
  properties: PropertyOption[];
  selectedPropertyId: string | null;
}) {
  const pathname = usePathname();
  const current = activeModule(pathname);
  const currentLabel = modules.find((m) => m.key === current)?.label;

  return (
    <header className="sticky top-0 z-30 h-14 shrink-0 border-b border-zinc-200 bg-white font-[family-name:var(--font-geist-sans)] text-sm dark:border-border dark:bg-card">
      <div className="flex h-full items-center gap-2 px-3 sm:px-4">
        {(modules.length > 0 || properties.length > 0) && (
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="size-10 md:hidden" aria-label="Open navigation">
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72">
              <SheetHeader>
                <SheetTitle>Rentals</SheetTitle>
                <SheetDescription className="sr-only">Switch module or property</SheetDescription>
              </SheetHeader>
              <nav aria-label="Modules" className="grid gap-1 px-4">
                {modules.map((m) => (
                  <Link
                    key={m.key}
                    href={m.href}
                    className={cn(
                      "flex min-h-11 items-center rounded-md px-3 text-sm",
                      current === m.key ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {m.label}
                  </Link>
                ))}
              </nav>
              {properties.length > 0 && (
                <div className="px-4">
                  <PropertySwitcher properties={properties} selectedId={selectedPropertyId} className="w-full max-w-none justify-start" />
                </div>
              )}
            </SheetContent>
          </Sheet>
        )}

        <Link href="/" className="flex h-10 items-center rounded-md px-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label="Rentals home">
          <AppLogo />
        </Link>

        {currentLabel && <span className="truncate font-medium md:hidden">· {currentLabel}</span>}

        {modules.length > 0 && (
          <>
            <span className="mx-1 hidden h-5 w-px bg-border md:block" aria-hidden />
            <nav aria-label="Modules" className="hidden h-full items-stretch gap-1 md:flex">
              {modules.map((m) => (
                <Link
                  key={m.key}
                  href={m.href}
                  aria-current={current === m.key ? "page" : undefined}
                  className={cn(
                    "flex items-center border-b-2 px-2.5 pt-0.5 transition-colors",
                    current === m.key
                      ? "border-zinc-900 font-medium text-foreground dark:border-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m.label}
                </Link>
              ))}
            </nav>
          </>
        )}

        {properties.length > 0 && (
          <>
            <span className="mx-1 hidden h-5 w-px bg-border md:block" aria-hidden />
            <div className="hidden md:block">
              <PropertySwitcher properties={properties} selectedId={selectedPropertyId} />
            </div>
          </>
        )}

        <div className="ml-auto flex items-center gap-1">
          <NotificationsBell />
          <UserMenu user={user} />
        </div>
      </div>
    </header>
  );
}
