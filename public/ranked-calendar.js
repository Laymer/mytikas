import { node } from "./common.js";

const guildZone = "Europe/Budapest";
const dayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const instantLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23", timeZone: guildZone, timeZoneName: "shortOffset"
});

export function renderRankedCalendar(root, { week, calendar, raid, onInspect }) {
  const panel = node("div", undefined, "rank-calendar");
  const legend = node("div", undefined, "rank-legend");
  const peak = Math.max(0, ...raid.counts);
  legend.append(node("strong", "Budapest time"), node("span", "Available per half hour"));
  const scale = node("span", undefined, "rank-scale");
  scale.setAttribute("aria-label", "0 to " + peak + " available");
  scale.append("0");
  for (let level = 0; level <= 4; level++) {
    const swatch = node("i", undefined, "rank-heat-" + level);
    scale.append(swatch);
  }
  scale.append(String(peak));
  legend.append(scale);

  const scroll = node("div", undefined, "rank-scroll");
  const table = node("table", undefined, "rank-timeline");
  table.setAttribute("aria-label", raid.size + "-player availability, guild week of " + week + ", Budapest time");
  const head = table.createTHead().insertRow();
  head.append(node("th", "Day"));
  for (let hour = 0; hour < 24; hour += 3) {
    const th = node("th", String(hour).padStart(2, "0") + ":00");
    th.colSpan = 6;
    th.scope = "colgroup";
    head.append(th);
  }
  const body = table.createTBody();
  const cells = [];
  for (let day = 0; day < 7; day++) {
    const row = body.insertRow();
    const label = node("th", dayLabel.format(Date.parse(week) + day * 86400000));
    label.scope = "row";
    row.append(label);
    const halves = [];
    for (let half = 0; half < 48; half++) halves.push(row.insertCell());
    cells.push(halves);
  }

  const details = node("p", undefined, "rank-inspect");
  details.setAttribute("role", "status");
  const slots = [];
  const windows = raid.windows.map((w, index) => {
    const label = index ? "Alternative " + index : "Best time";
    const text = label + " · " + instantLabel.format(Date.parse(w.start)) + " – " +
      instantLabel.format(Date.parse(w.end)) + " · " + w.count + " available for the full two hours";
    return { start: Date.parse(w.start), end: Date.parse(w.end), text, buttons: [] };
  });
  for (const [index, slot] of calendar.slots.entries()) {
    const instant = Date.parse(slot.start);
    const count = raid.counts[index];
    const rank = windows.findIndex(w => w.start <= instant && instant < w.end) + 1;
    const level = peak ? Math.ceil(4 * count / peak) : 0;
    const button = node("button", undefined, "rank-slot rank-heat-" + level);
    button.type = "button";
    button.tabIndex = -1;
    button.dataset.start = slot.start;
    button.dataset.index = String(index);
    button.dataset.count = String(count);
    const label = instantLabel.format(instant) + " · " + count + " available this half hour";
    button.setAttribute("aria-label", rank ? label + ". " + windows[rank - 1].text : label);
    if (rank) {
      button.dataset.rank = String(rank);
      const window = windows[rank - 1];
      window.buttons.push(button);
      if (instant === window.start) {
        button.classList.add("rank-start");
        button.textContent = String(rank);
      }
      if (instant + 1800000 === window.end) button.classList.add("rank-end");
    }
    const half = Number(slot.time.slice(0,2)) * 2 + Number(slot.time.slice(3)) / 30;
    cells[slot.day][half].append(button);
    slots.push({ button, rank, label, day: slot.day, half });
  }

  // Repeated wall times share one column; each real occurrence has its own button and offset.
  scroll.append(table);
  panel.append(legend, scroll, details);
  root.replaceChildren(panel);

  let previousRank = null;
  let tabStop = windows[0]?.buttons[0] ?? slots[0].button;
  tabStop.tabIndex = 0;
  function highlight(rank, halfHour) {
    if (previousRank) {
      for (const button of windows[previousRank - 1].buttons) button.classList.remove("rank-active");
    }
    const window = rank ? windows[rank - 1] : null;
    if (window) {
      for (const button of window.buttons) button.classList.add("rank-active");
    }
    previousRank = rank;
    const text = [window?.text, halfHour].filter(Boolean).join(" · ");
    details.textContent = text || "Inspect a half hour to see how many players are available.";
  }
  function inspect(button) {
    const slot = slots[Number(button.dataset.index)];
    highlight(slot.rank || null, slot.label);
    onInspect(slot.rank || null);
  }
  function inspectEvent(event) {
    const button = event.target.closest(".rank-slot");
    if (button) inspect(button);
  }
  table.onclick = inspectEvent;
  let pointerX, pointerY;
  table.onpointermove = event => {
    if (event.pointerType !== "mouse" || (event.clientX === pointerX && event.clientY === pointerY)) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    inspectEvent(event);
  };
  table.addEventListener("focusin", event => {
    tabStop.tabIndex = -1;
    tabStop = event.target;
    tabStop.tabIndex = 0;
    inspect(tabStop);
  });
  table.onkeydown = event => {
    const index = Number(event.target.dataset.index);
    const { day, half } = slots[index];
    let button;
    if (event.key === "ArrowLeft") button = slots[index - 1]?.button;
    else if (event.key === "ArrowRight") button = slots[index + 1]?.button;
    else if (event.key === "ArrowUp") button = cells[day - 1]?.[half].firstElementChild;
    else if (event.key === "ArrowDown") button = cells[day + 1]?.[half].firstElementChild;
    else return;
    event.preventDefault();
    button?.focus();
  };
  function showRank(rank) {
    const selected = rank ?? (windows.length ? 1 : null);
    highlight(selected);
    if (!selected || scroll.scrollWidth <= scroll.clientWidth) return;
    const first = windows[selected - 1].buttons[0].getBoundingClientRect();
    const viewport = scroll.getBoundingClientRect();
    const labelWidth = head.firstElementChild.offsetWidth;
    const visibleLeft = viewport.left + labelWidth;
    if (first.left < visibleLeft || first.right + first.width * 3 > viewport.right) {
      scroll.scrollLeft += first.left - visibleLeft - (viewport.width - labelWidth) / 3;
    }
  }
  showRank(null);
  return showRank;
}
