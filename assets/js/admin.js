/* ==========================================================================
   ADMIN.JS — Gospel Embassy Admin Dashboard
   Loaded only on admin.html (after app.js, which sets up `db` and `auth`).

   Sections:
     1. Auth guard + role lookup
     2. Sidebar + section switching
     3. Collection config (drives the generic list/add/edit/delete UI)
     4. Generic CRUD renderer (used by Leaders, Services, Sermons, Events,
        Gallery, Devotionals, Documents)
     5. Single-document sections (Church Info, Giving Info)
     6. Submissions inbox (read-only, mark as reviewed)
     7. User role management
     8. Dashboard home
   ========================================================================== */

let currentUser = null;
let currentRole = null; // "admin" | "editor"
// Set to true the moment the person clicks Log Out, so the login guard below
// doesn't also try to send them to the login page while sign-out completes.
let isLoggingOut = false;

// Firebase Storage — used for uploading sermon video files directly (as
// opposed to just linking to YouTube/social media). Wrapped in try/catch
// like db/auth in app.js: if Storage isn't set up yet, file uploads simply
// show an error instead of breaking the rest of the dashboard.
let storage = null;
try {
  storage = firebase.storage();
} catch (err) {
  console.error("Firebase Storage failed to initialize — file uploads won't work until this is fixed:", err);
}

/**
 * Uploads a File object to Firebase Storage and resolves with its public
 * download URL. `onProgress` (optional) is called with a 0–100 number.
 */
function uploadFileToStorage(file, path, onProgress) {
  return new Promise((resolve, reject) => {
    if (!storage) {
      reject(new Error("Firebase Storage isn't configured — check the Firebase config at the top of assets/js/app.js and make sure Storage is enabled in the Firebase Console."));
      return;
    }
    const ref = storage.ref().child(path);
    const task = ref.put(file);
    task.on(
      "state_changed",
      (snapshot) => {
        if (onProgress) onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
      },
      (err) => reject(err),
      async () => {
        try {
          const url = await task.snapshot.ref.getDownloadURL();
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

/* ==========================================================================
   1. AUTH GUARD
   ========================================================================== */

function requireLogin() {
  if (!auth) {
    document.getElementById("admin-content").innerHTML =
      '<div class="state-msg">Firebase isn\'t configured yet — check the config section at the top of assets/js/app.js.</div>';
    return;
  }

  auth.onAuthStateChanged(async (user) => {
    if (!user) {
      // Someone who is simply not signed in (e.g. opened admin.html directly)
      // goes to the login page. An intentional logout is handled by the
      // Log Out button below, which sends them to the public homepage instead.
      if (!isLoggingOut) window.location.href = "admin-login.html";
      return;
    }
    currentUser = user;

    try {
      const doc = await db.collection("users").doc(user.uid).get();
      if (!doc.exists || !["admin", "editor"].includes(doc.data().role)) {
        alert("Your account doesn't have an admin or editor role assigned yet. Contact whoever manages the website's Firebase project.");
        await auth.signOut();
        window.location.href = "admin-login.html";
        return;
      }
      currentRole = doc.data().role;
      document.getElementById("admin-user-email").textContent = user.email;
      const roleBadge = document.getElementById("admin-user-role");
      roleBadge.textContent = currentRole;
      roleBadge.className = "admin-badge" + (currentRole === "editor" ? " admin-badge--editor" : "");

      renderSidebar();
      showSection("dashboard");
    } catch (err) {
      console.error("Error checking admin role:", err);
      document.getElementById("admin-content").innerHTML =
        '<div class="state-msg">Unable to verify your admin access right now. Please refresh, or check your Firestore security rules.</div>';
    }
  });
}

// Log Out: sign out, then land on the public homepage (not the login page).
document.getElementById("admin-logout-btn").addEventListener("click", async () => {
  isLoggingOut = true;
  try {
    await auth.signOut();
  } catch (err) {
    console.error("Sign-out error:", err);
  }
  window.location.href = "index.html";
});

requireLogin();

/* ==========================================================================
   2. SIDEBAR + SECTION SWITCHING
   ========================================================================== */

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", roles: ["admin", "editor"] },
  { id: "church-info", label: "Church Info", roles: ["admin"] },
  { id: "leaders", label: "Leaders", roles: ["admin"] },
  { id: "services", label: "Services", roles: ["admin"] },
  { id: "churchAddresses", label: "Extra Addresses", roles: ["admin"] },
  { id: "specialProgrammes", label: "Special Programmes", roles: ["admin"] },
  { id: "sermons", label: "Sermons", roles: ["admin", "editor"] },
  { id: "events", label: "Events", roles: ["admin", "editor"] },
  { id: "galleryImages", label: "Gallery", roles: ["admin", "editor"] },
  { id: "blogPosts", label: "Devotionals", roles: ["admin", "editor"] },
  { id: "documents", label: "Documents", roles: ["admin", "editor"] },
  { id: "giving-info", label: "Giving Info", roles: ["admin"] },
  { id: "giving-accounts", label: "Giving Accounts", roles: ["admin"] },
  { id: "prophet-giving", label: "Give to the Prophet", roles: ["admin"] },
  { id: "photo-settings", label: "Photo Settings", roles: ["admin"] },
  { id: "submissions", label: "Submissions", roles: ["admin"] },
  { id: "users", label: "Admin Users", roles: ["admin"] },
];

function renderSidebar() {
  const nav = document.getElementById("admin-sidebar");
  nav.innerHTML = NAV_ITEMS.filter((item) => item.roles.includes(currentRole))
    .map((item) => `<button data-section="${item.id}">${item.label}</button>`)
    .join("");

  nav.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => showSection(btn.getAttribute("data-section")));
  });
}

function showSection(sectionId) {
  document.querySelectorAll("#admin-sidebar button").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-section") === sectionId);
  });

  const renderers = {
    dashboard: renderDashboard,
    "church-info": () => renderSingleDoc("churchInfo", "main", CHURCH_INFO_FIELDS, "Church Info", "Shown across the public site — About page, footer, contact details."),
    leaders: () => renderCollection("leaders"),
    services: () => renderCollection("services"),
    specialProgrammes: () => renderCollection("specialProgrammes"),
    churchAddresses: () => renderCollection("churchAddresses"),
    sermons: () => renderCollection("sermons"),
    events: () => renderCollection("events"),
    galleryImages: renderGallery,
    blogPosts: () => renderCollection("blogPosts"),
    documents: () => renderCollection("documents"),
    "giving-info": () => renderSingleDoc("givingInfo", "main", GIVING_INFO_FIELDS, "Giving Info", "General giving instructions and payment gateway keys. For per-currency bank account details, use the \"Bank Accounts\" tab."),
    "giving-accounts": () => renderCollection("givingAccounts"),
    "photo-settings": renderPhotoSettings,
    "prophet-giving": () => renderSingleDoc("prophetGiving", "main", PROPHET_GIVING_FIELDS, "Give to the Prophet", "A separate, personal account — kept apart from the church's general accounts on purpose. Card payment isn't offered for this one (see note on the Give page); PayPal/Opay links here go straight to these accounts."),
    submissions: renderSubmissions,
    users: renderUsers,
  };

  const renderFn = renderers[sectionId];
  if (renderFn) renderFn();
}

