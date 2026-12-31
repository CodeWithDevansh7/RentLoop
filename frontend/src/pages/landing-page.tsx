import {
    ArrowRight,
    CalendarCheck,
    CheckCircle2,
    Coins,
    PackagePlus,
    ShieldCheck,
    Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { useAuth } from "@/features/auth/use-auth";
import { ProductShowcase } from "@/features/landing/components/product-showcase";
import { PublicHeader } from "@/features/landing/components/public-header";
import {
    HOW_IT_WORKS_STEPS,
    LANDING_BENEFITS,
    LANDING_CATEGORIES,
    LENDER_HIGHLIGHTS,
    SHOWCASE_SLIDES,
} from "@/features/landing/landing-content";
import { RentLoopBrand } from "@/components/rentloop-brand";

const BENEFIT_META: Record<
    string,
    { icon: LucideIcon; colorClass: string }
> = {
    "spend-less": {
        icon: Coins,
        colorClass: "text-indigo-500 dark:text-indigo-300",
    },
    "share-more": {
        icon: Users,
        colorClass: "text-amber-600 dark:text-amber-300",
    },
    verified: {
        icon: ShieldCheck,
        colorClass: "text-teal-600 dark:text-teal-300",
    },
};

const LENDER_ICONS: Record<string, LucideIcon> = {
    list: PackagePlus,
    availability: CalendarCheck,
    approvals: CheckCircle2,
};

export default function LandingPage() {
    const { state } = useAuth();
    const isAuthenticated = state.status === "authenticated";
    const isOnboarded = isAuthenticated && state.user.onboarded;

    const startLendingHref = isAuthenticated
        ? isOnboarded
            ? "/listings/new"
            : "/onboarding"
        : "/login";

    return (
        <div className="landing-theme min-h-screen bg-background text-foreground">
            {/* 1. Public header */}
            <PublicHeader />

            <main>
                {/* 2. Hero */}
                <section className="mx-auto max-w-6xl px-4 pt-10 pb-12 sm:px-6 sm:pt-14 sm:pb-16 lg:px-8">
                    <div className="grid items-center gap-8 lg:grid-cols-[44fr_56fr] lg:gap-12">
                        <div className="space-y-6">
                            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl lg:text-[58px] lg:leading-[1.08]">
                                <span className="block">Borrow more.</span>
                                <span className="block text-link">
                                    Own less.
                                </span>
                            </h1>

                            <p className="max-w-md text-base text-muted-foreground sm:text-[17px] sm:leading-relaxed">
                                From exam essentials to project equipment, rent what you need from your college community.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                                <Link
                                    to="/marketplace"
                                    className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                                >
                                    Explore marketplace
                                </Link>

                                <Link
                                    to={startLendingHref}
                                    className="inline-flex h-10 items-center justify-center rounded-md border bg-card px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                                >
                                    Start lending
                                </Link>
                            </div>
                        </div>

                        <div className="overflow-hidden rounded-xl bg-muted">
                            <img
                                src="/images/landing/hero.webp"
                                alt="Two college students exchanging a scientific calculator at a library table"
                                width={1200}
                                height={800}
                                loading="eager"
                                className="aspect-[16/10] h-full w-full object-cover object-center"
                            />
                        </div>
                    </div>
                </section>

                {/* 3. Compact benefits strip */}
                <section
                    aria-label="Key benefits"
                    className="mx-auto max-w-6xl px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8"
                >
                    <div className="grid gap-5 border-y py-6 md:grid-cols-3 md:gap-0 md:divide-x">
                        {LANDING_BENEFITS.map((benefit) => {
                            const meta = BENEFIT_META[benefit.id] ?? {
                                icon: ShieldCheck,
                                colorClass: "text-link",
                            };
                            const Icon = meta.icon;
                            return (
                                <div
                                    key={benefit.id}
                                    className="flex items-start gap-3 md:px-6 first:md:pl-0 last:md:pr-0"
                                >
                                    <Icon
                                        className={`mt-0.5 size-5 shrink-0 ${meta.colorClass}`}
                                        aria-hidden="true"
                                    />
                                    <div className="space-y-0.5">
                                        <h2 className="text-sm font-semibold">
                                            {benefit.title}
                                        </h2>
                                        <p className="text-sm text-muted-foreground">
                                            {benefit.description}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* 4. Browse categories */}
                <section className="mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="space-y-1">
                            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                                Find your next essential
                            </h2>
                            <p className="text-sm text-muted-foreground sm:text-base">
                                Explore everything from everyday study essentials to your next college project.
                            </p>
                        </div>

                        <Link
                            to="/marketplace"
                            className="inline-flex items-center gap-1 text-sm font-medium text-link underline-offset-4 hover:underline"
                        >
                            <span>View all listings</span>
                            <ArrowRight className="size-4" aria-hidden="true" />
                        </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 lg:gap-5">
                        {LANDING_CATEGORIES.map((category) => (
                            <Link
                                key={category.slug}
                                to={`/marketplace?category=${encodeURIComponent(category.slug)}`}
                                className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                                    <img
                                        src={category.imageSrc}
                                        alt={category.imageAlt}
                                        width={640}
                                        height={400}
                                        loading="lazy"
                                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                    />
                                </div>
                                <div className="px-3.5 py-3">
                                    <h3 className="text-sm font-medium leading-snug group-hover:underline">
                                        {category.name}
                                    </h3>
                                </div>
                            </Link>
                        ))}
                    </div>
                </section>

                {/* 5. How RentLoop works — connected timeline */}
                <section
                    id="how-it-works"
                    className="scroll-mt-16"
                    style={{ backgroundColor: "var(--landing-timeline-surface)" }}
                >
                    <div className="mx-auto max-w-6xl space-y-10 px-4 py-14 sm:px-6 sm:py-18 lg:px-8">
                        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                            How RentLoop works
                        </h2>

                        <ol className="relative grid gap-8 md:grid-cols-4 md:gap-6">
                            {/* Continuous connecting line: vertical on mobile, horizontal on desktop */}
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute top-4 bottom-4 left-4 w-px bg-primary/35 md:top-4 md:right-[12.5%] md:bottom-auto md:left-[12.5%] md:h-px md:w-auto"
                            />

                            {HOW_IT_WORKS_STEPS.map((item) => (
                                <li
                                    key={item.step}
                                    className="relative flex gap-4 md:flex-col md:items-center md:text-center"
                                >
                                    <span className="relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                                        {item.step}
                                    </span>

                                    <div className="space-y-1 pt-0.5 md:pt-2">
                                        <h3 className="text-base font-semibold">
                                            {item.title}
                                        </h3>
                                        <p className="text-sm text-muted-foreground">
                                            {item.description}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                {/* 6. Inside RentLoop — hidden automatically when no genuine screenshots exist */}
                <ProductShowcase slides={SHOWCASE_SLIDES} />

                {/* 7. Lender-focused section */}
                <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
                    <div className="grid items-center gap-8 lg:grid-cols-[52fr_48fr] lg:gap-12">
                        <div className="overflow-hidden rounded-xl bg-muted">
                            <img
                                src="/images/landing/lend.webp"
                                alt="College study desk with engineering textbooks, calculator, and DSLR camera"
                                width={1040}
                                height={700}
                                loading="lazy"
                                className="aspect-[16/11] h-full w-full object-cover"
                            />
                        </div>

                        <div className="space-y-6">
                            <div className="space-y-2">
                                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                                    Give your stuff a second life.
                                </h2>
                                <p className="text-sm text-muted-foreground sm:text-base">
                                    Your unused essentials could be exactly what another student needs. List the things you rarely use and lend them to your college community.
                                </p>
                            </div>

                            <ul className="space-y-3.5">
                                {LENDER_HIGHLIGHTS.map((item) => {
                                    const Icon =
                                        LENDER_ICONS[item.id] ?? CheckCircle2;
                                    return (
                                        <li
                                            key={item.id}
                                            className="flex items-start gap-3"
                                        >
                                            <Icon
                                                className="mt-0.5 size-4 shrink-0 text-link"
                                                aria-hidden="true"
                                            />
                                            <div className="space-y-0.5">
                                                <p className="text-sm font-semibold">
                                                    {item.title}
                                                </p>
                                                <p className="text-sm text-muted-foreground">
                                                    {item.description}
                                                </p>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>

                            <div>
                                <Link
                                    to={startLendingHref}
                                    className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                                >
                                    Start lending
                                </Link>
                            </div>
                        </div>
                    </div>
                </section>

                {/* 8. Final CTA */}
                <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
                    <div className="flex flex-col items-start justify-between gap-5 rounded-xl border bg-card px-6 py-7 sm:flex-row sm:items-center sm:px-8">
                        <div className="space-y-1">
                            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                                Ready to borrow or lend on campus?
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Explore available listings or publish your first item.
                            </p>
                        </div>

                        <div className="flex flex-wrap shrink-0 gap-3">
                            <Link
                                to="/marketplace"
                                className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                            >
                                Explore marketplace
                            </Link>
                            <Link
                                to={startLendingHref}
                                className="inline-flex h-10 items-center justify-center rounded-md border bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                            >
                                List an item
                            </Link>
                        </div>
                    </div>
                </section>
            </main>

            {/* 9. Footer */}
            <footer className="border-t">
                <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
                    <div className="space-y-1">
                        <span className="text-base font-semibold tracking-tight text-foreground">
                            <RentLoopBrand size="sm"/>
                        </span>
                        <p className="max-w-sm text-xs text-muted-foreground">
                            A peer-to-peer rental marketplace for college communities.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
                        <Link to="/marketplace" className="hover:text-foreground">
                            Marketplace
                        </Link>
                        <a href="#how-it-works" className="hover:text-foreground">
                            How it works
                        </a>
                        <span>© {new Date().getFullYear()} RentLoop</span>
                    </div>
                </div>
            </footer>
        </div>
    );
}
