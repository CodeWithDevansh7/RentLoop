export interface LandingCategoryItem {
    slug: string;
    name: string;
    imageSrc: string;
    imageAlt: string;
}

export interface ShowcaseSlide {
    id: string;
    title: string;
    caption: string;
    /** Local sanitized screenshot path (e.g. "/screenshots/marketplace.png"). */
    imageSrc: string | null;
    imageAlt: string;
}

export interface HowItWorksStep {
    step: number;
    title: string;
    description: string;
}

export interface LandingBenefit {
    id: "spend-less" | "share-more" | "verified";
    title: string;
    description: string;
}

export interface LenderHighlight {
    id: "list" | "availability" | "approvals";
    title: string;
    description: string;
}

/**
 * Exact 7 seeded categories from RentLoop's PostgreSQL migration.
 */
export const LANDING_CATEGORIES: LandingCategoryItem[] = [
    {
        slug: "books-study",
        name: "Books & Study Materials",
        imageSrc: "/images/landing/books.webp",
        imageAlt: "Stacked college engineering textbooks on a wooden study desk",
    },
    {
        slug: "calculators-instruments",
        name: "Calculators & Academic Instruments",
        imageSrc: "/images/landing/calculators.webp",
        imageAlt: "Scientific calculator, ruler, and drafting instruments on a desk",
    },
    {
        slug: "electronics-accessories",
        name: "Electronics & Accessories",
        imageSrc: "/images/landing/electronics.webp",
        imageAlt: "Wireless headphones and power adapter beside a laptop",
    },
    {
        slug: "project-lab",
        name: "Project & Lab Equipment",
        imageSrc: "/images/landing/lab.webp",
        imageAlt: "Breadboard circuit and oscilloscope on a lab bench",
    },
    {
        slug: "cameras-photography",
        name: "Cameras & Photography",
        imageSrc: "/images/landing/camera.webp",
        imageAlt: "DSLR camera with strap resting on a wooden table",
    },
    {
        slug: "sports",
        name: "Sports Equipment",
        imageSrc: "/images/landing/sports.webp",
        imageAlt: "Badminton racket, shuttlecock, and basketball on a table",
    },
    {
        slug: "others",
        name: "Others",
        imageSrc: "/images/landing/others.webp",
        imageAlt: "Compact umbrella and stainless steel water bottle",
    },
];

/**
 * Configurable local screenshot slides for the RentLoop product showcase.
 * Populate imageSrc with genuine sanitized screenshots (e.g. after Phase 11).
 * While no slide has an imageSrc, the showcase section stays hidden cleanly.
 */
export const SHOWCASE_SLIDES: ShowcaseSlide[] = [
    {
        id: "marketplace",
        title: "Marketplace",
        caption:
            "Search and filter campus rentals by category, college, price, and availability dates.",
        imageSrc: null,
        imageAlt: "RentLoop marketplace page showing searchable rental listings",
    },
    {
        id: "listing-detail",
        title: "Listing details & availability",
        caption:
            "Inspect photos, pickup details, and the IST availability calendar before requesting.",
        imageSrc: null,
        imageAlt: "RentLoop listing detail page with gallery and availability calendar",
    },
    {
        id: "bookings",
        title: "Booking management",
        caption:
            "Track incoming and outgoing requests, deadlines, quotes, and verified handovers.",
        imageSrc: null,
        imageAlt: "RentLoop booking management page with status filters and cards",
    },
    {
        id: "dashboard",
        title: "Dashboard analytics",
        caption:
            "Monitor active rentals, pending requests, upcoming exchanges, and recent history.",
        imageSrc: null,
        imageAlt: "RentLoop dashboard showing rental activity and upcoming exchanges",
    },
    {
        id: "manage-listings",
        title: "Create & manage listings",
        caption:
            "Upload photos, edit details, pause or resume items, and block personal-use dates.",
        imageSrc: null,
        imageAlt: "RentLoop listing creation and owner management interface",
    },
];

export const LANDING_BENEFITS: LandingBenefit[] = [
    {
        id: "spend-less",
        title: "Spend less",
        description: "Rent items only when you need them.",
    },
    {
        id: "share-more",
        title: "Share more",
        description: "Put unused essentials to good use.",
    },
    {
        id: "verified",
        title: "Verified exchanges",
        description: "Confirm handover and return using one-time codes.",
    },
];

export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
    {
        step: 1,
        title: "Discover",
        description: "Find an item that suits your needs.",
    },
    {
        step: 2,
        title: "Request",
        description:
            "Choose rental dates and request lender approval. Dates are reserved only after approval.",
    },
    {
        step: 3,
        title: "Exchange",
        description:
            "Meet the lender and verify the handover using a one-time code.",
    },
    {
        step: 4,
        title: "Return",
        description:
            "Verify the return using a one-time code and complete the rental.",
    },
];

export const LENDER_HIGHLIGHTS: LenderHighlight[] = [
    {
        id: "list",
        title: "List your items easily",
        description: "Add photos, pricing, and pickup details in minutes.",
    },
    {
        id: "availability",
        title: "Manage your availability",
        description: "Block personal-use dates whenever you need an item back.",
    },
    {
        id: "approvals",
        title: "Control booking approvals",
        description:
            "Review requests, share contact details by consent, and verify exchanges with one-time codes.",
    },
];
