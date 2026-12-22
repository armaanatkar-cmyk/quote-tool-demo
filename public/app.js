import {questionText} from '/project-questions.js';
import {fillSlopeHeights} from '/layout-model.js';
import { approvalCard, feedbackHtml, changePlace } from "/whatsapp-approval.js";
import { measuredLayoutHtml, viewsFigure, getCurrentView, UNIT_MM } from "/measured-layout.js";
import { quoteTable, cad, QUOTE_BUBBLES, REFRESH_BUBBLE, pricesOld } from "/quote-table.js";
import {
  setAgentState as updateAgentState,
  renderMessageAvatars,
} from "/agent-ui.js";
import { sourceUsage, readableExcerpt } from "/quote-notes.js";
import { preparePhoto } from "/prepare-photo.js";
let whatsappConfig={enabled:false}, whatsappApproval=null, whatsappApprovalChat=null;
// The reviewer's “Necesita cambios” reply, once they have said what to change on WhatsApp.
const approvalDrafts=new Map();
let currentRequestId = null, currentAbort = null, stopRequested = false;
const SEND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>';
const STOP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /></svg>';
const $ = (s) => document.querySelector(s);
// Leave enough scroll space for the last message as the floating composer grows.
const composerArea = $(".composer-area");
let composerHeight = 0;
new ResizeObserver(() => {
  const height = composerArea.offsetHeight;
  if (height === composerHeight) return;
  composerHeight = height;
  $("main").style.setProperty("--composer-height", `${height}px`);
}).observe(composerArea);

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) =>
  n === null || n === undefined
    ? "Not set"
    : new Intl.NumberFormat("en-CA", {
        style: "currency",
        currency: "CAD",
      }).format(n);
const range = (a, b, suffix = "") =>
  a === b ? `${a}${suffix}` : `${a}–${b}${suffix}`;
const safeUrl = (url) => {
  try {
    const u = new URL(url);
    return ["https:", "http:"].includes(u.protocol) ? esc(u.href) : "#";
  } catch {
    return "#";
  }
};
const seenMessages = new Set();
const questionDrafts = new Map();
let pendingPhotos=[];
let photoProcessing=false;
let chats = [],
  active = null,
  pending = false,
  failed = null;
let savedBusinessCosts = {};
let profile = { businessName: '', preferredSuppliers: [], setupDismissed: false };
let jobsInfo = { jobs: [], calibration: null };
// What the app has learned from the owner's own hour and price changes (see src/learning.mjs).
let learningInfo = { enabled: true, summary: [], items: [] };
let currentStatus = "Checking your project";
function signIn() {
  location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  return new Promise(() => {});
}
// Reads an error from any response, including non-JSON ones from the host (timeouts, size limits).
async function responseError(r) {
  if (r.status === 401) return signIn();
  const body = await r.json().catch(() => null);
  return new Error(body?.error || (r.status === 413 ? "That upload is too large. Try fewer or smaller photos." : "Something went wrong. Please try again."));
}
async function api(path, options = {}) {
  let r;
  try {
    r = await fetch(path, { ...options, headers: { "Content-Type": "application/json", ...options.headers } });
  } catch { throw new Error("Can’t reach the server. Check your connection and try again."); }
  if (!r.ok) throw await responseError(r);
  return r.json();
}
function setAgentState(next) {
  updateAgentState(next);
  const activity = $("#thread .agent-inline-status");
  if (activity) activity.textContent = next.label;
}
function syncAgent() {
  syncSendButton();
 $('#prompt').placeholder=active?.messages.some(m=>m.quote)?'Ask a question or describe a change…':'Message DemoShop…';
  $("#thread").setAttribute("aria-busy", String(pending));
  const latest = active?.messages.findLast((m) => m.role === "assistant");
  if (pending) {
    setAgentState({
      state: "streaming",
      label:
        {
          "Checking project details": "Understanding your project",
          "Planning source research": "Planning the research",
          "Scrapling is reading source pages": "Checking supplier pages",
          "Building the estimate": "Preparing your estimate",
          "Jev is checking the draft": "Reviewing hours and quantities",
        }[currentStatus] ??
        (/Matching.*offers/.test(currentStatus)
          ? "Comparing products and prices"
          : currentStatus),
      detail: "Working through the details of your project.",
    });
    return;
  }
  if (failed || latest?.error) {
    setAgentState({
      state: "error",
      label: "This needs another try",
      detail: "Check the message in your conversation, then retry.",
    });
    return;
  }
  if ($("#prompt").value.trim() || !latest) {
    setAgentState({
      state: "idle",
      label: "Ready when you are",
      detail: "Tell us what you want to build.",
    });
    return;
  }
  const label =
    latest.stage === "clarify"
      ? "A few details to confirm"
      : latest.stage === "ready"
        ? "Your project details are ready"
        : latest.quote
          ? "Your draft is prepared"
          : "Response complete";
  const detail =
    latest.stage === "clarify"
      ? "Answer what you know in the fields above."
      : latest.stage === "ready"
        ? "Choose Generate quote to start the research."
        : latest.quote
          ? "Review the materials, hours and notes before sending."
          : "Ask a follow-up whenever you’re ready.";
  setAgentState({ state: "done", label, detail });
}
let toastTimer;
function toast(message) {
  // A newer message keeps its own full four seconds.
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").style.display = "block";
  toastTimer = setTimeout(() => ($("#toast").style.display = "none"), 4000);
}
function nav() {
  $("#chat-list").innerHTML = chats.length
    ? chats
        .map(
          (c) =>
            `<button data-chat="${esc(c.id)}" class="${active?.id === c.id ? "active" : ""}" ${pending ? "disabled" : ""}>${esc(c.title)}</button>`,
        )
        .join("")
    : '<p class="small">Your saved estimates will appear here.</p>';
  $("#new-chat").disabled = pending;
  $("#chat-title").textContent = active?.title ?? "New estimate";
}
const welcome = () =>
  setupCardHtml() + `<section class="welcome"><div class="welcome-title"><h1>Let’s work out your next project.</h1></div><p>Tell us what you want to build, or add a photo. We’ll ask a few questions, then estimate the cost.</p><div class="examples"><button class="example" data-example="Estimate a 12 ft wide by 8 ft high wood slat accent wall in Burnaby. Include a clear finish and installation."><img src="/brand/accent-wall.webp" alt="DemoShop accent wall" width="60" height="60"><span>Wood slat accent wall<small>12 × 8 ft · clear finish · Burnaby</small></span><span aria-hidden="true">↗</span></button><button class="example" data-example="Estimate a 10 ft built-in media wall in Vancouver with lower cabinets, open shelves and a painted finish. Ceiling height is 8 ft."><img src="/brand/built-in.webp" alt="DemoShop built-in cabinetry" width="60" height="60"><span>Built-in media wall<small>10 ft · cabinets & shelves · painted finish</small></span><span aria-hidden="true">↗</span></button><button class="example" data-example="I’m planning to rebuild a staircase. Help me work out the details before pricing it."><img src="/brand/staircase.webp" alt="DemoShop walnut staircase" width="60" height="60"><span>Staircase rebuild<small>Size, steps, materials & railing</small></span><span aria-hidden="true">↗</span></button></div><p class="welcome-note">Supplier prices and estimates are labelled. Quotes learn from the jobs you record.</p></section>`;

