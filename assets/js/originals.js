/* Elyse Hartnett Fine Art — the Originals page
   Lists the original painting(s) from products.json ("original"), each linking to its own page, where it's bought
   (one buyer at a time; see original.js). Availability comes from /api/original, which uses the server's clock:
   upcoming (hidden until its public release, except with ?preview), available, on hold, or sold. */
(function () {
  "use strict";

  var PREVIEW = /[?&]preview\b/.test(location.search);
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(cents) {
    var d = cents / 100;
    return "$" + (cents % 100 === 0 ? d.toFixed(0) : d.toFixed(2)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function cardHtml(o, s) {
    // s: status from /api/original, or null if it couldn't be reached (then the painting's page has the details)
    var state = s ? s.state : "available";
    var preview = s && !s.public;
    var img0 = o.cardImages[0], img1 = o.cardImages[1] || img0;
    var status = state === "sold" ? "Sold" : state === "on_hold" ? "On hold" : money(o.priceCents);
    return (
      '<article class="print' + (preview ? " is-preview" : "") + (state === "sold" ? " is-sold" : "") + '">' +
        (preview ? '<span class="print__badge">Preview · not public yet</span>' : "") +
        '<a class="print__img" href="' + esc(o.page) + '" aria-label="View ' + esc(o.shortName) + '">' +
          '<img src="' + esc(img0) + '" alt="' + esc(o.shortName) + ', original painting" loading="lazy" />' +
          '<img class="pi-2" src="' + esc(img1) + '" alt="" loading="lazy" />' +
        '</a>' +
        '<h3 class="print__name">' + esc(o.shortName) + '</h3>' +
        '<p class="print__meta">' + esc(o.meta || "Original painting") + '</p>' +
        '<div class="print__row">' +
          '<span class="print__price">' + status + '</span>' +
          '<a class="btn btn--buy" href="' + esc(o.page) + '">View the painting</a>' +
        '</div>' +
      '</article>'
    );
  }

  function render(o, s) {
    var grid = el("originals-grid"); if (!grid) return;
    var show = o && (!s || s.public || PREVIEW);
    grid.innerHTML = show ? cardHtml(o, s)
      : '<p class="shop-error">No originals are available right now. Join the studio list below to see the next one first.</p>';
  }

  // "Join the studio list" jumps to the sign-up in the footer and puts the cursor in it
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-focus-signup]"); if (!t) return;
    var f = el("f-email"); if (!f) return;
    e.preventDefault();
    f.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(function () { f.focus({ preventScroll: true }); }, 450);
  });

  fetch("/products.json", { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var o = data.original;
      if (!o) { render(null, null); return; }
      return fetch("/api/original", { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (s) { render(o, s && s.state ? s : null); })
        .catch(function () { render(o, null); });
    })
    .catch(function () {
      var grid = el("originals-grid");
      if (grid) grid.innerHTML = '<p class="shop-error">This page couldn\'t load just now. Please refresh, or email elysehartnett@gmail.com.</p>';
    });
})();
