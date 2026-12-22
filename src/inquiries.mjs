const API = "https://intake.example.com/api/v1";
const REFRESH_MS = 10 * 60 * 1000;

const FIELDS = [
  ["project_description", "Project"],
  ["project_location", "Location"],
  ["service_type", "Service"],
  ["service_type_services_need", "Services needed"],
  ["service_type_2", "Service detail"],
  ["client_type", "Client"],
  ["client_type_2", "Client detail"],
  ["client_type_company_name", "Company"],
  ["client_type_unit_count", "Units"],
  ["property_type", "Property"],
  ["property_type_property_this", "Property detail"],
  ["project_size", "Size"],
  ["project_size_2", "Size detail"],
  ["has_existing_damage", "Existing damage"],
  ["has_existing_damage_damage_details", "Damage"],
  ["desired_start_date", "Start"],
  ["timeline_flexibility", "Timing"],
  ["budget_range", "Budget"],
  ["site_access_notes", "Site access"],
  ["how_did_you_hear", "How they heard about you"],
  ["additional_notes", "Notes"],
  ["phone_number", "Phone"],
  ["email_address", "Email"],
];

const fieldText = (values, key) => {
  const value = values?.[key];
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return "";
  return value.trim();
};

const labelFor = (key) => FIELDS.find(([name]) => name === key)?.[1]
  ?? key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

// A quote form has a project description, or a name plus a service. Hiring forms and file records do not.
export function isQuoteRecordType(type) {
  const keys = new Set((type?.fields ?? []).map((field) => field.key));
  return keys.has("project_description") || (keys.has("full_name") && keys.has("service_type"));
}

const WELCOME = "Hi there! 👋 I'm here to help you get a quote from DemoShop for your interior finishing in Greater Vancouver. It'll only take a few minutes, let's get started!";
const FAREWELL = "Thank you, {{full_name}}! Your quote request has been received and our team will review the details and be in touch within 1–2 business days. We look forward to working with you! 🙌";

// Question order and wording from the public DemoShop quote chat.
const CHAT_STEPS = [
  { keys: ["full_name"], ask: "Welcome! What's your full name?" },
  { keys: ["client_type", "client_type_2"], ask: "Are you a homeowner or a general contractor / builder?" },
  { keys: ["client_type_company_name"], ask: "What's the name of your company?" },
  { keys: ["client_type_unit_count"], ask: "How many units are in the development you need help with?" },
  { keys: ["email_address"], ask: "What's the best email address to reach you at, {{full_name}}?" },
  { keys: ["phone_number"], ask: "And your phone number?" },
  { keys: ["service_type", "service_type_2"], ask: "Which of our services are you looking to get a quote for?" },
  { keys: ["service_type_services_need"], ask: "What services do you need?" },
  { say: "Great choice, {{full_name}}! Now let's get into the details of your project so we can put together an accurate quote for you.", when: ["project_location", "project_description"] },
  { keys: ["project_location"], ask: "What's the address or neighbourhood of the project site?" },
  { keys: ["project_description"], ask: "Can you describe the work you need done? Please include as much detail as possible. Scope, specific areas, and any known issues." },
  { keys: ["property_type"], ask: "What type of property is this?" },
  { keys: ["property_type_property_this"], ask: "What type of property is this?" },
  { keys: ["project_size", "project_size_2"], ask: "Roughly how large is the space involved? (in square feet)" },
  { keys: ["has_existing_damage"], ask: "Is any of the work related to repairs from a previous contractor or existing damage?" },
  { keys: ["has_existing_damage_damage_details"], ask: "Got it — can you briefly describe the issue left by the previous contractor or the nature of the damage?" },
  { say: "Almost there! A couple of quick questions about your timeline and budget will help us tailor our quote to your needs.", when: ["desired_start_date", "budget_range"] },
  { keys: ["desired_start_date"], ask: "When are you hoping to get started?" },
  { keys: ["timeline_flexibility"], ask: "How flexible is your timeline?" },
  { keys: ["budget_range"], ask: "Do you have a budget range in mind for this project?" },
  { keys: ["site_access_notes"], ask: "Are there any site access requirements or restrictions we should know about? (e.g., occupied unit, strata rules, security access)" },
  { keys: ["how_did_you_hear"], ask: "Last one. How did you hear about DemoShop?" },
  { keys: ["additional_notes"], ask: "Anything else you'd like us to know before we prepare your quote?" },
];