const costsMissing=()=>['hourlyRate','wastePercent','marginPercent'].some(k=>savedBusinessCosts?.[k]==null);
function setupCardHtml(){
 if(!costsMissing() || profile.setupDismissed)return '';
 const field=(name,label,hint,max)=>`<label>${label}<input name="${name}" type="number" min="0" max="${max}" step="0.01" value="${esc(savedBusinessCosts?.[name]??'')}" placeholder="${hint}"></label>`;
 return `<form class="setup-card" data-setup-form><div><h2>Set your business costs once</h2><p>Save your hourly rate, waste and profit. New quotes will use them. You can change them later.</p></div><div class="setup-fields">${savedBusinessCosts?.crewRates?`<p>Two-person crew: lead $${esc(savedBusinessCosts.crewRates.lead)}/h + helper $${esc(savedBusinessCosts.crewRates.helper)}/h, including employer costs.<input type="hidden" name="hourlyRate" value="${esc(savedBusinessCosts.hourlyRate)}"></p>`:field('hourlyRate','Labour rate / hour (CAD)','Typical: 65–95',100000)}${field('wastePercent','Material waste (%)','Typical: 8–12',100)}${field('marginPercent','Profit margin (%)','Typical: 15–25',95)}</div><div class="setup-actions"><button type="button" class="text-button" data-setup-typical>Fill typical starting values</button><button type="button" class="text-button" data-setup-skip>Skip for now</button><button type="submit" class="details-send">Save costs</button></div><small>Typical values are starting points for Greater Vancouver, not your actual costs. Edit them to match your business.</small></form>`;
}
// Remember which main quote sections the user opened so a re-render (new data, saved settings) keeps them open.
const openSections = new Set();
document.addEventListener('toggle', (event) => {
 const key = event.target instanceof HTMLDetailsElement ? event.target.dataset.section : null;
 if (!key) return;
 if (event.target.open) openSections.add(key); else openSections.delete(key);
}, true);
const section = (messageId, name) => `data-section="${esc(messageId)}:${name}" ${openSections.has(`${messageId}:${name}`) ? 'open' : ''}`;
function jobFormHtml(q,m,latest){
 if(q.demo || !latest)return '';
 const done=jobsInfo.jobs.find(j=>j.messageId===m.id);
 if(done)return `<div class="job-recorded">Job recorded: ${done.actual.hours!=null?`${done.actual.hours} h actual (estimated ${range(done.estimate.hoursLow,done.estimate.hoursHigh)} h)`:''}${done.actual.materials!=null?` · materials ${money(done.actual.materials)}`:''}${done.actual.finalPrice!=null?` · charged ${money(done.actual.finalPrice)}`:''}</div>`;
 return `<details class="job-record"><summary>Job finished? Record the actual results</summary><form data-job-form="${esc(m.id)}"><p>Future estimates learn from these. Fill in what you know.</p><div class="setup-fields"><label>Actual worker-hours<input name="actualHours" type="number" min="0.1" max="100000" step="any" placeholder="e.g. 30"></label><label>Actual material cost (CAD)<input name="actualMaterials" type="number" min="0" max="10000000" step="0.01" placeholder="e.g. 640"></label><label>Final price charged (CAD)<input name="finalPrice" type="number" min="0" max="100000000" step="0.01" placeholder="e.g. 4800"></label></div><details class="task-actuals"><summary>Record hours and crew by task</summary><p>Worker-hours are the total for everyone. Crew size and elapsed days are recorded separately.</p>${q.labor.map((r,i)=>`<fieldset data-task-actual="${esc(r.task)}" data-task-index="${i}"><legend>${esc(r.task)}</legend><div class="setup-fields"><label>Task worker-hours for ${esc(r.task)}<input name="task-hours-${i}" type="number" min="0.1" max="100000" step="any"></label><label>Crew size for ${esc(r.task)}<input name="task-crew-${i}" type="number" min="1" max="100" step="1"></label><label>Elapsed days for ${esc(r.task)} (optional)<input name="task-days-${i}" type="number" min="0.1" max="10000" step="any"></label></div></fieldset>`).join('')}</details><label>Notes<input name="notes" maxlength="600" placeholder="What took longer or cost more?"></label><button type="submit" class="details-send">Save results</button></form></details>`;
}
// A dated store price list (Sample Lumber) is shown by its list date, not as a page that was just read.
const priceListDate = (source) => new Date(source.fetchedAt).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const priceListNoteHtml = (list) => list ? `<p class="small price-list-first"><strong>${esc(list.supplier)}</strong> (${esc(list.region)}) is always checked first, using its price list of ${esc(new Date(`${list.date}T12:00:00Z`).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }))} (${list.products} products). ${list.fresh ? "" : `<strong>This list is more than ${list.validDays} days old, so it is not being used: send a new price list.</strong> `}Other stores are searched only for what it does not carry.</p>` : "";
function sourceCard(source, q) {
  const usage = sourceUsage(source, q);
  const rows = [...usage.materials, ...usage.labor];
  let domain = "Saved source";
  try { domain = new URL(source.url).hostname.replace(/^www\./, ""); } catch {}
  const excerpts = [
    ...new Set(rows.map((r) => readableExcerpt(r.excerpt)).filter(Boolean)),
  ];
  return `<article class="evidence-card"><div class="evidence-heading"><span>${usage.materials.length ? "Material price" : usage.labor.length ? "Working hours" : "Other information"}</span><small>${source.priceList ? `Price list of ${esc(priceListDate(source))}` : `Checked ${esc(new Date(source.fetchedAt).toLocaleDateString("en-CA"))}`}</small></div><h4><a href="${safeUrl(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title.replace(/\s+/g, " ").trim())} ↗</a></h4><small>${esc(domain)}</small>${rows.length ? `<p class="used-for">Used for</p><ul>${usage.materials.map((r) => `<li>${esc(r.item)}<span>${r.unitPrice === null ? "Price not confirmed" : "Unit price: " + money(r.unitPrice) + " CAD"}${r.stale ? " · needs refreshing" : ""}</span></li>`).join("")}${usage.labor.map((r) => `<li>${esc(r.task)}<span>Hours from another job · check that the work is similar</span></li>`).join("")}</ul>` : "<p>Read for information only. These prices and hours are not used in the quote.</p>"}${excerpts.map((text) => `<details class="evidence-excerpt"><summary>Read the relevant passage</summary><blockquote>${esc(text)}</blockquote></details>`).join("")}${source.offers?.length ? `<details class="product-options"><summary>Product options & listed prices (${source.offers.length})</summary><p>Supplier listings, not all included in this quote. Confirm the size and finish.</p>${offersHtml(source)}</details>` : ""}<a class="visit-source" href="${safeUrl(source.url)}" target="_blank" rel="noopener noreferrer">Open original page ↗</a></article>`;
}
function sourcesHtml(m) {
  const index = active?.messages.indexOf(m) ?? -1;
  const q =
    m.quote ??
    active?.messages.slice(0, index).findLast((message) => message.quote)
      ?.quote;
  const sources = m.sources ?? [];
  const used = sources.filter((s) => sourceUsage(s, q).used);
  const background = sources.filter((s) => !sourceUsage(s, q).used);
  return `<details class="source-guide"><summary>Sources & price checks <span>${used.length} linked · ${background.length} background</span></summary><div class="source-guide-body"><p class="source-intro">Supplier prices and supporting sources.</p>${used.map((s) => sourceCard(s, q)).join("")}${!used.length ? '<p class="source-empty">No prices or hours are linked to a source yet.</p>' : ""}${background.length ? `<details class="background-sources"><summary>Other pages checked (${background.length})</summary>${background.map((s) => sourceCard(s, q)).join("")}</details>` : ""}${m.researchErrors?.length ? '<p class="source-gap">Some pages could not be read. Missing prices stay unconfirmed.</p>' : ""}</div></details>`;
}
function offersHtml(source) {
  return (source.offers ?? [])
    .map(
      (offer) =>
        `<div class="source-offer"><a href="${safeUrl(offer.url)}" target="_blank" rel="noopener noreferrer">${esc(offer.name)} ↗</a><span>${esc(offer.currency)} ${esc(offer.price.toFixed(2))}${/outofstock|soldout|discontinued|preorder|backorder/i.test(offer.availability ?? "") ? " · unavailable" : ""}</span><button ${/outofstock|soldout|discontinued|preorder|backorder/i.test(offer.availability ?? "") ? "disabled" : ""} class="text-button" data-offer="${esc(offer.url)}" data-name="${esc(offer.name)}">Use this product</button></div>`,
    )
    .join("");
}
function taxFieldsHtml(p={}){
 const mode=p.bcTaxMode??'installed',registration=p.gstRegistration??'unknown';
 return `<div data-tax-fields><label>Job type<select name="mode"><option value="installed" ${mode==='installed'?'selected':''}>Installed carpentry</option><option value="goods" ${mode==='goods'?'selected':''}>Goods only / movable items</option><option value="custom" ${mode==='custom'?'selected':''}>Custom tax rate</option></select></label><label>GST registration<select name="registration"><option value="unknown" ${registration==='unknown'?'selected':''}>Not confirmed</option><option value="registered" ${registration==='registered'?'selected':''}>Registered</option><option value="not_registered" ${registration==='not_registered'?'selected':''}>Not registered</option></select></label><label class="quote-checkbox" data-material-tax ${mode!=='installed'?'hidden':''}><input type="checkbox" name="pstIncluded" ${p.materialPricesIncludePst?'checked':''}><span>Material prices already include PST</span></label><label data-custom-tax ${mode!=='custom'?'hidden':''}>Custom rate (%)<input type="number" name="rate" min="0" max="100" step="any" ${mode==='custom'?'required':''} value="${p.taxPercent??''}"></label></div>`;
}
function readTaxFields(form){
 const d=new FormData(form),mode=d.get('mode'),registration=d.get('registration');
 const taxPercent=mode==='custom'?(d.get('rate')===''?null:Number(d.get('rate'))):registration==='not_registered'?(mode==='goods'?7:0):(mode==='goods'?12:5);
 if(mode==='custom' && taxPercent===null)throw Error('Enter the custom tax rate.');
 return {bcTaxMode:mode,gstRegistration:registration,materialPricesIncludePst:d.has('pstIncluded'),taxPercent,taxConfirmed:registration!=='unknown'};
}
// The quote is a short table. Materials, hours, sources and assumptions are questions to the agent, answered in chat.
const fmt = (n) => cad(n, Number.isInteger(n) ? 0 : 2);
function quoteStatus(q, t) {
  if (q.demo) return 'Sample prices only. Not for customers.';
  const notes = [];
  if (t.price === null) notes.push('I can’t total this yet. Ask what to double-check, or tell me the missing price or hours.');
  else if (pricesOld(q)) notes.push('Some supplier prices are over a day old. Refresh them before you send this.');
  if (q.learning?.applied?.length) notes.push(`Using what you taught me: ${q.learning.applied.map((a) => a.text).join('; ')}.`);
  return notes.join(' ');
}
function quoteHtml(q, m) {
  const newest = active.messages.findLast((row) => row.quote)?.id === m.id, latest = newest && !q.demo;
  const t = quoteTable(q);
  const row = (label, detail, amount, cls = '') => `<tr class="${cls}"><th scope="row">${esc(label)}${detail ? `<small>${esc(detail)}</small>` : ''}</th><td>${amount === null ? '—' : cls ? fmt(amount) : dollars(amount)}</td></tr>`;
  const tax = t.tax.tax === null ? row('Tax', 'Tell me the rate, for example “tax is 5%”', null) : row(t.taxLabel, t.taxAssumed ? 'GST registration not confirmed' : '', t.tax.tax, 'qtax');
  const back = newest ? (q.demo ? m.demoOf : active.messages.slice(0, active.messages.indexOf(m)).findLast((r) => r.quote)?.id) : null;
  const status = quoteStatus(q, t);
  return `<section class="qcard ${q.demo ? 'is-demo' : ''}" aria-label="Quote for ${esc(q.title)}">
 <header class="qcard-head"><div><h2>${esc(q.title)}</h2><small>${esc(q.location)} · CAD</small></div><span class="draft">${q.demo ? 'Demo' : q.fixedPrice ? 'Fixed price' : latest ? 'Draft' : 'Earlier draft'}</span></header>
 <table class="qtable"><tbody>${t.rows.map((r) => row(r.label, r.detail, r.amount)).join('')}${row('Price before tax', '', t.price, 'qtotal')}${t.price === null ? '' : tax}${t.tax.after === null ? '' : row('Total with tax', '', t.tax.after, 'qtotal')}</tbody></table>
 ${status ? `<p class="qstatus">${esc(status)}</p>` : ''}
 ${newest ? `<div class="qfoot">${latest ? `<a class="qbtn" href="/print/${esc(active.id)}/${esc(m.id)}" target="_blank" rel="noopener">Customer PDF</a><button type="button" class="qbtn" data-confirm-quote="${esc(m.id)}" title="Saves the approved hours and prices so future quotes learn from them." ${pending || q.confirmation ? 'disabled' : ''}>${q.confirmation ? 'Quote confirmed' : 'Confirm quote'}</button>` : ''}${back ? `<button type="button" class="qbtn" data-restore="${esc(back)}" data-current="${esc(m.id)}" ${pending ? 'disabled' : ''}>${q.demo ? 'Return to real quote' : 'Undo last change'}</button>` : ''}</div>${jobFormHtml(q, m, latest)}` : ''}
 </section>`;
}
// Lists the agent sends back for "Show the materials" and the other questions.
function listingHtml(l) {
  const note = (r) => (r.notes ?? (r.note ? [r.note] : [])).map((n) => `<small>${esc(n)}</small>`).join('');
  const cell = (r, text) => (r.href ? `<a href="${safeUrl(r.href)}" target="_blank" rel="noopener noreferrer">${esc(text)} ↗</a>` : esc(text));
  if (l.groups) {
    const body = l.groups.filter((g) => g.items?.length).map((g) => `<div class="check-group"><h4>${esc(g.title)}</h4><ul>${g.items.map((item) => `<li>${item.name ? `<strong>${esc(item.name)}</strong>` : ''}${item.href ? `<a href="${safeUrl(item.href)}" target="_blank" rel="noopener noreferrer">${esc(item.text)} ↗</a>` : `<span>${esc(item.text)}</span>`}</li>`).join('')}</ul></div>`).join('');
    return `<section class="listing"><h3>${esc(l.title)}</h3>${body}${l.foot ? `<p class="qstatus">${esc(l.foot)}</p>` : ''}</section>`;
  }
  const body = l.head
    ? `<div class="listing-scroll"><table class="qtable"><thead><tr>${l.head.map((h, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${l.rows.map((r) => `<tr>${r.cells.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${cell(r, c)}${note(r)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`
    : `<ul>${l.rows.map((r) => `<li>${esc(r.cells[0])}${note(r)}</li>`).join('')}</ul>`;
  return `<section class="listing"><h3>${esc(l.title)}</h3>${body}${l.foot ? `<p class="qstatus">${esc(l.foot)}</p>` : ''}</section>`;
}
// After a reference photo, offer one clear place for a measured sketch, right in the conversation.
const SKETCH_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M9.5 20v-5h5v5"/><path d="M3 4.5h4M5 3v3"/></svg>';
let sketchUploading=false;
function sketchDropHtml(m){
 if(pending||m.role!=='assistant'||!m.photoAnalysis||m.photoAnalysis.measuredLayout||m.measurementLayout)return '';
 const latest=active?.messages.findLast(row=>row.role==='assistant'&&!row.error);
 if(latest?.id!==m.id||active.messages.some(row=>row.measurementLayout)||sessionStorage.getItem('sketch-skip:'+m.id)==='yes')return '';
 return `<section class="sketch-drop" aria-label="Add a dimension sketch"><div class="sketch-zone${sketchUploading?' is-busy':''}" role="button" tabindex="0" data-sketch-zone aria-describedby="sketch-help-${esc(m.id)}" ${sketchUploading?'aria-busy="true"':''}><span class="sketch-icon">${SKETCH_ICON}</span><span class="sketch-copy"><strong>${sketchUploading?'Reading your sketch…':'Have a sketch with measurements?'}</strong><span id="sketch-help-${esc(m.id)}">${sketchUploading?'Turning your numbers into a measured layout.':'Drop an image here or choose a file.'}</span></span><span class="sketch-formats">${sketchUploading?'<span class="sketch-spinner" aria-hidden="true"></span>':'JPEG · PNG · WebP'}</span></div><input type="file" accept="image/jpeg,image/png,image/webp" data-sketch-input hidden><div class="sketch-foot"><button type="button" class="text-button" data-sketch-skip="${esc(m.id)}" ${sketchUploading?'disabled':''}>I don’t have one</button></div></section>`;
}
async function sendSketch(file){
 if(!file||pending||sketchUploading)return;
 sketchUploading=true;render();
 try{
  const photo=await preparePhoto(file,{maxSide:2000});
  photo.name=('dimension-sketch-'+photo.name).slice(0,120);
  sketchUploading=false;
  submit('Here’s my dimension sketch with the measurements.',false,undefined,undefined,[photo]);
 }catch(error){sketchUploading=false;render();toast(error.message||'Could not read this sketch. Try a JPEG or PNG.');}
}
const dollars=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',maximumFractionDigits:0}).format(n);
function chatEstimateHtml(estimate){
 if(!estimate || estimate.kind!=='planning')return '';
 const span=r=>range(dollars(r.low),dollars(r.high));
 const total=estimate.total.likely!=null?`<div class="chat-estimate-total"><dt>Most likely total</dt><dd>${dollars(estimate.total.likely)} <span>(${span(estimate.total)})</span></dd></div>`:`<div class="chat-estimate-total"><dt>Total</dt><dd>${span(estimate.total)}</dd></div>`;
 const rows=[['Materials','materials'],['Labour','labor'],['Overhead','overhead'],['Waste','waste'],['Profit','profit']].map(([label,key])=>`<div><dt>${label}</dt><dd>${span(estimate[key])}</dd></div>`).join('');
 const r=estimate.rates;
 return `<details class="chat-estimate"><summary>Breakdown & assumptions</summary><dl>${total}${rows}</dl><ul>${estimate.assumptions.map(t=>`<li>${esc(t)}</li>`).join('')}</ul><p>Assumed rates: labour ${range(dollars(r.hourlyRate.low),dollars(r.hourlyRate.high))}/hr · overhead ${range(dollars(r.overheadPerHour.low),dollars(r.overheadPerHour.high))}/hr · waste ${range(r.wastePercent.low,r.wastePercent.high,'%')} · margin ${range(r.marginPercent.low,r.marginPercent.high,'%')}. Your saved quote is unchanged.</p></details>`;
}
// The sketch stays where its drawing first appeared; every later question or answer follows underneath it.
const WORKSHOP_NOTE=/^I’ve updated the design in the workshop\. Use these design sizes\.$/;
function conversationQuote(m){
 const html=quoteHtml(m.quote,m);
 if(active.messages.findLast(row=>row.quote)?.id===m.id)return html;
 const price=quoteTable(m.quote).price;
 return `<details class="quote-history" ${section(m.id,'history')}><summary>Earlier quote${price===null?'':' · '+fmt(price)}</summary>${html}</details>`;
}
function renderMessage(m) {
  if(m.options||m.stage==='options')return '';
  if (m.role === "user"&&WORKSHOP_NOTE.test(m.text??'')&&!m.photos?.length)return '';
  if (m.role === "user")
    return `<article class="message user"><div class="user-text">${esc(m.text)}${m.photos?.length?`<div class="message-photos">${m.photos.map(photo=>`<img src="data:${photo.mediaType};base64,${photo.data}" alt="${esc(photo.name)}" loading="lazy">`).join('')}</div>`:''}</div></article>`;
  const hasDraft=m.measurementLayout&&(layoutDrafts.has(m.measurementLayout.id)||sessionStorage.getItem('layout-draft:'+m.measurementLayout.id));
  const newest=active?.messages.findLast(row=>row.measurementLayout),anchor=active?.messages.findLast(row=>row.role==='assistant'&&row.stage==='layout'&&row.measurementLayout)??active?.messages.find(row=>row.role==='assistant'&&row.measurementLayout)??newest,latestLayout=anchor?.id===m.id;
  const copy=m.error?m.text:m.stage==='clarify'&&m.questions?.length?questionText(m.questions,{layout:hasDraft?draftLayout(m.measurementLayout.layout,layoutDraft(m.measurementLayout)):m.measurementLayout?.layout,analysis:m.photoAnalysis,confirmed:Boolean(m.measurementLayout?.confirmed&&!hasDraft)}):m.stage==='layout'?(latestLayout?(/Tell me in chat/.test(m.text??'')||m.layoutReply?m.text:'Here’s your layout.'):''):m.stage==='ready'&&/^(Your project details are ready|Project details reviewed|We can continue)/.test(m.text)?'':m.text;
  // Questions about a drawing belong under it. A round the person has since replaced by editing the drawing in the workshop is hidden, so the chat never stacks repeated questions.
  const asking=!m.error&&m.stage==='clarify'&&m.questions?.length>0,after=active?.messages.slice(active.messages.indexOf(m)+1)??[],reply=after.find(row=>row.role==='assistant'&&!row.error);
  const superseded=asking&&!latestLayout&&/^I’ve updated the design in the workshop/.test(after[0]?.text??'')&&reply?.stage==='clarify'&&Boolean(reply.measurementLayout);
  const shown=newest?.measurementLayout,shownDraft=shown&&(layoutDrafts.has(shown.id)||sessionStorage.getItem('layout-draft:'+shown.id));
  const sketch=latestLayout&&shown?measuredLayoutHtml(shownDraft?{...shown,layout:draftLayout(shown.layout,layoutDraft(shown)),confirmed:false}:shown):'';
  const below=asking&&latestLayout,copyHtml=`<div class="message-copy ${m.error ? "error" : ""}${below?' is-questions':''}">${esc(superseded?'':copy)}</div>`;
  if(superseded&&!m.quote)return '';
  return `<article class="message assistant" aria-label="DemoShop assistant"><div class="assistant-content">${below?'':copyHtml}${chatEstimateHtml(m.projectEstimate)}${sketchDropHtml(m)}${sketch}${below?copyHtml:''}${m.listing?listingHtml(m.listing):''}${m.quote ? conversationQuote(m) : ""}${!m.quote && (m.sources?.length || m.researchErrors?.length) ? sourcesHtml(m) : ""}</div></article>`;
}
function askLabels(q) {
  return [...Object.entries(QUOTE_BUBBLES).filter(([key]) => key !== 'checks' || q.checks?.length || q.accuracy?.issues?.length).map(([, label]) => label), ...(pricesOld(q) ? [REFRESH_BUBBLE] : [])];
}
function renderAskBar() {
  $('#ask-chips')?.remove();
  const message = (active?.messages ?? []).findLast((m) => m.quote && !m.quote.demo);
  if (!message) return;
  const buttons = askLabels(message.quote).map((label) => `<button type="button" class="qchip" data-ask="${esc(label)}" ${pending ? 'disabled' : ''}>${esc(label)}</button>`).join('');
  $('#composer').insertAdjacentHTML('beforebegin', `<div id="ask-chips" class="ask-chips" role="group" aria-label="Ask about this quote">${buttons}</div>`);
}
function render() {
  nav();
  // Preserve the interactive panel and its listeners before rebuilding the chat.
  $(".composer-area").prepend($("#quick-details"));
  renderAskBar();
  // Messages that render to nothing (a note the editor sends for you, a question round that was replaced) take no place in the thread.
  const rendered=(active?.messages??[]).map(message=>({message,html:renderMessage(message)})).filter(row=>row.html);
  $("#thread").innerHTML = active?.messages.length
    ? rendered.map(row=>row.html).join("")
    : welcome();
  rendered.forEach((row,index)=>{if(row.message.id)$("#thread").children[index].dataset.messageId=row.message.id;});
  for (const message of active?.messages ?? []) {
    if (message.id && !seenMessages.has(message.id)) {
      const index = rendered.findIndex(row=>row.message===message);
      if(index>=0)$("#thread").children[index]?.classList.add("message-enter");
      seenMessages.add(message.id);
    }
  }
  if (pending && active?.messages.length) {
    $("#thread").insertAdjacentHTML(
      "beforeend",
      '<article class="message assistant pending-answer" aria-label="DemoShop assistant"><span class="message-orb" data-message-orb data-live="true"></span><div class="assistant-content"><div class="agent-inline-status" role="status" aria-live="polite"></div></div></article>',
    );
  }
  renderMessageAvatars([
    ...$("#thread").querySelectorAll("[data-message-orb]"),
  ]);
  renderPhotoPreviews();
  renderQuestions();
  syncAgent();
}
function questionContext() {
  const message = active?.messages.findLast(
    (m) => m.role === "assistant" && !m.error,
  );
  const workflow=active?.messages.findLast(m=>m.role==='assistant' && !m.error && ['layout','clarify','ready','quoted'].includes(m.stage));
  const resume=message?.stage==='explanation' && message.measurementLayout?.confirmed && workflow?.stage!=='quoted';
  return {
    key: message?.id,
    questions: message?.questions ?? [],
    stage: resume?'resume-intake':message?.stage,
    summary: message?.summary ?? "",
    intakeMode: message?.intakeMode,
    measurementLayout:message?.measurementLayout,
  };
}
// Dropdown questions offer "Other…", which opens a text box for any answer.
const OTHER = "__other";
const otherAnswers = new Set();
const questionSteps=new Map();
function persistQuestion(key){sessionStorage.setItem('intake:'+key,JSON.stringify({values:questionDrafts.get(key)??{},step:questionSteps.get(key)??0}));}
function questionField(q,i,key,values){
 const label=/^Please clarify:/i.test(q.label)?/height/i.test(q.label)?'What do the two height numbers on the sketch refer to?':/width/i.test(q.label)?'How wide are the left and centre sections?':q.label.replace(/^Please clarify:\s*/i,''):q.label;
 const options=[...new Set(q.options)],custom=otherAnswers.has(`${key}:${i}`)||(options.length>0&&Boolean(values[i])&&!options.includes(values[i])&&values[i]!=='Not sure');
 const input=`<label class="question-answer"><span class="sr-only">${esc(label)}</span><textarea data-question="${i}" rows="2" maxlength="500" aria-label="${esc(custom?'Your answer: '+label:label)}" placeholder="Type your answer…">${esc(values[i]??'')}</textarea></label>`;
 if(!options.length)return `<h3>${esc(label)}</h3>${input}`;
 return `<h3 id="intake-question">${esc(label)}</h3><div class="question-choices" role="group" aria-labelledby="intake-question">${options.map((value,n)=>`<button type="button" data-question-choice="${esc(value)}" data-question-index="${i}" aria-pressed="${!custom&&values[i]===value}"><span>${n+1}</span>${esc(value)}</button>`).join('')}<button type="button" data-question-custom="${i}" aria-pressed="${custom}"><span>✎</span>Custom answer</button></div>${custom?input:''}`;
}
// Measurements the person types into the layout review, kept per layout until confirmed.
const layoutDrafts=new Map();
function refreshLayoutPreview(review){
 const section=[...document.querySelectorAll('#thread .measured-layout')].at(-1);if(!section)return;
 const layout=draftLayout(review.layout,layoutDraft(review));
 section.querySelector('.ml-views').innerHTML=viewsFigure(layout,getCurrentView());
 const temp=document.createElement('div');temp.innerHTML=measuredLayoutHtml({...review,layout});
 section.querySelector('.ml-table-wrap')?.replaceWith(temp.querySelector('.ml-table-wrap'));
 const message=active?.messages.findLast(m=>m.role==='assistant'&&!m.error);if(message?.questions?.length){const copy=[...document.querySelectorAll('#thread .message.assistant:not(.pending-answer)')].at(-1)?.querySelector('.message-copy');if(copy)copy.textContent=questionText(message.questions,{layout,analysis:message.photoAnalysis,confirmed:false});}
}

const LAYOUT_UNITS=['in','ft','cm','mm'];
const toUnit=(n,from,to)=>n==null||from===to?n:Math.round(n*UNIT_MM[from]/UNIT_MM[to]*100)/100;
function structureKey(parts,unit){
 const to=(n,from)=>n==null?null:Math.round(n*UNIT_MM[from]/UNIT_MM[unit]*100)/100;
 return JSON.stringify(parts.map(p=>({label:p.label,kind:p.kind??null,inQuote:p.inQuote??null,group:p.group??null,handles:p.handles===false?false:true,sides:p.sides??null,hidden:p.hidden??null,spacing:to(p.spacing,p.unit),x:to(p.x,p.unit),y:to(p.y,p.unit),z:to(p.z,p.unit),nudge:p.nudge?{x:to(p.nudge.x,p.unit),y:to(p.nudge.y,p.unit)}:null,shifts:(p.shifts??[]).map(s=>({name:s.name,x:to(s.x,p.unit),y:to(s.y,p.unit),z:to(s.z,p.unit)})),place:(p.place??[]).map(r=>[r.rel,r.ref??null,r.gap==null?null:to(r.gap,p.unit)])})));
}
function layoutDraft(review){
 if(layoutDrafts.has(review.id))return layoutDrafts.get(review.id);
 try{const saved=JSON.parse(sessionStorage.getItem('layout-draft:'+review.id));if(saved&&saved.parts.length===review.layout.parts.length){layoutDrafts.set(review.id,saved);return saved;}}catch{}
 const l=review.layout,unit=l.overall.unit;
 return {unit,overall:{width:l.overall.width,height:l.overall.height,depth:l.overall.depth},parts:l.parts.map(p=>({width:toUnit(p.width,p.unit,unit),height:toUnit(p.height,p.unit,unit),depth:toUnit(p.depth,p.unit,unit),quantity:p.quantity,fronts:p.fronts??null,stack:p.stack?.map(f=>({kind:f.kind,height:toUnit(f.height??null,p.unit,unit)}))??null,slope:p.slope??'none',lowHeight:toUnit(p.lowHeight??null,p.unit,unit),slopeRun:toUnit(p.slopeRun??null,p.unit,unit)}))};
}
// Draft values merged into the layout, for drawing while the person types.
const draftLayout=(l,draft)=>fillSlopeHeights({...l,overall:{...draft.overall,unit:draft.unit},parts:l.parts.map((part,i)=>{const d=draft.parts[i],next={label:part.label,width:d.width,height:d.height,depth:d.depth,quantity:d.quantity,unit:draft.unit,fronts:d.fronts?.kind?d.fronts:null};if(d.stack)next.stack=d.stack;if(d.shelves!=null)next.shelves=d.shelves;if(d.slope!=='none'){next.slope=d.slope;next.lowHeight=d.lowHeight;if(d.slopeRun!=null&&d.slope!=='continue')next.slopeRun=d.slopeRun;}else next.slope='none';const composed=withComposition(next,part,draft.unit,d);if(d.construct)composed.construct=d.construct;return composed;})});
// What a whole-wall part is and where it sits, carried into the draft's unit.
function withComposition(next,part,unit,draft={}){
 for(const key of ['kind','inQuote','group','construct','interior'])if(part[key]!==undefined)next[key]=part[key];
 if(part.handles===false)next.handles=false;
 if(part.sides)next.sides=part.sides;
 if(part.hidden)next.hidden=part.hidden;
 // A shelf count typed in the workshop (or cleared back to typical) wins over the saved one.
 if(!('shelves' in draft)&&part.shelves!=null)next.shelves=part.shelves;
 for(const key of ['x','y','z','spacing'])if(part[key]!=null)next[key]=toUnit(part[key],part.unit,unit);
 if(part.nudge)next.nudge={...(part.nudge.x!=null?{x:toUnit(part.nudge.x,part.unit,unit)}:{}),...(part.nudge.y!=null?{y:toUnit(part.nudge.y,part.unit,unit)}:{})};
 if(part.shifts)next.shifts=part.shifts.map(s=>({name:s.name,...(s.x!=null?{x:toUnit(s.x,part.unit,unit)}:{}),...(s.y!=null?{y:toUnit(s.y,part.unit,unit)}:{}),...(s.z!=null?{z:toUnit(s.z,part.unit,unit)}:{})}));
 if(part.place)next.place=part.place.map(r=>r.gap==null?r:{...r,gap:toUnit(r.gap,part.unit,unit)});
 return next;
}
// Every panel above the composer can be minimized to a slim bar and reopened, per panel.
const minimizedPanels=new Set();
const CHEVRON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
function mountPanel(panel,html,title,id){
  const min=minimizedPanels.has(id);
  panel.dataset.panel=id;panel.dataset.panelTitle=title;
  panel.classList.toggle('is-min',min);
  panel.innerHTML=`<button type="button" class="panel-toggle" data-panel-toggle aria-expanded="${!min}" aria-controls="panel-body" aria-label="Minimize panel" title="Minimize" ${min?'tabindex="-1"':''}>${CHEVRON}</button><div class="panel-mini"><div class="panel-clip"><button type="button" class="panel-mini-bar" data-panel-toggle aria-expanded="${!min}" aria-controls="panel-body" ${min?'':'tabindex="-1"'}><span class="panel-mini-title">${esc(title)}</span><span class="panel-mini-show">Show ${CHEVRON}</span></button></div></div><div class="panel-body" id="panel-body" ${min?'inert':''}><div class="panel-clip"><div class="panel-content">${html}</div></div></div>`;
}
function togglePanel(minimize){
  const panel=$('#quick-details'),id=panel.dataset.panel;if(!id)return;
  minimize??=!minimizedPanels.has(id);
  if(minimize)minimizedPanels.add(id);else minimizedPanels.delete(id);
  // Flip classes in place, without re-rendering, so the height change animates.
  panel.classList.toggle('is-min',minimize);
  panel.querySelector('.panel-body').inert=minimize;
  for(const button of panel.querySelectorAll('[data-panel-toggle]'))button.setAttribute('aria-expanded',String(!minimize));
  panel.querySelector('.panel-toggle').tabIndex=minimize?-1:0;
  panel.querySelector('.panel-mini-bar').tabIndex=minimize?0:-1;
  (minimize?panel.querySelector('.panel-mini-bar'):panel.querySelector('.panel-toggle')).focus({preventScroll:true});
}
function renderQuestions() {
  const { key, questions, stage, summary, intakeMode, measurementLayout } = questionContext();
  const panel = $("#quick-details");
  // The panel floats above the composer, over the end of the chat, and can be folded away.
  if(panel.parentElement!==$(".composer-area"))$(".composer-area").prepend(panel);
  panel.classList.remove("is-inline");
  panel.hidden = pending || stage==='clarify' || (!questions.length && !["ready","layout","resume-intake"].includes(stage));
  if (panel.hidden) {
    panel.innerHTML = "";
    delete panel.dataset.panel;
    return;
  }
  if(!questionDrafts.has(key)){try{const saved=JSON.parse(sessionStorage.getItem('intake:'+key));if(saved){questionDrafts.set(key,saved.values??{});questionSteps.set(key,saved.step??0);}}catch{}}
  if(stage==='resume-intake'){
    mountPanel(panel,`<h3>Continue project review</h3><p>Your drawing is reviewed. Continue with any remaining details before WhatsApp approval and pricing.</p><button type="button" class="details-send" data-resume-intake="${esc(measurementLayout.id)}">Continue with this drawing</button>`,'Continue project review',`${key}:resume`);
    return;
  }
  if(stage==='layout'){
    mountPanel(panel,`<button type="button" class="details-send" data-confirm-layout="${esc(measurementLayout.id)}">Confirm layout</button>`,'Review layout',`${key}:layout`);refreshLayoutPreview(measurementLayout);
    return;
  }
  if (stage === "ready") {
    const approval=whatsappApprovalChat===active.id?whatsappApproval:null;
    const feedback=reviewerFeedback();
    const title=whatsappConfig.enabled?`Review with ${whatsappConfig.name||'reviewer'}${approval?.state==='approved'&&approval.messageId===key?' · Approved':approval?.state==='pending'&&approval.messageId===key?' · Waiting for reply':''}`:'Ready to quote';
    // Extra details are optional and folded away, so they never become a separate step.
    const sent=approval?.messageId===key&&['pending','sending','approved'].includes(approval.state);
    const notes=sessionStorage.getItem(`intake-extra-notes:${key}`)??'';
    const extra=intakeMode==='dynamic'&&!sent?`<details class="extra-details"${notes?' open':''}><summary>Add something we missed</summary><form data-intake-extra><textarea name="extraDetails" aria-label="Additional project details" maxlength="2000" rows="2" placeholder="Hidden drawers, hardware, finishes, anything that changes the work">${esc(notes)}</textarea><button type="submit" class="details-send">Add to project</button></form></details>`:'';
    mountPanel(panel,(whatsappConfig.enabled?'':`<h3>Ready to quote</h3>${summary?`<p class="scope-summary is-short">${esc(summary)}</p>`:''}`)+(whatsappConfig.enabled?'':extra)+`${whatsappConfig.enabled?approvalCard({chatId:active.id,message:active.messages.findLast(m=>m.id===key),config:whatsappConfig,approval,draft:approvalDrafts.get(key)}):'<button type="button" class="details-send" id="generate-quote">Generate quote</button>'}${whatsappConfig.enabled?extra:''}`,title,`${key}:ready`);
    markFeedback();
    return;
  }
  const values=questionDrafts.get(key)??{},step=Math.min(questionSteps.get(key)??0,questions.length-1);
  const last=step===questions.length-1;
  panel.dataset.panel=`${key}:questions`;panel.classList.remove('is-min');
  panel.innerHTML=`<form id="details-form" class="chat-question"><div class="question-progress">${questions.length>1?`${step+1} of ${questions.length}`:''}</div>${questionField(questions[step],step,key,values)}<div class="question-actions">${step>0?'<button type="button" class="text-button" data-question-back>Back</button>':''}<button type="button" class="text-button" data-question-skip>Not sure</button>${!last?`<button type="button" class="text-button" data-question-finish ${!Object.values(values).some(v=>v.trim())?'disabled':''}>Skip remaining</button>`:''}<button type="submit" class="details-send" ${values[step]?.trim()?'':'disabled'}>${last?'Send details':'Next'}</button></div></form>`;
}
function nextQuestion(){const {key,questions}=questionContext(),step=questionSteps.get(key)??0;if(step<questions.length-1){questionSteps.set(key,step+1);persistQuestion(key);renderQuestions();$('#quick-details textarea')?.focus({preventScroll:true});}else sendComposer(true);}

// The current approval when the reviewer asked for changes on this exact design and said what they are.
function reviewerFeedback(){
  if(!active||whatsappApprovalChat!==active.id)return null;
  const a=whatsappApproval,{key}=questionContext();
  return a?.state==='rejected'&&a.messageId===key&&a.feedback?.messages?.length?a:null;
}
function feedbackChangesText(approval){
  const f=approval.feedback,parts=questionContext().measurementLayout?.layout.parts??[];
  return f.analysis?.changes?.length?f.analysis.changes.map(c=>`- ${changePlace(c,parts)}: ${c.request}`).join('\n'):f.messages.map(m=>`- “${m.text}”`).join('\n');
}
// Highlights what the reviewer asked to change: drawing rows in the conversation, editor fields and hours.
function markFeedback(){
  for(const el of document.querySelectorAll('.wa-flag'))el.classList.remove('wa-flag');
  const approval=reviewerFeedback(),changes=approval?.feedback.analysis?.changes??[];
  if(!changes.length)return;
  const layouts=[...document.querySelectorAll('#thread .measured-layout')],layout=layouts.at(-1);
  for(const c of changes){
    if(c.part!=null)layout?.querySelector(`tr[data-part="${c.part}"]`)?.classList.add('wa-flag');
    if(c.field==='hours')for(const input of document.querySelectorAll('#quick-details .wa-hours input'))input.classList.add('wa-flag');

  }
}
function startFeedbackEdit(){
  const approval=reviewerFeedback();if(!approval)return;
  $('#feedback-dialog')?.close();
  const changes=approval.feedback.analysis?.changes??[];
  const {measurementLayout}=questionContext();
  if(changes.length&&changes.every(c=>c.field==='hours')){renderQuestions();const hours=$('#quick-details .wa-hours input');hours?.scrollIntoView({block:'center',behavior:'smooth'});hours?.focus({preventScroll:true});return;}
  if(!measurementLayout||!changes.length){
    // Without a measured drawing, the assistant updates the design from the requested changes in chat.
    $('#prompt').value=`Please update the design with ${whatsappConfig.name||'the reviewer'}’s requested changes:\n${feedbackChangesText(approval)}`;
    $('#prompt').dispatchEvent(new Event('input',{bubbles:true}));$('#prompt').focus();return;
  }
  launchWorkshop(Math.max(0,(changes[0]?.part??1)-1),feedbackChangesText(approval));
}
function openFeedbackDialog(approval){
  let dialog=$('#feedback-dialog');
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='feedback-dialog';dialog.className='feedback-dialog';dialog.setAttribute('aria-labelledby','feedback-title');
    document.body.append(dialog);
    dialog.addEventListener('click',e=>{
      if(e.target===dialog||e.target.closest('[data-feedback-close]'))dialog.close();
      else if(e.target.closest('[data-feedback-edit]'))startFeedbackEdit();
    });
  }
  const name=whatsappConfig.name||'Your reviewer';
  const parts=questionContext().measurementLayout?.layout.parts??[];
  dialog.innerHTML=`<div class="dialog-title feedback-title"><div><p class="ml-eyebrow">WhatsApp reply</p><h2 id="feedback-title">${esc(name)} asked for changes</h2></div><button type="button" class="icon-button" data-feedback-close aria-label="Close">×</button></div>${feedbackHtml(approval.feedback,name,false,parts)}<div class="feedback-dialog-actions"><button type="button" class="text-button" data-feedback-close>Later</button><button type="button" class="details-send" data-feedback-edit>Make these changes</button></div>`;
  if(!dialog.open)dialog.showModal();
}
// Shows the reviewer's changes once per reply, as soon as they are read and summarized.

function confirmLayout(id){
  if(pendingPhotos.length || photoProcessing || $('#prompt').value.trim()){toast('Send your corrections or updated sketch before confirming this layout.');return;}
  const {measurementLayout}=questionContext();
  if(!measurementLayout||measurementLayout.id!==id)return;
  const draft=layoutDrafts.has(id)?layoutDraft(measurementLayout):null;
  const edits=draft&&{unit:draft.unit,overall:draft.overall,parts:draft.parts.map(p=>({width:p.width,height:p.height,depth:p.depth,quantity:p.quantity,fronts:p.fronts&&p.fronts.kind?p.fronts:null,stack:p.stack??null,slope:p.slope,...(p.slopeRun!=null&&p.slope!=='continue'?{slopeRun:p.slopeRun}:{}),...(p.slope!=='none'?{lowHeight:p.lowHeight}:{})}))};
  submit(edits?'I’ve checked and filled in the measurements. Please continue.':'I’ve reviewed the measured layout. Please continue.',false,undefined,undefined,[],id,edits);
}
// At the ready step, "ok" or "generate" means press the next button, not another round with the assistant.
const GO_AHEAD=/^(ok(ay)?|k|yes|yep|yeah|sure|go( ahead)?|continue|proceed|do it|sounds good|looks good|gen(erate)?( (it|the quote|a quote|quote))?|ok,? generate( (it|the quote))?|make (it|the quote|a quote|an? estimate)|create (the )?quote)[.! ]*$/i;
function handleGoAhead(text){
  const {stage,intakeMode,key}=questionContext();
  if(stage!=='ready'||!GO_AHEAD.test(text)||pendingPhotos.length)return false;
  const generate=$('#generate-quote');
  if(generate && !generate.hidden){$('#prompt').value='';generate.click();return true;}
  const send=$('#quick-details .wa-send');
  if(send){$('#prompt').value='';send.scrollIntoView({block:'nearest',behavior:'smooth'});$('#quick-details [name=hoursLow]')?.focus();toast(`Send the design to ${whatsappConfig.name||'your reviewer'} for approval first.`);return true;}
  return false;
}
function sendComposer(detailsOnly = false, continueWithUnknowns = false) {
  const { key, questions } = questionContext();
  const values = detailsOnly?(questionDrafts.get(key)??{}):{};
  const answers = questions
    .map((q, i) =>
      values[i]?.trim() ? `${q.label}: ${values[i].trim()}` : null,
    )
    .filter(Boolean);
  const typed = $("#prompt").value.trim();
  if (detailsOnly && !answers.length) return;
  const extraNotes=$("#quick-details [name=extraDetails]")?.value.trim();
  const text = [
    typed,
    continueWithUnknowns ? "Continue to project review with unanswered details left unknown." : "",
    extraNotes?"Additional project details to include before quoting: "+extraNotes:"",
    answers.length
      ? "Use these project details:\n" + answers.map((a) => "- " + a).join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  if (text.length > 6000) {
    toast("Please shorten your message before sending these details.");
    return;
  }
  if(photoProcessing){toast('Please wait for the photos to finish loading.');return;}
  if(!detailsOnly && !answers.length && !extraNotes && handleGoAhead(typed))return;
  submit(text || (pendingPhotos.length?'Help me estimate the carpentry work shown in these photos.':''),false,undefined,undefined,[...pendingPhotos]);
}
$("#quick-details").oninput = (e) => {
  const approvalForm=e.target.closest('form[data-whatsapp-send]');
  if(approvalForm){const lo=Number(approvalForm.elements.hoursLow.value),hi=Number(approvalForm.elements.hoursHigh.value),hint=approvalForm.querySelector('[data-crew-hint]');if(hint)hint.textContent=lo>0&&hi>=lo?`${Math.round(lo/2*100)/100}${hi!==lo?'–'+Math.round(hi/2*100)/100:''} h each`:'';approvalDrafts.set(approvalForm.dataset.whatsappSend,{low:approvalForm.elements.hoursLow.value,high:approvalForm.elements.hoursHigh.value});const generate=$('#generate-quote');if(generate)generate.hidden=true;return;}
  if(e.target.matches('[name=extraDetails]')){const {key}=questionContext();sessionStorage.setItem(`intake-extra-notes:${key}`,e.target.value);return;}
  const input = e.target.closest("[data-question]");
  if (!input) return;
  const { key } = questionContext();
  const values = questionDrafts.get(key) ?? {};
  const index = input.dataset.question, otherKey = `${key}:${index}`;
  if (input.tagName === "SELECT") {
    const wasOther = otherAnswers.has(otherKey);
    if (input.value === OTHER) {
      if (!wasOther) {
        otherAnswers.add(otherKey);
        values[index] = "";
        questionDrafts.set(key, values);persistQuestion(key);
        renderQuestions();
        $(`#quick-details [data-other][data-question="${index}"]`)?.focus();
      }
      return;
    }
    otherAnswers.delete(otherKey);
    values[index] = input.value;
    questionDrafts.set(key, values);persistQuestion(key);
    if (wasOther) renderQuestions();
  } else {
    values[index] = input.value;
    questionDrafts.set(key, values);persistQuestion(key);
  }
  const next=$("#quick-details .details-send");if(next)next.disabled=!(values[questionSteps.get(key)??0]?.trim());const finish=$('[data-question-finish]');if(finish)finish.disabled=!Object.values(values).some(v=>v.trim());
};
$("#quick-details").onchange = $("#quick-details").oninput;
$("#quick-details").addEventListener("keydown",e=>{if(e.key==="Escape"&&$('#quick-details .panel-body')&&!e.target.closest("select")&&!$("#quick-details").classList.contains("is-min")){e.preventDefault();togglePanel(true);}});
$("#quick-details").onsubmit = async (e) => {
  if(e.target.id==='details-form'){e.preventDefault();nextQuestion();return;}
  if(e.target.matches('[data-whatsapp-send]')){
    e.preventDefault();const form=e.target;if(!form.reportValidity())return;
    if($('#quick-details [name=extraDetails]')?.value.trim()){toast('Add your extra details to the project first, or clear them.');$('#quick-details [name=extraDetails]').focus();return;}
    const button=form.querySelector('button[type=submit]');button.disabled=true;
    try{const result=await api(`/api/chats/${active.id}/approval`,{method:'POST',body:JSON.stringify({messageId:form.dataset.whatsappSend,hoursLow:Number(form.elements.hoursLow.value),hoursHigh:Number(form.elements.hoursHigh.value),requestId:crypto.randomUUID(),reviewed:true})});whatsappApproval=result.approval;whatsappApprovalChat=active.id;renderQuestions();}
    catch(error){form.querySelector('[data-whatsapp-error]').textContent=error.message;button.disabled=false;}
    return;
  }
  if(e.target.matches('[data-intake-extra]')){
    e.preventDefault();const {key}=questionContext();
    // "No", "nothing" and similar mean there is nothing to add, not a new project detail.
    const raw=e.target.elements.extraDetails.value.trim();
    const notes=/^(no+|nope|none|nothing( else)?|n\/?a|all good|that'?s (it|all)|no thanks?)[.! ]*$/i.test(raw)?'':raw;
    sessionStorage.removeItem(`intake-extra-notes:${key}`);
    if(notes)submit('Additional project details to include before quoting: '+notes);
    else renderQuestions();
    return;
  }
  if(e.target.matches("[data-accuracy-form],[data-simple-question]"))return;
  e.preventDefault();
  sendComposer(true);
};
$("#quick-details").onclick = (e) => {
  const choice=e.target.closest('[data-question-choice]'),custom=e.target.closest('[data-question-custom]');
  if(choice||custom){const {key}=questionContext(),index=Number(choice?.dataset.questionIndex??custom.dataset.questionCustom),values=questionDrafts.get(key)??{};
   if(choice){otherAnswers.delete(`${key}:${index}`);values[index]=choice.dataset.questionChoice;}
   else{otherAnswers.add(`${key}:${index}`);values[index]='';}
   questionDrafts.set(key,values);persistQuestion(key);renderQuestions();if(custom)$('#quick-details textarea')?.focus();return;
  }
  if(e.target.closest('[data-question-back]')){const {key}=questionContext();questionSteps.set(key,Math.max(0,(questionSteps.get(key)??0)-1));persistQuestion(key);renderQuestions();return;}
  if(e.target.closest('[data-question-skip]')){const {key}=questionContext(),i=questionSteps.get(key)??0,values=questionDrafts.get(key)??{};values[i]='Not sure';questionDrafts.set(key,values);persistQuestion(key);nextQuestion();return;}
  if(e.target.closest('[data-question-finish]')){sendComposer(true);return;}

  const resume=e.target.closest('[data-resume-intake]');
  if(resume){if(pendingPhotos.length||photoProcessing){toast('Send your updated image first.');return;}submit($('#prompt').value.trim()||'Continue reviewing this drawing and ask about any remaining project details.',false,undefined,undefined,[],resume.dataset.resumeIntake);return;}
  if(e.target.closest('[data-feedback-edit]')){startFeedbackEdit();return;}
  if(e.target.closest('[data-feedback-open]')){const approval=reviewerFeedback();if(approval)openFeedbackDialog(approval);return;}
  const confirm=e.target.closest('[data-confirm-layout]');
  if(confirm){e.preventDefault();confirmLayout(confirm.dataset.confirmLayout);return;}
  if(e.target.closest('[data-layout-sketch]')){if(!pending)$('#photo-input').click();return;}
  const { key } = questionContext();
  const skip=e.target.closest('[data-whatsapp-skip]');
  if(skip){
    if(pending)return;
    if(pendingPhotos.length || photoProcessing){toast('Send your photos first so we can review them.');return;}
    const form=skip.closest('.whatsapp-approval')?.querySelector('form[data-whatsapp-send]');
    const hoursLow=Number(form?.elements.hoursLow.value),hoursHigh=Number(form?.elements.hoursHigh.value);
    if(!(hoursLow>0)||!(hoursHigh>=hoursLow)){toast('Enter the total worker-hours first.');form?.elements.hoursLow.focus();return;}
    submit(`Generate the quote without WhatsApp review, using ${hoursLow}–${hoursHigh} total worker-hours.`, true, undefined, undefined, [], undefined, undefined, {hoursLow,hoursHigh});
    return;
  }
  if (e.target.closest("#generate-quote")) {
    if(pendingPhotos.length || photoProcessing){toast('Send your photos first so we can review them.');return;}
    submit("Generate the quote using the project details above.", true);
    return;
  }
  if (e.target.closest("[data-panel-toggle]")) { togglePanel(); return; }
  if (e.target.closest("[data-details-unsure]")) {
    const { key, questions } = questionContext();
    const values = { ...(questionDrafts.get(key) ?? {}) };
    questions.forEach((q, i) => { if (!values[i]?.trim()) values[i] = 'Not sure'; });
    questionDrafts.set(key, values);persistQuestion(key);
    sendComposer(true, true);
    return;
  }
};
let restoringScroll=false,saveScrollFrame=0;
const scrollKey=id=>'demoshop:chat-position:'+id;
function saveChatPosition(){
 if(!active?.id||restoringScroll)return;
 const area=$('#scroll-area'),top=area.getBoundingClientRect().top;
 const messages=[...$('#thread').children].filter(el=>el.dataset.messageId);
 const anchor=messages.find(el=>el.getBoundingClientRect().bottom>top);
 const snapshot={top:area.scrollTop,anchor:anchor?{id:anchor.dataset.messageId,offset:anchor.getBoundingClientRect().top-top}:null,
  sections:messages.map(el=>({id:el.dataset.messageId,open:[...el.querySelectorAll('details')].flatMap((detail,index)=>detail.open?[index]:[])}))};
 try{sessionStorage.setItem(scrollKey(active.id),JSON.stringify(snapshot));}catch{}
}
function readChatPosition(id){
 try{const value=JSON.parse(sessionStorage.getItem(scrollKey(id)));return value&&Number.isFinite(value.top)&&Array.isArray(value.sections)?value:null;}catch{return null;}
}
function restoreChatPosition(snapshot){
 const area=$('#scroll-area'),messages=[...$('#thread').children];
 for(const saved of snapshot?.sections??[]){
  const message=messages.find(el=>el.dataset.messageId===saved.id);
  message?.querySelectorAll('details').forEach((detail,index)=>{detail.open=saved.open.includes(index);});
 }
 const anchor=messages.find(el=>el.dataset.messageId===snapshot?.anchor?.id);
 const top=anchor?area.scrollTop+anchor.getBoundingClientRect().top-area.getBoundingClientRect().top-snapshot.anchor.offset:snapshot?.top??area.scrollHeight;
 area.scrollTo({top,behavior:'instant'});
}
$('#scroll-area').addEventListener('scroll',()=>{
 if(restoringScroll||saveScrollFrame)return;
 saveScrollFrame=requestAnimationFrame(()=>{saveScrollFrame=0;saveChatPosition();});
},{passive:true});
document.addEventListener('toggle',()=>{if(!restoringScroll)saveChatPosition();},true);
window.addEventListener('pagehide',saveChatPosition);
if('scrollRestoration' in history)history.scrollRestoration='manual';
function scrollDown() {
  $("#scroll-area").scrollTop = $("#scroll-area").scrollHeight;
}
async function waitForEstimate(requestId) {
  // A dropped stream does not mean the saved job failed. Reconnect to its status.
  currentStatus = "Reconnecting to your estimate";
  syncAgent();
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    let response;
    try { response = await fetch(`/api/estimate-requests/${requestId}`, { signal: AbortSignal.timeout(5000) }); }
    catch { continue; }
    if (response.status === 401) await signIn();
    if (response.status === 404) throw Error("The request wasn’t saved. Please try again.");
    if (!response.ok) continue;
    const job = await response.json();
    if (job.state === "failed") throw Error(job.error);
    if (job.state === "completed") return;
    currentStatus = "Your estimate is still running";
    syncAgent();
  }
  throw Error("Your estimate is taking longer than expected. Reopen this conversation to check its progress.");
}
async function reconnectEstimate(id, requestId) {
  pending = true;
  currentRequestId = requestId;
  stopRequested = false;
  render();
  syncSendButton();
  try {
    await waitForEstimate(requestId);
    active = await api(`/api/chats/${id}`);
    chats = await api("/api/chats");
  } catch (error) { if (error.message !== "Stopped.") toast(error.message); try { active = await api(`/api/chats/${id}`); } catch {} }
  finally { pending = false; currentRequestId = null; stopRequested = false; render(); syncSendButton(); scrollDown(); }
}
async function openChat(id) {
  if(pending || photoProcessing)return;
  saveChatPosition();
  const snapshot=readChatPosition(id),area=$('#scroll-area');
  restoringScroll=true;area.classList.add('restoring-chat');
  try{
    pendingPhotos=[];
    active = await api(`/api/chats/${id}`);
    for (const m of active.messages) seenMessages.add(m.id);
    // Lock the message box as soon as a running estimate is known, before images finish loading.
    if (active.pendingRequest) { pending = true; currentRequestId = active.pendingRequest.id; }
    render();
    syncSendButton();
    history.replaceState(null, '', `?chat=${id}`);
    document.body.classList.remove('nav-open');
    syncSidebar();
    // Set open sections before loading images, then settle layout before showing the saved spot.
    restoreChatPosition(snapshot);
    await Promise.all([document.fonts.ready,...[...$('#thread').querySelectorAll('img')].map(img=>{img.loading='eager';return img.decode().catch(()=>{});})]);
    restoreChatPosition(snapshot);
  }finally{
    area.classList.remove('restoring-chat');restoringScroll=false;
  }
  if (active.pendingRequest) await reconnectEstimate(id, active.pendingRequest.id);
}
async function fresh() {
  if (pending || photoProcessing) return;
  saveChatPosition();
  active = null;
  pendingPhotos=[];
  failed = null;
  history.replaceState(null, "", location.pathname);
  render();
  document.body.classList.remove("nav-open");
  syncSidebar();
  $("#prompt").focus();
}
// Stop button: the send arrow turns into a square while the model works, like Cursor.
function syncSendButton() {
  const button = $("#send");
  const stoppable = pending && Boolean(currentRequestId) && !stopRequested;
  button.classList.toggle("is-stop", stoppable);
  button.setAttribute("aria-label", stoppable ? "Stop" : "Send message");
  button.title = stoppable ? "Stop (Esc)" : "";
  button.innerHTML = stoppable ? STOP_ICON : SEND_ICON;
  button.disabled = pending && !stoppable;
}
async function stopEstimate() {
  if (!pending || !currentRequestId || stopRequested) return;
  stopRequested = true;
  const requestId = currentRequestId;
  currentStatus = "Stopping";
  syncAgent();
  currentAbort?.abort();
  // The server may not have saved the request yet when Stop is pressed; try a few times.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(`/api/estimate-requests/${requestId}/stop`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (response.ok && (await response.json()).stopped) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
}
async function submit(text, generateQuote = false, revision = undefined, proposedRevision = undefined, photos = [], layoutConfirmation = undefined, layoutEdits = undefined, skipApproval = undefined, layoutReplacement = undefined) {
  if (pending || !text.trim()) return;
  pending = true;
  failed = null;
  currentStatus = generateQuote
    ? "Preparing your quote"
    : "Checking your project";
  syncAgent();
  const requestId = crypto.randomUUID();
  currentRequestId = requestId;
  currentAbort = new AbortController();
  stopRequested = false;
  let submitted = false;
  let receivedError = false;
  try {
    if (!active) {
      active = await api("/api/chats", { method: "POST" });
      chats.unshift(active);
      history.replaceState(null, "", `?chat=${active.id}`);
    }
    active.messages.push({
      id: crypto.randomUUID(),
      role: "user",
      text,
      photos,
    });
    if(photos.length)pendingPhotos=[];
    $("#prompt").value = "";
    render();
    syncSendButton();
    scrollDown();
    submitted = true;
    const review=questionContext().measurementLayout;
    const design=review&&!layoutConfirmation&&!generateQuote&&!photos.length&&layoutDrafts.has(review.id)?layoutDraft(review):null;
    const designContext=design?{layoutId:review.id,edits:{unit:design.unit,overall:design.overall,parts:design.parts.map(p=>({...(p.construct?{construct:p.construct}:{}),width:p.width,height:p.height,depth:p.depth,quantity:p.quantity,fronts:p.fronts?.kind?p.fronts:null,stack:p.stack??null,slope:p.slope,...(p.slope!=='none'?{lowHeight:p.lowHeight??null}:{}),...(p.slopeRun!=null&&p.slope!=='continue'?{slopeRun:p.slopeRun}:{})}))}}:undefined;
    const response = await fetch(`/api/chats/${active.id}/messages`, {
      method: "POST",
      signal: currentAbort.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, text, designContext, generateQuote, revision, proposedRevision, photos, layoutConfirmation, layoutEdits: layoutConfirmation ? layoutEdits ?? undefined : undefined, layoutReplacement: layoutConfirmation ? layoutReplacement ?? undefined : undefined, skipApproval }),
    });
    if (!response.ok) { receivedError = true; throw await responseError(response); }
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === "status") {
          currentStatus = event.status;
          syncAgent();
        }
        if (event.type === "message") {
          finished = true;
        }
        if (event.type === "error") { receivedError = true; throw new Error(event.error); }
      }
    }
    if (!finished)
      throw new Error(
        "The connection ended before the estimate finished. Your conversation is saved.",
      );
    active = await api(`/api/chats/${active.id}`);
    for (const message of active.messages)
      if (message.role === "user") seenMessages.add(message.id);
    chats = await api("/api/chats");
  } catch (e) {
    if (stopRequested) {
      // Stopped on purpose: no error, the typed text comes back so it can be edited and resent.
      if (!$("#prompt").value && !photos.length) $("#prompt").value = text;
      try {
        active = await api(`/api/chats/${active.id}`);
        chats = await api("/api/chats");
      } catch {}
      return;
    }
    if (submitted && !receivedError) {
      try {
        await waitForEstimate(requestId);
        active = await api(`/api/chats/${active.id}`);
        chats = await api("/api/chats");
        return;
      } catch (reconnectError) { e = reconnectError; }
    }
    failed = { text, generateQuote, revision, proposedRevision, photos, layoutConfirmation, layoutEdits, skipApproval, layoutReplacement };
    toast(e.message);
    if (active)
      try {
        active = await api(`/api/chats/${active.id}`);
      } catch {}
  } finally {
    pending = false;
    currentRequestId = null;
    currentAbort = null;
    stopRequested = false;
    render();
    syncSendButton();
    if (failed) {
      $("#thread").insertAdjacentHTML(
        "beforeend",
        '<div class="error">The estimate did not finish.<button class="text-button retry" id="retry">Retry last message</button></div>',
      );
      $("#retry").onclick = () => {
        submit(failed.text, failed.generateQuote, failed.revision, failed.proposedRevision, failed.photos, failed.layoutConfirmation, failed.layoutEdits, failed.skipApproval, failed.layoutReplacement);
      };
    }
    scrollDown();
    $("#prompt").focus();
  }
}
function renderPhotoPreviews(){
 const area=$('#photo-previews');area.hidden=!pendingPhotos.length && !photoProcessing;
 area.innerHTML=pendingPhotos.map((photo,i)=>`<div class="photo-preview"><img src="data:${photo.mediaType};base64,${photo.data}" alt="${esc(photo.name)}"><button type="button" class="text-button" data-remove-photo="${i}" aria-label="Remove photo ${i+1}" ${pending?'disabled':''}>Remove</button></div>`).join('')+(photoProcessing?'<small role="status">Preparing photos…</small>':'');
 $('#add-photos').disabled=pending || photoProcessing || pendingPhotos.length>=3;
 $('#photo-input').disabled=pending || photoProcessing;
}
async function addPhotos(files){
 if(pending || photoProcessing)return;
 const list=[...files];if(!list.length)return;
 const remaining=3-pendingPhotos.length;
 if(list.length>remaining)toast('You can attach up to 3 photos per message.');
 photoProcessing=true;renderPhotoPreviews();
 try{for(const file of list.slice(0,remaining)){
   try{pendingPhotos.push(await preparePhoto(file));}catch(error){toast(error.message || 'Could not read this photo. Try JPEG or PNG.');}
 }}finally{photoProcessing=false;renderPhotoPreviews();$('#photo-input').value='';}
}
$('#add-photos').onclick=()=>$('#photo-input').click();
$('#photo-input').onchange=e=>addPhotos(e.target.files);
$('#photo-previews').onclick=e=>{const button=e.target.closest('[data-remove-photo]');if(button && !pending){pendingPhotos.splice(Number(button.dataset.removePhoto),1);renderPhotoPreviews();}};
$('#thread').addEventListener('change',e=>{if(e.target.matches('[data-sketch-input]'))sendSketch(e.target.files[0]);});
$('#thread').addEventListener('keydown',e=>{if(e.target.matches('[data-sketch-zone]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.target.click();}});
for(const type of ['dragenter','dragover'])$('#thread').addEventListener(type,e=>{const zone=e.target.closest('[data-sketch-zone]');if(zone&&e.dataTransfer?.types.includes('Files')){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';zone.classList.add('is-over');$('#composer').classList.remove('photo-drop-active');}});
$('#thread').addEventListener('dragleave',e=>{const zone=e.target.closest('[data-sketch-zone]');if(zone&&!zone.contains(e.relatedTarget))zone.classList.remove('is-over');});
$('#thread').addEventListener('drop',e=>{const zone=e.target.closest('[data-sketch-zone]');if(zone&&e.dataTransfer?.files.length){e.preventDefault();e.stopPropagation();zone.classList.remove('is-over');sendSketch(e.dataTransfer.files[0]);}});
const dropArea=$('main');
for(const event of ['dragenter','dragover'])dropArea.addEventListener(event,e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();$('#composer').classList.add('photo-drop-active');}});
dropArea.addEventListener('dragleave',e=>{if(!dropArea.contains(e.relatedTarget))$('#composer').classList.remove('photo-drop-active');});
dropArea.addEventListener('drop',e=>{if(e.dataTransfer?.files.length){e.preventDefault();$('#composer').classList.remove('photo-drop-active');addPhotos(e.dataTransfer.files);}});
$('#prompt').addEventListener('paste',e=>{if(e.clipboardData?.files.length){e.preventDefault();addPhotos(e.clipboardData.files);}});
$("#composer").onsubmit = (e) => {
  e.preventDefault();
  if (pending) { stopEstimate(); return; }
  sendComposer();
};
$("#prompt").addEventListener("input", syncAgent);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pending && currentRequestId) { e.preventDefault(); stopEstimate(); } });
$("#prompt").onkeydown = (e) => {
  if (e.key === "Enter" && pending) { e.preventDefault(); return; }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendComposer();
  }
};
$("#new-chat").onclick = fresh;
$("#chat-list").onclick = (e) => {
  const b = e.target.closest("[data-chat]");
  if (b) openChat(b.dataset.chat).catch((e) => toast(e.message));
};
const sidebarViewport = matchMedia("(max-width: 640px)");
try {
  document.body.classList.toggle(
    "sidebar-collapsed",
    localStorage.getItem("demoshop.sidebarCollapsed") === "true",
  );
} catch {}
function syncSidebar() {
  const open = sidebarViewport.matches
    ? document.body.classList.contains("nav-open")
    : !document.body.classList.contains("sidebar-collapsed");
  $("#menu").setAttribute("aria-expanded", String(open));
  $("#menu").title = open ? "Hide sidebar" : "Show sidebar";
  $("#sidebar").inert = !open;
  $("#sidebar").setAttribute("aria-hidden", String(!open));
}
$("#menu").onclick = () => {
  if (sidebarViewport.matches) document.body.classList.toggle("nav-open");
  else {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    try {
      localStorage.setItem("demoshop.sidebarCollapsed", String(collapsed));
    } catch {}
  }
  syncSidebar();
};
sidebarViewport.addEventListener("change", () => {
  document.body.classList.remove("nav-open");
  syncSidebar();
});
document.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    sidebarViewport.matches &&
    document.body.classList.contains("nav-open")
  ) {
    document.body.classList.remove("nav-open");
    syncSidebar();
    $("#menu").focus();
  }
});
syncSidebar();
$(".composer-area").addEventListener("click", (e) => {
  const ask = e.target.closest("[data-ask]");
  if (ask && !pending) submit(ask.dataset.ask);
});
$("#thread").onclick = async (e) => {
  const restore=e.target.closest('[data-restore]');
  if(restore && !pending){
    pending=true;restore.disabled=true;
    try{active=await api(`/api/chats/${active.id}/restore`,{method:'POST',body:JSON.stringify({messageId:restore.dataset.restore,currentId:restore.dataset.current})});selected.clear();}
    catch(error){toast(error.message);}finally{pending=false;render();}return;
  }
  const ask=e.target.closest('[data-ask]');
  if(ask&&!pending){submit(ask.dataset.ask);return;}
  const offer = e.target.closest("[data-offer]");
  if (offer) {
    $("#prompt").value =
      `Revise the quote using this exact product variant: ${offer.dataset.name} ${offer.dataset.offer}. Confirm coverage, purchase quantity and the source price.`;
    $("#prompt").focus();
  }
  const sample = e.target.closest("[data-example]");
  if (sample) {
    $("#prompt").value = sample.dataset.example;
    $("#prompt").focus();
    syncAgent();
  }
};

