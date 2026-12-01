/**
 * Set at build time for the desktop app's bundle (`NEXT_PUBLIC_HARNESST_DESKTOP=1`).
 * The app then has a single local user whose session the desktop shell opens:
 * no sign-in, no account recovery, no users, teams or sharing.
 */
export const isDesktop = process.env.NEXT_PUBLIC_HARNESST_DESKTOP === "1";
