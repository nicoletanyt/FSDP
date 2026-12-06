import { useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Sparkles, Loader2 } from "lucide-react";

import PageHeader from "@/components/shared/layout/PageHeader";
import { StatusBadge } from "@/components/shared/status/StatusBadge";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
    classPassAudience,
    isStudentMembership,
    resolveMembershipType,
    type MembershipType,
} from "@/lib/membership";
import { money } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { studentQueryKeys } from "@/lib/student/query-keys";
import { useAuth } from "@/hooks/use-auth";
import CreditBatchList from "@/components/student/CreditBatchList";
import CreditBalanceCard from "./CreditBalanceCard";
import MembershipGate from "@/components/student/MembershipGate";
import { randomUUID } from "@/lib/uuid";
import type { StudentPromotion } from "@/lib/student-promotions";

const UNLIMITED_CREDITS = 9999;

type PassPackage = {
    id: string;
    title: string;
    price: number;
    credits: number;
    /** Membership fees extend the membership itself; class passes add credits. */
    kind?: "class" | "membership";
    /** Shown after the price: the per-class price, a discount, or how it's billed. Left out when it would repeat the line above. */
    priceNote?: string;
    validity: string;
    popular?: boolean;
    originalPrice?: number;
};

const ADULT_PASSES: PassPackage[] = [
    {
        id: "adult-10",
        title: "10 Session Pass",
        price: 270,
        credits: 10,
        priceNote: "$27.00 per class",
        validity: "Valid for 11 weeks",
    },
    {
        id: "adult-25",
        title: "25 Session Pass",
        price: 600,
        credits: 25,
        priceNote: "$24.00 per class",
        validity: "Valid for 4 months",
        popular: true,
    },
    {
        id: "adult-50",
        title: "50 Session Pass",
        price: 980,
        credits: 50,
        priceNote: "$19.60 per class",
        validity: "Valid for 6 months",
    },
    {
        id: "adult-1y",
        title: "1 Year Unlimited Pass",
        price: 2246.4,
        credits: UNLIMITED_CREDITS,
        priceNote: "Includes 10% discount",
        validity: "Valid for 12 months",
    },
    {
        id: "adult-12w",
        title: "12 Weeks' Unlimited Pass",
        price: 96,
        credits: UNLIMITED_CREDITS,
        priceNote: "every 2 weeks · 6 payments",
        validity: "Valid for 12 weeks",
    },
    {
        id: "adult-3m",
        title: "3 Months' Unlimited Pass",
        price: 576,
        credits: UNLIMITED_CREDITS,
        validity: "Valid for 3 months",
    },
];

const JUNIOR_PASSES: PassPackage[] = [
    {
        id: "junior-1m",
        title: "1 Month Pass",
        price: 150,
        credits: 4,
        priceNote: "$37.50 per class",
        validity: "Valid for 5 weeks",
    },
    {
        id: "junior-6m-24",
        title: "6 Months Pass (24 Sessions)",
        price: 834,
        credits: 24,
        priceNote: "$34.75 per class",
        validity: "Valid for 6 months",
        popular: true,
    },
    {
        id: "junior-6m-50",
        title: "6 Months Pass (50 Sessions)",
        price: 1200,
        credits: 50,
        priceNote: "$24.00 per class",
        validity: "Valid for 6 months",
    },
];

// Membership and registration fees are one-time payments. They are the same for
// every member, so they are never discounted by membership type or a student card.
const MEMBERSHIP_FEES: PassPackage[] = [
    {
        id: "reg-fee",
        title: "Registration/Material Fees 【New Enrolment】",
        price: 60.0,
        credits: 1,
        validity: "Valid for 12 months",
        kind: "membership",
    },
    {
        id: "renew-1y",
        title: "Annual Membership Fees Renewal 【Existing Member】",
        price: 48.0,
        credits: 1,
        validity: "Valid for 12 months",
        kind: "membership",
    },
    {
        id: "renew-5y",
        title: "5 Years Annual Membership Fees Renewal 【Existing Members】",
        price: 240.0,
        credits: 1,
        validity: "Valid for 5 years",
        kind: "membership",
    },
    {
        id: "renew-10y",
        title: "10 Years Annual Membership Fees Renewal 【Existing Members】",
        price: 480.0,
        credits: 1,
        validity: "Valid for 10 years",
        kind: "membership",
    },
];

const STUDENT_DISCOUNT = 0.5;

