import { $, api, date, node } from "./common.js";

const endpoint = "/api/admin/guild-transition";

// Keep the transition controls independent of the queue, roster editor and their
// unsaved changes. A lost response must be reconciled before another save.
export function guildTransition() {
  const panel = node("details", undefined, "transition");
  panel.innerHTML = `
    <summary>Guild transition <span class="transition-state"></span></summary>
    <form aria-label="Guild transition">
      <fieldset disabled>
        <legend>Olympus Mytikas grace period</legend>
        <p>Mytikas is always included. Choose when to stop including Olympus Mytikas in each area. There is no automatic cutoff.</p>
        <div class="transition-options">
          <label class="check">
            <input type="checkbox" name="showLegacy" aria-describedby="directory-help">
            <span>Show members on Our fighters</span>
          </label>
          <p id="directory-help" class="meta">Include both guilds in the public directory and member count.</p>
          <label class="check">
            <input type="checkbox" name="allowLegacy" aria-describedby="membership-help">
            <span>Accept membership in Armory checks</span>
          </label>
          <p id="membership-help" class="meta">Recognize either guild when checking approved applicants and blacklist reports.</p>
        </div>
        <p>Changes apply to future checks and directory loads. Existing accounts, roles and raid slots stay intact. You can restore either setting at any time.</p>
        <button type="submit">Save transition settings</button>
        <button type="button" class="secondary">Discard changes</button>
      </fieldset>
      <p class="meta" role="status" tabindex="-1"></p>
      <p role="alert" tabindex="-1" hidden></p>
      <button type="button" class="reload" hidden>Reload settings</button>
    </form>`;

  const form = $("form", panel);
  const fields = $("fieldset", panel);
  const visible = form.elements.showLegacy;
  const eligible = form.elements.allowLegacy;
  const state = $(".transition-state", panel);
  const status = $("[role=status]", panel);
  const error = $("[role=alert]", panel);
  const reload = $(".reload", panel);
  const save = $("button[type=submit]", form);
  const discard = $(".secondary", form);
  let current;

  function preview() {
    const changed = visible.checked !== current.showLegacy || eligible.checked !== current.allowLegacy;
    save.disabled = discard.disabled = !changed;
    if (changed) {
      status.textContent = `Unsaved changes. Public directory — ${visible.checked ? "both guilds" : "Mytikas only"}. Armory checks — ${eligible.checked ? "both guilds" : "Mytikas only"}.`;
    } else {
      status.textContent = current.updatedAt ? `Last saved ${date(current.updatedAt)}.` : "Default settings are active.";
    }
  }

  function restore() {
    visible.checked = current.showLegacy;
    eligible.checked = current.allowLegacy;
    preview();
  }

  async function request(changes) {
    const fromControl = form.contains(document.activeElement);
    fields.disabled = reload.hidden = error.hidden = true;
    status.textContent = changes ? "Saving settings…" : "Loading settings…";
    try {
      current = await api(endpoint, changes);
      state.textContent = current.showLegacy
        ? current.allowLegacy ? "Both guilds" : "Directory only"
        : current.allowLegacy ? "Armory checks only" : "Mytikas only";
      restore();
      fields.disabled = false;
      if (fromControl && panel.open && document.activeElement === document.body) status.focus();
    } catch (failure) {
      state.textContent = "Settings unavailable";
      status.textContent = "";
      error.textContent = failure.message;
      reload.hidden = error.hidden = false;
      if (panel.open && (document.activeElement === document.body || form.contains(document.activeElement))) error.focus();
    }
  }

  fields.addEventListener("change", preview);
  discard.addEventListener("click", () => {
    restore();
    visible.focus();
  });
  reload.addEventListener("click", () => request());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    request({ showLegacy: visible.checked, allowLegacy: eligible.checked, revision: current.revision });
  });
  request();
  return panel;
}
