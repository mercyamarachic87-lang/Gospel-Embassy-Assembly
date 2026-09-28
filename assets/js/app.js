/* ==========================================================================
   APP.JS — Gospel Embassy Website
   All site JavaScript, combined into one file, in this order:
     1. Firebase configuration   (>>> EDIT FIRST <<<)
     2. Partial loader           (loads header.html / footer.html)
     3. Main                     (nav toggle, active link, footer year)
     4. Sermons
     5. Events
     6. Gallery
     7. Blog / Devotionals
     8. Leaders
     9. Services schedule
    10. Forms                    (every submission form on the site)

   Every page loads this one file — see the bottom of any .html page.
   ========================================================================== */


/* ==========================================================================
   1. FIREBASE CONFIGURATION
   ==========================================================================
   >>> YOU MUST EDIT THIS SECTION BEFORE THE SITE WILL WORK <<<

   1. Go to https://console.firebase.google.com and create (or open) your
      Firebase project.
   2. Project Settings > General > "Your apps" > Add app > Web (</>).
   3. Copy the firebaseConfig object Firebase gives you and paste the
      values below, replacing every REPLACE_WITH_... placeholder.
   4. In the Firebase Console, enable:
        - Firestore Database  (Build > Firestore Database > Create database)
        - Authentication      (Build > Authentication > Sign-in method >
                                Email/Password > Enable)
   ========================================================================== */

const firebaseConfig = {
  apiKey: "AIzaSyB6dDTOuU4lsb7BGu-N2_uVaPkdipo3tkw",
  authDomain: "gospel-embassy-assembly.firebaseapp.com",
  projectId: "gospel-embassy-assembly",
  storageBucket: "gospel-embassy-assembly.firebasestorage.app",
  messagingSenderId: "384894955927",
  appId: "1:384894955927:web:f206a337e9943e633c54d2",
  measurementId: "G-91KGTN2YY8"
};

// Wrapped in try/catch on purpose: if Firebase isn't configured yet (or the
// SDK fails to load), the rest of this file — navigation, mobile menu,
// footer year — must keep working. Only the Firestore-dependent sections
// (sermons, events, forms, etc.) will show their "unable to load" messages.
let db = null;
let auth = null;
try {
  firebase.initializeApp(firebaseConfig);
  db = firebase.firestore();
  auth = firebase.auth();
} catch (err) {
  console.error("Firebase failed to initialize — check firebaseConfig at the top of app.js:", err);
}


/* ==========================================================================
   2. PARTIAL LOADER
   Loads partials/header.html and partials/footer.html into every page.
   Any element with data-include="header" or data-include="footer" gets
   replaced with that partial's HTML.

   NOTE: because this uses fetch(), pages must be viewed through a local
   server (not by double-clicking the HTML file). Easiest options:
     - VS Code "Live Server" extension, or
     - firebase emulators:start / firebase serve, or
     - Python:  python -m http.server 8000
   Once deployed to Firebase Hosting, this works automatically.
   ========================================================================== */

async function loadPartial(el) {
  const name = el.getAttribute("data-include");
  try {
    const res = await fetch(`partials/${name}.html`);
    const html = await res.text();
    el.outerHTML = html;
  } catch (err) {
    console.error(`Could not load partial "${name}":`, err);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const includes = document.querySelectorAll("[data-include]");
  Promise.all(Array.from(includes).map(loadPartial)).then(() => {
    // Fire once the header/footer are actually in the DOM
    document.dispatchEvent(new Event("partialsLoaded"));
  });
});


/* ==========================================================================
   3. MAIN
   Runs after header/footer partials are loaded: mobile nav toggle,
   active-page highlighting, footer year.
   ========================================================================== */