async function checkoutErrorMessage(error: unknown) {
    // The checkout service couldn't be reached at all (offline, blocked): say so plainly.
    if ((error as { name?: string } | null)?.name === "FunctionsFetchError") {
        return "Couldn't reach checkout. Check your connection and try again.";
    }
    const context = (error as { context?: Response } | null)?.context;
    if (context instanceof Response) {
        try {
            const body = (await context.clone().json()) as { error?: unknown };
            if (typeof body.error === "string" && body.error) return body.error;
        } catch {
            // Fall through to the generic message.
        }
    }
    return error instanceof Error
        ? error.message
        : "Unable to start checkout. Try again.";
}

function applyStudentDiscount(packages: PassPackage[]): PassPackage[] {
    return packages.map((pass) => {
        const price = Math.round(pass.price * STUDENT_DISCOUNT * 100) / 100;
        return {
            ...pass,
            price,
            originalPrice: pass.price,
            priceNote:
                pass.credits === UNLIMITED_CREDITS
                    ? pass.priceNote
                    : `${money.format(price / pass.credits)} per class`,
        };
    });
}

/** Credit packs and unlimited passes are different choices, so they're listed apart. Empty groups are dropped. */
function passGroups(packages: PassPackage[]) {
    return [
        {
            id: "session",
            title: "Session passes",
            passes: packages.filter((pass) => pass.credits !== UNLIMITED_CREDITS),
        },
        {
            id: "unlimited",
            title: "Unlimited passes",
            passes: packages.filter((pass) => pass.credits === UNLIMITED_CREDITS),
        },
    ].filter((group) => group.passes.length);
}

function PassCard({
    pass,
    busy,
    redirecting,
    error,
    onBuy,
    promotions = [],
    selectedOffer,
    onPromotionChange,
}: {
    pass: PassPackage;
    busy: boolean;
    redirecting: boolean;
    error: string;
    onBuy: () => void;
    promotions?: StudentPromotion[];
    selectedOffer?: string | null;
    onPromotionChange?: (id: string) => void;
}) {
    const errorId = `checkout-error-${pass.id}`;
    const promotion = promotions.find(offer => offer.id === selectedOffer);
    const promotionSelected = !!promotion;
    const promotionalPrice = promotion && promotionSelected
        ? Math.round(pass.price * (100 - promotion.discount_percent)) / 100
        : pass.price;
    return (
        // Phones: title and details across the top, then the price with Buy beside it (saves a row per card).
        // Wider screens: details on the left, Buy centred on the right.
        <Card
            className={`relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0 p-5 sm:items-center sm:p-4 ${pass.popular ? "bg-primary/5 ring-primary/40" : ""}`}
        >
            <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                <h4 className="text-lg font-semibold">{pass.title}</h4>
                {pass.popular && (
                    <StatusBadge tone="info" dot={false}>
                        <Sparkles aria-hidden="true" />
                        Popular
                    </StatusBadge>
                )}
            </div>
            <p className="col-span-2 mt-1.5 text-sm text-muted-foreground sm:col-span-1 sm:mt-1">
                {pass.kind === "membership"
                    ? "Membership fee"
                    : pass.credits === UNLIMITED_CREDITS
                      ? "Unlimited classes"
                      : `${pass.credits} credits`}{" "}
                · {pass.validity}
            </p>
            <div className="mt-3 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 self-end sm:mt-2 sm:self-auto">
                <span className="text-2xl font-semibold tabular-nums">
                    {money.format(promotionalPrice)}
                </span>
                {promotionSelected && (
                    <span className="text-sm text-muted-foreground line-through tabular-nums">
                        <span className="sr-only">was </span>{money.format(pass.price)}
                    </span>
                )}
                {pass.originalPrice !== undefined && (
                    <span className="text-sm text-muted-foreground line-through tabular-nums">
                        <span className="sr-only">was </span>
                        {money.format(pass.originalPrice)}
                    </span>
                )}
                {pass.priceNote && (
                    <span className="text-sm text-muted-foreground">
                        {promotionSelected && pass.credits !== UNLIMITED_CREDITS
                            ? `${money.format(promotionalPrice / pass.credits)} per class`
                            : pass.priceNote}
                    </span>
                )}
            </div>
            {promotions.map(offer => (
                <label key={offer.id} className="col-span-2 mt-2 flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={offer.id === selectedOffer}
                        onChange={() => onPromotionChange?.(offer.id)} disabled={busy} />
                    <span><strong>{offer.name}</strong> · {offer.discount_percent}% off
                        {offer.description && <span className="block text-muted-foreground">{offer.description}</span>}
                        <span className="block text-muted-foreground">Offer ends {offer.ends_on}. One use per member; offers cannot be combined.</span>
                    </span>
                </label>
            ))}

            <Button
                type="button"
                onClick={onBuy}
                disabled={busy}
                // Every card has a "Buy" button: the name says which pass it buys.
                aria-label={redirecting ? undefined : `Buy ${pass.title}`}
                aria-describedby={error ? errorId : undefined}
                className="mt-3 self-end px-6 sm:col-start-2 sm:row-span-3 sm:row-start-1 sm:mt-0 sm:self-center sm:px-8"
                size="lg"
            >
                {redirecting ? (
                    <>
                        <Loader2
                            className="size-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                        />
                        Redirecting…
                    </>
                ) : (
                    "Buy"
                )}
            </Button>
            {/* A failed checkout shows on the pass that was tapped; the top of the page may be off-screen. */}
            {error && (
                <p
                    id={errorId}
                    role="alert"
                    className="col-span-2 mt-3 text-sm text-destructive sm:text-right"
                >
                    {error}
                </p>
            )}
        </Card>
    );
}

