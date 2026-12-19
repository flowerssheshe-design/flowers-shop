// Netlify scheduled function: every hour, asks the site to close any business
// week that has ended (saves its pay so it can be paid). Safe to repeat: each
// week is closed once. Needs CRON_SECRET (same value as the site's).

export default async () => {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) {
    console.error("week-close: URL or CRON_SECRET is missing");
    return new Response("missing config", { status: 500 });
  }
  const res = await fetch(`${base}/api/cron/week-close`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  const text = await res.text();
  console.log("week-close:", res.status, text);
  return new Response(text, { status: res.status });
};

export const config = { schedule: "@hourly" };
