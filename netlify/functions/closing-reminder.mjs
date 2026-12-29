// Netlify scheduled function: on Friday, every five minutes in the selling
// hours, asks the site to remind stalls that are open past their closing time.
// The site decides what is due. Needs the CRON_SECRET environment variable.

export default async () => {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) {
    console.error("closing-reminder: URL or CRON_SECRET is missing");
    return new Response("missing config", { status: 500 });
  }
  const res = await fetch(`${base}/api/cron/closing-reminder`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  const text = await res.text();
  console.log("closing-reminder:", res.status, text);
  return new Response(text, { status: res.status });
};

// UTC: 09:00-19:00 in winter, 10:00-20:00 in summer.
export const config = { schedule: "*/5 7-16 * * 5" };
