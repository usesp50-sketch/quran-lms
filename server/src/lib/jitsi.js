// Single source of truth for the Jitsi deployment used by live classes.
//
// meet.jit.si now disables the external/iframe API and sends rooms to a
// members-only lobby, so it can no longer run inside the LMS. Until the
// academy's own meet.<domain> server exists, fall back to a public deployment
// that still allows embedding. Set JITSI_DOMAIN to self-host.
export const CONFIGURED_JITSI_DOMAIN = process.env.JITSI_DOMAIN || "meet.element.io";

export const JITSI_DOMAIN =
  CONFIGURED_JITSI_DOMAIN === "meet.jit.si" ? "meet.element.io" : CONFIGURED_JITSI_DOMAIN;

export const JITSI_ORIGINS = [
  ...new Set([
    `https://${JITSI_DOMAIN}`,
    "https://meet.element.io",
    "https://meet.ffmuc.net",
    "https://meet.jit.si",
  ]),
];

export function warnAboutFallback() {
  if (CONFIGURED_JITSI_DOMAIN === "meet.jit.si") {
    console.warn(
      "[jitsi] meet.jit.si has disabled embedded meetings; using meet.element.io as a fallback. Set JITSI_DOMAIN to your self-hosted server."
    );
  }
}
