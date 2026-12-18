const local = document.body.dataset.mode === "local";
const start = document.querySelector("#start");
const checkout = document.querySelector("#checkout");
const status = document.querySelector("#status");
const reference = document.querySelector("#reference");
const reset = document.querySelector("#reset");
const params = new URLSearchParams(location.search);
let paymentId = local ? params.get("paymentId") : null;

function showCheckout(id) {
  paymentId = id;
  start.hidden = true;
  checkout.hidden = false;
  reference.textContent = `Demo reference ${id}`;
  checkout.querySelector("button").focus();
}

async function post(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${document.body.dataset.token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Demo request failed");
  return response.json();
}

if (paymentId) showCheckout(paymentId);

start.addEventListener("submit", async (event) => {
  event.preventDefault();
  const amount = document.querySelector("#amount").value;
  if (!/[1-9]/.test(amount)) {
    status.textContent = "Enter a demo amount greater than zero.";
    return;
  }
  const submit = start.querySelector("button");
  submit.disabled = true;
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  try {
    if (local) {
      const result = await post("/v1/payments/create", { orderId: id, amount });
      location.assign(result.redirectUrl);
      return;
    }
    status.textContent = `Checkout created for BDT ${amount} in the browser preview.`;
    showCheckout(`DEMO_${id}`);
  } catch {
    status.textContent = "Could not create the demo checkout. Try again.";
  } finally {
    submit.disabled = false;
  }
});

const decisions = [...checkout.querySelectorAll("[data-decision]")];
for (const button of decisions) {
  button.addEventListener("click", async () => {
    const decision = button.dataset.decision;
    decisions.forEach((control) => {
      control.disabled = true;
    });
    try {
      const result = local
        ? await post("/demo/decision", { paymentId, decision })
        : { paid: decision === "approve" };
      if (result.paid) {
        status.textContent = local
          ? `Demo payment verified for BDT ${result.amount}.`
          : "Demo payment approved in the browser preview.";
      } else {
        status.textContent =
          decision === "cancel"
            ? "Demo payment cancelled."
            : "Demo payment declined.";
      }
      reset.hidden = false;
      reset.focus();
    } catch {
      status.textContent =
        "Could not confirm the demo result. Retry the same outcome.";
      decisions.forEach((control) => {
        control.disabled = control !== button;
      });
      button.focus();
    }
  });
}