document.addEventListener("partialsLoaded", () => {
  // Mobile nav toggle
  const toggle = document.querySelector(".nav__toggle");
  const links = document.querySelector(".nav__links");
  if (toggle && links) {
    toggle.addEventListener("click", () => {
      links.classList.toggle("is-open");
      const isOpen = links.classList.contains("is-open");
      toggle.setAttribute("aria-expanded", isOpen);
    });
  }

  // Highlight the current page in the nav based on body's data-page attribute
  const currentPage = document.body.getAttribute("data-page");
  if (currentPage) {
    const activeLink = document.querySelector(`.nav__links a[data-page="${currentPage}"]`);
    if (activeLink) activeLink.setAttribute("aria-current", "page");
  }

  // Footer year
  const yearEl = document.querySelector("[data-year]");
  if (yearEl) yearEl.textContent = new Date().getFullYear();
});


/* ==========================================================================
   4. SERMONS
   Reads from the Firestore "sermons" collection and renders cards into:
     - #home-latest-sermon   (homepage widget, 3 most recent)
     - #sermons-grid         (full sermons.html page, all sermons)

   Firestore document shape expected (see technical documentation):
     sermons/{id} { title, speaker, date, videoUrl, audioUrl, description, tags }
   ========================================================================== */

function sermonCardHTML(s) {
  const dateStr = s.date && s.date.toDate
    ? s.date.toDate().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "";
  const title = s.title || "Untitled Sermon";

  // Title behavior depends on which source the admin provided when adding
  // this sermon: an uploaded file downloads straight to the visitor's
  // device; an external link (YouTube, Facebook, etc.) opens in a new tab.
  // If neither was provided, the title just isn't clickable.
  let titleHTML;
  let actionNote = "";
  if (s.uploadedVideoUrl) {
    titleHTML = `<a href="${s.uploadedVideoUrl}" download class="card__title-link">${title}</a>`;
    actionNote = `<div class="card__action-note">⬇ Tap title to download</div>`;
  } else if (s.videoUrl) {
    titleHTML = `<a href="${s.videoUrl}" target="_blank" rel="noopener" class="card__title-link">${title}</a>`;
    actionNote = `<div class="card__action-note">▶ Tap title to watch</div>`;
  } else {
    titleHTML = title;
  }

  return `
    <div class="card">
      <div class="card__media">
        <img src="${s.thumbnailUrl || "assets/images/logo.jpg"}" alt="${title}" />
      </div>
      <div class="card__body">
        <div class="card__tag">${s.tags && s.tags.length ? s.tags[0] : "Sermon"}</div>
        <h3>${titleHTML}</h3>
        <p>${s.description || ""}</p>
        <div class="card__meta">
          <span>${s.speaker || ""}</span>
          <span>&bull;</span>
          <span>${dateStr}</span>
        </div>
        ${actionNote}
      </div>
    </div>`;
}

function renderSermons(target, docs, emptyMsg) {
  const el = document.getElementById(target);
  if (!el) return;
  if (!docs.length) {
    el.innerHTML = `<div class="state-msg">${emptyMsg}</div>`;
    return;
  }
  el.innerHTML = docs.map(sermonCardHTML).join("");
}

async function loadSermons() {
  const homeTarget = document.getElementById("home-latest-sermon");
  const pageTarget = document.getElementById("sermons-grid");
  if (!homeTarget && !pageTarget) return; // nothing on this page needs sermons

  try {
    const snap = await db.collection("sermons").orderBy("date", "desc").limit(pageTarget ? 50 : 3).get();
    const docs = snap.docs.map((d) => d.data());

    if (homeTarget) renderSermons("home-latest-sermon", docs.slice(0, 3), "No sermons uploaded yet — check back soon.");
    if (pageTarget) renderSermons("sermons-grid", docs, "No sermons uploaded yet. Once added in the admin panel, they'll appear here.");
  } catch (err) {
    console.error("Error loading sermons:", err);
    const msg = `<div class="state-msg">Unable to load sermons right now. (Firebase may not be configured yet — see the config section at the top of app.js.)</div>`;
    if (homeTarget) homeTarget.innerHTML = msg;
    if (pageTarget) pageTarget.innerHTML = msg;
  }
}

