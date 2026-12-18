export function initCopyButtons() {
  const buttons = document.querySelectorAll("[data-copy-target]");
  if (!buttons.length) return;

  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.className = "sr-only";
  document.querySelector("main").append(status);

  buttons.forEach((button) => {
    const original = button.innerHTML;
    let reset;
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copyTarget);
      if (!target) return;

      let message;
      try {
        await navigator.clipboard.writeText(target.textContent.trim());
        message = "Copied";
      } catch {
        const selection = window.getSelection();
        const code = document.createRange();
        code.selectNodeContents(target);
        selection?.removeAllRanges();
        selection?.addRange(code);
        message = "Code selected. Copy it manually.";
      }

      button.textContent = message;
      status.textContent = message;
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.innerHTML = original;
        status.textContent = "";
      }, 2200);
    });
  });
}
