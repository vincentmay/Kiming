import { usePrefs } from "~/viewer/prefs";

const DARK = "(prefers-color-scheme: dark)";

/**
 * The ways in beside the email code, in the order they are offered: Google, Discord, Twitch.
 * Clerk shows those its instance has switched on, by itself, side by side in one row, but in
 * the order of their names; each is put in its place here. One switched off in Clerk is simply
 * not there.
 */
const SOCIAL_ORDER = ["google", "discord", "twitch"] as const;

export const socialOrder = Object.fromEntries(
  SOCIAL_ORDER.flatMap((name, i) => [
    [`socialButtonsBlockButton__${name}`, { order: i + 1 }],
    [`socialButtonsIconButton__${name}`, { order: i + 1 }],
  ]),
);

/**
 * Clerk's screens, restyled to Kiming everywhere they appear (signing in, making an account and
 * its codes, the profile): Zalando Sans, the indigo accent, black and white grounds, round
 * buttons, rows like the Settings page's, glass behind the profile. Told by Clerk's own
 * variables and element names alone, never by its inner structure, which may change under it:
 * the "simple" theme leaves out Clerk's own sheens and shadows, so nothing has to undo them.
 */
export const FACE = '"Zalando Sans Variable", system-ui, sans-serif';

/** Where the ways in stand: above the email field, each as a button with its name. */
export const OPTIONS = {
  socialButtonsPlacement: "top",
  socialButtonsVariant: "blockButton",
} as const;