async function saveProfile(next){profile=await api('/api/profile',{method:'PUT',body:JSON.stringify({...profile,...next})});}
async function loadJobs(){try{jobsInfo=await api('/api/jobs');}catch{}try{learningInfo=await api('/api/learning');}catch{}}
$('#thread').addEventListener('submit',async e=>{
 const setup=e.target.closest('form[data-setup-form]');
 if(setup){
  e.preventDefault();if(!setup.reportValidity()||setup.dataset.saving)return;
  setup.dataset.saving='true';
  const values={...savedBusinessCosts,overheadPerHour:savedBusinessCosts?.overheadPerHour??0,...Object.fromEntries(['hourlyRate','wastePercent','marginPercent'].map(k=>[k,setup.elements[k].value===''?null:Number(setup.elements[k].value)]))};
  try{savedBusinessCosts=await api('/api/settings',{method:'PUT',body:JSON.stringify(values)});await saveProfile({setupDismissed:true});toast('Business costs saved. New quotes will use them.');render();}catch(error){toast(error.message);}finally{delete setup.dataset.saving;}
  return;
 }
 if(e.target.matches('[data-accuracy-form],[data-simple-question]'))return;
 const job=e.target.closest('form[data-job-form]');
 if(job){
  e.preventDefault();if(!job.reportValidity()||job.dataset.saving)return;
  const n=k=>job.elements[k].value===''?null:Number(job.elements[k].value);
  const taskActuals=Array.from(job.querySelectorAll('[data-task-actual]')).filter(el=>n('task-hours-'+el.dataset.taskIndex)!==null).map(el=>{const i=el.dataset.taskIndex;return {task:el.dataset.taskActual,hours:n('task-hours-'+i),crewSize:n('task-crew-'+i),days:n('task-days-'+i)};});
  if(taskActuals.some(t=>!t.crewSize)){toast('Enter crew size for each recorded task.');return;}
  job.dataset.saving='true';
  try{const r=await api(`/api/chats/${active.id}/jobs`,{method:'POST',body:JSON.stringify({messageId:job.dataset.jobForm,taskActuals,actualHours:n('actualHours'),actualMaterials:n('actualMaterials'),finalPrice:n('finalPrice'),notes:job.elements.notes.value})});jobsInfo={jobs:r.jobs,calibration:r.calibration};
   const c=r.calibration;toast(c.hoursFactor?`Saved. Future hours adjust ${Math.round((c.hoursFactor-1)*100)}% from ${c.hoursJobs} jobs.`:'Saved. Estimates start adjusting after two comparable recorded jobs.');render();}
  catch(error){toast(error.message);}
  finally{delete job.dataset.saving;}
 }
});
$('#thread').addEventListener('click',async e=>{
 const skip=e.target.closest('[data-sketch-skip]');
 if(skip){sessionStorage.setItem('sketch-skip:'+skip.dataset.sketchSkip,'yes');render();$('#prompt').focus();return;}
 if(e.target.closest('[data-sketch-zone]')){if(!pending&&!sketchUploading)$('#thread [data-sketch-input]')?.click();return;}
 const typical=e.target.closest('[data-setup-typical]');
 if(typical){const f=typical.closest('form');for(const [k,v] of Object.entries({hourlyRate:75,wastePercent:10,marginPercent:20}))if(f.elements[k].value==='')f.elements[k].value=v;toast('Starting values filled. Edit them to match your business, then save.');return;}
 if(e.target.closest('[data-setup-skip]')){await saveProfile({setupDismissed:true}).catch(()=>{});render();return;}

});
function learningHtml(){
 const {enabled,summary,items}=learningInfo;
 return `<section class="learning-panel" aria-label="What I've learned from you"><h3>What I've learned from you</h3>
 <p class="small">When you change hours or a material price on a quote, I remember it. Next time I use your numbers, a little more as you confirm them across jobs. On the same job I use exactly what you set.</p>
 <label class="check"><input type="checkbox" data-learning-toggle ${enabled?'checked':''}> Learn from confirmed quotes</label>
 ${summary.length?`<ul class="learning-summary">${summary.map(r=>`<li><span>${esc(r.text)}</span><small>${esc(r.kind==='material'?'your price':`${r.jobs} job${r.jobs===1?'':'s'} · ${r.confidence}`)}</small></li>`).join('')}</ul>`:`<p class="small">Nothing learned yet. Confirm a quote you are happy with and its approved figures will show up here.</p>`}
 ${items.length?`<details class="learning-items"><summary>${items.length} saved change${items.length===1?'':'s'}</summary><ul>${items.map(i=>`<li${i.paused?' class="is-paused"':''}><span>${esc(i.text)}</span><small>${esc(i.where)} · ${esc(i.from)} · ${esc(i.when)}</small><span class="learning-actions"><button type="button" class="text-button" data-learning-pause="${esc(i.id)}" data-paused="${i.paused?'1':''}">${i.paused?'Use again':'Pause'}</button><button type="button" class="text-button" data-learning-forget="${esc(i.id)}">Forget</button></span></li>`).join('')}</ul><button type="button" class="text-button" data-learning-clear>Forget everything I've learned</button></details>`:''}
 </section>`;
}
function settingsExtraHtml(catalog){
 const suppliers=(catalog?.stores??[]).slice(0,14);
 const ref=catalog?.refresh;
 const c=jobsInfo.calibration;
 const learnedHtml=learningHtml();
 return `<label>Business name (for customer quotes)<input name="businessName" maxlength="80" value="${esc(profile.businessName)}" placeholder="DemoShop"></label>
 <section class="business-tax"><h3>Usual tax setup</h3><p class="small">Used for new projects. You can change tax beside any quote.</p>${taxFieldsHtml(profile.taxDefaults)}</section>
 <fieldset class="supplier-picks"><legend>Preferred stores</legend>${priceListNoteHtml(catalog?.priceList)}<p class="small">Then these stores' matching products are chosen first.</p>${suppliers.map(s=>`<label class="check"><input type="checkbox" name="preferred" value="${esc(s.host)}" ${profile.preferredSuppliers.includes(s.host)?'checked':''}>${esc(s.name)} <small>${s.products} price${s.products===1?'':'s'}</small></label>`).join('')||'<p class="small">No suppliers saved yet.</p>'}</fieldset>
 <div class="settings-status"><strong>Saved prices</strong><p class="small">${catalog?.stats?`${catalog.stats.freshProducts} of ${catalog.stats.products} checked in the last day.`:''} ${ref?`Last refresh ${new Date(ref.finishedAt).toLocaleString('en-CA',{dateStyle:'medium',timeStyle:'short'})}: ${ref.refreshed} pages updated.`:'Refreshes automatically every few hours.'}</p><button type="button" class="text-button" data-refresh-prices>Refresh prices now</button></div>
 ${learnedHtml}
 <div class="settings-status"><strong>Completed jobs</strong><p class="small">${jobsInfo.jobs.length?`${jobsInfo.jobs.length} recorded.${c?.hoursFactor?` Actual hours run ${Math.round((c.hoursFactor-1)*100)}% ${c.hoursFactor>=1?'over':'under'} estimates; new quotes adjust for this.`:' Record two jobs with actual hours to start adjusting estimates.'}`:'None yet. Record actual results at the bottom of a finished quote.'}</p>${jobsInfo.jobs.length?`<ul class="job-list">${jobsInfo.jobs.slice(0,6).map(j=>`<li><span>${esc(j.title)}</span><small>${j.actual.hours!=null?`${j.actual.hours} h vs ${range(j.estimate.hoursLow,j.estimate.hoursHigh)} h`:''}</small><button type="button" class="text-button" data-delete-job="${esc(j.id)}">Remove</button></li>`).join('')}</ul>`:''}</div>`;
}
$('#settings-extra').addEventListener('click',async e=>{
 if(e.target.closest('[data-refresh-prices]')){try{await api('/api/catalog/refresh',{method:'POST'});toast('Refreshing saved prices in the background.');}catch(error){toast(error.message);}return;}
 const refreshSettings=async()=>{const open=$('#settings-extra .learning-items')?.open;$('#settings-extra').innerHTML=settingsExtraHtml(await api('/api/catalog'));if(open){const list=$('#settings-extra .learning-items');if(list)list.open=true;}};
 const pause=e.target.closest('[data-learning-pause]'),forget=e.target.closest('[data-learning-forget]');
 if(pause){try{learningInfo=await api(`/api/learning/${encodeURIComponent(pause.dataset.learningPause)}`,{method:'PATCH',body:JSON.stringify({paused:!pause.dataset.paused})});await refreshSettings();}catch(error){toast(error.message);}return;}
 if(forget){try{learningInfo=await api(`/api/learning/${encodeURIComponent(forget.dataset.learningForget)}`,{method:'DELETE'});await refreshSettings();toast('Forgotten.');}catch(error){toast(error.message);}return;}
 const clear=e.target.closest('[data-learning-clear]');
 if(clear){if(!clear.dataset.armed){clear.dataset.armed='1';clear.textContent='Click again to forget everything (quotes stay as they are)';return;}try{learningInfo=await api('/api/learning',{method:'DELETE'});await refreshSettings();toast('Forgot everything I had learned.');}catch(error){toast(error.message);}return;}
 const del=e.target.closest('[data-delete-job]');
 if(del){try{jobsInfo=await api(`/api/jobs/${del.dataset.deleteJob}`,{method:'DELETE'});$('#settings-extra').innerHTML=settingsExtraHtml(await api('/api/catalog'));}catch(error){toast(error.message);}}
});
$('#settings-extra').addEventListener('change',async e=>{
 if(!e.target.matches('[data-learning-toggle]'))return;
 try{learningInfo=await api('/api/learning',{method:'PUT',body:JSON.stringify({enabled:e.target.checked})});toast(learningInfo.enabled?'I will learn from confirmed quotes.':'Learning is off. Your saved changes are kept but not used.');}catch(error){e.target.checked=!e.target.checked;toast(error.message);}
});
$("#settings-button").onclick = async () => {
  try {
    const [s, catalog] = await Promise.all([api("/api/settings"), api("/api/catalog"), loadJobs()]);
    savedBusinessCosts = s;
    const hourlyControl=$('#settings-form').elements.hourlyRate;
    hourlyControl.type=s.crewRates?'hidden':'number';
    hourlyControl.closest('label').hidden=Boolean(s.crewRates);
    $('#crew-business-info')?.remove();
    if(s.crewRates){const info=document.createElement('p');info.id='crew-business-info';info.textContent=`Two-person crew: lead $${s.crewRates.lead}/h + helper $${s.crewRates.helper}/h including employer costs. Monthly overhead: $${s.monthlyOverhead}. It is spread over the crew's working hours. The helper’s pay is already inside the hourly rate.`;hourlyControl.closest('label').before(info);}
    for (const [key, v] of Object.entries(s))
      if ($("#settings-form").elements[key]) $("#settings-form").elements[key].value = v ?? "";
    $("#settings-extra").innerHTML = settingsExtraHtml(catalog);
    $("#settings-dialog").showModal();
  } catch (e) {
    toast(e.message);
  }
};
$("#close-settings").onclick = () => $("#settings-dialog").close();
$("#settings-form").onsubmit = async (e) => {
  e.preventDefault();
  const data = new FormData(e.target);
  const s = Object.fromEntries(
    ["hourlyRate", "wastePercent", "marginPercent"].map((k) => [
      k,
      data.get(k) === "" ? null : Number(data.get(k)),
    ]),
  );
  try {
    for(const key of ['crewRates','monthlyOverhead','overheadPercent','weeklyMinimum'])if(Object.hasOwn(savedBusinessCosts??{},key))s[key]=savedBusinessCosts[key];
    s.overheadPerHour = savedBusinessCosts?.overheadPerHour ?? 0;
    savedBusinessCosts=await api("/api/settings", { method: "PUT", body: JSON.stringify(s) });
    await saveProfile({ businessName: String(data.get("businessName") ?? ""), preferredSuppliers: data.getAll("preferred").map(String), taxDefaults: readTaxFields(e.target) });
    $("#settings-dialog").close();
    toast('Settings saved for future quotes.');
    render();


  } catch (e) {
    $("#settings-error").textContent = e.message;
  }
};
$("#sign-out").onclick = async () => {
  await fetch("/api/session", { method: "DELETE" }).catch(() => {});
  location.assign("/login");
};
api("/api/whatsapp").then(config=>{whatsappConfig=config;renderQuestions();}).catch(()=>{});
fetch("/api/session").then((r) => r.json()).then((s) => { $("#sign-out").hidden = !s.required; }).catch(() => {});
try {
  [chats,savedBusinessCosts,profile] = await Promise.all([api("/api/chats"),api("/api/settings"),api("/api/profile")]);
  await loadJobs();
  const id = new URLSearchParams(location.search).get("chat");
  if (id) await openChat(id);
  else render();
} catch (e) {
  render();
  toast(e.message);
}

