/* Elyse Hartnett Fine Art — the original painting's page (Holding Ground)
   Gallery, plus the buy button driven by /api/original: opens Dec 14, available, on hold (someone is in
   checkout, up to 30 minutes), or sold. The hold and the price are enforced server-side; this only shows them. */
(function () {
  "use strict";

  var API = "/api/original";
  var HOLD_KEY = "eh_original_hold";
  function el(id) { return document.getElementById(id); }

  /* ---------- gallery ---------- */
  var imgs = Array.prototype.slice.call(document.querySelectorAll(".original__img"));
  var thumbs = el("origThumbs");
  if (thumbs && imgs.length > 1) {
    thumbs.innerHTML = imgs.map(function (im, i) {
      return '<button type="button" class="original__thumb' + (i === 0 ? " is-active" : "") + '" data-thumb="' + i +
        '" aria-label="View image ' + (i + 1) + ' of ' + imgs.length + '"><img src="' + im.getAttribute("src") + '" alt="" loading="lazy" /></button>';
    }).join("");
  }
  function current() { for (var i = 0; i < imgs.length; i++) if (imgs[i].classList.contains("is-active")) return i; return 0; }
  function show(i) {
    var n = imgs.length; if (!n) return;
    i = ((i % n) + n) % n;
    imgs.forEach(function (im, k) { im.classList.toggle("is-active", k === i); });
    document.querySelectorAll(".original__thumb").forEach(function (b, k) { b.classList.toggle("is-active", k === i); });
    // a line under the image when it needs one (the room mock-up: "Frame not included")
    var cap = el("origCaption");
    if (cap) { cap.textContent = imgs[i].getAttribute("data-caption") || ""; cap.hidden = !cap.textContent; }
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-thumb],[data-nav],.original__img");
    if (!t) return;
    if (t.hasAttribute("data-thumb")) show(parseInt(t.getAttribute("data-thumb"), 10));
    else if (t.hasAttribute("data-nav")) show(current() + parseInt(t.getAttribute("data-nav"), 10));
    else show(current() + 1);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "ArrowRight") show(current() + 1);
    else if (e.key === "ArrowLeft") show(current() - 1);
  });
  // swipe on phones
  var stage = el("origStage"), x0 = null;
  if (stage) {
    stage.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener("touchend", function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) show(current() + (dx < 0 ? 1 : -1));
    });
  }

  /* ---------- buy button ---------- */
  var btn = el("origBtn"), status = el("origStatus"), banner = el("origBanner"), price = el("origPrice");
  var holdNote = el("origHold");
  var pollTimer = null;

  function readHold() { try { return JSON.parse(localStorage.getItem(HOLD_KEY)) || null; } catch (e) { return null; } }
  function saveHold(h) { try { localStorage.setItem(HOLD_KEY, JSON.stringify(h)); } catch (e) {} }
  function clearHold() { try { localStorage.removeItem(HOLD_KEY); } catch (e) {} }

  function timeOf(iso) {
    try { return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  function setBanner(text, ok) {
    if (!banner) return;
    banner.textContent = text;
    banner.className = "original__banner" + (ok ? " is-success" : "");
    banner.hidden = !text;
  }

  function render(s) {
    if (!btn) return;
    btn.onclick = null;
    btn.classList.remove("is-sold");
    // Up-front note on how the 30-minute hold works: only while it can be bought, or is about to open.
    if (holdNote) holdNote.hidden = s.state === "sold" || s.state === "on_hold";
    if (s.state === "sold") {
      btn.disabled = true;
      btn.textContent = "Sold";
      btn.classList.add("is-sold");
      if (price) price.innerHTML = '<span class="original__sold">Sold</span>';
      status.innerHTML = 'Thank you for following along. <a href="#f-email">Join the list</a> to see the next original first.';
      clearHold();
      stopPolling();
    } else if (s.state === "on_hold" && s.mine && s.url) {
      btn.disabled = false;
      btn.textContent = "Continue to checkout";
      btn.onclick = function () { window.location.href = s.url; };
      status.textContent = "It's held for you until " + timeOf(s.holdEndsAt) + ".";
    } else if (s.state === "on_hold") {
      btn.disabled = true;
      btn.textContent = "On hold";
      status.textContent = "Someone is checking out right now. If they don't complete the purchase, it will be available again by " +
        timeOf(s.holdEndsAt) + ". This page updates on its own.";
      startPolling();
    } else if (s.state === "available") {
      btn.disabled = false;
      btn.textContent = "Buy the original";
      btn.onclick = startCheckout;
      status.textContent = s.public
        ? ""
        : "Early access for my email list. Opens to everyone Tuesday, December 15 at 9 am PT.";
      stopPolling();
    } else {
      btn.disabled = true;
      btn.textContent = "Opens Monday, December 14 · 9 am PT";
      status.textContent = "Early access for my email list. Opens to everyone Tuesday, December 15 at 9 am PT.";
    }
    status.hidden = !status.textContent;
  }

  function startPolling() { if (!pollTimer) pollTimer = setInterval(refresh, 30000); }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  function refresh() {
    var h = readHold();
    return fetch(API + (h && h.hold ? "?hold=" + encodeURIComponent(h.hold) : ""), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (s) { if (s && s.state) render(s); return s; })
      .catch(function () { /* keep whatever is showing */ });
  }

  function startCheckout() {
    btn.disabled = true;
    btn.textContent = "Taking you to secure checkout…";
    fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "checkout" }) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (res.ok && res.d.url) {
          saveHold({ hold: res.d.hold, expiresAt: res.d.expiresAt });
          window.location.href = res.d.url;
          return;
        }
        if (res.d && res.d.state) render(res.d); else render({ state: "available", public: true });
        setBanner((res.d && res.d.error) || "Checkout could not be started. Please try again.");
      })
      .catch(function () {
        render({ state: "available", public: true });
        setBanner("Checkout could not be started. Please try again, or email elysehartnett@gmail.com.");
      });
  }

  /* ---------- coming back from Stripe ---------- */
  var q = new URLSearchParams(location.search);
  var back = q.get("checkout");
  if (back === "success") {
    clearHold();
    setBanner("Thank you! Your order is in. You'll get a receipt from Stripe by email, and I'll be in touch about shipping.", true);
  }
  if (back) history.replaceState({}, "", location.pathname);

  if (back === "cancel") {
    var token = q.get("hold") || (readHold() || {}).hold;
    clearHold();
    fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "release", hold: token }) })
      .then(function (r) { return r.json(); })
      .then(function (s) { if (s && s.state) render(s); })
      .catch(function () { refresh(); });
    setBanner("Checkout canceled. Your hold has been released.");
  } else {
    refresh();
  }
})();
