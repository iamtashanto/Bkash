const tag = document.querySelector("script[data-ga-id]");
const id = tag.dataset.gaId;
const storageKey = "docs-analytics-consent";
const button = document.createElement("button");
let enabled = false;
let started = false;

try {
  enabled = localStorage.getItem(storageKey) === "granted";
} catch {
  // The current page can still honor a preference when storage is blocked.
}

function update() {
  window[`ga-disable-${id}`] = !enabled;
  button.textContent = enabled ? "Disable analytics" : "Enable analytics";
  if (!enabled || started) return;
  started = true;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) return;
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "granted",
  });
  gtag("js", new Date());
  gtag("config", id, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_flags: "SameSite=Lax;Secure",
    page_location: canonical.href,
    page_referrer: "",
  });
  gtag("event", "page_view", {
    page_location: canonical.href,
    page_referrer: "",
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.append(script);
}

button.type = "button";
button.className = "underline text-sm underline-offset-4 mt-3";
button.addEventListener("click", () => {
  enabled = !enabled;
  try {
    localStorage.setItem(storageKey, enabled ? "granted" : "denied");
  } catch {
    // Apply the choice for this page even when storage is blocked.
  }
  update();
});

document.querySelector("footer")?.append(button);
update();
