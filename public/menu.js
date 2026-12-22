// Saved links from before the start menu point at "/?chat=…".
if (new URLSearchParams(location.search).has("chat")) location.replace(`/quotes.html${location.search}`);

const status = document.querySelector("#inquiry-status");

const label = (count) => {
  if (count === 0) return "Nothing unread";
  if (count === 1) return "1 unread";
  return `${count} unread`;
};

try {
  const response = await fetch("/api/inquiries");
  if (response.ok) {
    const body = await response.json();
    const unread = (body.inquiries ?? []).filter((item) => !item.isRead && item.status !== "archive").length;
    if (status) status.textContent = label(unread);
  }
} catch {
  // The room still opens if the count cannot be loaded.
}