/* ==========================================================================
   3. COLLECTION CONFIG
   Drives the generic list/add/edit/delete UI for the repeating content
   types. Field types: text, textarea, number, date, checkbox, select, tags.
   ========================================================================== */

const COLLECTIONS = {
  leaders: {
    label: "Leaders",
    subtitle: "Shown on the Leadership page.",
    orderBy: "order",
    orderDir: "asc",
    columns: ["name", "title", "order"],
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "title", label: "Title", type: "text" },
      { key: "photoUrl", label: "Photo", type: "image" },
      { key: "bio", label: "Bio", type: "textarea" },
      { key: "order", label: "Display Order", type: "number" },
    ],
  },
  services: {
    label: "Services",
    subtitle: "The weekly schedule shown on the Services page.",
    orderBy: "order",
    orderDir: "asc",
    columns: ["name", "day", "time", "link"],
    fields: [
      { key: "name", label: "Programme Name", type: "text", required: true },
      { key: "day", label: "Day", type: "text" },
      { key: "time", label: "Time", type: "text" },
      { key: "link", label: "Join / Watch Link (optional — Zoom, YouTube, etc.)", type: "text" },
            { key: "linkLabel", label: "Button wording", type: "select", options: ["Join", "Watch"] },
      { key: "description", label: "Description", type: "textarea" },
      { key: "order", label: "Display Order", type: "number" },
    ],
  },
    churchAddresses: {
    label: "Extra Addresses",
    subtitle: "Other church addresses (branches, zonal offices, a second venue). They appear under the main address on the Contact page and in the footer. The main address is still edited in Church Info.",
    orderBy: "order",
    orderDir: "asc",
    clientSort: true,
    columns: ["label", "address", "phone", "order"],
    fields: [
      { key: "label", label: "Name (e.g. Abuja Branch, Zonal Office)", type: "text", required: true },
      { key: "address", label: "Address", type: "textarea", required: true },
      { key: "phone", label: "Phone (optional)", type: "text" },
      { key: "mapLink", label: "Google Maps link (optional)", type: "text" },
      { key: "order", label: "Display Order", type: "number" },
    ],
  },
  specialProgrammes: {
    label: "Special Programmes",
    subtitle: "Annual/one-off programmes shown on the Services page (Revival, Convention, Retreat, etc.).",
    orderBy: "order",
    orderDir: "asc",
    columns: ["name", "order"],
    fields: [
      { key: "name", label: "Programme Name", type: "text", required: true },
      { key: "description", label: "Description / Typical Timing", type: "textarea" },
      { key: "order", label: "Display Order", type: "number" },
    ],
  },
  sermons: {
    label: "Sermons",
    subtitle: "Shown on the Home page (latest) and the Sermons page (all). Provide EITHER an uploaded video file OR an external link (YouTube/social) — whichever is filled in controls what happens when someone taps the sermon's title on the public site. If both are filled in, the uploaded file takes priority.",
    orderBy: "date",
    orderDir: "desc",
    columns: ["title", "speaker", "date"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "speaker", label: "Speaker", type: "text" },
      { key: "date", label: "Date", type: "date" },
      { key: "thumbnailUrl", label: "Thumbnail Image", type: "image" },
      { key: "uploadedVideoUrl", label: "Upload Video File (downloads to visitor's device when tapped)", type: "file" },
      { key: "videoUrl", label: "OR External Link — YouTube/Facebook/Instagram/etc. (opens in new tab when tapped)", type: "text" },
      { key: "audioUrl", label: "Audio URL", type: "text" },
      { key: "tags", label: "Tags (comma separated)", type: "tags" },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  events: {
    label: "Events",
    subtitle: "Shown on the Home page (upcoming) and the Events page.",
    orderBy: "date",
    orderDir: "desc",
    columns: ["title", "date", "location"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "date", label: "Date", type: "date" },
      { key: "time", label: "Time", type: "text" },
      { key: "location", label: "Location", type: "text" },
      { key: "flyerUrl", label: "Flyer Image", type: "image" },
      { key: "registrationEnabled", label: "Allow Registration", type: "checkbox" },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  givingAccounts: {
    label: "Giving Accounts",
    subtitle: "Add as many bank accounts as you need. Each one appears as a card on the Give page with a Copy button. Choose \"church\" for the Tithe / Offering / Welfare / Building Fund accounts, or \"prophet\" for the Give to the Prophet page. Use \"Display Order\" (1, 2, 3…) to arrange them.",
    orderBy: "order",
    orderDir: "asc",
    clientSort: true,
    columns: ["label", "owner", "currency", "bankName", "accountNumber"],
    fields: [
      { key: "label", label: "Title (e.g. Naira Account, Dollar Account)", type: "text", required: true },
      { key: "owner", label: "Who is this account for?", type: "select", options: ["church", "prophet"] },
      { key: "currency", label: "Currency (e.g. NGN, USD, EUR, GBP, ZAR)", type: "text" },
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "accountNumber", label: "Account Number", type: "text" },
      { key: "extraDetails", label: "Other details — IBAN, SWIFT, Sort Code, Routing Number… (one per line)", type: "textarea" },
      { key: "order", label: "Display Order", type: "number" },
    ],
  },
  galleryImages: {
    label: "Gallery",
    subtitle: "Photos shown on the Gallery page.",
    orderBy: "uploadedAt",
    orderDir: "desc",
    autoTimestamp: "uploadedAt",
    columns: ["caption", "category", "url"],
    fields: [
      { key: "url", label: "Image URL", type: "text", required: true },
      { key: "caption", label: "Caption", type: "text" },
      { key: "category", label: "Category", type: "text" },
    ],
  },
  blogPosts: {
    label: "Devotionals",
    subtitle: "Shown on the Devotionals (blog) page when status is \"published\".",
    orderBy: "publishedAt",
    orderDir: "desc",
    autoTimestamp: "publishedAt",
    columns: ["title", "author", "status"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "author", label: "Author", type: "text" },
      { key: "coverImageUrl", label: "Cover Image", type: "image" },
      { key: "status", label: "Status", type: "select", options: ["draft", "published"] },
      { key: "content", label: "Content", type: "textarea" },
    ],
  },
  documents: {
    label: "Documents",
    subtitle: "Downloadable files shown on the About page.",
    orderBy: "uploadedAt",
    orderDir: "desc",
    autoTimestamp: "uploadedAt",
    columns: ["title", "fileUrl"],
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "fileUrl", label: "File URL", type: "text", required: true },
    ],
  },
};

