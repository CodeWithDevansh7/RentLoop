const TEMPORARY_PRISMA_CODES = new Set([
    "P1001",
    "P1002",
    "P1008",
    "P1017",
    "P2024",
    "P2028",
    "P2034",
    "P2037"
]);

const TEMPORARY_POSTGRES_CODES = new Set([
    "55P03", // Lock not available / lock timeout
    "57014", // Query cancelled
    "40P01", // Deadlock detected
    "40001"  // Serialization failure
]);

function asRecord(value: unknown):
    Record<string, unknown> | undefined {
    if (typeof value === "object" && value !== null) {
        return value as Record<string, unknown>;
    }

    return undefined;
}

export function isTemporaryDatabaseError(
    error: unknown
): boolean {
    const record = asRecord(error);

    if (!record) {
        return false;
    }

    const code = record.code ?? record.errorCode;

    if (
        typeof code === "string" &&
        TEMPORARY_PRISMA_CODES.has(code)
    ) {
        return true;
    }

    const meta = asRecord(record.meta);
    const adapterError = asRecord(meta?.driverAdapterError);
    const adapterCause = asRecord(adapterError?.cause);
    const directCause = asRecord(record.cause);

    const postgresCodes = [
        code,
        meta?.code,
        adapterCause?.originalCode,
        directCause?.originalCode,
        directCause?.code
    ];

    return postgresCodes.some(
        (value) =>
            typeof value === "string" &&
            TEMPORARY_POSTGRES_CODES.has(value)
    );
}

export function isNamedUniqueConstraintError(
    error: unknown,
    indexName: string,
): boolean {
    const record = asRecord(error);
    const meta = asRecord(record?.meta);

    const adapterError = asRecord(
        meta?.driverAdapterError
    );

    const cause = asRecord(adapterError?.cause);
    const constraint = asRecord(cause?.constraint);

    return (
        (
            record?.code === "P2010" ||
            record?.code === "P2002"
        ) &&
        cause?.originalCode === "23505" &&
        cause?.kind === "UniqueConstraintViolation" &&
        constraint?.index === indexName
    );
}