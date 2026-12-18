export function initTabs() {
  const buttons = [...document.querySelectorAll("[data-framework-tab]")];
  if (!buttons.length) return;

  function activate(active) {
    buttons.forEach((button) => {
      const match = button === active;
      button.setAttribute("aria-selected", String(match));
      button.tabIndex = match ? 0 : -1;
      button.classList.toggle("bg-accent-subtle", match);
      button.classList.toggle("text-accent-primary", match);
      button.classList.toggle("font-semibold", match);
      button.classList.toggle("text-txt-secondary", !match);
      const panel = document.getElementById(
        button.getAttribute("aria-controls"),
      );
      panel.classList.toggle("hidden", !match);
    });
  }

  buttons.forEach((button, index) => {
    button.addEventListener("click", () => activate(button));
    button.addEventListener("keydown", (event) => {
      const positions = {
        ArrowLeft: (index + buttons.length - 1) % buttons.length,
        ArrowRight: (index + 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      const next = buttons[positions[event.key]];
      activate(next);
      next.focus();
    });
  });

  activate(buttons[0]);
}