const CHURCH_INFO_FIELDS = [
  { key: "name", label: "Church Name", type: "text" },
  { key: "slogan", label: "Slogan / Motto", type: "text" },
  { key: "mission", label: "Mission Statement", type: "textarea" },
  { key: "vision", label: "Vision Statement", type: "textarea" },
  { key: "history", label: "History / About", type: "textarea" },
  { key: "logoUrl", label: "Logo", type: "image" },
  { key: "address", label: "Address", type: "text" },
  { key: "phone", label: "Phone", type: "text" },
  { key: "email", label: "Email", type: "text" },
  { key: "cacNumber", label: "CAC Registration Number (shown in the footer)", type: "text" },
  { key: "facebook", label: "Facebook URL", type: "text" },
  { key: "instagram", label: "Instagram URL", type: "text" },
  { key: "youtube", label: "YouTube URL", type: "text" },
  { key: "tiktok", label: "TikTok URL (footer icon + Sermons page button)", type: "text" },
  { key: "whatsapp", label: "WhatsApp Link", type: "text" },
  { key: "mapEmbedUrl", label: "Google Maps Embed URL", type: "text" },
  { key: "heroWelcomeMessage", label: "Homepage Hero Welcome Message", type: "textarea" },
  { key: "liveStreamNote", label: "Live Stream Note (e.g. \"Every Sunday 9AM\")", type: "text" },
  { key: "liveStreamUrl", label: "Live Stream / YouTube Channel Link", type: "text" },
  { key: "prayerMeetingLink", label: "Daily Prayer Shift Meeting link (Zoom/Meet/etc. — Services page Join button)", type: "text" },
  { key: "hourStrongerLink", label: "HourStronger Live link (Services page Watch button)", type: "text" },
  { key: "giveCtaMessage", label: "Homepage Give Section Message", type: "textarea" },
  { key: "membershipInfo", label: "Membership Page Explanation", type: "textarea" },
  { key: "newHereArrival", label: "New Here: What to Expect on Arrival", type: "textarea" },
  { key: "newHereServiceFlow", label: "New Here: What Happens in a Service", type: "textarea" },
  { key: "newHereDressCode", label: "New Here: Dress Code Note", type: "textarea" },
];

const GIVING_INFO_FIELDS = [
  { key: "gateway", label: "Payment Gateway Name", type: "text" },
  { key: "gatewayPublicKey", label: "Paystack PUBLIC key (starts with pk_ — never paste the secret key, sk_). Card button shows once this is saved.", type: "text" },
  { key: "paypalUsername", label: "PayPal.me username (the part after paypal.me/). PayPal button shows once this is saved.", type: "text" },
  { key: "opayLink", label: "Opay payment link (starts with https://). Opay button shows once this is saved.", type: "text" },
  { key: "instructions", label: "General Giving Instructions", type: "textarea" },
  { key: "titheOfferingNote", label: "Tithe / Offering Category Note", type: "textarea" },
  { key: "welfareNote", label: "Welfare Outreach Category Note", type: "textarea" },
  { key: "buildingFundNote", label: "Building Fund Category Note", type: "textarea" },
  { key: "prophetNote", label: "Give to the Prophet — Short Note", type: "textarea" },
];

const PROPHET_GIVING_FIELDS = [
  { key: "bankName", label: "Bank Name", type: "text" },
  { key: "accountName", label: "Account Name", type: "text" },
  { key: "accountNumber", label: "Account Number", type: "text" },
  { key: "paypalLink", label: "Prophet's PayPal Link", type: "text" },
  { key: "opayLink", label: "Prophet's Opay Link", type: "text" },
];

const BANK_ACCOUNT_CONFIG = {
  USD: {
    label: "Dollar (USD)",
    fields: [
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "accountNumber", label: "Account Number", type: "text" },
      { key: "swift", label: "SWIFT / BIC Code", type: "text" },
      { key: "routingNumber", label: "Routing Number", type: "text" },
    ],
  },
  EUR: {
    label: "Euro (EUR)",
    fields: [
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "iban", label: "IBAN", type: "text" },
      { key: "swift", label: "SWIFT / BIC Code", type: "text" },
    ],
  },
  GBP: {
    label: "Pounds (GBP)",
    fields: [
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "accountNumber", label: "Account Number", type: "text" },
      { key: "sortCode", label: "Sort Code", type: "text" },
      { key: "iban", label: "IBAN (for transfers from abroad)", type: "text" },
      { key: "swift", label: "SWIFT Code", type: "text" },
    ],
  },
  NGN: {
    label: "Naira (NGN)",
    fields: [
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "accountNumber", label: "Account Number", type: "text" },
    ],
  },
  ZAR: {
    label: "Rand (ZAR)",
    fields: [
      { key: "bankName", label: "Bank Name", type: "text" },
      { key: "accountName", label: "Account Name", type: "text" },
      { key: "accountNumber", label: "Account Number", type: "text" },
      { key: "branchCode", label: "Branch Code", type: "text" },
      { key: "swift", label: "SWIFT Code", type: "text" },
    ],
  },
};

/* ==========================================================================
   4. GENERIC CRUD RENDERER
   ========================================================================== */

