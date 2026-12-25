const allowedParameters = new Set([
    "code",
    "state",
    "scope",
    "authuser",
    "prompt",
    "hd",
    "iss",
    "session_state",
    "error",
    "error_description",
    "error_uri",
]);

export function parseOAuthCallbackUrl(
    rawQuery: string,
    registeredRedirectUri: string
): URL | null {
    if (
        rawQuery.length === 0 ||
        rawQuery.length > 8192 ||
        rawQuery.includes("#") ||
        /%(?![0-9A-Fa-f]{2})/.test(rawQuery)
    ) {
        return null;
    }

    const parameters = new URLSearchParams(rawQuery);

    const encountered = new Set<string>();

    for (const [key, value] of parameters) {
        if (
            !allowedParameters.has(key) ||
            encountered.has(key)
        ) {
            return null;
        }

        if (/[\u0000-\u001f\u007f\ufffd]/.test(value)) {
            return null;
        }

        encountered.add(key);
    }

    const state = parameters.get("state");
    const code = parameters.get("code");
    const error = parameters.get("error");

    if (
        !state ||
        !/^[A-Za-z0-9_-]{43}$/.test(state)
    ) {
        return null;
    }

    // Exactly one of code or error must be present.
    if ((code !== null) === (error !== null)) {
        return null;
    }

    if (
        (code !== null && (!code || code.length > 4096)) ||
        (error !== null && !error)
    ) {
        return null;
    }

    if (
        error === null &&
        (
            parameters.has("error_description") ||
            parameters.has("error_uri")
        )
    ) {
        return null;
    }

    const callbackUrl = new URL(registeredRedirectUri);

    callbackUrl.search = rawQuery;

    return callbackUrl;
}