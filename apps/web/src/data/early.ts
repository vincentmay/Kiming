/**
 * What the page asked for before its code arrived (the script in index.html's head): the
 * snapshot of the world and the connection to the store. A first visit waits for both, and
 * asked by the code they began only once all of it had arrived and run, more than a second
 * into the visit on a phone. Each is taken once, by the code that wants it, and only if it is
 * what that code would have asked for itself; otherwise the code asks as it always did.
 */

/** The answer at this address, if the page asked for it already. */
export function earlyAnswer(path: string): Promise<Response> | null {
  const asked = typeof window === "undefined" ? undefined : window.bearingEarly;
  if (!asked?.answer || asked.path !== path) return null;
  const answer = asked.answer;
  // An answer can be read only once; a later question is a new one.
  asked.answer = undefined;
  return answer;
}

/**
 * A WebSocket constructor for the store's client that takes the connection the page opened,
 * when it is to the same address and has not failed, and opens one as usual otherwise.
 *
 * The client listens for the opening only once it has the socket. One that is open already is
 * therefore said to have opened a moment later, when the client listens. Nothing else can have
 * been missed: the store says nothing on a connection until the client has spoken.
 */
export const EarlySocket = function EarlySocket(url: string | URL): WebSocket {
  const asked = typeof window === "undefined" ? undefined : window.bearingEarly;
  const socket = asked?.socket;
  if (asked) asked.socket = undefined;
  if (socket && socket.url === String(url)) {
    if (socket.readyState === WebSocket.CONNECTING) return socket;
    if (socket.readyState === WebSocket.OPEN) {
      setTimeout(() => socket.onopen?.(new Event("open")), 0);
      return socket;
    }
  }
  socket?.close();
  return new WebSocket(url);
} as unknown as typeof WebSocket;
