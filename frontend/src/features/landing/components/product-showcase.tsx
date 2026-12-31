import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ShowcaseSlide } from "../landing-content";

const AUTO_ADVANCE_MS = 5000;

interface ProductShowcaseProps {
    slides: ShowcaseSlide[];
}

/**
 * Compact split product showcase carousel.
 * Renders nothing when no genuine local screenshots are configured,
 * avoiding blank space or fake placeholder UI before Phase 11 captures.
 */
export function ProductShowcase({ slides }: ProductShowcaseProps) {
    const [activeIndex, setActiveIndex] = useState(0);
    const [userPaused, setUserPaused] = useState(false);
    const [interactionPaused, setInteractionPaused] = useState(false);
    const [documentHidden, setDocumentHidden] = useState(false);
    const [reducedMotion, setReducedMotion] = useState(() => {
        if (typeof window === "undefined" || !window.matchMedia) {
            return false;
        }
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    });
    const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());

    const visibleSlides = slides.filter(
        (slide) => Boolean(slide.imageSrc) && !failedIds.has(slide.id)
    );

    useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) {
            return;
        }

        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const handleChange = (event: MediaQueryListEvent) => {
            setReducedMotion(event.matches);
        };
        media.addEventListener("change", handleChange);
        return () => media.removeEventListener("change", handleChange);
    }, []);

    useEffect(() => {
        const handleVisibility = () => {
            setDocumentHidden(document.visibilityState === "hidden");
        };
        handleVisibility();
        document.addEventListener("visibilitychange", handleVisibility);
        return () =>
            document.removeEventListener("visibilitychange", handleVisibility);
    }, []);

    const autoPlaying =
        visibleSlides.length > 1 &&
        !userPaused &&
        !interactionPaused &&
        !documentHidden &&
        !reducedMotion;

    useEffect(() => {
        if (!autoPlaying) {
            return;
        }

        const timer = window.setInterval(() => {
            setActiveIndex((current) => (current + 1) % visibleSlides.length);
        }, AUTO_ADVANCE_MS);

        return () => window.clearInterval(timer);
    }, [autoPlaying, visibleSlides.length]);

    if (visibleSlides.length === 0) {
        return null;
    }

    const safeIndex = activeIndex % visibleSlides.length;
    const activeSlide = visibleSlides[safeIndex];

    function goPrev() {
        setActiveIndex(
            (current) =>
                (current - 1 + visibleSlides.length) % visibleSlides.length
        );
    }

    function goNext() {
        setActiveIndex((current) => (current + 1) % visibleSlides.length);
    }

    return (
        <section
            aria-labelledby="inside-rentloop-heading"
            className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-18 lg:px-8"
        >
            <div
                role="region"
                aria-roledescription="carousel"
                aria-label="RentLoop product showcase"
                onMouseEnter={() => setInteractionPaused(true)}
                onMouseLeave={() => setInteractionPaused(false)}
                onFocus={() => setInteractionPaused(true)}
                onBlur={(event) => {
                    if (
                        !event.currentTarget.contains(
                            event.relatedTarget as Node
                        )
                    ) {
                        setInteractionPaused(false);
                    }
                }}
                className="grid items-center gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12"
            >
                <div className="space-y-4">
                    <div className="space-y-2">
                        <h2
                            id="inside-rentloop-heading"
                            className="text-2xl font-semibold tracking-tight sm:text-3xl"
                        >
                            Inside RentLoop
                        </h2>
                        <p className="text-lg font-medium text-foreground">
                            {activeSlide.title}
                        </p>
                        <p className="max-w-md text-sm text-muted-foreground sm:text-base">
                            {activeSlide.caption}
                        </p>
                    </div>

                    {visibleSlides.length > 1 && (
                        <div className="flex flex-wrap items-center gap-3 pt-2">
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-sm"
                                    aria-label="Previous slide"
                                    onClick={goPrev}
                                >
                                    <ChevronLeft aria-hidden="true" />
                                </Button>

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-sm"
                                    aria-label={
                                        userPaused
                                            ? "Resume slideshow"
                                            : "Pause slideshow"
                                    }
                                    disabled={reducedMotion}
                                    onClick={() =>
                                        setUserPaused((prev) => !prev)
                                    }
                                >
                                    {userPaused || reducedMotion ? (
                                        <Play aria-hidden="true" />
                                    ) : (
                                        <Pause aria-hidden="true" />
                                    )}
                                </Button>

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-sm"
                                    aria-label="Next slide"
                                    onClick={goNext}
                                >
                                    <ChevronRight aria-hidden="true" />
                                </Button>
                            </div>

                            <div
                                role="tablist"
                                aria-label="Showcase slides"
                                className="flex items-center gap-2"
                            >
                                {visibleSlides.map((slide, index) => {
                                    const active = index === safeIndex;
                                    return (
                                        <button
                                            key={slide.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            aria-label={`Show ${slide.title}`}
                                            onClick={() => setActiveIndex(index)}
                                            className={`h-2 rounded-full transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                                                active
                                                    ? "w-6 bg-primary"
                                                    : "w-2 bg-muted-foreground/30 hover:bg-muted-foreground/50"
                                            }`}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                <div className="overflow-hidden rounded-xl border bg-card">
                    <div className="relative aspect-[16/10] w-full bg-muted/40">
                        <img
                            src={activeSlide.imageSrc ?? ""}
                            alt={activeSlide.imageAlt}
                            loading="lazy"
                            onError={() =>
                                setFailedIds((prev) => {
                                    const next = new Set(prev);
                                    next.add(activeSlide.id);
                                    return next;
                                })
                            }
                            className="absolute inset-0 h-full w-full object-contain"
                        />
                    </div>
                </div>
            </div>
        </section>
    );
}