document.addEventListener('change',event=>{
 const fields=event.target.closest('[data-tax-fields]');
 if(!fields||event.target.name!=='mode')return;
 const custom=event.target.value==='custom';
 fields.querySelector('[data-custom-tax]').hidden=!custom;
 fields.querySelector('[name=rate]').required=custom;
 fields.querySelector('[data-material-tax]').hidden=event.target.value!=='installed';
});
// Signed webhooks update the database; authenticated polling also works on localhost without a tunnel.
let checkingApproval=false,approvalRenderPending=false;
setInterval(async()=>{
 if(!whatsappConfig.enabled||!active||pending||document.hidden||checkingApproval)return;
 const message=active.messages.findLast(m=>m.role==='assistant'&&!m.error);if(message?.stage!=='ready')return;
 const chatId=active.id;checkingApproval=true;
 try{
  const result=await api(`/api/chats/${chatId}/approval`);
  if(active?.id!==chatId)return;
  const changed=JSON.stringify(result.approval)!==JSON.stringify(whatsappApproval)||whatsappApprovalChat!==chatId;
  whatsappApproval=result.approval;whatsappApprovalChat=chatId;
  if(changed)approvalRenderPending=true;
  if(approvalRenderPending&&!document.querySelector('.workshop')&&!document.activeElement?.matches('[data-whatsapp-send] input')){renderQuestions();approvalRenderPending=false;}
  if(changed){markFeedback();}
 }catch(error){const status=$('[data-whatsapp-status]');if(status)status.textContent='Could not check WhatsApp approval: '+error.message;}
 finally{checkingApproval=false;}
},5000);


