/**
 * Word that something kept outside React has changed, for whoever is subscribed to it
 * (`useSyncExternalStore`).
 */
export function signal() {
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const tell = () => {
    for (const listener of listeners) listener();
  };
  return { subscribe, tell };
}
