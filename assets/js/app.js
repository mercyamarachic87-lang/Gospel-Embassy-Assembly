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
  appId: "1:384894955927:web:260fb5092a134ef73c54d2",
  measurementId: "G-S15EXLP78H"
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

// (old simple gallery loader replaced by loadGalleryPage in section 11)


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

    // Elements that should only appear once a Church Info field has a value (e.g. the CAC number)
    document.querySelectorAll("[data-show-if-church-field]").forEach((el) => {
     if (data[el.getAttribute("data-show-if-church-field")]) { el.hidden = false; el.style.display = ""; }
    });
    document.querySelectorAll("[data-hide-if-church-field]").forEach((el) => {
      if (data[el.getAttribute("data-hide-if-church-field")]) { el.hidden = true; el.style.display = "none"; }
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
            ? `<a href="${s.link}" target="_blank" rel="noopener" class="btn btn--outline-navy btn--sm">${s.linkLabel || "Join"}</a>`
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


/* ==========================================================================
   9. PLACEHOLDER CLEAN-UP
   The amber "[ ... ]" boxes are only meant to be temporary. If you edit the
   HTML text by hand but forget to delete class="placeholder", the new text
   would stay amber/italic forever. This removes the amber styling from any
   placeholder whose text no longer looks like "[something in brackets]".
   It also re-checks after admin content loads from Firestore.
   ========================================================================== */

function cleanPlaceholders() {
  document.querySelectorAll(".placeholder").forEach((el) => {
    const text = (el.textContent || "").trim();
    if (text && !/^\[[\s\S]*\]$/.test(text)) {
      el.classList.remove("placeholder");
      el.style.display = el.style.display === "inline-block" ? "" : el.style.display;
    }
  });
}

document.addEventListener("partialsLoaded", () => {
  cleanPlaceholders();
  // Firestore content arrives a moment later — re-check whenever the page changes.
  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(cleanPlaceholders, 150);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});


/* ==========================================================================
   10. GIVING ACCOUNTS (Give page)
   Reads the Firestore "givingAccounts" collection — as many accounts as the
   admin wants, each marked "church" or "prophet" — and shows them as cards
   with a Copy button. If none exist yet, the older per-currency tabs
   ("bankAccounts") and the single Prophet account stay exactly as they were.

   givingAccounts/{id} { owner, currency, label, bankName, accountName,
                         accountNumber, extraDetails, order }
   ========================================================================== */

function escHTML(str) {
  return String(str === undefined || str === null ? "" : str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function givingAccountCardHTML(a) {
  const row = (label, value, copyable) => value
    ? `<div class="acct-card__row"><span class="acct-card__label">${label}</span><span class="acct-card__value">${escHTML(value)}</span>${copyable ? `<button type="button" class="acct-card__copy" data-copy="${escHTML(value)}">Copy</button>` : ""}</div>`
    : "";
  return `
    <div class="acct-card">
      <div class="acct-card__head">
        <h4>${escHTML(a.label || a.bankName || "Account")}</h4>
        ${a.currency ? `<span class="acct-card__badge">${escHTML(a.currency)}</span>` : ""}
      </div>
      ${row("Bank", a.bankName)}
      ${row("Account Name", a.accountName)}
      ${row("Account Number", a.accountNumber, true)}
      ${a.extraDetails ? `<div class="acct-card__extra">${escHTML(a.extraDetails)}</div>` : ""}
    </div>`;
}

async function loadGivingAccounts() {
  const tabs = document.querySelector("#giving-panel-general .currency-tabs");
  const prophetBox = document.getElementById("prophet-bank-account");
  if (!tabs && !prophetBox) return;

  let accounts = [];
  try {
    const snap = await db.collection("givingAccounts").get();
    accounts = snap.docs.map((d) => d.data());
  } catch (err) {
    console.error("Error loading giving accounts:", err);
    return; // leave the older account display in place
  }
  accounts.sort((x, y) => (x.order ?? 9999) - (y.order ?? 9999));

  const church = accounts.filter((a) => a.owner !== "prophet");
  const prophet = accounts.filter((a) => a.owner === "prophet");

  if (tabs && church.length && !document.getElementById("giving-accounts-church")) {
    tabs.style.display = "none";
    document.querySelectorAll("#giving-panel-general .currency-panel").forEach((p) => (p.style.display = "none"));
    const box = document.createElement("div");
    box.id = "giving-accounts-church";
    box.className = "acct-grid";
    box.innerHTML = church.map(givingAccountCardHTML).join("");
    tabs.parentNode.insertBefore(box, tabs);
  }
  if (prophetBox && prophet.length && !document.getElementById("giving-accounts-prophet")) {
    prophetBox.style.display = "none";
    const box = document.createElement("div");
    box.id = "giving-accounts-prophet";
    box.className = "acct-grid mb-lg";
    box.innerHTML = prophet.map(givingAccountCardHTML).join("");
    prophetBox.parentNode.insertBefore(box, prophetBox);
  }
}

document.addEventListener("partialsLoaded", loadGivingAccounts);

// Copy buttons (works for cards added after page load)
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-copy]");
  if (!btn) return;
  const text = btn.getAttribute("data-copy");
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e2) { /* ignore */ }
    ta.remove();
  }
  const old = btn.textContent;
  btn.textContent = "Copied ✓";
  btn.classList.add("is-done");
  setTimeout(() => { btn.textContent = old; btn.classList.remove("is-done"); }, 1800);
});