document.addEventListener("partialsLoaded", loadSermons);


/* ==========================================================================
   5. EVENTS
   Reads from the Firestore "events" collection and renders cards into:
     - #home-upcoming-events  (homepage widget, next 3 events)
     - #events-grid           (full events.html page, all upcoming events)

   Firestore document shape expected:
     events/{id} { title, date, time, location, flyerUrl, description,
                   registrationEnabled }
   ========================================================================== */

function eventCardHTML(e, id) {
  const dateStr = e.date && e.date.toDate
    ? e.date.toDate().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "";
  return `
    <div class="card">
      <div class="card__media">
        <img src="${e.flyerUrl || "assets/images/logo.jpg"}" alt="${e.title || "Event"}" />
      </div>
      <div class="card__body">
        <div class="card__tag">Event</div>
        <h3>${e.title || "Untitled Event"}</h3>
        <p>${e.description || ""}</p>
        <div class="card__meta">
          <span>${dateStr}</span>
          <span>&bull;</span>
          <span>${e.time || ""}</span>
        </div>
        ${e.registrationEnabled ? `<button class="btn btn--gold btn--sm" style="margin-top:14px;align-self:flex-start;" data-register-event="${id}">Register</button>` : ""}
      </div>
    </div>`;
}

function renderEvents(target, docs, emptyMsg) {
  const el = document.getElementById(target);
  if (!el) return;
  if (!docs.length) {
    el.innerHTML = `<div class="state-msg">${emptyMsg}</div>`;
    return;
  }
  el.innerHTML = docs.map((d) => eventCardHTML(d.data, d.id)).join("");
}

async function loadEvents() {
  const homeTarget = document.getElementById("home-upcoming-events");
  const pageTarget = document.getElementById("events-grid");
  if (!homeTarget && !pageTarget) return;

  try {
    const now = firebase.firestore.Timestamp.now();
    const snap = await db.collection("events")
      .where("date", ">=", now)
      .orderBy("date", "asc")
      .limit(pageTarget ? 50 : 3)
      .get();
    const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));

    if (homeTarget) renderEvents("home-upcoming-events", docs.slice(0, 3), "No upcoming events yet — check back soon.");
    if (pageTarget) renderEvents("events-grid", docs, "No upcoming events yet. Once added in the admin panel, they'll appear here.");
  } catch (err) {
    console.error("Error loading events:", err);
    const msg = `<div class="state-msg">Unable to load events right now. (Firebase may not be configured yet — see the config section at the top of app.js.)</div>`;
    if (homeTarget) homeTarget.innerHTML = msg;
    if (pageTarget) pageTarget.innerHTML = msg;
  }
}

document.addEventListener("partialsLoaded", loadEvents);


/* ==========================================================================
   6. GALLERY
   Reads from the Firestore "galleryImages" collection and renders images
   into #gallery-grid on gallery.html.

   Firestore document shape expected:
     galleryImages/{id} { url, caption, category, uploadedAt }
   ========================================================================== */

async function loadGallery() {
  const target = document.getElementById("gallery-grid");
  if (!target) return;

  try {
    const snap = await db.collection("galleryImages").orderBy("uploadedAt", "desc").limit(60).get();
    if (snap.empty) {
      target.innerHTML = `<div class="state-msg">No photos uploaded yet. Once added in the admin panel, they'll appear here.</div>`;
      return;
    }
    target.innerHTML = snap.docs.map((d) => {
      const g = d.data();
      return `
        <div class="gallery-item">
          <img src="${g.url}" alt="${g.caption || "Church photo"}" loading="lazy" />
        </div>`;
    }).join("");
  } catch (err) {
    console.error("Error loading gallery:", err);
    target.innerHTML = `<div class="state-msg">Unable to load the gallery right now. (Firebase may not be configured yet.)</div>`;
  }
}

document.addEventListener("partialsLoaded", loadGallery);


