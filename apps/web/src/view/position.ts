/**
 * The five positions of League of Legends, as the game itself draws them: the part of the map
 * a position plays on in full, the rest of it faint.
 */
export const POSITIONS: Record<string, { full: string; faint?: string }> = {
  top: {
    full: "M4 4L4.003 28.045L9 23L9 9L23 9L28.045 4.003z",
    faint: "M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z",
  },
  jungle: {
    full: "M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.52,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z",
  },
  mid: {
    full: "M25 4L4 25L4 30L9 30L30 9L30 4z",
    faint: "M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z",
  },
  bot: {
    full: "M29.997 5.955L25 11L25 25L11 25L5.955 29.997L30 30z",
    faint: "M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z",
  },
  support: {
    full: "M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z",
  },
};

/** The five in the order a team is written in. */
export const POSITION_ORDER = ["top", "jungle", "mid", "bot", "support"];

/** The position a role names, if it is one of League's five. */
export function positionOf(role: string | undefined): string | undefined {
  const key = (role ?? "").toLowerCase();
  if (key === "top") return "top";
  if (key.startsWith("jun")) return "jungle";
  if (key === "mid" || key === "middle") return "mid";
  if (key === "bot" || key === "adc" || key === "bottom") return "bot";
  if (key.startsWith("sup")) return "support";
  return undefined;
}
