import { type ComponentProps, createContext, useContext, useSyncExternalStore } from "react";
import { usePrefs } from "~/viewer/prefs";

/** Whether something is drawn on the sky, which is dark in both themes: its marks follow. */
export const OnSky = createContext(false);

/**
 * A page's top card, with the sky in it (`CardSky` goes inside). What stands on it knows that
 * it stands on a dark ground, whatever the theme.
 */
export function TopCard(props: ComponentProps<"section">) {
  return (
    <OnSky value={true}>
      <section {...props} />
    </OnSky>
  );
}

const darkScheme =
  typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined;

/** Whether what is drawn here stands on a dark ground: on the sky, or anywhere in the dark theme. */
export function useDarkGround(): boolean {
  const onSky = useContext(OnSky);
  const { theme } = usePrefs();
  const device = useSyncExternalStore(
    (told) => {
      darkScheme?.addEventListener("change", told);
      return () => darkScheme?.removeEventListener("change", told);
    },
    () => darkScheme?.matches ?? false,
    () => false,
  );
  return onSky || theme === "dark" || (theme === "system" && device);
}