/* ==========================================================================
   7. BLOG / DEVOTIONALS
   Reads from the Firestore "blogPosts" collection (status == "published")
   and renders cards into #blog-grid on blog.html.

   Firestore document shape expected:
     blogPosts/{id} { title, author, content, coverImageUrl, publishedAt, status }
   ========================================================================== */

function blogCardHTML(p) {
  const dateStr = p.publishedAt && p.publishedAt.toDate
    ? p.publishedAt.toDate().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "";
  const excerpt = (p.content || "").replace(/<[^>]+>/g, "").slice(0, 120);
  return `
    <div class="card">
      <div class="card__media">
        <img src="${p.coverImageUrl || "assets/images/logo.jpg"}" alt="${p.title || "Devotional"}" />
      </div>
      <div class="card__body">
        <div class="card__tag">Devotional</div>
        <h3>${p.title || "Untitled Post"}</h3>
        <p>${excerpt}${excerpt.length === 120 ? "…" : ""}</p>
        <div class="card__meta">
          <span>${p.author || ""}</span>
          <span>&bull;</span>
          <span>${dateStr}</span>
        </div>
      </div>
    </div>`;
}

async function loadBlog() {
  const target = document.getElementById("blog-grid");
  if (!target) return;

  try {
    const snap = await db.collection("blogPosts")
      .where("status", "==", "published")
      .orderBy("publishedAt", "desc")
      .limit(30)
      .get();
    if (snap.empty) {
      target.innerHTML = `<div class="state-msg">No devotionals published yet. Once added in the admin panel, they'll appear here.</div>`;
      return;
    }
    target.innerHTML = snap.docs.map((d) => blogCardHTML(d.data())).join("");
  } catch (err) {
    console.error("Error loading blog posts:", err);
    target.innerHTML = `<div class="state-msg">Unable to load devotionals right now. (Firebase may not be configured yet.)</div>`;
  }
}

document.addEventListener("partialsLoaded", loadBlog);


/* ==========================================================================
   8. LEADERS
   Reads from the Firestore "leaders" collection and renders profile cards
   into #leaders-grid on leadership.html.

   Firestore document shape expected:
     leaders/{id} { name, title, bio, photoUrl, order }
   ========================================================================== */

function leaderCardHTML(l) {
  return `
    <div class="card leader-card">
      <div class="leader-card__media">
        <img src="${l.photoUrl || "assets/images/logo.jpg"}" alt="${l.name || "Leader"}" />
      </div>
      <div class="card__body">
        <h3>${l.name || "Leader Name"}</h3>
        <div class="role">${l.title || ""}</div>
        <p>${l.bio || ""}</p>
      </div>
    </div>`;
}

async function loadLeaders() {
  const target = document.getElementById("leaders-grid");
  if (!target) return;

  try {
    const snap = await db.collection("leaders").orderBy("order", "asc").get();
    if (snap.empty) {
      target.innerHTML = `<div class="state-msg">Leadership profiles have not been added yet. Once added in the admin panel, they'll appear here.</div>`;
      return;
    }
    target.innerHTML = snap.docs.map((d) => leaderCardHTML(d.data())).join("");
  } catch (err) {
    console.error("Error loading leaders:", err);
    target.innerHTML = `<div class="state-msg">Unable to load leadership profiles right now. (Firebase may not be configured yet.)</div>`;
  }
}

document.addEventListener("partialsLoaded", loadLeaders);


/* ==========================================================================
   8b. CHURCH DOCUMENTS
   Reads from the Firestore "documents" collection and renders download
   cards into #documents-list on about.html.

   Firestore document shape expected:
     documents/{id} { title, fileUrl, uploadedAt }
   ========================================================================== */

function documentCardHTML(d) {
  return `
    <div class="card">
      <div class="card__body">
        <div class="card__tag">Document</div>
        <h3>${d.title || "Untitled Document"}</h3>
        <a href="${d.fileUrl || "#"}" target="_blank" rel="noopener" class="btn btn--outline-navy btn--sm" style="margin-top:14px;align-self:flex-start;">Download</a>
      </div>
    </div>`;
}

