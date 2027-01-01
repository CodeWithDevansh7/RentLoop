import { describe, expect, it } from "vitest";

import {
    BOOKING_STATUS_ORDER,
    LISTING_STATUS_ORDER,
    buildDonutConicGradient,
    computeBookingStatusDistribution,
    computeListingStatusDistribution,
    formatDistributionPercent,
    getActivityIndicators,
    type DashboardSummaryData,
} from "../../src/features/dashboard/analytics-utils";

const sampleSummary: DashboardSummaryData = {
    incoming: {
        pending: 2,
        confirmed: 1,
        active: 1,
        overdue: 1, // subset of active — must NOT add to total
        completed: 3,
        cancelled: 1,
        rejected: 1,
        expired: 1,
        history: 6, // aggregate of terminal statuses — must NOT add to total
    },
    outgoing: {
        pending: 1,
        confirmed: 2,
        active: 1,
        overdue: 0,
        completed: 4,
        cancelled: 2,
        rejected: 0,
        expired: 0,
        history: 6,
    },
    listingCounts: {
        published: 5,
        paused: 2,
        archived: 3,
    },
    asOf: "2027-01-01T10:00:00.000Z",
};

const emptySummary: DashboardSummaryData = {
    incoming: {
        pending: 0,
        confirmed: 0,
        active: 0,
        overdue: 0,
        completed: 0,
        cancelled: 0,
        rejected: 0,
        expired: 0,
        history: 0,
    },
    outgoing: {
        pending: 0,
        confirmed: 0,
        active: 0,
        overdue: 0,
        completed: 0,
        cancelled: 0,
        rejected: 0,
        expired: 0,
        history: 0,
    },
    listingCounts: {
        published: 0,
        paused: 0,
        archived: 0,
    },
    asOf: "2027-01-01T10:00:00.000Z",
};

describe("Dashboard analytics utilities", () => {
    it("computes all-role booking distribution without double-counting overdue", () => {
        const dist = computeBookingStatusDistribution(sampleSummary, "all");

        // incoming non-overdue = 2+1+1+3+1+1+1 = 10
        // outgoing non-overdue = 1+2+1+4+2+0+0 = 10
        expect(dist.total).toBe(20);
        expect(dist.overdue).toBe(1);
        expect(dist.segments.map((s) => s.status)).toEqual([
            ...BOOKING_STATUS_ORDER,
        ]);

        const byStatus = Object.fromEntries(
            dist.segments.map((s) => [s.status, s])
        );
        expect(byStatus.PENDING.count).toBe(3);
        expect(byStatus.PENDING.percentage).toBe(15);
        expect(byStatus.ACTIVE.count).toBe(2);
        expect(byStatus.ACTIVE.percentage).toBe(10);
        expect(byStatus.COMPLETED.count).toBe(7);
        expect(byStatus.COMPLETED.percentage).toBe(35);
        expect(byStatus.CANCELLED.count).toBe(3);
        expect(byStatus.CANCELLED.percentage).toBe(15);
        expect(byStatus.REJECTED.count).toBe(1);
        expect(byStatus.REJECTED.percentage).toBe(5);
        expect(byStatus.EXPIRED.count).toBe(1);
        expect(byStatus.EXPIRED.percentage).toBe(5);
    });

    it("filters booking distribution by borrower and lender roles", () => {
        const borrower = computeBookingStatusDistribution(
            sampleSummary,
            "borrower"
        );
        expect(borrower.total).toBe(10);
        expect(borrower.overdue).toBe(0);
        expect(
            borrower.segments.find((s) => s.status === "COMPLETED")?.count
        ).toBe(4);

        const lender = computeBookingStatusDistribution(
            sampleSummary,
            "lender"
        );
        expect(lender.total).toBe(10);
        expect(lender.overdue).toBe(1);
        expect(
            lender.segments.find((s) => s.status === "PENDING")?.count
        ).toBe(2);
    });

    it("handles zero-data booking and listing distributions safely", () => {
        const bookingDist = computeBookingStatusDistribution(
            emptySummary,
            "all"
        );
        expect(bookingDist.total).toBe(0);
        expect(bookingDist.overdue).toBe(0);
        expect(bookingDist.segments.every((s) => s.percentage === 0)).toBe(
            true
        );

        const gradient = buildDonutConicGradient(
            bookingDist.segments,
            bookingDist.total
        );
        expect(gradient).toBe("conic-gradient(var(--muted) 0deg 360deg)");

        const listingDist = computeListingStatusDistribution(
            emptySummary.listingCounts
        );
        expect(listingDist.total).toBe(0);
        expect(listingDist.segments.every((s) => s.percentage === 0)).toBe(
            true
        );
    });

    it("computes listing status distribution bars and activity indicators", () => {
        const listingDist = computeListingStatusDistribution(
            sampleSummary.listingCounts
        );

        expect(listingDist.total).toBe(10);
        expect(listingDist.segments.map((s) => s.status)).toEqual([
            ...LISTING_STATUS_ORDER,
        ]);
        expect(listingDist.segments[0]).toMatchObject({
            status: "PUBLISHED",
            count: 5,
            percentage: 50,
        });
        expect(listingDist.segments[1]).toMatchObject({
            status: "PAUSED",
            count: 2,
            percentage: 20,
        });
        expect(listingDist.segments[2]).toMatchObject({
            status: "ARCHIVED",
            count: 3,
            percentage: 30,
        });

        expect(getActivityIndicators(sampleSummary)).toEqual({
            currentlyBorrowing: 1,
            currentlyLending: 1,
            pendingIncoming: 2,
        });
    });

    it("builds a valid CSS conic-gradient and formats percentages", () => {
        const dist = computeBookingStatusDistribution(sampleSummary, "all");
        const gradient = buildDonutConicGradient(dist.segments, dist.total);

        expect(gradient.startsWith("conic-gradient(")).toBe(true);
        expect(gradient).toContain("var(--status-pending)");
        expect(gradient).toContain("var(--status-completed)");
        expect(gradient).toContain("360.00deg");

        expect(formatDistributionPercent(15)).toBe("15%");
        expect(formatDistributionPercent(33.3)).toBe("33.3%");
        expect(formatDistributionPercent(0)).toBe("0%");
    });
});
