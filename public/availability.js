import { $, api, message, node } from "./common.js";
import { heatLevel, renderRankedCalendar } from "./ranked-calendar.js";
import { rosterNavigation } from "./roster.js?v=account-menu";

const guildZone = "Europe/Budapest";
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const planner = $("#planner");
const agenda = $("#agenda"), scroller = $("#grid-scroll");
// A touch must rest HOLD ms before dragging paints; moving SLOP px earlier scrolls instead.
// Dragging within EDGE px of the grid's border scrolls the grid.
const HOLD = 300, SLOP = 10, EDGE = 40;
const sizes = [10, 20, 40];
let me, target, week, selected, partial, viewerZone, dirty = false, cleanDirty = false;
let cells, grid, cellsByDay, wallSlots, hourItems, dayItems, anchor, paint, undoStack = [];
// Each raid size keeps its own draft; selected, partial, undoStack and dirty hold the one on screen.
// cleanDirty marks a time zone change that any save stores.
const drafts = Object.fromEntries(sizes.map(other => [other, { dirty: false }]));
const remembered = Number(localStorage.getItem("raid-agenda-size"));
let size = sizes.includes(remembered) ? remembered : 10;
$("#agenda-size").value = String(size);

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
function dayHeader(data, day, fill = false) {
  const date = dateLabel(data.week, day);
  const th = node("th");
  th.scope = "col";
  if (fill) {
    // The agenda's day headings fill or clear the whole day.
    const button = node("button", headingDate(date), "day-fill");
    button.type = "button";
    button.tabIndex = -1;
    button.dataset.fillDay = String(day);
    button.setAttribute("aria-label", "Fill or clear " + headingDate(date));
    dayItems[day] = { kind: "day", day, key: "d" + day, button };
    th.append(button);
  } else th.append(headingDate(date));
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
  const size = $("#overlap-size").value;
  const query = new URLSearchParams();
  if (date) query.set("week", date);
  if (size) query.set("size", size);
  const data = await api("/api/raid-availability/overlap?" + query);
  overlapWeek = data.week;
  $("#overlap-week").textContent = data.week + " – " + dateLabel(data.week, 6) + " · Budapest";
  const table = $("#overlap-grid");
  const head = node("thead"), headings = node("tr"), body = node("tbody");
  headings.append(node("th", "Time"));
  for (let day = 0; day < 7; day++) headings.append(dayHeader(data, day));
  head.append(headings);
  const index = calendarIndex(data.calendar);
  // Colours are relative to the players needed: the selected raid size or every eligible member.
  const goal = Number(size) || data.eligible;
  for (const time of [...new Set(data.calendar.slots.map(slot => slot.time))].sort()) {
    const row = node("tr");
    row.append(node("th", time));
    for (let day = 0; day < 7; day++) {
      const td = node("td");
      for (const slot of index.get(day + "/" + time) || []) {
        const button = node("button", String(slot.count), "heat-" + heatLevel(slot.count, goal));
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
  $("#overlap-inspect").textContent = "Hover, focus or tap a count to see who can attend. The darkest hours reach " +
    (size ? size + " players." : "every eligible member.");
}
$("#overlap").ontoggle = () => { if ($("#overlap").open) run(() => drawOverlap()); };
$("#overlap-prev").onclick = () => run(() => drawOverlap(dateLabel(overlapWeek, -7)));
$("#overlap-next").onclick = () => run(() => drawOverlap(dateLabel(overlapWeek, 7)));
$("#overlap-size").onchange = () => run(() => drawOverlap());

function clockTime(minutes) {
  return String(Math.floor(minutes / 60) % 24).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
}
// Group the API's half hours into local hour cells. A repeated clock hour keeps one cell per
// UTC offset, a skipped hour has none, and a half-hour clock change leaves a shorter hour.
function buildCells(calendar) {
  const list = [], byKey = new Map();
  grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
  for (const slot of calendar.slots) {
    const hour = Number(slot.time.slice(0, 2)), key = slot.day + "/" + hour + "/" + slot.offset;
    let cell = byKey.get(key);
    if (!cell) {
      cell = { kind: "cell", key: "c" + list.length, index: list.length, day: slot.day, hour,
        offset: slot.offset, time: slot.time, starts: [] };
      byKey.set(key, cell);
      list.push(cell);
      grid[slot.day][hour].push(cell);
    }
    cell.starts.push(slot.start);
    cell.end = clockTime(Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3)) + 30);
  }
  return list;
}
function cellState(cell) {
  const full = cell.starts.filter(start => selected.has(start)).length;
  if (full === cell.starts.length) return true;
  return full > 0 || cell.starts.some(start => partial.has(start)) ? "mixed" : false;
}
function render(cell) {
  const state = cellState(cell), button = cell.button;
  button.setAttribute("aria-pressed", String(state));
  button.textContent = (state === "mixed" ? "½" : state ? "✓" : "") + button.dataset.offset;
}
function paintCells(list, on) {
  for (const cell of list) {
    for (const start of cell.starts) {
      partial.delete(start);
      if (on) selected.add(start);
      else selected.delete(start);
    }
    render(cell);
  }
}
// Hour headings span every day and day headings every hour, so dragging from either fills rows or days.
function span(item) {
  return {
    days: item.kind === "hour" ? [0, 6] : [item.day, item.day],
    hours: item.kind === "day" ? [0, 23] : [item.hour, item.hour],
  };
}
function rectangle(from, to) {
  // One repeated clock hour holds two cells; a click marks only the one under the pointer.
  if (from === to && from.kind === "cell") return [from];
  const a = span(from), b = span(to), list = [];
  for (let day = Math.min(a.days[0], b.days[0]); day <= Math.max(a.days[1], b.days[1]); day++) {
    for (let hour = Math.min(a.hours[0], b.hours[0]); hour <= Math.max(a.hours[1], b.hours[1]); hour++)
      list.push(...grid[day][hour]);
  }
  return list;
}
const filled = list => list.every(cell => cellState(cell) === true);
function stash() {
  Object.assign(drafts[size], { selected, partial, undoStack, dirty });
}
function unsaved() {
  stash();
  return cleanDirty || sizes.some(other => drafts[other].dirty);
}
function status(detail = "") {
  stash();
  const states = cells.map(cellState);
  const full = states.filter(state => state === true).length;
  const mixed = states.filter(state => state === "mixed").length;
  const others = sizes.filter(other => other !== size && drafts[other].dirty);
  $("#selection").textContent = [detail, full + (full === 1 ? " hour" : " hours") + " selected.",
    mixed ? mixed + " partially available." : "", dirty || cleanDirty ? "Unsaved changes." : "",
    ...others.map(other => other + "-player agenda unsaved.")].filter(Boolean).join(" ");
  $(".agenda-bar").classList.toggle("is-dirty", dirty || cleanDirty);
  // The size picker flags agendas without hours this week and those with unsaved changes.
  for (const option of $("#agenda-size").options) {
    const draft = drafts[option.value];
    const flags = [!(draft.selected.size || draft.partial.size) && "no hours", draft.dirty && "unsaved"].filter(Boolean);
    option.textContent = option.value + " players" + (flags.length ? " — " + flags.join(", ") : "");
  }
  $("#size-note").hidden = Boolean(selected.size || partial.size);
  $("#size-note").textContent = "No " + size + "-player hours this week. Suggestions for " + size +
    "-player raids only count members with hours for that size.";
}
function remember() {
  undoStack.push({ selected: new Set(selected), partial: new Set(partial) });
  $("#undo").disabled = false;
}
function commit(list, on, detail) {
  remember();
  paintCells(list, on);
  dirty = true;
  status(detail);
}
function undo() {
  ({ selected, partial } = undoStack.pop());
  for (const cell of cells) render(cell);
  anchor = undefined;
  dirty = undoStack.length > 0;
  $("#undo").disabled = !undoStack.length;
  status("Last change undone.");
}
// Copied hours replace the whole week of the agenda on screen, as one step that Undo reverts.
const keeps = source => !(selected.size || partial.size) || confirm("Replace this week’s selected hours with " + source + "?");
function replaceHours(hours, detail, review, what) {
  remember();
  selected = new Set(hours);
  partial = new Set();
  for (const cell of cells) render(cell);
  anchor = undefined;
  dirty = true;
  status(detail + (review ? " Review " + review + " " + what + "." : ""));
}

function drawGrid() {
  cells = buildCells(week.calendar);
  wallSlots = calendarIndex(week.calendar);
  hourItems = [];
  dayItems = [];
  const header = node("tr"), labels = [];
  header.append(node("th", "Time"));
  for (let day = 0; day < 7; day++) {
    labels.push(headingDate(dateLabel(week.week, day)));
    header.append(dayHeader(week, day, true));
  }
  $("#agenda thead").replaceChildren(header);
  const rows = [];
  for (let hour = 0; hour < 24; hour++) {
    const time = String(hour).padStart(2, "0") + ":00";
    const row = node("tr"), th = node("th"), label = node("button", time, "hour-fill");
    th.scope = "row";
    label.type = "button";
    label.tabIndex = -1;
    label.dataset.hour = String(hour);
    label.setAttribute("aria-label", "Fill or clear " + time + " on every day");
    hourItems[hour] = { kind: "hour", hour, key: "h" + hour, button: label };
    th.append(label);
    row.append(th);
    for (let day = 0; day < 7; day++) {
      const td = node("td"), list = grid[day][hour];
      if (!list.length) {
        td.className = "empty";
        td.textContent = "Skipped";
        td.title = "Local clocks skip this hour.";
      }
      for (const cell of list) {
        const button = node("button", undefined, "slot");
        button.type = "button";
        button.tabIndex = cell.index ? -1 : 0;
        Object.assign(button.dataset, { index: cell.index, day, time, offset: list.length > 1 ? " " + cell.offset : "" });
        button.setAttribute("aria-label", labels[day] + " " + cell.time + "–" + cell.end + " " + cell.offset);
        cell.button = button;
        td.append(button);
      }
      row.append(td);
    }
    rows.push(row);
  }
  $("#agenda tbody").replaceChildren(...rows);
  cellsByDay = Array.from({ length: 7 }, (_, day) => cells.filter(cell => cell.day === day));
}

function itemFor(element) {
  const button = element?.closest("#agenda button");
  if (!button) return undefined;
  if (button.dataset.index) return cells[Number(button.dataset.index)];
  return button.dataset.hour ? hourItems[Number(button.dataset.hour)] : dayItems[Number(button.dataset.fillDay)];
}
function clearPreview() {
  for (const button of agenda.querySelectorAll(".paint-fill, .paint-clear")) button.classList.remove("paint-fill", "paint-clear");
}
function preview() {
  clearPreview();
  for (const cell of rectangle(paint.anchor, paint.target)) cell.button.classList.add(paint.mode ? "paint-fill" : "paint-clear");
}
function retarget() {
  const item = itemFor(document.elementFromPoint(paint.x, paint.y));
  if (item && item.key !== paint.target.key) {
    paint.target = item;
    preview();
  }
}
function edge(value, low, high) {
  return value < low + EDGE ? -1 : value > high - EDGE ? 1 : 0;
}
function autoScroll() {
  cancelAnimationFrame(paint.frame);
  const box = scroller.getBoundingClientRect();
  const dx = edge(paint.x, box.left, box.right), dy = edge(paint.y, box.top, box.bottom);
  if (!dx && !dy) return;
  scroller.scrollBy(dx * 16, dy * 16);
  retarget();
  paint.frame = requestAnimationFrame(autoScroll);
}
function stop() {
  const session = paint;
  paint = undefined;
  clearTimeout(session.timer);
  cancelAnimationFrame(session.frame);
  removeEventListener("pointermove", onMove);
  removeEventListener("pointerup", onUp);
  removeEventListener("pointercancel", onCancel);
  clearPreview();
  return session;
}
function move(event) {
  paint.x = event.clientX;
  paint.y = event.clientY;
  if (paint.active) {
    retarget();
    autoScroll();
  } else if (Math.hypot(paint.x - paint.x0, paint.y - paint.y0) > SLOP) stop();
}
function finish() {
  const session = stop();
  commit(rectangle(session.anchor, session.target), session.mode);
  anchor = { item: session.anchor, mode: session.mode };
}
// Only the pointer that started a gesture moves, ends or cancels it; a second finger cannot.
const own = handler => event => { if (event.pointerId === paint.id) handler(event); };
const onMove = own(move), onUp = own(finish), onCancel = own(() => stop());
agenda.addEventListener("pointerdown", event => {
  agenda.dataset.pointer = event.pointerType;
  const item = itemFor(event.target);
  if (!item || event.button) return;
  if (paint) stop();
  item.button.focus({ preventScroll: true });
  if (event.shiftKey && anchor) {
    commit(rectangle(anchor.item, item), anchor.mode);
    return;
  }
  // Keep receiving the release when a mouse drag ends outside the grid; touch is captured already.
  if (event.pointerType === "mouse") agenda.setPointerCapture(event.pointerId);
  // The first cell decides: start on a filled cell, row or day to clear, otherwise fill.
  paint = { id: event.pointerId, anchor: item, target: item, mode: !filled(rectangle(item, item)), active: event.pointerType !== "touch",
    x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY };
  if (paint.active) preview();
  else paint.timer = setTimeout(() => { paint.active = true; preview(); }, HOLD);
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onCancel);
});
// While a held touch paints, keep the page from scrolling under the finger.
agenda.addEventListener("touchmove", event => {
  if (paint?.active) event.preventDefault();
}, { passive: false });
agenda.addEventListener("contextmenu", event => {
  if (paint) event.preventDefault();
});
function hover(item) {
  for (const element of agenda.querySelectorAll(".is-hover")) element.classList.remove("is-hover");
  if (!item) return;
  const marks = item.kind === "cell" ? [hourItems[item.hour].button, dayItems[item.day].button]
    : rectangle(item, item).map(cell => cell.button);
  for (const element of marks) element.classList.add("is-hover");
}
agenda.addEventListener("pointerover", event => {
  agenda.dataset.pointer = event.pointerType;
  if (event.pointerType === "mouse") hover(itemFor(event.target));
});
agenda.addEventListener("pointerleave", () => hover());
// Pointer clicks are painted on release; keyboard activation arrives as a click with no detail.
agenda.addEventListener("click", event => {
  const item = !event.detail && itemFor(event.target);
  if (!item) return;
  const list = rectangle(item, item), on = !filled(list);
  commit(list, on);
  anchor = { item, mode: on };
});
agenda.addEventListener("focusin", event => {
  const button = event.target.closest("button");
  if (button) {
    $("#agenda button[tabindex='0']").tabIndex = -1;
    button.tabIndex = 0;
  }
});
const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
function neighbor(item, [dx, dy]) {
  if (item.kind === "hour") return dx > 0 ? grid[0][item.hour][0] : hourItems[item.hour + dy];
  if (item.kind === "day") return dy > 0 ? cellsByDay[item.day][0] : dayItems[item.day + dx];
  if (dy) {
    const day = cellsByDay[item.day], next = day[day.indexOf(item) + dy];
    return next ?? (dy < 0 ? dayItems[item.day] : undefined);
  }
  return item.day + dx < 0 ? hourItems[item.hour] : grid[item.day + dx]?.[item.hour][0];
}
agenda.addEventListener("keydown", event => {
  if (event.key === "Escape" && paint) {
    stop();
    status("Selection cancelled.");
    return;
  }
  const item = itemFor(event.target), step = arrows[event.key];
  if (!item || !step) return;
  event.preventDefault();
  const next = neighbor(item, step);
  if (!next) return;
  next.button.focus();
  // Shift+arrow carries the previous cell's state into the next one (½ counts as filled).
  if (event.shiftKey && item.kind === "cell" && next.kind === "cell") {
    const on = cellState(item) !== false;
    commit([next], on);
    anchor = { item, mode: on };
  }
});
document.addEventListener("keydown", event => {
  if (!(event.ctrlKey || event.metaKey) || planner.hidden) return;
  const key = event.key.toLowerCase();
  const button = key === "s" ? $("#save") : key === "z" && !event.target.closest("input, select, textarea") ? $("#undo") : null;
  if (!button) return;
  event.preventDefault();
  button.click();
});