async function loadDocuments() {
  const target = document.getElementById("documents-list");
  if (!target) return;

  try {
    const snap = await db.collection("documents").orderBy("uploadedAt", "desc").limit(30).get();
    if (snap.empty) {
      target.innerHTML = `<div class="state-msg">No documents uploaded yet. Once added in the admin panel, they'll appear here.</div>`;
      return;
    }
    target.innerHTML = snap.docs.map((d) => documentCardHTML(d.data())).join("");
  } catch (err) {
    console.error("Error loading documents:", err);
    target.innerHTML = `<div class="state-msg">Unable to load documents right now. (Firebase may not be configured yet.)</div>`;
  }
}

document.addEventListener("partialsLoaded", loadDocuments);


/* ==========================================================================
   8c. BANK ACCOUNTS (Give page)
   Reads from the Firestore "bankAccounts" collection — one document per
   currency code (USD, EUR, GBP, NGN, ZAR) — and fills in the matching
   currency panel on give.html. Edit these from the admin dashboard's
   "Bank Accounts" tab, not by editing give.html directly.

   Firestore document shape expected (fields vary slightly by currency —
   only whichever of these are present get shown):
     bankAccounts/{CODE} { bankName, accountName, accountNumber, iban,
                            swift, routingNumber, sortCode, branchCode }
   ========================================================================== */

const BANK_FIELD_LABELS = {
  bankName: "Bank Name",
  accountName: "Account Name",
  accountNumber: "Account Number",
  iban: "IBAN",
  sortCode: "Sort Code",
  branchCode: "Branch Code",
  swift: "SWIFT / BIC Code",
  routingNumber: "Routing Number",
};
const BANK_FIELD_ORDER = ["bankName", "accountName", "accountNumber", "iban", "sortCode", "branchCode", "swift", "routingNumber"];
const BANK_CURRENCY_CODES = ["usd", "eur", "gbp", "ngn", "zar"];

function bankAccountHTML(data) {
  const rows = BANK_FIELD_ORDER
    .filter((key) => data && data[key])
    .map((key) => `<p><strong>${BANK_FIELD_LABELS[key]}:</strong> ${data[key]}</p>`)
    .join("");
  if (!rows) {
    return `<p style="color:var(--ink-soft);">Account details for this currency haven't been added yet — please check back soon or contact us directly.</p>`;
  }
  return rows;
}

async function loadBankAccounts() {
  const targets = BANK_CURRENCY_CODES.map((code) => document.getElementById(`bank-account-${code}`)).filter(Boolean);
  if (!targets.length) return; // not on the Give page

  for (const code of BANK_CURRENCY_CODES) {
    const el = document.getElementById(`bank-account-${code}`);
    if (!el) continue;
    try {
      const doc = await db.collection("bankAccounts").doc(code.toUpperCase()).get();
      el.innerHTML = bankAccountHTML(doc.exists ? doc.data() : null);
    } catch (err) {
      console.error(`Error loading bank account for ${code}:`, err);
      el.innerHTML = `<p style="color:var(--ink-soft);">Unable to load account details right now. (Firebase may not be configured yet.)</p>`;
    }
  }
}

document.addEventListener("partialsLoaded", loadBankAccounts);


/* ==========================================================================
   8d. CHURCH INFO (wires up the remaining yellow placeholders sitewide)
   Reads the single churchInfo/main document and fills in any element
   marked with data-church-field, data-church-href, or data-church-src —
   this is what makes the admin dashboard's "Church Info" tab actually
   show up on the live site instead of just saving silently to Firestore.

   Until a field has real content in Firestore, the yellow placeholder
   text already in the HTML stays visible exactly as-is — nothing breaks
   or goes blank if the admin hasn't filled something in yet.
   ========================================================================== */