const fillName = (text, name) => text.replaceAll("{{full_name}}", name || "there");

const answerText = (values, keys) => {
  for (const key of keys) {
    const raw = values?.[key];
    if (typeof raw === "boolean") return raw ? "Yes" : "No";
    const text = fieldText(values, key);
    if (!text) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [year, month, day] = text.split("-").map(Number);
      return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    }
    return text;
  }
  return "";
};

export function chatFromRecord(record) {
  const values = record?.values ?? {};
  const name = fieldText(values, "full_name");
  const used = new Set();
  const chat = [{ role: "bot", text: WELCOME }];
  for (const step of CHAT_STEPS) {
    if (step.say) {
      if (step.when.some((key) => answerText(values, [key]))) chat.push({ role: "bot", text: fillName(step.say, name) });
      continue;
    }
    const answer = answerText(values, step.keys);
    if (!answer) continue;
    for (const key of step.keys) used.add(key);
    chat.push({ role: "bot", text: fillName(step.ask, name) });
    chat.push({ role: "them", text: answer });
  }
  for (const key of Object.keys(values).sort()) {
    if (used.has(key)) continue;
    const answer = answerText(values, [key]);
    if (!answer) continue;
    chat.push({ role: "bot", text: labelFor(key) });
    chat.push({ role: "them", text: answer });
  }
  chat.push({ role: "bot", text: fillName(FAREWELL, name) });
  return chat;
}

export function inquiryFromRecord(record, stage) {
  const values = record?.values ?? {};
  const from = fieldText(values, "full_name") || "Intake request";
  const fromEmail = fieldText(values, "email_address") || fieldText(values, "phone_number") || "No email on the form";
  const subject = [fieldText(values, "service_type"), fieldText(values, "project_location")].filter(Boolean).join(" — ") || "Quote request";
  const chat = chatFromRecord(record);
  const body = chat.filter((turn) => turn.role === "them").map((turn) => turn.text).join("\n") || "Submitted on Intake.";
  const preview = (fieldText(values, "project_description") || fieldText(values, "additional_notes") || subject).replace(/\s+/g, " ").slice(0, 180);
  return { id: `intake_${record.id}`, receivedAt: record.created_at, data: { from, fromEmail, subject, preview, body, stage: stage || "", chat, values } };
}

async function intakeGet(path, { key, fetchImpl }) {
  let response;
  try { response = await fetchImpl(`${API}${path}`, { signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } }); }
  catch { throw new Error("Intake could not be reached."); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) {
    const code = body?.error?.code;
    if (response.status === 401 || code === "unauthorized") throw Object.assign(new Error("Intake refused the API key."), { status: response.status });
    if (response.status === 403 || code === "insufficient_scopes") throw Object.assign(new Error("The Intake key cannot read records. Add the records permission, then try again."), { status: 403 });
    throw Object.assign(new Error("Intake could not be reached."), { status: response.status });
  }
  return body.data ?? {};
}