function fieldToInputHTML(field, value) {
  const val = value === undefined || value === null ? "" : value;
  const id = `field-${field.key}`;
  if (field.type === "textarea") {
    return `<div class="field"><label for="${id}">${field.label}</label><textarea id="${id}" data-field="${field.key}">${escapeHTML(val)}</textarea></div>`;
  }
  if (field.type === "checkbox") {
    return `<div class="field field-check"><input type="checkbox" id="${id}" data-field="${field.key}" ${val ? "checked" : ""} /><label for="${id}" style="margin:0;">${field.label}</label></div>`;
  }
  if (field.type === "select") {
    const opts = field.options.map((o) => `<option value="${o}" ${o === val ? "selected" : ""}>${o}</option>`).join("");
    return `<div class="field"><label for="${id}">${field.label}</label><select id="${id}" data-field="${field.key}">${opts}</select></div>`;
  }
  if (field.type === "date") {
    return `<div class="field"><label for="${id}">${field.label}</label><input type="date" id="${id}" data-field="${field.key}" value="${val}" /></div>`;
  }
  if (field.type === "number") {
    return `<div class="field"><label for="${id}">${field.label}</label><input type="number" id="${id}" data-field="${field.key}" value="${val}" /></div>`;
  }
  if (field.type === "image") {
    return `<div class="field"><label for="${id}">${field.label}</label>
      <div class="img-field">
        <div class="img-field__row">
          <div class="img-field__preview" style="${val ? `background-image:url('${escapeHTML(val)}')` : ""}"></div>
          <div class="img-field__controls">
            <input type="text" id="${id}" data-field="${field.key}" value="${escapeHTML(val)}" placeholder="Upload a photo below, or paste a link" />
            <input type="file" class="img-file-input" accept="image/*" />
            <div class="img-field__status"></div>
          </div>
        </div>
      </div></div>`;
  }
  if (field.type === "file") {
    const existingNote = val
      ? `<p class="form-note" style="margin-top:6px;">Current file: <a href="${val}" target="_blank" rel="noopener">view</a> — choosing a new file below replaces it.</p>`
      : "";
    return `<div class="field"><label for="${id}">${field.label}</label><input type="file" id="${id}" data-field="${field.key}" data-file-field="true" accept="video/*" />${existingNote}<div class="form-note" id="${id}-progress" style="margin-top:6px;"></div></div>`;
  }
  // text / tags
  return `<div class="field"><label for="${id}">${field.label}</label><input type="text" id="${id}" data-field="${field.key}" value="${escapeHTML(val)}" ${field.required ? "required" : ""} /></div>`;
}

function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function readFormValues(fields, container) {
  const data = {};
  fields.forEach((field) => {
    if (field.type === "file") return; // handled separately — see uploadFileToStorage / the save handler
    const el = container.querySelector(`[data-field="${field.key}"]`);
    if (!el) return;
    if (field.type === "checkbox") {
      data[field.key] = el.checked;
    } else if (field.type === "number") {
      data[field.key] = el.value === "" ? null : Number(el.value);
    } else if (field.type === "date") {
      data[field.key] = el.value ? firebase.firestore.Timestamp.fromDate(new Date(el.value)) : null;
    } else if (field.type === "tags") {
      data[field.key] = el.value ? el.value.split(",").map((t) => t.trim()).filter(Boolean) : [];
    } else {
      data[field.key] = el.value;
    }
  });
  return data;
}

function dateFieldToInputValue(timestamp) {
  if (!timestamp || !timestamp.toDate) return "";
  return timestamp.toDate().toISOString().slice(0, 10);
}

async function renderCollection(collectionKey) {
  const config = COLLECTIONS[collectionKey];
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>${config.label}</h2>
    <p class="admin-subtitle">${config.subtitle}</p>
    <div class="admin-toolbar">
      <button class="btn btn--navy btn--sm" id="admin-add-btn">+ Add New</button>
    </div>
    <div class="admin-form-panel" id="admin-form-panel">
      <h3 id="admin-form-title">Add New</h3>
      <div class="admin-form-row" id="admin-form-fields"></div>
      <div class="admin-form-actions">
        <button class="btn btn--gold btn--sm" id="admin-save-btn">Save</button>
        <button class="btn btn--outline-navy btn--sm" id="admin-cancel-btn">Cancel</button>
      </div>
    </div>
    <div class="admin-table-wrap" id="admin-table-wrap">
      <div class="state-msg">Loading…</div>
    </div>
  `;

  const formPanel = document.getElementById("admin-form-panel");
  const formFields = document.getElementById("admin-form-fields");
  const formTitle = document.getElementById("admin-form-title");
  let editingId = null;

  function openForm(id, data) {
    editingId = id;
    formTitle.textContent = id ? `Edit ${config.label.slice(0, -1) || config.label}` : `Add New`;
    formFields.innerHTML = config.fields.map((f) => {
      let value = data ? data[f.key] : "";
      if (f.type === "date" && data) value = dateFieldToInputValue(data[f.key]);
      if (f.type === "tags" && data) value = (data[f.key] || []).join(", ");
      return fieldToInputHTML(f, value);
    }).join("");
    formPanel.classList.add("is-open");
    formPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function closeForm() {
    formPanel.classList.remove("is-open");
    editingId = null;
  }

  document.getElementById("admin-add-btn").addEventListener("click", () => openForm(null, null));
  document.getElementById("admin-cancel-btn").addEventListener("click", closeForm);

  document.getElementById("admin-save-btn").addEventListener("click", async () => {
    if (document.querySelector(".img-field.is-uploading")) { alert("A photo is still uploading — please wait a moment, then press Save."); return; }
    const saveBtn = document.getElementById("admin-save-btn");
    const originalBtnText = saveBtn.textContent;
    saveBtn.disabled = true;

    try {
      const data = readFormValues(config.fields, formFields);

      // Handle any file-upload fields (e.g. sermon video uploads) before
      // writing to Firestore — each one uploads to Storage first, then its
      // resulting download URL gets added into the data being saved.
      const fileFields = config.fields.filter((f) => f.type === "file");
      for (const field of fileFields) {
        const inputEl = formFields.querySelector(`[data-field="${field.key}"]`);
        const file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) continue; // no new file chosen — leave the existing value (if any) untouched
        const progressEl = document.getElementById(`field-${field.key}-progress`);
        saveBtn.textContent = "Uploading video…";
        const path = `sermons/${Date.now()}_${file.name}`;
        const url = await uploadFileToStorage(file, path, (pct) => {
          if (progressEl) progressEl.textContent = `Uploading… ${pct}%`;
        });
        data[field.key] = url;
        if (progressEl) progressEl.textContent = "Upload complete.";
      }

      if (config.autoTimestamp && !editingId) {
        data[config.autoTimestamp] = firebase.firestore.FieldValue.serverTimestamp();
      }

      saveBtn.textContent = "Saving…";
      if (editingId) {
        await db.collection(collectionKey).doc(editingId).set(data, { merge: true });
      } else {
        await db.collection(collectionKey).add(data);
      }
      closeForm();
      loadTable();
    } catch (err) {
      console.error(`Error saving ${collectionKey}:`, err);
      alert("Couldn't save this — check the console for details, or confirm Firebase (and Storage, if uploading a file) is configured.");
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = originalBtnText;
    }
  });

  async function loadTable() {
    const wrap = document.getElementById("admin-table-wrap");
    try {
      let snap;
      if (config.clientSort) {
        // fetch everything, then sort here (so items with no "order" yet still show up)
        snap = await db.collection(collectionKey).get();
        snap.docs.sort((a, b) => (a.data()[config.orderBy] ?? 9999) - (b.data()[config.orderBy] ?? 9999));
      } else {
        snap = await db.collection(collectionKey).orderBy(config.orderBy, config.orderDir || "asc").get();
      }
      if (snap.empty) {
        wrap.innerHTML = `<div class="admin-empty">Nothing here yet — click "Add New" above to create the first one.</div>`;
        return;
      }
      const rows = snap.docs.map((doc) => {
        const d = doc.data();
        const cells = config.columns.map((col) => {
          let val = d[col];
          if (val && val.toDate) val = val.toDate().toLocaleDateString();
          if (Array.isArray(val)) val = val.join(", ");
          if (typeof val === "boolean") val = val ? "Yes" : "No";
          return `<td>${escapeHTML(val || "—")}</td>`;
        }).join("");
        return `
          <tr>
            ${cells}
            <td class="admin-actions">
              <button data-edit="${doc.id}">Edit</button>
              <button data-delete="${doc.id}" class="danger">Delete</button>
            </td>
          </tr>`;
      }).join("");

      wrap.innerHTML = `
        <table class="admin-table">
          <thead><tr>${config.columns.map((c) => `<th>${c}</th>`).join("")}<th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;

      wrap.querySelectorAll("[data-edit]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const doc = await db.collection(collectionKey).doc(btn.getAttribute("data-edit")).get();
          openForm(doc.id, doc.data());
        });
      });
      wrap.querySelectorAll("[data-delete]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("Delete this? This can't be undone.")) return;
          await db.collection(collectionKey).doc(btn.getAttribute("data-delete")).delete();
          loadTable();
        });
      });
    } catch (err) {
      console.error(`Error loading ${collectionKey}:`, err);
      wrap.innerHTML = `<div class="admin-empty">Unable to load this list — check Firebase configuration and console for errors.</div>`;
    }
  }

  loadTable();
}