async function loadChurchInfo() {
  const fieldTargets = document.querySelectorAll("[data-church-field]");
  const hrefTargets = document.querySelectorAll("[data-church-href]");
  const srcTargets = document.querySelectorAll("[data-church-src]");
  if (!fieldTargets.length && !hrefTargets.length && !srcTargets.length) return;

  try {
    const doc = await db.collection("churchInfo").doc("main").get();
    if (!doc.exists) return; // nothing saved yet — leave placeholders as-is
    const data = doc.data();

    fieldTargets.forEach((el) => {
      const value = data[el.getAttribute("data-church-field")];
      if (!value) return; // keep the yellow placeholder until this field is filled in
      el.textContent = value;
      el.classList.remove("placeholder");
    });

    hrefTargets.forEach((el) => {
      const value = data[el.getAttribute("data-church-href")];
      if (!value) return;
      el.href = value;
    });

    srcTargets.forEach((el) => {
      const value = data[el.getAttribute("data-church-src")];
      if (!value) return;
      el.src = value;
    });
  } catch (err) {
    console.error("Error loading church info:", err);
    // Leave placeholders visible — no need to show an error for this one
  }
}

document.addEventListener("partialsLoaded", loadChurchInfo);


/* ==========================================================================
   8e. GIVING INFO NOTES (Give page — tithe/offering/building fund blurbs)
   Reads the givingInfo/main document and fills in elements marked with
   data-giving-field. Same pattern as loadChurchInfo — leaves the yellow
   placeholder in place until a field has real content.
   ========================================================================== */

async function loadGivingInfo() {
  const targets = document.querySelectorAll("[data-giving-field]");
  if (!targets.length) return;

  try {
    const doc = await db.collection("givingInfo").doc("main").get();
    if (!doc.exists) return;
    const data = doc.data();
    targets.forEach((el) => {
      const value = data[el.getAttribute("data-giving-field")];
      if (!value) return;
      el.textContent = value;
      el.classList.remove("placeholder");
    });
  } catch (err) {
    console.error("Error loading giving info:", err);
  }
}

document.addEventListener("partialsLoaded", loadGivingInfo);


/* ==========================================================================
   8e2. PROPHET GIVING ACCOUNT (Give page — separate from the general accounts)
   Reads prophetGiving/main and fills in elements marked with
   data-prophet-field (text) or data-prophet-href (links). Same
   leave-the-placeholder-until-filled pattern as everywhere else.
   ========================================================================== */

async function loadProphetGiving() {
  const fieldTargets = document.querySelectorAll("[data-prophet-field]");
  const hrefTargets = document.querySelectorAll("[data-prophet-href]");
  if (!fieldTargets.length && !hrefTargets.length) return;

  try {
    const doc = await db.collection("prophetGiving").doc("main").get();
    if (!doc.exists) return;
    const data = doc.data();

    fieldTargets.forEach((el) => {
      const value = data[el.getAttribute("data-prophet-field")];
      if (!value) return;
      el.textContent = value;
      el.classList.remove("placeholder");
    });

    hrefTargets.forEach((el) => {
      const value = data[el.getAttribute("data-prophet-href")];
      if (!value) return;
      el.href = value;
    });
  } catch (err) {
    console.error("Error loading Prophet giving account:", err);
  }
}

document.addEventListener("partialsLoaded", loadProphetGiving);


/* ==========================================================================
   8f. SPECIAL PROGRAMMES (Services page)
   Reads the Firestore "specialProgrammes" collection and renders cards
   into #special-programmes-grid on services.html. Same shape as the other
   admin-managed collections (leaders, services, etc.).

   Firestore document shape expected:
     specialProgrammes/{id} { name, description, order }
   ========================================================================== */

function specialProgrammeCardHTML(p) {
  return `
    <div class="card">
      <div class="card__body">
        <div class="card__tag">Annual</div>
        <h3>${p.name || "Untitled Programme"}</h3>
        <p>${p.description || ""}</p>
      </div>
    </div>`;
}

