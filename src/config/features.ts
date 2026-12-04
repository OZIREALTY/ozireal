/**
 * Feature switches (owner, 2026-12-05).
 *
 * NEW_HOMES_ON_SUBURB_PAGES: suburb guides show nearby New Homes projects, read from the
 * /new-homes-adelaide page through src/server/public/new-homes-nearby.ts. To detach, set
 * it to false: the section disappears from every suburb page and nothing else changes.
 * To remove it for good, also delete new-homes-nearby.ts and its one import in the page.
 */
export const NEW_HOMES_ON_SUBURB_PAGES = true;