/* ==========================================================================
   5. SINGLE-DOCUMENT SECTIONS (Church Info, Giving Info)
   ========================================================================== */

async function renderSingleDoc(collectionKey, docId, fields, label, subtitle) {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>${label}</h2>
    <p class="admin-subtitle">${subtitle}</p>
    <div class="admin-form-panel is-open">
      <div class="admin-form-row" id="admin-singledoc-fields"></div>
      <div class="admin-form-actions">
        <button class="btn btn--gold btn--sm" id="admin-singledoc-save">Save Changes</button>
      </div>
      <div id="admin-singledoc-status" class="form-status"></div>
    </div>
  `;

  const fieldsContainer = document.getElementById("admin-singledoc-fields");
  let existing = {};
  try {
    const doc = await db.collection(collectionKey).doc(docId).get();
    existing = doc.exists ? doc.data() : {};
  } catch (err) {
    console.error(`Error loading ${collectionKey}/${docId}:`, err);
  }

  fieldsContainer.innerHTML = fields.map((f) => fieldToInputHTML(f, existing[f.key])).join("");

  document.getElementById("admin-singledoc-save").addEventListener("click", async () => {
    if (document.querySelector(".img-field.is-uploading")) { alert("A photo is still uploading — please wait a moment, then press Save."); return; }
    const data = readFormValues(fields, fieldsContainer);
    const statusEl = document.getElementById("admin-singledoc-status");
    try {
      await db.collection(collectionKey).doc(docId).set(data, { merge: true });
      statusEl.textContent = "Saved.";
      statusEl.className = "form-status is-success";
    } catch (err) {
      console.error(`Error saving ${collectionKey}/${docId}:`, err);
      statusEl.textContent = "Couldn't save — check Firebase configuration.";
      statusEl.className = "form-status is-error";
    }
  });
}

/* ==========================================================================
   5b. BANK ACCOUNTS (per-currency, shown on the public Give page)
   ========================================================================== */

function renderBankAccounts() {
  const content = document.getElementById("admin-content");
  const codes = Object.keys(BANK_ACCOUNT_CONFIG);
  content.innerHTML = `
    <h2>Bank Accounts</h2>
    <p class="admin-subtitle">Shown on the public Give page's currency tabs — one account per currency.</p>
    <div class="admin-tabs" id="bank-account-tabs">
      ${codes.map((c, i) => `<button data-code="${c}" class="${i === 0 ? "is-active" : ""}">${BANK_ACCOUNT_CONFIG[c].label}</button>`).join("")}
    </div>
    <div id="bank-account-form-area"></div>
  `;

  document.querySelectorAll("#bank-account-tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#bank-account-tabs button").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      loadBankAccountForm(btn.getAttribute("data-code"));
    });
  });

  loadBankAccountForm(codes[0]);
}

async function loadBankAccountForm(code) {
  const area = document.getElementById("bank-account-form-area");
  const config = BANK_ACCOUNT_CONFIG[code];
  area.innerHTML = `
    <div class="admin-form-panel is-open">
      <div class="admin-form-row" id="bank-fields"></div>
      <div class="admin-form-actions">
        <button class="btn btn--gold btn--sm" id="bank-save-btn">Save ${config.label}</button>
      </div>
      <div id="bank-save-status" class="form-status"></div>
    </div>`;

  const fieldsEl = document.getElementById("bank-fields");
  let existing = {};
  try {
    const doc = await db.collection("bankAccounts").doc(code).get();
    existing = doc.exists ? doc.data() : {};
  } catch (err) {
    console.error(`Error loading bankAccounts/${code}:`, err);
  }
  fieldsEl.innerHTML = config.fields.map((f) => fieldToInputHTML(f, existing[f.key])).join("");

  document.getElementById("bank-save-btn").addEventListener("click", async () => {
    const data = readFormValues(config.fields, fieldsEl);
    const statusEl = document.getElementById("bank-save-status");
    try {
      await db.collection("bankAccounts").doc(code).set(data, { merge: true });
      statusEl.textContent = "Saved — this now shows live on the Give page.";
      statusEl.className = "form-status is-success";
    } catch (err) {
      console.error(`Error saving bankAccounts/${code}:`, err);
      statusEl.textContent = "Couldn't save — check Firebase configuration.";
      statusEl.className = "form-status is-error";
    }
  });
}

/* ==========================================================================
   5c. PHOTOS — Cloudinary (free) uploads
   Photos are sent straight from the browser to Cloudinary using an
   "unsigned upload preset" (no secret key needed — and none is stored here).
   The cloud name + preset name are saved from the "Photo Settings" tab into
   Firestore (siteSettings/photos). Only the resulting image LINK is stored
   with each leader / event / gallery photo.
   ========================================================================== */

let photoSettingsCache = null;
async function getPhotoSettings(force) {
  if (photoSettingsCache && !force) return photoSettingsCache;
  const doc = await db.collection("siteSettings").doc("photos").get();
  photoSettingsCache = doc.exists ? doc.data() : {};
  return photoSettingsCache;
}

// Shrinks big phone photos (e.g. 6 MB) to ~2000px wide before uploading — faster and within free limits.
function compressImage(file, maxDim = 2000, quality = 0.85) {
  return new Promise((resolve) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return resolve(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale === 1 && file.size < 1.5 * 1024 * 1024) return resolve(file);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => resolve(blob && blob.size < file.size ? blob : file), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

// Uploads one image; resolves with its https link.
async function uploadImage(file, onProgress) {
  const s = await getPhotoSettings();
  if (!s.cloudName || !s.uploadPreset) {
    throw new Error("Photo uploads aren't set up yet — open the \"Photo Settings\" tab and enter your Cloudinary details (an Admin has to do this once).");
  }
  const blob = await compressImage(file);
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("file", blob, file.name || "photo.jpg");
    fd.append("upload_preset", s.uploadPreset);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${encodeURIComponent(s.cloudName)}/image/upload`);
    xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && body.secure_url) resolve(body.secure_url);
      else reject(new Error((body.error && body.error.message) || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Couldn't reach the photo service — check your internet connection."));
    xhr.send(fd);
  });
}