async function loadSpecialProgrammes() {
  const target = document.getElementById("special-programmes-grid");
  if (!target) return;

  try {
    const snap = await db.collection("specialProgrammes").orderBy("order", "asc").get();
    if (snap.empty) {
      target.innerHTML = `<div class="state-msg">No special programmes added yet. Once added in the admin dashboard, they'll appear here.</div>`;
      return;
    }
    target.innerHTML = snap.docs.map((d) => specialProgrammeCardHTML(d.data())).join("");
  } catch (err) {
    console.error("Error loading special programmes:", err);
    target.innerHTML = `<div class="state-msg">Unable to load special programmes right now. (Firebase may not be configured yet.)</div>`;
  }
}

document.addEventListener("partialsLoaded", loadSpecialProgrammes);


/* ==========================================================================
   9. SERVICES SCHEDULE
   Reads from the Firestore "services" collection and renders rows into
   #services-table-body on services.html.

   Firestore document shape expected:
     services/{id} { name, day, time, description, order }
   ========================================================================== */

async function loadServices() {
  const tableTarget = document.getElementById("services-table-body");
  // Any page can host a "Join Us This Week" panel by adding a container with
  // data-widget="hero-times" — this is what lets index.html and services.html
  // (and any future page) all share the exact same live schedule widget.
  const heroTimesTargets = document.querySelectorAll('[data-widget="hero-times"]');
  const statRowTarget = document.getElementById("home-service-times");
  if (!tableTarget && !heroTimesTargets.length && !statRowTarget) return;

  try {
    const snap = await db.collection("services").orderBy("order", "asc").get();
    const docs = snap.docs.map((d) => d.data());

    if (tableTarget) {
      if (!docs.length) {
        // leave the existing static rows (confirmed programmes) as-is — don't
        // wipe out real content just because Firestore hasn't been seeded yet
      } else {
        tableTarget.innerHTML = docs.map((s) => {
          const joinCell = s.link
            ? `<a href="${s.link}" target="_blank" rel="noopener" class="btn btn--outline-navy btn--sm">Join</a>`
            : "—";
          return `<tr><td>${s.name || ""}</td><td>${s.day || ""}</td><td>${s.time || ""}</td><td>${joinCell}</td></tr>`;
        }).join("");
      }
    }

    if (heroTimesTargets.length && docs.length) {
      const html = docs.slice(0, 3).map((s) =>
        `<div class="hero__panel-item"><span class="hero__panel-time">${s.time || s.day || "—"}</span><span class="hero__panel-name">${s.name || ""}</span></div>`
      ).join("");
      heroTimesTargets.forEach((el) => { el.innerHTML = html; });
    }
    // if docs.length is 0, leave each target's existing placeholder markup as-is

    if (statRowTarget) {
      if (!docs.length) {
        // leave the existing placeholder markup as-is
      } else {
        statRowTarget.innerHTML = docs.slice(0, 4).map((s) =>
          `<div><strong>${[s.day, s.time].filter(Boolean).join(" · ") || "—"}</strong><span>${s.name || ""}</span></div>`
        ).join("");
      }
    }
  } catch (err) {
    console.error("Error loading services:", err);
    // Leave the static confirmed rows/widgets in place on error too — showing
    // real known information is better than replacing it with an error message.
  }
}

document.addEventListener("partialsLoaded", loadServices);


/* ==========================================================================
   10. FORMS
   Generic handler for every submission form on the site (prayer request,
   contact, visitor registration, membership, volunteer, counseling, event
   registration). One function handles them all using data attributes, so
   adding a new form later doesn't require new JS.

   HOW TO WIRE UP A FORM IN HTML:
     <form data-firestore-form="prayerRequests">
       <input name="name" required />
       <input name="email" type="email" />
       <textarea name="request" required></textarea>
       <button type="submit">Submit</button>
     </form>
     <div class="form-status"></div>   <!-- shows success/error message -->

   The value of data-firestore-form is the Firestore collection name to
   write to (must match the technical documentation's data model, e.g.
   "prayerRequests", "contactMessages", "visitorRegistrations",
   "membershipApplications", "volunteerApplications", "counselingRequests").
   ========================================================================== */

