/**
 * Prefix for raw asset and fetch URLs. next/link and Nextra add the base path
 * themselves; plain <img src>, metadata icons and fetch() do not.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const withBasePath = (path) => `${BASE_PATH}${path}`;