// Image fields (leaders, events, etc.): choosing a file uploads it and fills in the link.
document.addEventListener("change", async (e) => {
  const input = e.target.closest && e.target.closest(".img-file-input");
  if (!input || !input.files[0]) return;
  const wrap = input.closest(".img-field");
  const textEl = wrap.querySelector('input[type="text"]');
  const statusEl = wrap.querySelector(".img-field__status");
  const preview = wrap.querySelector(".img-field__preview");
  wrap.classList.add("is-uploading");
  statusEl.className = "img-field__status";
  statusEl.textContent = "Uploading… 0%";
  try {
    const url = await uploadImage(input.files[0], (pct) => (statusEl.textContent = `Uploading… ${pct}%`));
    textEl.value = url;
    preview.style.backgroundImage = `url('${url}')`;
    statusEl.textContent = "Uploaded ✓ — now press Save.";
    statusEl.classList.add("is-ok");
  } catch (err) {
    statusEl.textContent = err.message;
    statusEl.classList.add("is-error");
  } finally {
    wrap.classList.remove("is-uploading");
    input.value = "";
  }
});
// Pasting a link into the box updates the preview too
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!el.closest || !el.closest(".img-field") || el.type !== "text") return;
  const preview = el.closest(".img-field").querySelector(".img-field__preview");
  preview.style.backgroundImage = el.value ? `url('${el.value.replace(/'/g, "%27")}')` : "";
});