function attachFormHandler(form) {
  const collectionName = form.getAttribute("data-firestore-form");
  const statusEl = form.parentElement.querySelector(".form-status") || form.querySelector(".form-status");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalText = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Sending…"; }

    const formData = new FormData(form);
    const data = {};
    formData.forEach((value, key) => { data[key] = value; });
    data.submittedAt = firebase.firestore.FieldValue.serverTimestamp();
    data.status = "new";

    try {
      await db.collection(collectionName).add(data);
      if (statusEl) {
        statusEl.textContent = "Thank you — your submission has been received.";
        statusEl.className = "form-status is-success";
      }
      form.reset();
    } catch (err) {
      console.error(`Error submitting to ${collectionName}:`, err);
      if (statusEl) {
        statusEl.textContent = "Something went wrong sending this. Please try again, or contact us directly. (Firebase may not be configured yet.)";
        statusEl.className = "form-status is-error";
      }
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = originalText; }
    }
  });
}

document.addEventListener("partialsLoaded", () => {
  document.querySelectorAll("[data-firestore-form]").forEach(attachFormHandler);
});


/* ==========================================================================
   11. SCROLL-REVEAL ANIMATION
   Fades and slides content up into place as it scrolls into view — the
   "fly in" effect. Applies automatically to common repeating elements
   (section headers, cards, forms, hero content) on every page; no HTML
   edits needed. Uses IntersectionObserver, which is efficient and only
   animates each element once. Respects "prefers-reduced-motion" via the
   global CSS rule at the top of this stylesheet.

   Runs AFTER the sermons/events/gallery/etc. sections have had a chance to
   render their Firestore content, so cards that load dynamically still get
   the animation instead of appearing instantly.
   ========================================================================== */

function initScrollReveal() {
  const selector = [
    ".section__head",
    ".card",
    ".gallery-item",
    ".form-card",
    ".split > div",
    ".stat-row > div",
    ".hero__inner > *",
    ".page-hero .inner > *",
  ].join(", ");

  const els = document.querySelectorAll(selector);
  if (!els.length) return;

  if (!("IntersectionObserver" in window)) {
    // Very old browser fallback: just show everything, no animation
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
  );

  let staggerIndex = 0;
  els.forEach((el) => {
    if (el.classList.contains("reveal")) return; // already handled by an earlier pass
    el.classList.add("reveal");
    // Small stagger within each group of 4 so grids of cards fade in
    // slightly one-after-another rather than all at once.
    el.style.transitionDelay = (staggerIndex % 4) * 0.08 + "s";
    staggerIndex++;
    observer.observe(el);
  });
}

// Safety net: content that loads from Firestore a little later than expected
// (slow connection, etc.) could in rare cases end up tagged for animation
// just as the page finishes settling, and never receive the intersection
// event that reveals it. Rather than risk anything staying invisible
// forever, force-reveal anything still hidden a few seconds after load —
// by then the person has almost certainly already seen it fade in normally,
// this just guarantees it can never get stuck.
function forceRevealStragglers() {
  document.querySelectorAll(".reveal:not(.is-visible)").forEach((el) => {
    el.classList.add("is-visible");
  });
}

// Run right after header/footer load, again shortly after (so content that
// Firestore renders a moment later — sermons, events, etc. — still gets
// picked up and animated instead of appearing instantly), and install the
// safety net a few seconds in.
document.addEventListener("partialsLoaded", () => {
  initScrollReveal();
  setTimeout(initScrollReveal, 600);
  setTimeout(initScrollReveal, 1500);
  setTimeout(forceRevealStragglers, 3000);
});