/**
 * Which web pages may connect to the game server, from the ALLOWED_ORIGINS
 * setting: a comma-separated list of origins such as
 * "https://example.com,https://www.example.com". Empty or unset allows every
 * page, which is fine while the game and server share a host behind nginx.
 * Set it when the game is hosted elsewhere, so other sites can't use your server.
 */
export function originChecker(setting: string | undefined): (origin: string | undefined) => boolean {
    const allowed = new Set(
        (setting ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '').toLowerCase()).filter((o) => o !== ''),
    );
    if (allowed.size === 0) return () => true;
    return (origin) => origin !== undefined && allowed.has(origin.toLowerCase());
}
