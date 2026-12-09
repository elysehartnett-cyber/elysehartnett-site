// One-of-a-kind checkout for an original painting (Holding Ground).
//
//   GET  /api/original[?hold=TOKEN]          -> { state, earlyAccess, public, holdEndsAt, mine, ... }
//   POST /api/original { action: "checkout" } -> { url, hold, expiresAt }   or an error with the current state
//   POST /api/original { action: "release", hold } -> releases that buyer's hold if it is still open
//
// How "one buyer at a time" works, with no database: Stripe itself is the record.
//  - A hold IS an open Stripe Checkout Session for this painting. Each session is created with
//    expires_at = 30 minutes (Stripe's minimum), so a hold ends on its own if the buyer walks away.
//  - Before creating a session, we look for a completed one (sold) or an open one (on hold).
//  - Right after creating one, we look again; if two buyers clicked within the same instant, the
//    earlier session wins and the later one is expired straight away.
//  - "Back to the site" from Stripe (cancel_url) calls release, which expires the session, so the
//    hold ends early when a buyer backs out.
//  - "Sold" = any completed Checkout Session for this painting. catalog.original.sold = true also
//    forces "Sold" (e.g. if it sells in person).
//
// The price, dates and wording come from products.json ("original"); the browser sends no prices.
// No npm dependencies: this calls Stripe's REST API directly with fetch, like create-checkout.mjs.

import catalog from "../../products.json";

const STRIPE = "https://api.stripe.com/v1";
const ORIGINAL = catalog.original;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// Flatten nested objects into Stripe's bracketed form encoding.
function encodePairs(obj, prefix, pairs) {
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val === null || val === undefined) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(val)) {
      val.forEach((v, i) => {
        if (v !== null && typeof v === "object") encodePairs(v, `${name}[${i}]`, pairs);
        else pairs.push([`${name}[${i}]`, v]);
      });
    } else if (typeof val === "object") encodePairs(val, name, pairs);
    else pairs.push([name, val]);
  }
  return pairs;
}
const toForm = (obj) =>
  encodePairs(obj, "", []).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");

