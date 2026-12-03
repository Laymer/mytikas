import { $, api, message, node } from "./common.js";
import { renderRankedCalendar } from "./ranked-calendar.js";
import { rosterNavigation } from "./roster.js";

const guildZone = "Europe/Budapest";
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const planner = $("#planner");
let me, target, week, selected, partial, preferences, viewerZone, dirty = false, rangeMode = false, anchor;
let slotButtons, slotsByDay, wallSlots;

function dateLabel(weekDate, days) {
  const date = new Date(weekDate + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function headingDate(value) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(value));
}
function instantLabel(value, timeZone) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    timeZone, timeZoneName: "shortOffset"
  }).format(new Date(value));
}
function endpoint(account, weekDate, timeZone) {
  const query = new URLSearchParams({ fallbackTimeZone: browserZone });
  if (weekDate) query.set("week", weekDate);
  if (timeZone) query.set("timeZone", timeZone);
  query.set("userId", account.id);
  return "/api/raid-availability/week?" + query;
}
function calendarIndex(calendar) {
  const index = new Map();
  for (const slot of calendar.slots) {
    const key = slot.day + "/" + slot.time;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(slot);
  }
  return index;
}
function setSlot(button, state) {
  const start = button.dataset.start;
  const mixed = state === "mixed";
  button.setAttribute("aria-pressed", mixed ? "mixed" : String(state));
  button.textContent = (mixed ? "½" : state ? "✓" : "·") + button.dataset.offset;
  if (mixed) partial.add(start);
  else partial.delete(start);
  if (state === true) selected.add(start);
  else selected.delete(start);
}
function status(detail = "") {
  $("#selection").textContent = [detail, selected.size + " half hours selected.", partial.size ? partial.size + " partially available." : "", dirty ? "Unsaved changes." : ""].filter(Boolean).join(" ");
}
function clearAnchor() {
  if (anchor) anchor.classList.remove("range-start");
  anchor = undefined;
}
function toggleCell(button) {
  if (rangeMode && !anchor) {
    anchor = button;
    anchor.classList.add("range-start");
    status("Choose the last cell in this day.");
    return;
  }
  if (anchor && anchor.dataset.day !== button.dataset.day) {
    status("Choose the last cell in the same day.");
    return;
  }
  const day = slotsByDay[button.dataset.day];
  const first = day.indexOf(anchor || button), last = day.indexOf(button);
  const on = (anchor || button).getAttribute("aria-pressed") !== "true";
  for (const cell of day.slice(Math.min(first, last), Math.max(first, last) + 1)) setSlot(cell, on);
  clearAnchor();
  dirty = true;
  status();
}
function dayHeader(data, day) {
  const date = dateLabel(data.week, day);
  const th = node("th", headingDate(date));
  th.scope = "col";
  const entries = data.holidays[date] || [];
  if (entries.length) {
    const details = node("details");
    details.append(node("summary", entries[0].name + (entries.length > 1 ? " +" + (entries.length - 1) : "")));
    for (const entry of entries) details.append(node("p", entry.name + " · " + entry.countries.join(", ")));
    th.append(details);
  }
  return th;
}

let overlapWeek;
async function drawOverlap(date = overlapWeek) {
  const query = new URLSearchParams();
  if (date) query.set("week", date);
  if ($("#overlap-size").value) query.set("size", $("#overlap-size").value);
  const data = await api("/api/raid-availability/overlap?" + query);
  overlapWeek = data.week;
  $("#overlap-week").textContent = data.week + " – " + dateLabel(data.week, 6) + " · Budapest";
  const table = $("#overlap-grid");
  const head = node("thead"), headings = node("tr"), body = node("tbody");
  headings.append(node("th", "Time"));
  for (let day = 0; day < 7; day++) headings.append(dayHeader(data, day));
  head.append(headings);
  const index = calendarIndex(data.calendar);
  const peak = Math.max(1, ...data.calendar.slots.map(slot => slot.count));
  for (const time of [...new Set(data.calendar.slots.map(slot => slot.time))].sort()) {
    const row = node("tr");
    row.append(node("th", time));
    for (let day = 0; day < 7; day++) {
      const td = node("td");
      for (const slot of index.get(day + "/" + time) || []) {
        const button = node("button", String(slot.count), "heat-" + Math.ceil(4 * slot.count / peak));
        button.type = "button";
        const detail = dateLabel(data.week, day) + " " + time + " " + slot.offset + " · " +
          (slot.names.join(", ") || "No members available");
        button.setAttribute("aria-label", detail);
        button.title = detail;
        const inspect = () => { $("#overlap-inspect").textContent = detail; };
        button.onfocus = button.onclick = inspect;
        // Focusing a cell can scroll another cell under a stationary mouse.
        // Keep the focused details until the pointer actually moves.
        button.onmousemove = event => {
          if (event.movementX || event.movementY) inspect();
        };
        td.append(button);
      }
      row.append(td);
    }
    body.append(row);
  }
  table.replaceChildren(head, body);
  $("#overlap-inspect").textContent = "Hover, focus or tap a count to see who can attend.";
}
$("#overlap").ontoggle = () => { if ($("#overlap").open) run(() => drawOverlap()); };
$("#overlap-prev").onclick = () => run(() => drawOverlap(dateLabel(overlapWeek, -7)));
$("#overlap-next").onclick = () => run(() => drawOverlap(dateLabel(overlapWeek, 7)));
$("#overlap-size").onchange = () => run(() => drawOverlap());