async function renderPhotoSettings() {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>Photo Settings</h2>
    <p class="admin-subtitle">One-time setup for photo uploads (free, no card needed). Create a free Cloudinary account, then paste two things here: your <strong>Cloud name</strong> and the name of an <strong>unsigned upload preset</strong>. Never paste an API secret here.</p>
    <div class="admin-form-panel is-open">
      <div class="admin-form-row" id="photo-settings-fields"></div>
      <div class="admin-form-actions">
        <button class="btn btn--gold btn--sm" id="photo-settings-save">Save</button>
        <button class="btn btn--outline-navy btn--sm" id="photo-settings-test">Save &amp; test upload</button>
      </div>
      <div id="photo-settings-status" class="form-status"></div>
    </div>`;
  const fields = [
    { key: "cloudName", label: "Cloudinary Cloud Name", type: "text" },
    { key: "uploadPreset", label: "Unsigned Upload Preset Name", type: "text" },
  ];
  const box = document.getElementById("photo-settings-fields");
  let existing = {};
  try { existing = await getPhotoSettings(true); } catch (err) { console.error(err); }
  box.innerHTML = fields.map((f) => fieldToInputHTML(f, existing[f.key])).join("");
  const statusEl = document.getElementById("photo-settings-status");

  async function save() {
    const data = readFormValues(fields, box);
    data.cloudName = data.cloudName.trim();
    data.uploadPreset = data.uploadPreset.trim();
    await db.collection("siteSettings").doc("photos").set(data, { merge: true });
    photoSettingsCache = null;
  }
  document.getElementById("photo-settings-save").addEventListener("click", async () => {
    try { await save(); statusEl.textContent = "Saved."; statusEl.className = "form-status is-success"; }
    catch (err) { console.error(err); statusEl.textContent = "Couldn't save — check Firebase rules (siteSettings)."; statusEl.className = "form-status is-error"; }
  });
  document.getElementById("photo-settings-test").addEventListener("click", async () => {
    statusEl.className = "form-status"; statusEl.textContent = "Testing…";
    try {
      await save();
      const c = document.createElement("canvas"); c.width = c.height = 16;
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      await uploadImage(new File([blob], "test.png", { type: "image/png" }));
      statusEl.textContent = "Success — photo uploads are working.";
      statusEl.className = "form-status is-success";
    } catch (err) {
      statusEl.textContent = "Test failed: " + err.message;
      statusEl.className = "form-status is-error";
    }
  });
}

/* ==========================================================================
   5d. GALLERY MANAGER — upload many photos at once, edit, replace, delete
   ========================================================================== */

async function renderGallery() {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>Gallery</h2>
    <p class="admin-subtitle">Photos here play as an automatic slideshow on the Gallery page. Tick "Show on homepage slideshow" for the best ones — if none are ticked, the 10 newest play on the homepage.</p>
    <div class="upload-zone" id="gal-zone">
      <p style="margin:0 0 10px;"><strong>Drag photos here</strong> or choose them (you can select many at once)</p>
      <input type="file" id="gal-files" accept="image/*" multiple />
      <div class="admin-form-row" style="margin-top:14px;text-align:left;">
        <div class="field"><label for="gal-cat">Category (optional, e.g. Worship, Outreach)</label><input type="text" id="gal-cat" /></div>
        <div class="field field-check" style="align-self:end;"><input type="checkbox" id="gal-feat" /><label for="gal-feat" style="margin:0;">Show on homepage slideshow</label></div>
      </div>
      <button class="btn btn--gold btn--sm" id="gal-start">Upload photos</button>
      <ul class="upload-list" id="gal-list"></ul>
    </div>
    <div id="gal-grid"><div class="state-msg">Loading…</div></div>`;

  const zone = document.getElementById("gal-zone");
  const filesEl = document.getElementById("gal-files");
  const listEl = document.getElementById("gal-list");
  let queue = [];

  function setQueue(files) {
    queue = Array.from(files).filter((f) => f.type.startsWith("image/"));
    listEl.innerHTML = queue.map((f) => `<li>${escapeHTML(f.name)}</li>`).join("");
  }
  filesEl.addEventListener("change", () => setQueue(filesEl.files));
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("is-over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
  zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("is-over"); setQueue(e.dataTransfer.files); });

  document.getElementById("gal-start").addEventListener("click", async () => {
    if (!queue.length) { alert("Choose one or more photos first."); return; }
    const btn = document.getElementById("gal-start");
    btn.disabled = true;
    const category = document.getElementById("gal-cat").value.trim();
    const featured = document.getElementById("gal-feat").checked;
    const items = listEl.querySelectorAll("li");
    let okCount = 0;
    for (let i = 0; i < queue.length; i++) {
      items[i].textContent = `${queue[i].name} — uploading…`;
      try {
        const url = await uploadImage(queue[i], (p) => (items[i].textContent = `${queue[i].name} — ${p}%`));
        await db.collection("galleryImages").add({
          url, caption: "", category, featured,
          uploadedAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
        items[i].textContent = `${queue[i].name} — done ✓`;
        okCount++;
      } catch (err) {
        console.error(err);
        items[i].textContent = `${queue[i].name} — failed: ${err.message}`;
      }
    }
    btn.disabled = false;
    queue = []; filesEl.value = "";
    if (okCount) loadGrid();
  });

  async function loadGrid() {
    const grid = document.getElementById("gal-grid");
    try {
      const snap = await db.collection("galleryImages").orderBy("uploadedAt", "desc").limit(200).get();
      if (snap.empty) { grid.innerHTML = `<div class="admin-empty">No photos yet — upload some above.</div>`; return; }
      grid.innerHTML = `<div class="admin-photo-grid">${snap.docs.map((d) => {
        const g = d.data();
        return `
          <div class="admin-photo" data-id="${d.id}">
            <img src="${escapeHTML(g.url || "")}" alt="" loading="lazy" />
            <div class="admin-photo__body">
              <input type="text" data-k="caption" placeholder="Caption" value="${escapeHTML(g.caption || "")}" />
              <input type="text" data-k="category" placeholder="Category" value="${escapeHTML(g.category || "")}" />
              <label class="admin-photo__feat"><input type="checkbox" data-k="featured" ${g.featured ? "checked" : ""} /> Homepage slideshow</label>
              <div class="admin-photo__btns">
                <button data-act="save">Save</button>
                <button data-act="replace">Replace photo</button>
                <button data-act="delete" class="danger">Delete</button>
                <input type="file" accept="image/*" hidden />
              </div>
              <div class="img-field__status"></div>
            </div>
          </div>`;
      }).join("")}</div>`;

      grid.querySelectorAll(".admin-photo").forEach((card) => {
        const id = card.getAttribute("data-id");
        const status = card.querySelector(".img-field__status");
        const fileInput = card.querySelector('input[type="file"]');
        card.querySelector('[data-act="save"]').addEventListener("click", async () => {
          try {
            await db.collection("galleryImages").doc(id).set({
              caption: card.querySelector('[data-k="caption"]').value,
              category: card.querySelector('[data-k="category"]').value.trim(),
              featured: card.querySelector('[data-k="featured"]').checked,
            }, { merge: true });
            status.className = "img-field__status is-ok"; status.textContent = "Saved ✓";
          } catch (err) { status.className = "img-field__status is-error"; status.textContent = "Couldn't save."; }
        });
        card.querySelector('[data-act="replace"]').addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", async () => {
          if (!fileInput.files[0]) return;
          status.className = "img-field__status"; status.textContent = "Uploading…";
          try {
            const url = await uploadImage(fileInput.files[0], (p) => (status.textContent = `Uploading… ${p}%`));
            await db.collection("galleryImages").doc(id).set({ url }, { merge: true });
            card.querySelector("img").src = url;
            status.className = "img-field__status is-ok"; status.textContent = "Photo replaced ✓";
          } catch (err) { status.className = "img-field__status is-error"; status.textContent = err.message; }
          fileInput.value = "";
        });
        card.querySelector('[data-act="delete"]').addEventListener("click", async () => {
          if (!confirm("Remove this photo from the website?")) return;
          await db.collection("galleryImages").doc(id).delete();
          card.remove();
        });
      });
    } catch (err) {
      console.error(err);
      grid.innerHTML = `<div class="admin-empty">Unable to load photos — check Firebase configuration.</div>`;
    }
  }
  loadGrid();
}

/* ==========================================================================
   6. SUBMISSIONS INBOX (read-only, mark as reviewed)
   ========================================================================== */

const SUBMISSION_TYPES = [
  { key: "prayerRequests", label: "Prayer Requests", columns: ["name", "request", "submittedAt"] },
  { key: "contactMessages", label: "Contact Messages", columns: ["name", "email", "message", "submittedAt"] },
  { key: "visitorRegistrations", label: "Visitors", columns: ["name", "phone", "howHeard", "submittedAt"] },
  { key: "membershipApplications", label: "Membership", columns: ["name", "email", "phone", "submittedAt"] },
  { key: "volunteerApplications", label: "Volunteers", columns: ["name", "interestArea", "availability", "submittedAt"] },
  { key: "eventRegistrations", label: "Event Registrations", columns: ["name", "eventName", "phone", "submittedAt"] },
  { key: "counselingRequests", label: "Counseling", columns: ["name", "topic", "contact", "submittedAt"] },
];

