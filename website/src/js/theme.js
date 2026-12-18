import { readPreference, savePreference } from "./preferences.js";

export function initTheme() {
  const button = document.getElementById("theme-toggle-btn");
  if (!button) return;

  const root = document.documentElement;
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  let preference = readPreference("theme");

  function apply() {
    const dark =
      preference === "dark" || (preference !== "light" && system.matches);
    root.classList.toggle("dark", dark);
    button.setAttribute("aria-pressed", String(dark));
  }

  button.addEventListener("click", () => {
    preference = root.classList.contains("dark") ? "light" : "dark";
    apply();
    savePreference("theme", preference);
  });
  system.addEventListener("change", apply);
  apply();
}