export function useClerkLook() {
  const { theme } = usePrefs();
  const dark = theme === "dark" || (theme === "system" && window.matchMedia(DARK).matches);
  const ink = dark ? "#ffffff" : "#020307";
  const ink2 = dark ? "#c1c4cc" : "#5a5d67";
  const surface = dark ? "#0d0d10" : "#ffffff";
  const sunk = dark ? "#1c1c21" : "#eeeef1";
  const hair = dark ? "rgb(255 255 255 / 0.12)" : "rgb(19 22 31 / 0.1)";
  const accent = dark ? "#9fb5fe" : "#3140d6";
  const shadow = dark ? "0 24px 60px -24px #000" : "0 24px 50px -28px rgb(5 15 47 / 0.45)";
  // A round button: the app's own shape for every press.
  const pill = { borderRadius: "999px", boxShadow: "none", textTransform: "none" } as const;
  return {
    theme: "simple",
    variables: {
      colorPrimary: accent,
      colorPrimaryForeground: dark ? "#020307" : "#ffffff",
      colorForeground: ink,
      colorMutedForeground: ink2,
      colorMuted: sunk,
      colorBackground: surface,
      colorInput: sunk,
      colorInputForeground: ink,
      colorNeutral: ink,
      colorBorder: hair,
      colorRing: accent,
      colorShadow: "transparent",
      colorModalBackdrop: "rgb(2 3 14 / 0.38)",
      colorDanger: dark ? "#ff8a80" : "#c62828",
      colorSuccess: dark ? "#9fb5fe" : "#3140d6",
      colorWarning: ink,
      fontFamily: FACE,
      fontFamilyButtons: FACE,
      fontSize: "14.5px",
      borderRadius: "15px",
    },
    elements: {
      // One card, with the hairline, shadow and corners of every other card.
      cardBox: { borderRadius: "28px", border: `1px solid ${hair}`, boxShadow: shadow },
      card: { boxShadow: "none", border: "0", background: surface },
      footer: { background: surface, backgroundImage: "none" },
      headerTitle: { fontWeight: 800, letterSpacing: "-0.03em", fontSize: "24px" },
      headerSubtitle: { color: ink2, fontWeight: 550 },
      formButtonPrimary: { ...pill, height: "46px", fontSize: "15px", fontWeight: 750 },
      formButtonReset: { ...pill, fontWeight: 700 },
      socialButtonsBlockButton: { ...pill, height: "44px", border: `1px solid ${hair}` },
      socialButtonsBlockButtonText: { fontWeight: 700 },
      ...socialOrder,
      formFieldLabel: { fontWeight: 650 },
      formFieldInput: { height: "44px", borderRadius: "15px", border: "0", boxShadow: "none" },
      otpCodeFieldInput: { borderRadius: "12px", border: "0", background: sunk },
      dividerLine: { background: hair },
      dividerText: { color: ink2 },
      footerActionLink: { color: accent, fontWeight: 700 },
      identityPreview: { borderRadius: "999px", border: `1px solid ${hair}` },
      // The profile: a sheet of glass over the page, its own menu on the left like Settings'.
      modalBackdrop: { backdropFilter: "blur(10px) saturate(1.2)" },
      modalContent: { borderRadius: "30px", boxShadow: shadow },
      modalCloseButton: { borderRadius: "999px", background: sunk, color: ink2 },
      navbar: { background: dark ? "#08080b" : "#f7f7f9", borderRight: `1px solid ${hair}` },
      navbarButton: { borderRadius: "999px", fontWeight: 650, color: ink2 },
      navbarButtonIcon: { color: "inherit" },
      navbarMobileMenuButton: { ...pill, fontWeight: 700 },
      navbarMobileMenuRow: { background: surface, borderBottom: `1px solid ${hair}` },
      scrollBox: { background: surface, boxShadow: "none", borderRadius: "0" },
      profilePage: { gap: "8px" },
      profileSection: { borderTop: `1px solid ${hair}`, padding: "18px 0" },
      profileSectionTitleText: { fontSize: "16px", fontWeight: 750, letterSpacing: "-0.01em" },
      profileSectionContent: { gap: "4px" },
      profileSectionItem: { borderRadius: "15px", padding: "6px 10px" },
      profileSectionPrimaryButton: { ...pill, fontWeight: 700 },
      menuButton: { borderRadius: "999px" },
      menuList: { borderRadius: "18px", border: `1px solid ${hair}`, boxShadow: shadow },
      menuItem: { borderRadius: "12px", fontWeight: 600 },
      badge: {
        borderRadius: "999px",
        background: dark ? "rgb(159 181 254 / 0.14)" : "#eef1fe",
        color: accent,
        fontWeight: 700,
        textTransform: "none",
        letterSpacing: "0",
      },
      avatarBox: { borderRadius: "50%" },
      actionCard: { borderRadius: "22px", border: `1px solid ${hair}`, boxShadow: "none" },
      accordionTriggerButton: { borderRadius: "15px", background: "transparent" },
      tableHead: { color: ink2 },
      selectButton: { borderRadius: "15px", background: sunk, border: "0" },
      selectOptionsContainer: { borderRadius: "15px", border: `1px solid ${hair}` },
      // Clerk's own "Delete account" would delete the account and leave what Kiming keeps for it;
      // Settings has Kiming's own, which deletes both (`useDeleteAccount`).
      profileSection__danger: { display: "none" },
      // A step that removes something, said plainly and in red, but drawn like every button.
      formButtonPrimary__danger: { ...pill, fontWeight: 750 },
      userButtonPopoverCard: {
        borderRadius: "22px",
        border: `1px solid ${hair}`,
        boxShadow: shadow,
      },
      userButtonPopoverActionButton: { borderRadius: "14px", fontWeight: 600 },
      userPreviewMainIdentifier: { fontWeight: 800 },
    },
    options: OPTIONS,
  } as const;
}

/**
 * Clerk's own words where they say less than ours: one form signs in or makes an account.
 * The rest stays as Clerk writes it.
 */
export const WORDS = {
  signIn: {
    start: {
      title: "Sign in or create an account",
      titleCombined: "Sign in or create an account",
      subtitle: "Your email address is all it takes.",
      subtitleCombined: "Your email address is all it takes.",
    },
  },
};
