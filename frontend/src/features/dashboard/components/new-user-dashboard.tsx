import { ArrowLeftRight, Compass, Plus, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

const GETTING_STARTED_ITEMS = [
    {
        icon: Compass,
        title: "Borrow what you need",
        description:
            "Browse items shared by students on your campus and request the exact dates that work for you.",
    },
    {
        icon: ArrowLeftRight,
        title: "Lend what you own",
        description:
            "List unused gear with a daily price, availability calendar, and pickup spot in minutes.",
    },
    {
        icon: ShieldCheck,
        title: "Verify every exchange",
        description:
            "Confirm handovers and returns face-to-face with one-time verification codes.",
    },
] as const;

/**
 * Getting-started view shown only after authoritative API responses confirm
 * the user has zero listings and zero bookings (including terminal history).
 */
export function NewUserDashboard() {
    return (
        <section
            aria-labelledby="getting-started-heading"
            className="space-y-5"
        >
            <div className="profile-identity-surface rounded-2xl border bg-card p-6 sm:p-8">
                <div className="max-w-2xl space-y-5">
                    <div className="space-y-2">
                        <h2
                            id="getting-started-heading"
                            className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                        >
                            Get started with RentLoop
                        </h2>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            You don&apos;t have any listings or rentals yet.
                            Explore items around your campus or publish your
                            first listing to start sharing with peers.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <Link
                            to="/marketplace"
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            <Compass className="size-4" aria-hidden="true" />
                            <span>Explore marketplace</span>
                        </Link>

                        <Link
                            to="/listings/new"
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-input bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            <Plus className="size-4" aria-hidden="true" />
                            <span>Create a listing</span>
                        </Link>
                    </div>
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
                {GETTING_STARTED_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                        <div
                            key={item.title}
                            className="space-y-2 rounded-xl border bg-card p-5"
                        >
                            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-link">
                                <Icon className="size-4" aria-hidden="true" />
                            </span>
                            <h3 className="text-sm font-semibold text-foreground">
                                {item.title}
                            </h3>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                                {item.description}
                            </p>
                        </div>
                    );
                })}
            </div>

            <p className="rounded-xl border border-dashed bg-muted/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                Once you request a rental, receive a booking, or publish an
                item, your upcoming exchanges, active rentals, listings, and
                history will appear right here automatically.
            </p>
        </section>
    );
}