// Show the draft of the selected raid size in the grid, the save button and the copy buttons.
function showSize() {
  ({ selected, partial, undoStack, dirty } = drafts[size]);
  const { source } = drafts[size].agenda;
  anchor = undefined;
  $("#undo").disabled = !undoStack.length;
  $("#save").textContent = "Save " + size + "-player agenda";
  const others = sizes.filter(other => other !== size);
  for (const [index, button] of [...document.querySelectorAll(".copy-size")].entries()) {
    button.dataset.size = String(others[index]);
    button.textContent = "Copy " + others[index] + "-player hours";
  }
  $("#source").textContent = {dated: "This week includes a dated exception.", usual: "Showing your usual schedule.", empty: "No usual schedule for this week."}[source];
  $("#restore").hidden = source !== "dated";
  for (const cell of cells) render(cell);
  status();
}
$("#agenda-size").onchange = () => {
  stash();
  size = Number($("#agenda-size").value);
  localStorage.setItem("raid-agenda-size", String(size));
  showSize();
};
// Replace the drafts with the agendas from the server, except unsaved sizes the last save left alone.
function display(data, account, zoneChanged = false, keep = []) {
  week = data;
  target = account;
  for (const agenda of week.agendas) {
    if (!keep.includes(agenda.size))
      drafts[agenda.size] = { agenda, selected: new Set(agenda.slots), partial: new Set(agenda.partialSlots), undoStack: [], dirty: false };
  }
  cleanDirty = zoneChanged && week.timeZone !== week.storedTimeZone;
  $("#owner").textContent = target.id === me.user.id ? "My agenda" : "Agenda for " + target.email;
  const endDate = dateLabel(week.week, 6), year = week.week.slice(0, 4), endYear = endDate.slice(0, 4);
  $("#week-label").textContent = headingDate(week.week) + (year !== endYear ? ", " + year : "") + " – " + headingDate(endDate) + ", " + endYear;
  const zones = new Set([week.timeZone, browserZone, "UTC", ...Intl.supportedValuesOf("timeZone")]);
  $("#zone").replaceChildren(...[...zones].sort().map(zone => new Option(zone, zone)));
  $("#zone").value = week.timeZone;
  $("#scope").value = "recurring";
  drawGrid();
  showSize();
  // Suggestions offer each guild week this agenda week overlaps.
  const picker = $("#guild-week"), guildWeeks = week.guildWeeks;
  const last = picker.dataset.agenda === week.week && picker.value;
  picker.replaceChildren(...guildWeeks.map(p => new Option(headingDate(p.week) + ", " + p.week.slice(0, 4), p.week)));
  const now = Date.now();
  const current = now >= Date.parse(week.calendar.start) && now < Date.parse(week.calendar.end)
    && guildWeeks.find(p => Date.parse(p.start) <= now && now < Date.parse(p.end));
  picker.value = last && guildWeeks.some(p => p.week === last) ? last : current ? current.week : week.week;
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
// Changing week, zone, account or reloading replaces every raid size's draft.
function replaceDraft(operation) {
  if (!unsaved() || confirm("Discard unsaved agenda changes?")) return run(operation);
  $("#zone").value = week.timeZone;
}
$("#previous").onclick = () => replaceDraft(() => load(target, dateLabel(week.week, -7), week.timeZone));
$("#next").onclick = () => replaceDraft(() => load(target, dateLabel(week.week, 7), week.timeZone));
$("#zone").onchange = () => replaceDraft(() => load(target, week.week, $("#zone").value, true));
$("#reload").onclick = () => replaceDraft(() => load(target, week.week));
$("#guild-week").onchange = () => run(showRaids);
$("#undo").onclick = undo;
$("#clear").onclick = () => {
  commit(cells, false, "Week cleared.");
  anchor = undefined;
};
// Save the agenda on screen, and with copyTo the same hours to other raid sizes. Unsaved drafts
// of the sizes left alone stay, with the revisions they were loaded at.
async function saveWeek(scope, copyTo = []) {
  stash();
  const { agenda } = drafts[size];
  const data = await api(endpoint(target, week.week, week.timeZone), {
    scope, size, timeZone: week.timeZone, revision: agenda.revision, slots: [...selected],
    clearedPartialSlots: agenda.partialSlots.filter(start => !selected.has(start) && !partial.has(start)),
    copyTo: copyTo.map(other => ({ size: other, revision: drafts[other].agenda.revision })),
  });
  display(data, target, false, sizes.filter(other => other !== size && !copyTo.includes(other) && drafts[other].dirty));
  status(copyTo.length ? "Availability saved for every raid size." : "Availability saved.");
  await showRaids();
  if ($("#overlap").open) await drawOverlap();
}
$("#save").onclick = () => run(() => saveWeek($("#scope").value));
$("#save-all").onclick = () => run(async () => {
  const others = sizes.filter(other => other !== size);
  stash();
  if (others.some(other => drafts[other].dirty) &&
    !confirm("Save these hours to every raid size, replacing unsaved changes to the other sizes?")) return;
  await saveWeek($("#scope").value, others);
});
$("#restore").onclick = () => run(async () => {
  if (!dirty || confirm("Discard unsaved changes to this week?")) await saveWeek("restore");
});
$("#copy").onclick = () => run(async () => {
  if (!keeps("last week’s hours")) return;
  const previous = await api(endpoint(target, dateLabel(week.week, -7), week.timeZone));
  const { slots, partialSlots } = previous.agendas.find(agenda => agenda.size === size);
  const previousIndex = calendarIndex(previous.calendar);
  const available = new Set(slots);
  const starts = new Map(previous.calendar.slots.map(slot => [slot.start, slot]));
  // Copy by wall-clock half hour; report each local hour that needs a second look.
  const review = new Set(partialSlots.map(start => starts.get(start).day + "/" + starts.get(start).time.slice(0, 2)));
  const copied = new Set();
  for (const slot of previous.calendar.slots) {
    if (!available.has(slot.start)) continue;
    const key = slot.day + "/" + slot.time, matches = wallSlots.get(key);
    if (previousIndex.get(key).length === 1 && matches?.length === 1) copied.add(matches[0].start);
    else review.add(slot.day + "/" + slot.time.slice(0, 2));
  }
  replaceHours(copied, "Previous week copied.", review.size, "partial, skipped or repeated hours");
});
// The same week of another raid size has the same half hours; partly available hours stay for review.
for (const button of document.querySelectorAll(".copy-size")) button.onclick = () => {
  const from = drafts[button.dataset.size];
  if (!keeps("the " + button.dataset.size + "-player hours")) return;
  replaceHours(from.selected, button.dataset.size + "-player hours copied.",
    cells.filter(cell => cell.starts.some(start => from.partial.has(start))).length, "partly available hours");
};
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
  if (unsaved()) { event.preventDefault(); event.returnValue = true; }
});
await run(async () => {
  me = await api("/api/auth/me");
  rosterNavigation(me);
  if (!me.user) { $("#signin").hidden = false; return; }
  $("#overlap").hidden = me.user.role !== "ADMIN";
  $("#admin-picker").hidden = me.user.role !== "ADMIN";
  await load(me.user);
});
