import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Check, LogOut, Menu } from "lucide-react";
import { Link, useLocation } from "react-router";
import logo from "@/assets/logo.png";
import ThemeToggle from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import InstructorAccountMenu from "@/components/instructor/InstructorAccountMenu";
import { Button } from "@/components/ui/button";
import {
    Sheet,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

export type MobileNavigationLink = {
    label: string;
    to: string;
    icon: LucideIcon;
    active: boolean;
};

function NavLinkItem({ link, onNavigate }: { link: MobileNavigationLink; onNavigate: () => void }) {
    const { label, to, icon: Icon, active } = link;
    return (
        <Link
            to={to}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
                "flex min-h-12 items-center gap-3 rounded-lg border-l-2 border-transparent px-3 py-2 text-[16px] outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:bg-muted/80 motion-reduce:transition-none",
                active &&
                "border-primary bg-accent font-medium text-accent-foreground",
            )}
        >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            <span className="min-w-0 flex-1">{label}</span>
            {active && (
                <Check aria-hidden="true" className="size-4 shrink-0" />
            )}
        </Link>
    );
}

export default function MobileNavigation({
    homeTo = "/",
    links,
    accountLinks,
    action,
    onSignOut,
    signingOut,
    error,
    loading,
    accountDetail,
    hideAccountMeta = false,
    headerAction,
}: {
    homeTo?: string;
    links: MobileNavigationLink[];
    /** Shown under an "Account" heading, apart from the main links. */
    accountLinks?: MobileNavigationLink[];
    /** A time-sensitive shortcut shown above the links, e.g. today's check-in. */
    action?: ReactNode;
    onSignOut?: () => Promise<void>;
    signingOut?: boolean;
    error?: string;
    loading?: boolean;
    /** Extra line under the name, email and role, e.g. the student's credit balance. */
    accountDetail?: ReactNode;
    /** Leave out the email and role under the name (students see them on their profile page). */
    hideAccountMeta?: boolean;
    /** A short status shown at the right of the top bar, e.g. the student's credit balance. */
    headerAction?: ReactNode;
}) {
    const { profile } = useAuth();
    const { pathname, search } = useLocation();
    const isDesktop = useMediaQuery("(min-width: 1024px)");
    const [open, setOpen] = useState(false);
    const name =
        [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
        "Welcome";
    const role = profile
        ? {
            instructor: "Instructor",
            student: "Student",
            administrator: "Administrator",
        }[profile.role]
        : "Guest";
    const initials = name
        .split(/\s+/)
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
    useEffect(() => {
        setOpen(false);
    }, [pathname, search, isDesktop]);

    return (
        <header
            data-mobile-site-nav
            className="sticky top-0 z-40 h-[var(--mobile-site-nav-height)] shrink-0 border-b bg-background px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 lg:hidden"
        >
            {/* Menu button first (it opens the menu from the left), then the logo. */}
            <div className="flex h-11 items-center gap-3">
                <Sheet open={open} onOpenChange={setOpen}>
                    <SheetTrigger
                        aria-label="Open navigation menu"
                        render={
                            <Button
                                variant="outline"
                                className="h-11 gap-2 px-3 text-[14px] max-md:text-[1rem]"
                            />
                        }
                    >
                        <Menu aria-hidden="true" className="size-4" />
                    </SheetTrigger>
                    <SheetContent side="left" className="w-[calc(100%-2rem)] max-w-sm">
                        {/* The sheet still needs a name for screen readers; no visible "Menu" heading. */}
                        <SheetTitle className="sr-only">Menu</SheetTitle>
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
                            {/* pr-12 keeps the account details clear of the sheet's close button. */}
                            <div className="flex min-w-0 items-center gap-3 border-b pr-12 pb-4">
                                {profile?.role === "instructor" ? (
                                    <InstructorAccountMenu avatarClassName="size-10" />
                                ) : (
                                    <Avatar className="size-10">
                                        <AvatarFallback>{initials}</AvatarFallback>
                                    </Avatar>
                                )}
                                <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                                    <p className="text-[16px] font-semibold">{name}</p>
                                    {!hideAccountMeta && profile?.email && (
                                        <p className="text-[13px] text-muted-foreground max-md:text-[1rem]">
                                            {profile.email}
                                        </p>
                                    )}
                                    {!hideAccountMeta && (
                                        <p className="text-[13px] text-muted-foreground max-md:text-[1rem]">{role}</p>
                                    )}
                                    {accountDetail}
                                </div>
                            </div>
                            {loading ? (
                                <p role="status" className="text-sm text-muted-foreground">
                                    Loading account…
                                </p>
                            ) : (
                                <>
                                    {action && <div onClick={() => setOpen(false)}>{action}</div>}
                                    <nav aria-label={`${role} navigation`} className="grid gap-2">
                                        {links.map((link) => (
                                            <NavLinkItem key={link.to} link={link} onNavigate={() => setOpen(false)} />
                                        ))}
                                    </nav>
                                    {accountLinks && accountLinks.length > 0 && (
                                        <nav aria-labelledby="mobile-account-heading" className="grid gap-2 border-t pt-4">
                                            <h2 id="mobile-account-heading" className="px-3 text-[13px] font-medium text-muted-foreground max-md:text-[1rem]">
                                                Account
                                            </h2>
                                            {accountLinks.map((link) => (
                                                <NavLinkItem key={link.to} link={link} onNavigate={() => setOpen(false)} />
                                            ))}
                                        </nav>
                                    )}
                                </>
                            )}
                        </div>
                        {/* Pinned above Sign out in every portal, outside the scrolling links. */}
                        <div className="flex min-h-12 shrink-0 items-center justify-between border-t px-3 pt-4">
                            <span className="text-[16px]">Appearance</span>
                            <ThemeToggle />
                        </div>
                        {onSignOut && (
                            <div className="shrink-0 space-y-2">
                                <Button
                                    variant="destructive"
                                    onClick={() => void onSignOut()}
                                    disabled={signingOut}
                                    aria-busy={signingOut}
                                    className="h-11 w-full"
                                >
                                    <LogOut aria-hidden="true" />
                                    {signingOut ? "Signing out…" : "Sign out"}
                                </Button>
                                {error && (
                                    <p
                                        role="alert"
                                        className="text-sm text-destructive [overflow-wrap:anywhere]"
                                    >
                                        {error}
                                    </p>
                                )}
                            </div>
                        )}
                    </SheetContent>
                </Sheet>
                <Link
                    to={homeTo}
                    aria-label="Aikido Shinju-Kai home"
                    className="flex min-h-11 min-w-0 items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <img
                        src={logo}
                        alt=""
                        width={32}
                        height={32}
                        className="size-8 shrink-0 object-contain"
                    />
                    <span className="min-w-0 leading-tight">
                        <span className="block text-[14px] font-semibold max-md:text-[1rem]">
                            <span className="text-primary">Aikido</span>{" "}
                            <span className="whitespace-nowrap text-brand-red-ink">
                                Shinju-Kai
                            </span>
                        </span>
                        {profile && (
                            <span className="mt-0.5 block text-3xs leading-none font-normal tracking-normal text-muted-foreground">
                                {role}
                            </span>
                        )}
                    </span>
                </Link>
                {headerAction && <div className="ml-auto shrink-0">{headerAction}</div>}
            </div>
        </header>
    );
}