function renderSubmissions() {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>Submissions</h2>
    <p class="admin-subtitle">Everything visitors have submitted through the site's forms.</p>
    <div class="admin-tabs" id="admin-submission-tabs">
      ${SUBMISSION_TYPES.map((t, i) => `<button data-type="${t.key}" class="${i === 0 ? "is-active" : ""}">${t.label}</button>`).join("")}
    </div>
    <div class="admin-table-wrap" id="admin-submissions-table"><div class="state-msg">Loading…</div></div>
  `;

  document.querySelectorAll("#admin-submission-tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#admin-submission-tabs button").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      loadSubmissionType(btn.getAttribute("data-type"));
    });
  });

  loadSubmissionType(SUBMISSION_TYPES[0].key);
}

async function loadSubmissionType(typeKey) {
  const type = SUBMISSION_TYPES.find((t) => t.key === typeKey);
  const wrap = document.getElementById("admin-submissions-table");
  wrap.innerHTML = `<div class="state-msg">Loading…</div>`;

  try {
    const snap = await db.collection(typeKey).orderBy("submittedAt", "desc").limit(100).get();
    if (snap.empty) {
      wrap.innerHTML = `<div class="admin-empty">No submissions yet.</div>`;
      return;
    }
    const rows = snap.docs.map((doc) => {
      const d = doc.data();
      const cells = type.columns.map((col) => {
        let val = d[col];
        if (val && val.toDate) val = val.toDate().toLocaleString();
        return `<td>${escapeHTML(val || "—")}</td>`;
      }).join("");
      const status = d.status || "new";
      return `
        <tr>
          ${cells}
          <td>${escapeHTML(status)}</td>
          <td class="admin-actions">
            ${status !== "reviewed" ? `<button data-review="${doc.id}">Mark Reviewed</button>` : ""}
            <button data-remove="${doc.id}" class="danger">Delete</button>
          </td>
        </tr>`;
    }).join("");

    wrap.innerHTML = `
      <table class="admin-table">
        <thead><tr>${type.columns.map((c) => `<th>${c}</th>`).join("")}<th>Status</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;

    wrap.querySelectorAll("[data-review]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await db.collection(typeKey).doc(btn.getAttribute("data-review")).set({ status: "reviewed" }, { merge: true });
        loadSubmissionType(typeKey);
      });
    });
    wrap.querySelectorAll("[data-remove]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this submission? This can't be undone.")) return;
        await db.collection(typeKey).doc(btn.getAttribute("data-remove")).delete();
        loadSubmissionType(typeKey);
      });
    });
  } catch (err) {
    console.error(`Error loading ${typeKey}:`, err);
    wrap.innerHTML = `<div class="admin-empty">Unable to load this list — check Firebase configuration.</div>`;
  }
}

/* ==========================================================================
   7. ADMIN USER ROLE MANAGEMENT
   ========================================================================== */

function renderUsers() {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>Admin Users</h2>
    <p class="admin-subtitle">
      To create a new login: add the person's email in
      <strong>Firebase Console → Authentication → Add User</strong> first,
      then copy their User UID from that list and assign a role here.
    </p>
    <div class="admin-form-panel is-open">
      <div class="admin-form-row">
        <div class="field"><label>User UID</label><input type="text" id="user-uid" placeholder="From Firebase Console → Authentication" /></div>
        <div class="field"><label>Name</label><input type="text" id="user-name" /></div>
        <div class="field"><label>Email (for your reference)</label><input type="text" id="user-email" /></div>
        <div class="field">
          <label>Role</label>
          <select id="user-role">
            <option value="editor">Content Editor</option>
            <option value="admin">Admin</option>
          </select>
        </div>
      </div>
      <div class="admin-form-actions">
        <button class="btn btn--gold btn--sm" id="user-save-btn">Save Role</button>
      </div>
      <div id="user-save-status" class="form-status"></div>
    </div>
    <div class="admin-table-wrap" id="admin-users-table"><div class="state-msg">Loading…</div></div>
  `;

  document.getElementById("user-save-btn").addEventListener("click", async () => {
    const uid = document.getElementById("user-uid").value.trim();
    const statusEl = document.getElementById("user-save-status");
    if (!uid) {
      statusEl.textContent = "User UID is required — copy it from Firebase Console → Authentication.";
      statusEl.className = "form-status is-error";
      return;
    }
    try {
      await db.collection("users").doc(uid).set({
        name: document.getElementById("user-name").value.trim(),
        email: document.getElementById("user-email").value.trim(),
        role: document.getElementById("user-role").value,
      }, { merge: true });
      statusEl.textContent = "Saved.";
      statusEl.className = "form-status is-success";
      loadUsersTable();
    } catch (err) {
      console.error("Error saving user role:", err);
      statusEl.textContent = "Couldn't save — check Firebase configuration.";
      statusEl.className = "form-status is-error";
    }
  });

  loadUsersTable();
}

async function loadUsersTable() {
  const wrap = document.getElementById("admin-users-table");
  try {
    const snap = await db.collection("users").get();
    if (snap.empty) {
      wrap.innerHTML = `<div class="admin-empty">No admin/editor users set up yet.</div>`;
      return;
    }
    const rows = snap.docs.map((doc) => {
      const d = doc.data();
      return `<tr><td>${escapeHTML(d.name || "—")}</td><td>${escapeHTML(d.email || "—")}</td><td>${escapeHTML(d.role || "—")}</td><td style="font-size:11px;color:var(--ink-soft);">${doc.id}</td></tr>`;
    }).join("");
    wrap.innerHTML = `
      <table class="admin-table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>UID</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  } catch (err) {
    console.error("Error loading users:", err);
    wrap.innerHTML = `<div class="admin-empty">Unable to load users — check Firebase configuration.</div>`;
  }
}

/* ==========================================================================
   8. DASHBOARD HOME
   ========================================================================== */

function renderDashboard() {
  const content = document.getElementById("admin-content");
  content.innerHTML = `
    <h2>Welcome, ${escapeHTML(currentUser.email)}</h2>
    <p class="admin-subtitle">You're signed in as <strong>${escapeHTML(currentRole)}</strong>. Use the sidebar to manage the site's content.</p>
    <div class="grid grid--2">
      <div class="card"><div class="card__body"><h3>Content</h3><p>Add sermons, events, gallery photos, and devotionals — they appear on the live site immediately, no redeploy needed.</p></div></div>
      <div class="card"><div class="card__body"><h3>Submissions</h3><p>${currentRole === "admin" ? "Prayer requests, contact messages, and registrations from visitors all come through the Submissions tab." : "Ask an Admin to review prayer requests and contact messages submitted by visitors."}</p></div></div>
    </div>
  `;
}