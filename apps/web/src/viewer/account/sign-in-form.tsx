import { SignIn, useClerk } from "@clerk/react";
import { type ReactNode, useEffect, useState } from "react";
import { accounts } from "./accounts";
import { FACE, OPTIONS, socialOrder } from "./clerk-look";

/**
 * Clerk's form on the sky: white on the dark, the one button white, no card around it, the ways
 * in as glass, the way the app's own buttons stand on the sky.
 */
const ON_SKY = {
  theme: "simple",
  variables: {
    colorPrimary: "#ffffff",
    colorPrimaryForeground: "#050f2f",
    colorForeground: "#ffffff",
    colorMutedForeground: "#e2e9ff",
    colorMuted: "rgba(5, 15, 47, 0.42)",
    colorBackground: "#050f2f",
    colorInput: "rgba(5, 15, 47, 0.42)",
    colorInputForeground: "#ffffff",
    colorNeutral: "#ffffff",
    colorBorder: "rgba(255, 255, 255, 0.28)",
    colorRing: "#ffffff",
    colorShadow: "transparent",
    colorDanger: "#ffb4ab",
    colorSuccess: "#ffffff",
    fontFamily: FACE,
    fontFamilyButtons: FACE,
    fontSize: "14.5px",
    borderRadius: "15px",
  },
  elements: {
    rootBox: { width: "100%" },
    // Clerk's box clips what is in it, and with no padding that would cut a field's focus ring
    // (the code's six boxes at their left and top): nothing here needs clipping.
    cardBox: {
      width: "100%",
      maxWidth: "100%",
      border: "0",
      borderRadius: "0",
      boxShadow: "none",
      background: "transparent",
      overflow: "visible",
    },
    card: { padding: "0", background: "transparent", boxShadow: "none", overflow: "visible" },
    otpCodeFieldInputs: { overflow: "visible" },
    otpCodeFieldInput: {
      borderRadius: "12px",
      border: "0",
      background: "rgba(5, 15, 47, 0.42)",
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.28)",
    },
    // Its title, small: the page's own sentence stands large beside it.
    headerTitle: { color: "#ffffff", fontSize: "20px", fontWeight: 800, letterSpacing: "-0.02em" },
    headerSubtitle: { color: "#e2e9ff", fontWeight: 550 },
    footer: { background: "transparent", backgroundImage: "none" },
    footerActionLink: { color: "#ffffff", fontWeight: 700 },
    formFieldLabel: { color: "#e2e9ff", fontWeight: 650 },
    formFieldInput: {
      height: "46px",
      borderRadius: "999px",
      border: "0",
      background: "rgba(5, 15, 47, 0.42)",
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.28)",
    },
    formButtonPrimary: {
      height: "46px",
      borderRadius: "999px",
      boxShadow: "none",
      textTransform: "none",
      fontSize: "15px",
      fontWeight: 750,
    },
    identityPreview: { borderRadius: "999px", border: "1px solid rgba(255, 255, 255, 0.28)" },
    // Glass on the sky, like the app's own buttons there: round, with the provider's name.
    socialButtonsBlockButton: {
      height: "46px",
      borderRadius: "999px",
      background: "rgba(5, 15, 47, 0.42)",
      border: "1px solid rgba(255, 255, 255, 0.28)",
      boxShadow: "none",
      color: "#ffffff",
    },
    socialButtonsBlockButtonText: { color: "#ffffff", fontWeight: 700 },
    ...socialOrder,
    dividerLine: { background: "rgba(255, 255, 255, 0.2)" },
    dividerText: { color: "#c3d1fe" },
  },
  options: OPTIONS,
} as const;

/**
 * Signing in or creating an account, in one form: an address that has no account yet gets one.
 * Afterwards the viewer goes back to `back`. `children` is shown under the form while it works.
 * Nothing at all where there are no accounts.
 */
export function SignInForm({ back, children }: { back: string; children?: ReactNode }) {
  if (!accounts) return null;
  return <ClerkSignIn back={back} note={children} />;
}

function ClerkSignIn({ back, note }: { back: string; note?: ReactNode }) {
  const clerk = useClerk();
  // When Clerk cannot be reached (no connection, or an address it does not serve) it stays
  // "loading" rather than failing; after a while that is said in words.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  if (late && !clerk.loaded) {
    return (
      <p className="bx-si-failed" role="status">
        Signing in is not available right now. What you follow is kept on this device until it is.
      </p>
    );
  }
  return (
    <>
      <SignIn
        routing="hash"
        withSignUp
        fallbackRedirectUrl={back}
        signUpFallbackRedirectUrl={back}
        appearance={ON_SKY}
      />
      {note}
    </>
  );
}