function drawGrid() {
  const thead = $("#agenda thead"), tbody = $("#agenda tbody");
  const header = node("tr"), labels = [];
  header.append(node("th", "Time"));
  for (let day = 0; day < 7; day++) {
    const label = headingDate(dateLabel(week.week, day));
    labels.push(label);
    header.append(dayHeader(week, day));
  }
  thead.replaceChildren(header);
  tbody.replaceChildren();
  slotButtons = new Map();
  wallSlots = calendarIndex(week.calendar);
  for (let half = 0; half < 48; half++) {
    const time = String(Math.floor(half / 2)).padStart(2, "0") + (half % 2 ? ":30" : ":00");
    const row = node("tr"), hour = node("th", time);
    hour.scope = "row";
    row.append(hour);
    for (let day = 0; day < 7; day++) {
      const cell = node("td"), slots = wallSlots.get(day + "/" + time);
      if (slots) {
        for (const slot of slots) {
          const button = node("button", undefined, "slot");
          button.type = "button";
          button.tabIndex = slotButtons.size ? -1 : 0;
          Object.assign(button.dataset, { start: slot.start, day, time, offset: slots.length > 1 ? " " + slot.offset : "" });
          button.setAttribute("aria-label", labels[day] + " " + time + " " + slot.offset);
          setSlot(button, partial.has(slot.start) ? "mixed" : selected.has(slot.start));
          slotButtons.set(slot.start, button);
          cell.append(button);
        }
      } else {
        cell.className = "empty";
        cell.textContent = "Skipped";
        cell.title = "Local clocks skip this half hour.";
      }
      row.append(cell);
    }
    tbody.append(row);
  }
  slotsByDay = Array.from({ length: 7 }, () => []);
  for (const slot of week.calendar.slots) slotsByDay[slot.day].push(slotButtons.get(slot.start));
}
function drawPreferences() {
  const root = $("#preferences");
  root.replaceChildren(node("h3", "Raid sizes"));
  for (const entry of preferences) {
    const field = node("fieldset");
    field.append(node("legend", "Guild week of " + headingDate(entry.week)));
    field.append(node("p", "Guild reset in " + week.timeZone + " · " + instantLabel(entry.start, week.timeZone), "meta"));
    for (const size of [10, 20, 40]) {
      const label = node("label"), check = node("input");
      check.type = "checkbox";
      check.checked = entry.sizes.includes(size);
      check.dataset.week = entry.week;
      check.value = String(size);
      label.append(check, size + " players");
      field.append(label);
    }
    root.append(field);
  }
}
function display(data, account, zoneChanged = false) {
  week = data;
  target = account;
  selected = new Set(week.slots);
  partial = new Set(week.partialSlots);
  preferences = structuredClone(week.preferences);
  dirty = zoneChanged && week.timeZone !== week.storedTimeZone;
  rangeMode = false;
  clearAnchor();
  $("#range").setAttribute("aria-pressed", "false");
  $("#owner").textContent = target.id === me.user.id ? "My agenda" : "Agenda for " + target.email;
  const endDate = dateLabel(week.week, 6), year = week.week.slice(0, 4), endYear = endDate.slice(0, 4);
  $("#week-label").textContent = headingDate(week.week) + (year !== endYear ? ", " + year : "") + " – " + headingDate(endDate) + ", " + endYear;
  const zones = new Set([week.timeZone, browserZone, "UTC", ...Intl.supportedValuesOf("timeZone")]);
  $("#zone").replaceChildren(...[...zones].sort().map(zone => new Option(zone, zone)));
  $("#zone").value = week.timeZone;
  $("#source").textContent = {dated: "This week includes a dated exception.", usual: "Showing your usual schedule.", empty: "No usual schedule for this week."}[week.source];
  $("#restore").hidden = week.source !== "dated";
  $("#scope").value = "recurring";
  drawGrid();
  drawPreferences();
  status();
  const picker = $("#guild-week");
  const last = picker.dataset.agenda === week.week && picker.value;
  picker.replaceChildren(...preferences.map(p => new Option(headingDate(p.week) + ", " + p.week.slice(0, 4), p.week)));
  const now = Date.now();
  const current = now >= Date.parse(week.calendar.start) && now < Date.parse(week.calendar.end)
    && preferences.find(p => Date.parse(p.start) <= now && now < Date.parse(p.end));
  picker.value = last && preferences.some(p => p.week === last) ? last : current ? current.week : week.week;
  picker.dataset.agenda = week.week;
  planner.hidden = false;
}
let suggestions;
function drawSuggestions() {
  const size = Number($("#suggestion-size").value);
  const raid = suggestions.raids.find(raid => raid.size === size);
  const list = node("ol", undefined, "raid-choices");
  const calendar = $("#ranked-calendar");
  function markChoice(rank) {
    for (const item of list.children) item.classList.toggle("is-active", Number(item.dataset.rank) === rank);
  }
  const highlight = renderRankedCalendar(calendar, {...suggestions, raid, onInspect:markChoice});
  for (const [index, window] of raid.windows.entries()) {
    const rank = index + 1;
    const item = node("li");
    item.dataset.rank = String(rank);
    const button = node("button", undefined, "raid-choice");
    button.type = "button";
    button.setAttribute("aria-controls", "ranked-calendar");
    const start = new Date(window.start), end = new Date(window.end);
    const day = new Intl.DateTimeFormat("en-GB", {weekday:"short", month:"short", day:"numeric", timeZone:viewerZone});
    const clock = new Intl.DateTimeFormat("en-GB", {hour:"2-digit", minute:"2-digit", timeZone:viewerZone});
    const dates = day.format(start) + (day.format(start) === day.format(end) ? "" : " – " + day.format(end));
    button.append(node("strong", rank === 1 ? "1st choice" : "Alternative " + index, "choice-rank"),
      node("span", dates, "choice-date"),
      node("span", clock.format(start) + " – " + clock.format(end), "choice-time"),
      node("span", viewerZone, "choice-zone"));
    const diff = window.count - size;
    button.append(node("span", window.count + " available · " +
      (diff < 0 ? -diff + " short" : diff > 0 ? diff + " extra" : "full raid"), "choice-count"));
    if (viewerZone !== guildZone) button.append(node("small",
      instantLabel(window.start, guildZone) + " – " + instantLabel(window.end, guildZone) + " · Budapest"));
    if (window.attendees) button.append(node("small", window.attendees.join(", "), "choice-names"));
    const inspect = () => { markChoice(rank); highlight(rank); };
    button.onfocus = button.onclick = inspect;
    button.onpointermove = event => {
      if (event.pointerType === "mouse" && (event.movementX || event.movementY)) inspect();
    };
    item.append(button);
    list.append(item);
  }
  $("#raids").replaceChildren(raid.windows.length ? list : node("p", "No two-hour window yet."));
  if (raid.windows.length) { markChoice(1); highlight(1); }
}
async function showRaids() {
  if (!me.canViewRosters) return;
  suggestions = undefined;
  $("#raids").replaceChildren();
  $("#ranked-calendar").replaceChildren();
  $("#suggestions").hidden = false;
  suggestions = await api("/api/raid-availability/suggestions?week=" + $("#guild-week").value);
  drawSuggestions();
}
$("#suggestion-size").onchange = () => { if (suggestions) drawSuggestions(); };
async function load(account, date, zone, zoneChanged = false) {
  const data = await api(endpoint(account, date, zone));
  if (account.id === me.user.id) viewerZone = data.timeZone;
  display(data, account, zoneChanged);
  await showRaids();
}
async function run(operation) {
  planner.disabled = true;
  message("");
  try {
    await operation();
  } catch (error) {
    message(error.message);
  } finally {
    planner.disabled = false;
    if (week) $("#zone").value = week.timeZone;
  }
}
function replaceDraft(operation) {
  if (!dirty || confirm("Discard unsaved agenda changes?")) return run(operation);
  $("#zone").value = week.timeZone;
}
$("#agenda").addEventListener("click", event => {
  const button = event.target.closest(".slot");
  if (button) toggleCell(button);
});
$("#agenda").addEventListener("focusin", event => {
  const button = event.target.closest(".slot");
  if (button) {
    $("#agenda button[tabindex='0']").tabIndex = -1;
    button.tabIndex = 0;
  }
});
$("#agenda").addEventListener("keydown", event => {
  const button = event.target.closest(".slot");
  if (!button || !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
  event.preventDefault();
  const day = Number(button.dataset.day);
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    const cells = slotsByDay[day];
    cells[cells.indexOf(button) + (event.key === "ArrowUp" ? -1 : 1)]?.focus();
  } else {
    const neighbor = day + (event.key === "ArrowLeft" ? -1 : 1);
    const slot = wallSlots.get(neighbor + "/" + button.dataset.time)?.[0];
    if (slot) slotButtons.get(slot.start).focus();
  }
});
$("#range").addEventListener("click", () => {
  clearAnchor();
  rangeMode = !rangeMode;
  $("#range").setAttribute("aria-pressed", String(rangeMode));
  status(rangeMode ? "Choose the first cell in a day." : "");
});
$("#preferences").addEventListener("change", event => {
  const check = event.target;
  const entry = preferences.find(item => item.week === check.dataset.week);
  const size = Number(check.value);
  entry.sizes = check.checked ? [...entry.sizes, size].sort((a,b) => a-b) : entry.sizes.filter(value => value !== size);
  dirty = true;
  status();
});
$("#previous").onclick = () => replaceDraft(() => load(target, dateLabel(week.week, -7), week.timeZone));
$("#next").onclick = () => replaceDraft(() => load(target, dateLabel(week.week, 7), week.timeZone));
$("#zone").onchange = () => replaceDraft(() => load(target, week.week, $("#zone").value, true));
$("#reload").onclick = () => replaceDraft(() => load(target, week.week));
$("#guild-week").onchange = () => run(showRaids);
async function saveWeek(scope) {
  const data = await api(endpoint(target, week.week, week.timeZone), {
    scope, timeZone: week.timeZone, revision: week.revision, slots: [...selected], preferences,
    clearedPartialSlots: week.partialSlots.filter(start => !selected.has(start) && !partial.has(start))
  });
  display(data, target);
  status("Availability saved.");
  await showRaids();
  if ($("#overlap").open) await drawOverlap();
}
$("#save").onclick = () => run(() => saveWeek($("#scope").value));
$("#restore").onclick = () => replaceDraft(() => saveWeek("restore"));
$("#copy").onclick = () => run(async () => {
  if ((selected.size || partial.size) && !confirm("Replace this week’s selected hours with last week’s hours?")) return;
  const previous = await api(endpoint(target, dateLabel(week.week, -7), week.timeZone));
  const previousIndex = calendarIndex(previous.calendar);
  const available = new Set(previous.slots);
  const copied = new Set();
  let skipped = previous.partialSlots.length;
  for (const slot of previous.calendar.slots) {
    if (!available.has(slot.start)) continue;
    const key = slot.day + "/" + slot.time, matches = wallSlots.get(key);
    if (previousIndex.get(key).length === 1 && matches?.length === 1) copied.add(matches[0].start);
    else skipped++;
  }
  for (const [start, button] of slotButtons) setSlot(button, copied.has(start));
  clearAnchor();
  dirty = true;
  status("Previous week copied." + (skipped ? " Review " + skipped + " partial, skipped or repeated half hours." : ""));
});
$("#find-account").onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const { users } = await api("/api/admin/users?q=" + encodeURIComponent($("#account-query").value.trim()));
    const select = node("select");
    select.setAttribute("aria-label", "Account to edit");
    select.append(new Option("Select an account", ""));
    for (const user of users) select.append(new Option(user.email, user.id));
    select.onchange = () => {
      const user = users.find(user => user.id === select.value);
      select.selectedIndex = 0;
      if (user) replaceDraft(() => load(user, week.week));
    };
    $("#matches").replaceChildren(users.length ? select : node("span", "No matching accounts."));
  });
};
window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = true; }
});
await run(async () => {
  me = await api("/api/auth/me");
  rosterNavigation(me);
  if (!me.user) { $("#signin").hidden = false; return; }
  $("#overlap").hidden = me.user.role !== "ADMIN";
  $("#admin-picker").hidden = me.user.role !== "ADMIN";
  await load(me.user);
});