async function eachPage(path, listKey, options) {
  const items = [];
  let cursor;
  for (let page = 0; page < 50; page++) {
    const data = await intakeGet(`${path}${path.includes("?") ? "&" : "?"}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, options);
    items.push(...(data[listKey] ?? []));
    if (!data.pagination?.has_more || !data.pagination.next_cursor) break;
    cursor = data.pagination.next_cursor;
  }
  return items;
}

export async function loadIntakeInquiries({ key = process.env.INTAKE_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  if (!key) throw new Error("Add INTAKE_API_KEY to .env.local to import Intake submissions.");
  const options = { key, fetchImpl };
  const types = await eachPage("/record-types", "record_types", options);
  const records = [];
  for (const type of types.filter(isQuoteRecordType)) {
    for (const record of await eachPage(`/record-types/${encodeURIComponent(type.id)}/records`, "records", options)) {
      if (!record.is_test && record.id) records.push(record);
    }
  }
  const stages = new Map();
  try {
    for (const board of await eachPage("/process-boards", "process_boards", options)) {
      for (const card of await eachPage(`/process-boards/${encodeURIComponent(board.id)}/cards`, "cards", options)) {
        const stage = card.phase?.name;
        if (!stage) continue;
        for (const link of card.records ?? []) {
          const id = link.record?.id;
          if (id && !stages.has(id)) stages.set(id, stage);
        }
      }
    }
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
  }
  return records.map((record) => inquiryFromRecord(record, stages.get(record.id)));
}

const inflight = new WeakMap();

async function writeIntakeInquiries(db, options) {
  const incoming = await loadIntakeInquiries(options);
  if (incoming.length) {
    await db.batch(incoming.map((row) => db.statement(
      `INSERT INTO inquiries (id, source, receivedAt, data, isRead, isStarred, status)
       VALUES (?, 'intake', ?, ?, 0, 0, 'inbox')
       ON CONFLICT(id) DO UPDATE SET receivedAt=excluded.receivedAt, data=excluded.data`,
      [row.id, row.receivedAt || new Date().toISOString(), JSON.stringify(row.data)],
    )));
  }
  return { imported: incoming.length };
}

export function syncIntakeInquiries(db, options) {
  const running = inflight.get(db);
  if (running) return running;
  const job = writeIntakeInquiries(db, options).finally(() => { if (inflight.get(db) === job) inflight.delete(db); });
  inflight.set(db, job);
  return job;
}

const toInquiry = (row) => {
  const data = JSON.parse(row.data);
  const message = { id: `${row.id}:1`, from: data.from, fromEmail: data.fromEmail, body: data.body, date: row.receivedAt };
  return {
    id: row.id,
    from: data.from,
    fromEmail: data.fromEmail,
    subject: data.subject,
    preview: data.preview,
    body: data.body,
    stage: data.stage || "",
    // Rebuild from the saved answers so a new submission always opens as the quote chat.
    chat: row.source === "intake" && data.values ? chatFromRecord({ values: data.values }) : (Array.isArray(data.chat) ? data.chat : []),
    date: row.receivedAt,
    isRead: Number(row.isRead) === 1,
    isStarred: Number(row.isStarred) === 1,
    labels: [row.source],
    status: row.status === "archive" ? "archive" : "inbox",
    thread: { messages: [message] },
  };
};

export async function listInquiries(db) {
  return (await db.all("SELECT id, source, receivedAt, data, isRead, isStarred, status FROM inquiries ORDER BY receivedAt DESC")).map(toInquiry);
}

export async function updateInquiry(db, id, patch) {
  const sets = [];
  const args = [];
  if (patch.isRead !== undefined) { sets.push("isRead=?"); args.push(patch.isRead ? 1 : 0); }
  if (patch.isStarred !== undefined) { sets.push("isStarred=?"); args.push(patch.isStarred ? 1 : 0); }
  if (patch.status !== undefined) { sets.push("status=?"); args.push(patch.status); }
  if (!sets.length) return false;
  args.push(id);
  return (await db.run(`UPDATE inquiries SET ${sets.join(", ")} WHERE id=?`, ...args)).rowsAffected === 1;
}

export function startInquiryRefresh(storeSource) {
  if (!process.env.INTAKE_API_KEY) return;
  const run = async () => {
    try { await syncIntakeInquiries((await storeSource).db); }
    catch (error) { console.error("Intake sync failed:", error.message); }
  };
  run();
  const timer = setInterval(run, REFRESH_MS);
  timer.unref?.();
}
