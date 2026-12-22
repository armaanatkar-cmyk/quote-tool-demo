const form = document.querySelector("#login");
const error = document.querySelector("#error");
const next = () => {
  const target = new URLSearchParams(location.search).get("next") ?? "/";
  return target.startsWith("/") && !target.startsWith("//") ? target : "/";
};
fetch("/api/session").then((r) => r.json()).then((s) => { if (s.authenticated) location.replace(next()); }).catch(() => {});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  error.hidden = true;
  try {
    const response = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: form.password.value }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(body.error || "Could not sign in. Try again.");
    location.replace(next());
  } catch (e) {
    error.textContent = e.message;
    error.hidden = false;
    form.password.select();
  } finally { button.disabled = false; }
});