/* ==========================================================================
   11. PHOTOS — SLIDESHOW, GALLERY, LIGHTBOX
   Photos live on Cloudinary (free) and their links are saved in the
   Firestore "galleryImages" collection by the admin dashboard.
     galleryImages/{id} { url, caption, category, featured, uploadedAt }
   - Any <div data-slideshow="home"> or "gallery" becomes an auto-advancing
     slideshow.
   - The Gallery page gets a slideshow, category filters, a photo grid with
     "Load more", and a full-screen viewer.
   ========================================================================== */

// Asks Cloudinary for a smaller, auto-optimised copy of a photo (faster on phones).
// Photos hosted anywhere else are returned unchanged.
function optimizedImg(url, width) {
  if (!url || url.indexOf("res.cloudinary.com") < 0 || url.indexOf("/upload/") < 0) return url;
  if (/\/upload\/[a-z]{1,3}_[^/]*\//.test(url)) return url; // already transformed
  return url.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`);
}

let galleryPhotosPromise = null;
function fetchGalleryPhotos() {
  if (!galleryPhotosPromise) {
    galleryPhotosPromise = db.collection("galleryImages").orderBy("uploadedAt", "desc").limit(200).get()
      .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.url));
  }
  return galleryPhotosPromise;
}

/* ---- Slideshow ---- */
function buildSlideshow(host, photos, opts) {
  const interval = (opts && opts.interval) || 5000;
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const many = photos.length > 12;
  host.innerHTML = `
    <div class="slideshow" tabindex="0" role="region" aria-roledescription="carousel" aria-label="Photo slideshow">
      <div class="slideshow__stage">
        ${photos.map((p, i) => `
          <figure class="slideshow__slide" aria-hidden="true">
            <img data-src="${escHTML(optimizedImg(p.url, 1600))}" alt="${escHTML(p.caption || "Church photo")}" />
            ${p.caption ? `<figcaption>${escHTML(p.caption)}</figcaption>` : ""}
          </figure>`).join("")}
      </div>
      ${photos.length > 1 ? `
        <button type="button" class="slideshow__nav slideshow__nav--prev" aria-label="Previous photo">&#8249;</button>
        <button type="button" class="slideshow__nav slideshow__nav--next" aria-label="Next photo">&#8250;</button>
        <button type="button" class="slideshow__toggle" aria-label="Pause slideshow">&#10074;&#10074;</button>
        <div class="slideshow__bar"><span></span></div>
        ${many ? `<div class="slideshow__count"></div>` : `<div class="slideshow__dots">${photos.map((_, i) => `<button type="button" aria-label="Go to photo ${i + 1}"></button>`).join("")}</div>`}
      ` : ""}
    </div>`;

  const root = host.querySelector(".slideshow");
  const slides = Array.from(root.querySelectorAll(".slideshow__slide"));
  const dots = Array.from(root.querySelectorAll(".slideshow__dots button"));
  const bar = root.querySelector(".slideshow__bar span");
  const count = root.querySelector(".slideshow__count");
  const toggle = root.querySelector(".slideshow__toggle");
  let index = 0, elapsed = 0, last = 0;
  let hoverPause = false, userPause = reduceMotion;

  function load(i) {
    const img = slides[(i + slides.length) % slides.length].querySelector("img");
    if (img && !img.src && img.dataset.src) img.src = img.dataset.src;
  }
  function show(i) {
    index = (i + slides.length) % slides.length;
    slides.forEach((s, n) => {
      s.classList.toggle("is-active", n === index);
      s.setAttribute("aria-hidden", n === index ? "false" : "true");
    });
    dots.forEach((d, n) => d.classList.toggle("is-active", n === index));
    if (count) count.textContent = `${index + 1} / ${slides.length}`;
    load(index); load(index + 1); load(index - 1);
    elapsed = 0;
    if (bar) bar.style.width = "0%";
  }
  function tick(now) {
    const dt = last ? now - last : 0;
    last = now;
    if (slides.length > 1 && !hoverPause && !userPause && !document.hidden) {
      elapsed += dt;
      if (bar) bar.style.width = Math.min(100, (elapsed / interval) * 100) + "%";
      if (elapsed >= interval) show(index + 1);
    }
    requestAnimationFrame(tick);
  }

  show(0);
  if (slides.length > 1) {
    root.querySelector(".slideshow__nav--prev").addEventListener("click", () => show(index - 1));
    root.querySelector(".slideshow__nav--next").addEventListener("click", () => show(index + 1));
    dots.forEach((d, n) => d.addEventListener("click", () => show(n)));
    function syncToggle() {
      toggle.innerHTML = userPause ? "&#9654;" : "&#10074;&#10074;";
      toggle.setAttribute("aria-label", userPause ? "Play slideshow" : "Pause slideshow");
    }
    syncToggle();
    toggle.addEventListener("click", () => { userPause = !userPause; syncToggle(); });
    root.addEventListener("mouseenter", () => (hoverPause = true));
    root.addEventListener("mouseleave", () => (hoverPause = false));
    root.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") show(index - 1);
      if (e.key === "ArrowRight") show(index + 1);
    });
    // swipe on phones
    let sx = null;
    root.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; hoverPause = true; }, { passive: true });
    root.addEventListener("touchend", (e) => {
      hoverPause = false;
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 40) show(dx < 0 ? index + 1 : index - 1);
      sx = null;
    }, { passive: true });
    requestAnimationFrame(tick);
  }
  // tapping a photo opens it full-screen
  if (opts && opts.onOpen) {
    root.querySelector(".slideshow__stage").addEventListener("click", () => opts.onOpen(index));
    root.querySelector(".slideshow__stage").style.cursor = "zoom-in";
  }
}

/* ---- Full-screen viewer ---- */
function openLightbox(photos, start) {
  let i = start;
  const box = document.createElement("div");
  box.className = "lightbox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.innerHTML = `
    <button type="button" class="lightbox__close" aria-label="Close">&times;</button>
    <button type="button" class="lightbox__nav lightbox__nav--prev" aria-label="Previous photo">&#8249;</button>
    <figure><img alt="" /><figcaption></figcaption></figure>
    <button type="button" class="lightbox__nav lightbox__nav--next" aria-label="Next photo">&#8250;</button>`;
  document.body.appendChild(box);
  document.body.style.overflow = "hidden";
  const img = box.querySelector("img");
  const cap = box.querySelector("figcaption");
  function render() {
    const p = photos[i];
    img.src = optimizedImg(p.url, 2000);
    img.alt = p.caption || "Church photo";
    cap.textContent = p.caption || "";
  }
  function close() {
    box.remove();
    document.body.style.overflow = "";
    document.removeEventListener("keydown", onKey);
  }
  function go(n) { i = (i + n + photos.length) % photos.length; render(); }
  function onKey(e) {
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  }
  box.querySelector(".lightbox__close").addEventListener("click", close);
  box.querySelector(".lightbox__nav--prev").addEventListener("click", () => go(-1));
  box.querySelector(".lightbox__nav--next").addEventListener("click", () => go(1));
  box.addEventListener("click", (e) => { if (e.target === box) close(); });
  document.addEventListener("keydown", onKey);
  render();
}

/* ---- Gallery page ---- */
async function loadGalleryPage() {
  const target = document.getElementById("gallery-grid");
  if (!target) return;
  try {
    const photos = await fetchGalleryPhotos();
    if (!photos.length) {
      target.innerHTML = `<div class="state-msg">No photos uploaded yet. Once added in the admin panel, they'll appear here.</div>`;
      return;
    }
    target.classList.remove("grid", "grid--4");
    target.innerHTML = `
      <div id="gallery-slideshow" class="mb-lg"></div>
      <div class="gallery-filters" id="gallery-filters"></div>
      <div class="grid grid--4" id="gallery-items"></div>
      <div class="gallery-more"><button type="button" class="btn btn--outline-navy" id="gallery-more-btn">Load more photos</button></div>`;

    buildSlideshow(document.getElementById("gallery-slideshow"), photos, { onOpen: (n) => openLightbox(photos, n) });

    const cats = Array.from(new Set(photos.map((p) => (p.category || "").trim()).filter(Boolean)));
    const filtersEl = document.getElementById("gallery-filters");
    const itemsEl = document.getElementById("gallery-items");
    const moreBtn = document.getElementById("gallery-more-btn");
    const PAGE = 12;
    let current = "All", shown = PAGE;

    function paint() {
      const list = current === "All" ? photos : photos.filter((p) => (p.category || "").trim() === current);
      itemsEl.innerHTML = list.slice(0, shown).map((p, n) => `
        <button type="button" class="gallery-item" data-open="${n}" aria-label="Open photo: ${escHTML(p.caption || "Church photo")}">
          <img src="${escHTML(optimizedImg(p.url, 600))}" alt="${escHTML(p.caption || "Church photo")}" loading="lazy" />
        </button>`).join("");
      moreBtn.parentNode.style.display = list.length > shown ? "" : "none";
      itemsEl.querySelectorAll("[data-open]").forEach((b) =>
        b.addEventListener("click", () => openLightbox(list, Number(b.getAttribute("data-open")))));
    }
    if (cats.length) {
      filtersEl.innerHTML = ["All", ...cats].map((c) => `<button type="button" class="${c === "All" ? "is-active" : ""}" data-cat="${escHTML(c)}">${escHTML(c)}</button>`).join("");
      filtersEl.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
        filtersEl.querySelectorAll("button").forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        current = b.getAttribute("data-cat");
        shown = PAGE;
        paint();
      }));
    }
    moreBtn.addEventListener("click", () => { shown += PAGE; paint(); });
    paint();
  } catch (err) {
    console.error("Error loading gallery:", err);
    target.innerHTML = `<div class="state-msg">Unable to load the gallery right now. (Firebase may not be configured yet.)</div>`;
  }
}
document.addEventListener("partialsLoaded", loadGalleryPage);

