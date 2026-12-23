const KEY = "bearing.welcome.v1";

/** Whether Live's offer to follow something has been closed on this device. */
export function welcomed(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
}

export function putWelcomeAside() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // Not remembered: the question comes once more, which does no harm.
  }
}
