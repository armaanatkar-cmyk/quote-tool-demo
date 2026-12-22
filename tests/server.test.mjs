import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/server.mjs";
import { createStore } from "../src/store.mjs";
import { calculateQuote } from "../src/quote.mjs";
export const sample = {
  title: "Wood slat accent wall",
  location: "Burnaby",
  assumptions: ["12 × 8 ft, clear finish; site measure required"],
  labor: [
    {
      task: "Prepare and install slats",
      hoursLow: 12,
      hoursHigh: 20,
      basis: "Uncalibrated starter range, not company history",
      sourceId: null,
      excerpt: null,
    },
  ],
  materials: [
    {
      item: "Cedar slats",
      quantity: 28,
      unit: "boards",
      unitPrice: null,
      currency: "CAD",
      sourceId: null,
      excerpt: null,
    },
  ],
};
test("API saves chats, validates config, persists replies and resolves selected rows from storage", async () => {
  const store = await createStore(":memory:");
  let received;
  const server = createApp({
    store,
    agent: async (args) => {
      received = args;
      args.onProgress("Testing");
      return {
        text: args.selected.length
          ? "These are provisional worker-hours."
          : "Here is your draft.",
        quote: args.selected.length
          ? null
          : calculateQuote(sample, [], args.settings),
        sources: [],
        check: { status: "test fixture" },
      };
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const c = await (
      await fetch(base + "/api/chats", { method: "POST" })
    ).json();
    assert.ok(c.id);
    const send = (data) =>
      fetch(base + `/api/chats/${c.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    const response = await send({ text: "Quote a slat wall" });
    const events = (await response.text()).trim().split("\n").map(JSON.parse);
    assert.equal(events.at(-1).type, "message");
    const m = events.at(-1).message;
    assert.equal(m.quote.totals.priceLow, null);
    await (
      await send({
        text: "Explain this",
        selection: [{ messageId: m.id, rowId: "labor-0" }],
      })
    ).text();
    assert.equal(received.selected[0].task, "Prepare and install slats");
    const bad = await send({
      text: "Explain",
      selection: [{ messageId: m.id, rowId: "fake" }],
    });
    assert.equal(bad.status, 400);
    const premature = await send({ text: "Generate now", generateQuote: true });
    assert.equal(premature.status, 400);
    const empty = await send({ text: "" });
    assert.equal(empty.status, 400);
    const csrf = await fetch(base + "/api/chats", {
      method: "POST",
      headers: { Origin: "https://example.com" },
    });
    assert.equal(csrf.status, 403);
    const invalid = await fetch(base + "/api/settings", {
      method: "PUT",
      body: JSON.stringify({ hourlyRate: -1 }),
    });
    assert.equal(invalid.status, 400);
    const chat = await (await fetch(base + `/api/chats/${c.id}`)).json();
    assert.equal(chat.messages.length, 4);
  } finally {
    await new Promise((r) => server.close(r));
    store.close();
  }
});