// Load the focused editor only when requested; the chat keeps a read-only preview.
async function launchWorkshop(selected=0,note=''){
 if(pending)return;
 const {measurementLayout:review}=questionContext();if(!review)return;
 const chatId=active.id;
 try{
  const {openWorkshop}=await import('/workshop.js');
  await openWorkshop({layout:draftLayout(review.layout,layoutDraft(review)),source:[...document.querySelectorAll('#thread .ml-figure')].at(-1),selected,note,chatId,onSave:async model=>{
   if(pending||active?.id!==chatId||questionContext().measurementLayout?.id!==review.id)throw Error('The project changed. Reopen the editor to use its latest version.');
   const parts=model.parts.map(p=>({...(p.construct?{construct:p.construct}:{}),width:p.width,height:p.height,depth:p.depth,quantity:p.quantity,fronts:p.fronts??null,stack:p.stack??null,slope:p.slope??'none',shelves:p.shelves??null,...(p.slope&&p.slope!=='none'?{lowHeight:p.lowHeight??null}:{}),...(p.slopeRun!=null?{slopeRun:p.slopeRun}:{})}));
   const edits={unit:model.overall.unit,overall:{width:model.overall.width,height:model.overall.height,depth:model.overall.depth},parts};
   const structural=structureKey(model.parts,model.overall.unit)!==structureKey(review.layout.parts,model.overall.unit);
   const unsent=$('#prompt').value;
   const said='I’ve updated the design in the workshop. Use these design sizes.'+(note?' Reviewer request: '+note:'');
   if(structural){layoutDrafts.delete(review.id);sessionStorage.removeItem('layout-draft:'+review.id);submit(said,false,undefined,undefined,[],review.id,undefined,undefined,structuredClone(model));}
   else{layoutDrafts.set(review.id,{...edits,parts:structuredClone(parts)});sessionStorage.setItem('layout-draft:'+review.id,JSON.stringify(layoutDrafts.get(review.id)));submit(said,false,undefined,undefined,[],review.id,edits);}
   if(!$('#prompt').value)$('#prompt').value=unsent;syncAgent();
  }});
 }catch(error){toast(error.message||'Could not open the workshop. Try again.');}
}
$('#thread').addEventListener('click',e=>{if(e.target.closest('[data-workshop-edit]'))launchWorkshop();});
// Staircase shape: one click (or a step count) is sent as a plain sentence the server reads exactly, so the shape is never left to a guess.
function stairShapeSentence(shape,steps){
 if(shape==='straight')return 'The staircase is straight.';
 return `The staircase turns ${shape} at a landing${steps?` after ${steps} steps`:''}.`;
}
$('#thread').addEventListener('click',e=>{
 const button=e.target.closest('[data-stair-shape]');if(!button||pending)return;
 const row=button.closest('[data-stair-row]'),input=row?.querySelector('[data-stair-lower]'),steps=Number(input?.value)||0;
 submit(stairShapeSentence(button.dataset.stairShape,button.dataset.stairShape==='straight'?0:steps));
});
$('#thread').addEventListener('change',e=>{
 const input=e.target.closest('[data-stair-lower]');if(!input||pending)return;
 const steps=Number(input.value);if(!Number.isInteger(steps)||steps<1)return;
 const on=input.closest('[data-stair-row]')?.querySelector('[aria-pressed="true"]')?.dataset.stairShape;
 submit(stairShapeSentence(on==='right'?'right':'left',steps));
});

$('#thread').addEventListener('click', async e => {
 const button=e.target.closest('[data-confirm-quote]');
 if(!button||button.disabled)return;
 button.disabled=true;button.textContent='Confirming…';
 try{active=await api(`/api/chats/${active.id}/confirm-quote`,{method:'POST',body:JSON.stringify({messageId:button.dataset.confirmQuote})});await loadJobs();render();}
 catch(error){button.disabled=false;button.textContent='Confirm quote';toast(error.message);}
});
