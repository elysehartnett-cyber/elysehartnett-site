/* Elyse Hartnett Fine Art — interactions */
(function () {
  "use strict";

  /* ---- nav: solid on scroll ---- */
  var nav = document.getElementById("nav");
  var hero = document.querySelector(".hero");
  var solidAt = hero ? hero.offsetHeight - 90 : 24;
  function onScroll() {
    if (!nav) return;
    nav.classList.toggle("is-scrolled", window.scrollY > 24);
    nav.classList.toggle("is-solid", window.scrollY > solidAt);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", function () { solidAt = hero ? hero.offsetHeight - 90 : 24; onScroll(); });
  onScroll();

  /* ---- mobile menu ---- */
  var toggle = document.getElementById("navToggle");
  var links = document.getElementById("navLinks");
  if (toggle && links) {
    toggle.addEventListener("click", function () {
      var open = links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    links.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () { links.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); });
    });
  }

  /* ---- lightbox ---- */
  var lb = document.getElementById("lightbox");
  var lbImg = document.getElementById("lightboxImg");
  var lbClose = document.getElementById("lightboxClose");
  if (lb) {
    var gallery = [], gi = 0;
    function show() { lbImg.src = gallery[gi]; }
    function advance() { if (gallery.length > 1) { gi = (gi + 1) % gallery.length; show(); } }
    document.querySelectorAll("[data-lightbox]").forEach(function (el) {
      el.addEventListener("click", function (e) {
        e.preventDefault();
        var imgs = el.getAttribute("data-images");
        gallery = imgs ? imgs.split("|") : [el.getAttribute("href")];
        gi = 0;
        lbImg.alt = (el.querySelector("img") || {}).alt || "";
        show();
        lb.classList.toggle("has-more", gallery.length > 1);
        lb.classList.add("open");
      });
    });
    lbImg.addEventListener("click", function (e) { e.stopPropagation(); advance(); });
    function close() { lb.classList.remove("open"); lbImg.src = ""; }
    lbClose.addEventListener("click", close);
    lb.addEventListener("click", function (e) { if (e.target === lb) close(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") advance();
    });
  }

  /* ---- placeholder buy buttons (until Stripe links are wired) ---- */
  document.querySelectorAll("[data-buy]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      var href = btn.getAttribute("href");
      if (!href || href === "#") {
        e.preventDefault();
        btn.textContent = "Checkout — coming soon";
        setTimeout(function () { btn.textContent = btn.dataset.label || "Buy print"; }, 1800);
      }
    });
  });

  /* ---- forms: post to Netlify Forms, show inline confirmation ----
     Newsletter signups reach MailerLite from Netlify's side (netlify/functions/submission-created.mjs), not from
     the visitor's browser. */
  function encode(data) {
    return Object.keys(data).map(function (k) {
      return encodeURIComponent(k) + "=" + encodeURIComponent(data[k]);
    }).join("&");
  }
  document.querySelectorAll("form[data-netlify]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = v; });
      var confirmMsg = form.getAttribute("data-confirm") || "Thank you — I'll be in touch.";
      fetch("/", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: encode(data) })
        .then(function () { showConfirm(form, confirmMsg); })
        .catch(function () { showConfirm(form, confirmMsg); }); // preview/local: still confirm
    });
  });
  function showConfirm(form, msg) {
    var note = document.createElement("p");
    note.className = "form-confirm";
    note.textContent = msg;
    note.style.cssText = "margin-top:1rem;font-family:var(--serif);font-style:italic;font-size:1.15rem;color:inherit;";
    // During early access the homepage hero sets data-confirm-link, so people who join then get the painting's
    // link right away (the early-access email has already gone out).
    var link = form.getAttribute("data-confirm-link");
    if (!link) { form.replaceWith(note); return; }
    var box = document.createElement("div");
    box.className = "form-confirm-box";
    var a = document.createElement("a");
    a.className = "btn release__cta";
    a.href = link;
    a.textContent = "View the painting";
    box.appendChild(note);
    box.appendChild(a);
    form.replaceWith(box);
  }

  /* ---- homepage hero: switch from "early access" to "available now" (or "sold") ----
     The server decides, from its own clock and Stripe: /api/original says whether the public release time
     (Tue Dec 15, 9 am PT) has passed and whether the painting has sold. Until then the page stays as written. */
  var releaseBody = document.querySelector(".hero--release .release__body");
  if (releaseBody && window.fetch) {
    fetch("/api/original", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s || !s.state) return;
        var dates = releaseBody.querySelector(".release__dates");
        var note = releaseBody.querySelector(".release__note");
        var form = releaseBody.querySelector("form");
        if (s.state === "sold") {
          if (dates) dates.outerHTML = '<p class="release__now">Sold. Thank you.</p>';
          if (note) note.textContent = "Join the list to see the next original first.";
          var b = form && form.querySelector("button"); if (b) b.textContent = "Join the list";
          if (form) form.setAttribute("data-confirm", "You're on the list. Thank you.");
        } else if (s.public) {
          if (dates) dates.outerHTML = '<p class="release__now">Available now</p>';
          if (note) note.textContent = "Original oil painting, $1,200, with free insured shipping in the US.";
          if (form) form.outerHTML = '<a class="btn release__cta" href="holding-ground.html">View the painting</a>';
        } else if (s.earlyAccess) {
          // Mon Dec 14, 9 am PT to the public release: the early-access email has gone out, so anyone joining now
          // gets the link on the spot.
          if (note) note.textContent = "Early access is open now. Join the list to get the link.";
          if (form) {
            form.setAttribute("data-confirm", "You're on the list, and early access is open now.");
            form.setAttribute("data-confirm-link", "holding-ground.html");
            // On the live site Netlify strips data-netlify, so the inline handler above never attaches and the form
            // posts natively. Netlify then shows the page named in action as its success page: the painting's page.
            form.setAttribute("action", "/holding-ground");
          }
        }
      })
      .catch(function () {});
  }

  /* ---- protect artwork: block right-click "Save image", dragging, and iOS long-press-save on images ----
     Targets images only, so normal right-click on text/links still works. A light deterrent, not a lock;
     the real protection is that images are served at web resolution, too small for a quality print. */
  document.addEventListener("contextmenu", function (e) {
    if (e.target && e.target.closest && e.target.closest("img")) e.preventDefault();
  });
  document.addEventListener("dragstart", function (e) {
    if (e.target && e.target.closest && e.target.closest("img")) e.preventDefault();
  });
})();
