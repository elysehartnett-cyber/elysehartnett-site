// Adds every website newsletter signup to MailerLite, server-side.
//
// Netlify runs a function with this exact name ("submission-created", Netlify's event filename convention)
// after each verified Netlify Forms submission. Netlify signs these calls and checks the signature before
// running the function, so it can't be triggered from outside. For the "newsletter" form (the signup box on
// every page) it adds the address to the MailerLite group "Studio List" as an active subscriber, so the person
// gets the next email.
//
// Needs MAILERLITE_API_KEY in Netlify's environment variables (Site configuration > Environment variables,
// scope including Functions). Netlify Forms keeps its own copy of every signup either way, so nothing is lost
// if MailerLite is down.
//
// Replaces the old browser-side post to MailerLite's embedded form, which had been switched off in MailerLite
// (and asked people to confirm by email), so signups from June to Dec 8, 2026 never reached the list.

const STUDIO_LIST_GROUP = process.env.MAILERLITE_GROUP_ID || "189864230000789295";
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const done = (msg) => new Response(msg, { status: 200 });

export default async (req) => {
  let body = {};
  try {
    body = await req.json();
  } catch {
    return done("ignored: unreadable");
  }
  const payload = body.payload || body;
  const fields = payload.data || {};

  const formName = payload.form_name || fields["form-name"];
  if (formName !== "newsletter") return done("ignored: not the newsletter form");

  const email = String(fields.email || payload.email || "").trim().toLowerCase();
  if (!EMAIL_OK.test(email)) return done("ignored: no valid email");

  const key = process.env.MAILERLITE_API_KEY;
  if (!key) {
    console.error("MAILERLITE_API_KEY is not set; the signup is kept in Netlify Forms only.");
    return done("not configured");
  }

  try {
    const res = await fetch("https://connect.mailerlite.com/api/subscribers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ email, groups: [STUDIO_LIST_GROUP], status: "active" }),
    });
    if (!res.ok) {
      console.error("MailerLite rejected a signup:", res.status, (await res.text()).slice(0, 300));
      return done("mailerlite error");
    }
    console.log("Added a newsletter signup to MailerLite (Studio List).");
    return done("ok");
  } catch (err) {
    console.error("Could not reach MailerLite:", err.message);
    return done("mailerlite unreachable");
  }
};