/* ---- Homepage slideshow (any <div data-slideshow="home">) ---- */
async function loadHomeSlideshow() {
  let host = document.querySelector('[data-slideshow="home"]');
  if (!host) {
    // No slideshow block in index.html? Add one automatically right after the hero.
    const hero = document.body.getAttribute("data-page") === "home" && document.querySelector(".hero");
    if (!hero) return;
    const sec = document.createElement("section");
    sec.className = "section";
    sec.style.display = "none";
    sec.innerHTML = '<div class="container"><div class="section__head section__head--center"><div class="eyebrow">Life at Gospel Embassy</div><h2>Moments of Worship</h2></div><div data-slideshow="home"></div></div>';
    hero.after(sec);
    host = sec.querySelector("[data-slideshow]");
  }
  try {
    let photos = await fetchGalleryPhotos();
    const featured = photos.filter((p) => p.featured);
    photos = featured.length ? featured : photos.slice(0, 10);
    if (!photos.length) return; // nothing yet — the section stays hidden
    const section = host.closest("section");
    if (section) section.style.display = "";
    buildSlideshow(host, photos, { onOpen: null });
  } catch (err) {
    console.error("Error loading homepage slideshow:", err);
  }
}
document.addEventListener("partialsLoaded", loadHomeSlideshow);