async function stripe(key, method, path, params) {
  const url = `${STRIPE}${path}${method === "GET" && params ? `?${toForm(params)}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: method === "GET" ? undefined : toForm(params || {}),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Stripe ${res.status}`);
    err.stripe = data?.error;
    throw err;
  }
  return data;
}

// All Checkout Sessions with a given status that belong to this painting.
async function sessionsFor(key, status, sinceUnix) {
  const found = [];
  let startingAfter;
  for (let page = 0; page < 20; page++) {
    const params = { status, limit: 100 };
    if (sinceUnix) params.created = { gte: sinceUnix };
    if (startingAfter) params.starting_after = startingAfter;
    const list = await stripe(key, "GET", "/checkout/sessions", params);
    for (const s of list.data) if (s.metadata?.item === ORIGINAL.id) found.push(s);
    if (!list.has_more || !list.data.length) break;
    startingAfter = list.data[list.data.length - 1].id;
  }
  return found;
}

// Shown in Stripe's checkout just above the Pay button, so the buyer knows how the hold works.
const HOLD_NOTE = "This painting is held for you for 30 minutes. If you go back without paying, it's released for the next person.";

// Earliest-created open session wins a tie; id breaks an exact tie.
const byAge = (a, b) => a.created - b.created || (a.id < b.id ? -1 : 1);

function times() {
  const now = Date.now();
  // ORIGINAL_EARLY_ACCESS_AT may be set only on a local test copy to try checkout before the real date.
  const early = Date.parse(process.env.ORIGINAL_EARLY_ACCESS_AT || ORIGINAL.earlyAccessAt);
  const pub = Date.parse(process.env.ORIGINAL_PUBLIC_AT || ORIGINAL.publicAt);
  return { now, earlyAccess: now >= early, public: now >= pub };
}

async function currentState(key, holdToken) {
  const t = times();
  const base = {
    earlyAccess: t.earlyAccess,
    public: t.public,
    earlyAccessAt: ORIGINAL.earlyAccessAt,
    publicAt: ORIGINAL.publicAt,
    priceCents: ORIGINAL.priceCents,
  };
  if (ORIGINAL.sold) return { ...base, state: "sold" };

  // ORIGINAL_LISTED_FROM may be set only on a local test copy, so earlier sandbox test sales stop counting.
  const since = Math.floor(Date.parse(process.env.ORIGINAL_LISTED_FROM || ORIGINAL.listedFrom || "2026-12-01T00:00:00Z") / 1000);
  const complete = await sessionsFor(key, "complete", since);
  if (complete.length) return { ...base, state: "sold" };

  const open = (await sessionsFor(key, "open")).sort(byAge);
  if (open.length) {
    const hold = open[0];
    return {
      ...base,
      state: "on_hold",
      holdEndsAt: new Date(hold.expires_at * 1000).toISOString(),
      mine: Boolean(holdToken && hold.metadata?.hold === holdToken),
      url: holdToken && hold.metadata?.hold === holdToken ? hold.url : undefined,
    };
  }
  return { ...base, state: t.earlyAccess ? "available" : "upcoming" };
}

function randomToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function startCheckout(key, origin) {
  const state = await currentState(key);
  if (state.state !== "available") return json({ error: messageFor(state), ...state }, 409);

  const hold = randomToken();
  const page = `${origin}/${ORIGINAL.page}`;
  const holdSeconds = Math.max(30, ORIGINAL.holdMinutes || 30) * 60 + 60; // Stripe needs >= 30 min
  const taxOn = Boolean(catalog.tax?.enabled);

  const params = {
    mode: "payment",
    success_url: `${page}?checkout=success`,
    cancel_url: `${page}?checkout=cancel&hold=${hold}`,
    expires_at: Math.floor(Date.now() / 1000) + holdSeconds,
    billing_address_collection: "auto",
    shipping_address_collection: { allowed_countries: ORIGINAL.countries || ["US"] },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: catalog.currency,
          unit_amount: ORIGINAL.priceCents,
          tax_behavior: taxOn ? "exclusive" : undefined,
          product_data: {
            name: ORIGINAL.name,
            description: ORIGINAL.checkoutDescription,
            images: ORIGINAL.image ? [`${origin}/${ORIGINAL.image}`] : undefined,
            tax_code: taxOn ? "txcd_99999999" : undefined,
          },
        },
      },
    ],
    shipping_options: [
      {
        shipping_rate_data: {
          type: "fixed_amount",
          display_name: ORIGINAL.shippingLabel,
          fixed_amount: { amount: 0, currency: catalog.currency },
          tax_behavior: taxOn ? "exclusive" : undefined,
        },
      },
    ],
    custom_text: { submit: { message: [HOLD_NOTE, ORIGINAL.checkoutNote].filter(Boolean).join(" ") } },
    metadata: { item: ORIGINAL.id, hold },
    payment_intent_data: {
      description: ORIGINAL.name,
      metadata: { item: ORIGINAL.id, hold },
    },
  };
  if (taxOn) params.automatic_tax = { enabled: true };

  const session = await stripe(key, "POST", "/checkout/sessions", params);

  // Race guard: if another buyer's session was created first, this one steps aside.
  const open = (await sessionsFor(key, "open")).sort(byAge);
  if (open.length && open[0].id !== session.id) {
    try { await stripe(key, "POST", `/checkout/sessions/${session.id}/expire`); } catch {}
    const now = await currentState(key);
    return json({ error: messageFor(now), ...now }, 409);
  }

  return json({ url: session.url, hold, expiresAt: new Date(session.expires_at * 1000).toISOString() });
}

async function release(key, holdToken) {
  if (!holdToken) return json({ released: false });
  const open = await sessionsFor(key, "open");
  const mine = open.find((s) => s.metadata?.hold === holdToken);
  if (mine) {
    try { await stripe(key, "POST", `/checkout/sessions/${mine.id}/expire`); } catch {}
  }
  return json({ released: Boolean(mine), ...(await currentState(key)) });
}

function messageFor(s) {
  if (s.state === "sold") return "Holding Ground has sold. Thank you so much for your interest.";
  if (s.state === "on_hold")
    return "Someone is checking out right now. If they don't complete the purchase, it will be available again within 30 minutes.";
  if (s.state === "upcoming") return "Holding Ground opens on Monday, December 14 at 9 am Pacific.";
  return "Checkout could not be started. Please try again.";
}

export default async (req) => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!ORIGINAL) return json({ error: "Not found." }, 404);
  if (!key) return json({ error: "Checkout is not configured yet." }, 500);

  // Where Stripe sends the buyer back to: the site they came from, if it's one of ours.
  const OK_ORIGIN =
    /^https?:\/\/((www\.)?elysehartnett\.com|[a-z0-9-]+--[a-z0-9-]+\.netlify\.app|localhost(:\d+)?|127\.0\.0\.1(:\d+)?|192\.168\.\d+\.\d+(:\d+)?)$/;
  const sent = req.headers.get("origin") || "";
  const origin = OK_ORIGIN.test(sent) ? sent : process.env.URL || "https://elysehartnett.com";

  try {
    if (req.method === "GET") {
      const hold = new URL(req.url).searchParams.get("hold") || undefined;
      return json(await currentState(key, hold));
    }
    if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

    let body = {};
    try { body = await req.json(); } catch {}
    if (body.action === "checkout") return await startCheckout(key, origin);
    if (body.action === "release") return await release(key, String(body.hold || ""));
    return json({ error: "Unknown action." }, 400);
  } catch (err) {
    console.error("original checkout error:", err.message, err.stripe?.code || "");
    return json({ error: "Something went wrong. Please try again, or email elysehartnett@gmail.com." }, 502);
  }
};
