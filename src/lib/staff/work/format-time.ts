// Its own file, away from client.ts: the server uses it too (the pay week says
// when a stall closed), and it cannot call functions of a browser-only file.

export function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString("he-IL", {
    timeZone: "Asia/Jerusalem",
    hour: "2-digit",
    minute: "2-digit",
  });
}