export default function StudentCredits() {
    const { profile, session } = useAuth();
    const [searchParams] = useSearchParams();
    const [membershipType] = useState<MembershipType>(() =>
        resolveMembershipType(),
    );
    const [loadingPassId, setLoadingPassId] = useState<string | null>(null);
    const [error, setError] = useState<{ passId: string; message: string } | null>(
        null,
    );
    const checkoutState = searchParams.get("checkout");
    const membershipState = searchParams.get("membership");
    const queryClient = useQueryClient();
    const [selectedOffer, setSelectedOffer] = useState<string | null>(null);
    const account = useQuery({
        queryKey: ["student", "credit-membership-type", session?.user.id],
        enabled: !!session,
        queryFn: async () => {
            const { data, error } = await supabase.from("credit_accounts")
                .select("membership_type").eq("user_id", session!.user.id).maybeSingle();
            if (error) throw error;
            return data?.membership_type as MembershipType | undefined;
        },
    });
    const effectiveMembership = account.data ?? membershipType;
    const offers = useQuery({
        queryKey: ["student", "promotions", session?.user.id],
        enabled: !!session && (account.data === "adult" || account.data === "senior"),
        refetchInterval: 60_000,
        queryFn: async () => {
            const [promotions, uses] = await Promise.all([
                supabase.from("student_promotions").select("*").eq("published", true),
                supabase.from("student_promotion_uses").select("promotion_id,status").eq("user_id", session!.user.id),
            ]);
            if (promotions.error) throw promotions.error;
            if (uses.error) throw uses.error;
            const used = new Set((uses.data ?? []).map(row => row.promotion_id));
            const pending = new Set((uses.data ?? []).filter(row => row.status === "reserved").map(row => row.promotion_id));
            const today = new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
            }).format(new Date());
            const current = (promotions.data as StudentPromotion[]).filter(
                offer => offer.starts_on <= today && offer.ends_on >= today,
            );
            return { available: current.filter(offer => !used.has(offer.id)),
                pending: current.filter(offer => pending.has(offer.id)) };
        },
    });

    // Stripe returns here after a membership payment. Refresh the membership so the
    // new expiry shows without waiting for the page's own poll.
    useEffect(() => {
        if (membershipState !== "success" || !profile?.id) return;
        void queryClient.invalidateQueries({
            queryKey: studentQueryKeys.membershipDetails(profile.id),
        });
        void queryClient.invalidateQueries({
            queryKey: studentQueryKeys.membership(profile.id),
        });
    }, [membershipState, profile?.id, queryClient]);

    const audience = classPassAudience(effectiveMembership);
    const isStudent = isStudentMembership(effectiveMembership);

    const packages = useMemo(() => {
        const base = audience === "junior" ? JUNIOR_PASSES : ADULT_PASSES;
        return isStudent ? applyStudentDiscount(base) : base;
    }, [audience, isStudent]);

    const heading =
        audience === "junior" ? "Junior class passes" : "Adult class passes";

    // Sends the student to Stripe Checkout for this pass or membership fee.
    const handlePurchase = async (pass: PassPackage) => {
        setError(null);
        setLoadingPassId(pass.id);

        const membership = pass.kind === "membership";

        try {
            // The Edge Function resolves the price server-side; never send an amount.
            // Only the verified webhook adds credits or extends the membership.
            // Returning from Checkout must never change a balance from the browser.
            const { data, error: fnError } = await supabase.functions.invoke<{
                url: string;
            }>(membership ? "create-membership-checkout" : "create-credit-checkout", {
                body: membership
                    ? { feeId: pass.id }
                    : { passId: pass.id, membershipType: effectiveMembership,
                        ...(selectedOffer && offers.data?.available.some(offer => offer.id === selectedOffer && offer.pass_id === pass.id)
                            ? { promotionId: selectedOffer } : {}) },
                headers: { "Idempotency-Key": randomUUID() },
            });

            if (fnError) throw new Error(await checkoutErrorMessage(fnError));
            if (!data?.url) throw new Error("Stripe did not return a Checkout URL.");

            window.location.assign(data.url);
        } catch (err) {
            console.error(err);
            setError({
                passId: pass.id,
                message:
                    err instanceof Error
                        ? err.message
                        : "Unable to start checkout. Try again.",
            });
            setLoadingPassId(null);
        }
    };

    // Also support already-created Stripe sessions with the old return URL.
    if (checkoutState === "success")
        return <Navigate to={`/dashboard?${searchParams}`} replace />;

    return (
        <MembershipGate title="Credits" feature="Buying class passes">
            <section className="w-full">
                <PageHeader title="Credits" />

                {isStudent && (
                    <div>
                        <StatusBadge tone="success" dot={false}>
                            <BadgeCheck aria-hidden="true" />
                            50% student discount applied
                        </StatusBadge>
                    </div>
                )}
                {offers.isError && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                        Offers could not be loaded. Standard pass prices remain available.
                    </p>
                )}
                {offers.data?.pending.length ? (
                    <p role="status" className="mt-3 text-sm text-muted-foreground">
                        An offer checkout is still open. If you left checkout, the offer can be tried again after that session expires.
                    </p>
                ) : null}

                {checkoutState === "cancel" && (
                    <Alert role="status" className="mt-6">
                        <AlertDescription>
                            Checkout was cancelled. No payment was taken.
                        </AlertDescription>
                    </Alert>
                )}

                {membershipState === "success" && (
                    <Alert role="status" className="mt-6">
                        <AlertDescription>
                            Membership payment received. Your new expiry date appears
                            in My passes as soon as Stripe confirms it.
                        </AlertDescription>
                    </Alert>
                )}

                {membershipState === "cancel" && (
                    <Alert role="status" className="mt-6">
                        <AlertDescription>
                            Membership checkout was cancelled. No payment was taken.
                        </AlertDescription>
                    </Alert>
                )}

                <div className="mt-6">
                    <CreditBalanceCard topUp={false} compact />
                </div>

                {/* Buying comes right after what you have; your passes follow. */}
                <section
                    className="mt-8 space-y-6"
                    aria-labelledby="buy-passes-title"
                >
                    <h2 id="buy-passes-title" className="text-lg font-semibold">
                        Buy {heading.toLowerCase()}
                    </h2>
                    {passGroups(packages).map((group) => (
                        <section
                            key={group.id}
                            className="space-y-3"
                            aria-labelledby={`pass-group-${group.id}`}
                        >
                            <h3
                                id={`pass-group-${group.id}`}
                                className="text-sm font-medium text-muted-foreground"
                            >
                                {group.title}
                            </h3>
                            <div className="grid gap-4 xl:grid-cols-2">
                                {group.passes.map((pass) => (
                                    <PassCard
                                        key={pass.id}
                                        pass={pass}
                                        busy={loadingPassId !== null}
                                        redirecting={loadingPassId === pass.id}
                                        error={
                                            error?.passId === pass.id ? error.message : ""
                                        }
                                        onBuy={() => void handlePurchase(pass)}
                                        promotions={offers.data?.available.filter(offer => offer.pass_id === pass.id)}
                                        selectedOffer={selectedOffer}
                                        onPromotionChange={id => setSelectedOffer(current => current === id ? null : id)}
                                    />
                                ))}
                            </div>
                        </section>
                    ))}
                </section>

                <section
                    className="mt-10 space-y-3 border-t pt-8"
                    aria-labelledby="membership-fees-title"
                >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <h2
                            id="membership-fees-title"
                            className="text-lg font-semibold"
                        >
                            Membership &amp; Registration Fees
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            One-time payment · Same for all members
                        </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Registration for new enrolments and annual membership renewals.
                        Payment extends your membership by the period shown — it never
                        adds class credits.
                    </p>
                    <div className="grid gap-4 xl:grid-cols-2">
                        {MEMBERSHIP_FEES.map((fee) => (
                            <PassCard
                                key={fee.id}
                                pass={fee}
                                busy={loadingPassId !== null}
                                redirecting={loadingPassId === fee.id}
                                error={error?.passId === fee.id ? error.message : ""}
                                onBuy={() => void handlePurchase(fee)}
                            />
                        ))}
                    </div>
                </section>

                <CreditBatchList userId={profile?.id} />
            </section>
        </MembershipGate>
    );
}