/* ==========================================================================
   12. EXTRA CHURCH ADDRESSES
   ========================================================================== */

async function loadExtraAddresses() {
  const anchors = document.querySelectorAll('[data-church-field="address"]');
  if (!anchors.length) return;
  let list = [];
  try {
    const snap = await db.collection("churchAddresses").get();
    list = snap.docs.map((d) => d.data());
  } catch (err) {
    console.error("Error loading extra addresses:", err);
    return;
  }
  if (!list.length) return;
  list.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));

  anchors.forEach((el) => {
    if (el.getAttribute("data-extra-done")) return;
    el.setAttribute("data-extra-done", "1");
    const inFooter = !!el.closest(".site-footer");
    let after = inFooter ? el.closest("li") : el.closest(".info-box");
    if (!after) return;
    list.forEach((a) => {
      const label = escHTML(a.label || "Address");
      const addr = escHTML(a.address || "");
      const phone = a.phone ? ` &nbsp;·&nbsp; ${escHTML(a.phone)}` : "";
      const map = /^https?:\/\//i.test(a.mapLink || "")
        ? ` <a href="${escHTML(a.mapLink)}" target="_blank" rel="noopener">View on map</a>` : "";
      const node = document.createElement(inFooter ? "li" : "div");
      if (!inFooter) { node.className = "info-box"; node.style.marginBottom = "20px"; }
      node.innerHTML = inFooter
        ? `<strong>${label}:</strong> <span style="white-space:pre-line;">${addr}</span>${phone}${map}`
        : `<p><strong>${label}:</strong> <span style="white-space:pre-line;">${addr}</span>${phone}${map}</p>`;
      after.after(node);
      after = node;
    });
  });
}
document.addEventListener("partialsLoaded", loadExtraAddresses);