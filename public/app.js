const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

let activeJobId = null;
let currentJob = null;
let eventSource = null;
let selectedIds = new Set();
let allJobs = [];
let activeTab = "companies";
let logLevelFilter = "all";
let allLogs = [];
let activeSort = { colIndex: null, direction: "ascending" };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const EXT_ICON = `<svg class="icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`;

function esc(value) {
  const div = document.createElement("div");
  div.textContent = value ?? "";
  return div.innerHTML;
}

function showToast(message, kind = "info") {
  const region = $("#toastRegion");
  if (!region) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="toast-dot" aria-hidden="true"></span><span>${esc(message)}</span>`;
  region.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

function extLink(url, label, pill = false) {
  if (!url) return `<span class="muted-cell">-</span>`;
  const cls = pill ? "sheet-link-pill" : "ext-link";
  return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(label || "Open")}</span>${EXT_ICON}</a>`;
}

function statusLabel(status) {
  if (status === "awaiting_selection") return "Ready to select";
  if (status === "completed") return "Completed";
  if (status === "partial") return "Partial";
  if (status === "failed") return "Failed";
  if (status === "running") return "Running";
  if (status === "pending") return "Queued";
  return status || "Idle";
}

function badge(status) {
  return `<span class="badge ${esc(status)}"><span class="badge-dot" aria-hidden="true"></span>${esc(statusLabel(status))}</span>`;
}

function formatTime(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function parseNumericSize(sizeText) {
  if (!sizeText) return "";
  const m = String(sizeText).replace(/,/g, "").match(/\d+/);
  return m ? m[0] : "";
}

/* ==========================================================================
   Server Health, Mobile Drawer & Global Shortcuts
   ========================================================================== */

async function checkHealth() {
  const pill = $("#serverStatus");
  const txt = $("#serverStatusText");
  try {
    const r = await fetch("/api/health");
    if (r.ok) {
      pill.classList.add("online");
      pill.classList.remove("offline");
      txt.textContent = "Server online";
      return;
    }
    throw new Error("Offline");
  } catch {
    pill.classList.remove("online");
    pill.classList.add("offline");
    txt.textContent = "Server offline";
  }
}

function setRailOpen(open) {
  const rail = $("#configRail");
  const backdrop = $("#railBackdrop");
  const btn = $("#mobileRailBtn");
  rail.classList.toggle("open", open);
  backdrop.classList.toggle("hidden", !open);
  btn.setAttribute("aria-expanded", String(open));
}

$("#mobileRailBtn")?.addEventListener("click", () => {
  const open = !$("#configRail").classList.contains("open");
  setRailOpen(open);
});

$("#railBackdrop")?.addEventListener("click", () => setRailOpen(false));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    setRailOpen(false);
    if (document.activeElement?.tagName === "INPUT") {
      document.activeElement.blur();
    }
    return;
  }

  if (
    e.key === "/" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
  ) {
    e.preventDefault();
    if (window.innerWidth <= 1024) setRailOpen(true);
    $("#companyQuery")?.focus();
  }
});

$("#focusQueryBtn")?.addEventListener("click", () => {
  if (window.innerWidth <= 1024) {
    setRailOpen(true);
  }
  $("#companyQuery")?.focus();
});

/* ==========================================================================
   Sliders (with Live Fill Track), Presets, Cookie Toggle & Tabs
   ========================================================================== */

function updateSliderFill(el) {
  if (!el) return;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const val = Number(el.value || min);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  el.style.setProperty("--range-pct", `${pct.toFixed(1)}%`);
}

function bindSlider(id, labelId) {
  const el = $(`#${id}`);
  const lbl = $(`#${labelId}`);
  if (!el || !lbl) return;
  updateSliderFill(el);
  el.addEventListener("input", () => {
    lbl.textContent = el.value;
    updateSliderFill(el);
    const presets = document.querySelector(`[data-target="${id}"]`);
    presets?.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
  });
}

bindSlider("companyLimit", "companyLimitLabel");
bindSlider("hrPerCompany", "hrPerCompanyLabel");

$$(".preset-btns").forEach((group) => {
  const target = group.dataset.target;
  group.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slider = $(`#${target}`);
      slider.value = btn.dataset.val;
      $(`#${target}Label`).textContent = btn.dataset.val;
      updateSliderFill(slider);
      group.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });
});

$("#toggleCookieBtn")?.addEventListener("click", () => {
  const input = $("#linkedinCookie");
  if (!input) return;
  input.type = input.type === "password" ? "text" : "password";
});

function switchTab(tabName) {
  activeTab = tabName;
  $$(".segmented-tabs .tab").forEach((t) => {
    const isCurrent = t.dataset.tab === tabName;
    t.classList.toggle("active", isCurrent);
    t.setAttribute("aria-selected", String(isCurrent));
  });
  $("#tabCompanies").classList.toggle("hidden", tabName !== "companies");
  $("#tabSheet").classList.toggle("hidden", tabName !== "sheet");
  syncToolbarControls();
}

$$(".segmented-tabs .tab").forEach((tab) => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function syncToolbarControls() {
  const canSelect = currentJob?.status === "awaiting_selection";
  const hasContacts = (currentJob?.hr_contacts?.length || 0) > 0;
  $("#selectToolbar").classList.toggle("hidden", !(activeTab === "companies" && canSelect));
  $("#sheetFilterWrap").classList.toggle("hidden", !(activeTab === "sheet" && hasContacts));
}

/* ==========================================================================
   Accessible Sortable HR Sheet Table (modern-web-guidance compliant)
   ========================================================================== */

function sortSheetRows(rows, colIndex, type, direction) {
  const factor = direction === "ascending" ? 1 : -1;
  const getVal = (row) => {
    const cell = row.cells[colIndex];
    if (!cell) return "";
    return cell.dataset.value ?? cell.textContent.trim();
  };

  return rows.sort((a, b) => {
    const va = getVal(a);
    const vb = getVal(b);
    if (type === "number") {
      const na = Number(va);
      const nb = Number(vb);
      const aEmpty = va === "" || Number.isNaN(na);
      const bEmpty = vb === "" || Number.isNaN(nb);
      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;
      return factor * (na - nb);
    }
    return factor * collator.compare(va, vb);
  });
}

function reorderRowsDom(tbody, orderedRows) {
  const canMove = typeof tbody.moveBefore === "function";
  for (const row of orderedRows) {
    if (canMove) {
      tbody.moveBefore(row, null);
    } else {
      tbody.appendChild(row);
    }
  }
}

function sortSheetByButton(button, forcedDirection = null) {
  const table = $("#sheetTable");
  const tbody = $("#sheetBody");
  if (!table || !tbody) return;
  const dataRows = [...tbody.rows].filter((r) => !r.classList.contains("empty-row"));
  if (!dataRows.length) return;

  const th = button.closest("th");
  const direction =
    forcedDirection ||
    (th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending");

  for (const header of table.tHead.rows[0].cells) {
    header.removeAttribute("aria-sort");
  }
  th.setAttribute("aria-sort", direction);
  activeSort = { colIndex: th.cellIndex, direction };

  const sorted = sortSheetRows(dataRows, th.cellIndex, th.dataset.type || "text", direction);
  reorderRowsDom(tbody, sorted);

  const status = $("#sheetSortStatus");
  if (status) {
    status.textContent = `Sorted by ${button.textContent.trim()}, ${direction}, ${sorted.length} rows`;
  }
}

const sheetTableEl = $("#sheetTable");
if (sheetTableEl) {
  sheetTableEl.addEventListener("command", (event) => {
    if (event.command === "--sort" && event.source) {
      sortSheetByButton(event.source);
    }
  });
  if (!("commandForElement" in HTMLButtonElement.prototype)) {
    for (const button of sheetTableEl.tHead.querySelectorAll('button[command="--sort"]')) {
      button.addEventListener("click", () => sortSheetByButton(button));
    }
  }
}

/* ==========================================================================
   Collapsible Activity Console Dock
   ========================================================================== */

function setConsoleCollapsed(collapsed) {
  const dock = $("#activityDock");
  const btn = $("#consoleToggleBtn");
  dock.classList.toggle("collapsed", collapsed);
  btn.setAttribute("aria-expanded", String(!collapsed));
}

$("#dockHeaderToggle")?.addEventListener("click", (e) => {
  if (e.target.closest(".dock-right")) return;
  const collapsed = $("#activityDock").classList.contains("collapsed");
  setConsoleCollapsed(!collapsed);
});

$("#consoleToggleBtn")?.addEventListener("click", () => {
  const collapsed = $("#activityDock").classList.contains("collapsed");
  setConsoleCollapsed(!collapsed);
});

$$(".log-filter").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    logLevelFilter = btn.dataset.level;
    $$(".log-filter").forEach((b) => b.classList.toggle("active", b === btn));
    renderLogs();
  });
});

$("#copyLogsBtn")?.addEventListener("click", async (e) => {
  e.stopPropagation();
  const visible = filteredLogs();
  if (!visible.length) {
    showToast("No log lines to copy", "info");
    return;
  }
  const text = visible
    .map(
      (l) =>
        `${new Date(l.created_at).toLocaleTimeString()} [${String(l.level || "info").toUpperCase()}] ${l.message}${l.detail ? ` - ${l.detail}` : ""}`
    )
    .join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${visible.length} log line(s)`, "success");
  } catch {
    showToast("Clipboard unavailable", "error");
  }
});

function filteredLogs() {
  if (logLevelFilter === "all") return allLogs;
  return allLogs.filter((l) => (l.level || "info").toLowerCase() === logLevelFilter);
}

function renderLogs() {
  const panel = $("#logPanel");
  const items = filteredLogs();
  $("#dockLogCount").textContent = allLogs.length;
  $("#topbarLogsCount").textContent = allLogs.length;

  if (!items.length) {
    panel.innerHTML = `<div class="log-placeholder">${
      allLogs.length
        ? `No ${esc(logLevelFilter)} log entries in this run.`
        : "Waiting for discovery or HR extraction run…"
    }</div>`;
    return;
  }

  panel.innerHTML = "";
  for (const log of items) {
    const line = document.createElement("div");
    line.className = `log-line ${esc(log.level)}`;
    const t = new Date(log.created_at).toLocaleTimeString();
    line.innerHTML = `<span class="time">${esc(t)}</span><span class="lvl">[${esc((log.level || "info").toUpperCase())}]</span><span>${esc(log.message)}</span>${
      log.detail ? `<span class="detail">${esc(log.detail)}</span>` : ""
    }`;
    panel.appendChild(line);
  }
  panel.scrollTop = panel.scrollHeight;
}

function appendLog(log) {
  allLogs.push(log);
  const panel = $("#logPanel");
  const placeholder = panel.querySelector(".log-placeholder");
  if (placeholder) placeholder.remove();

  $("#dockLogCount").textContent = allLogs.length;
  $("#topbarLogsCount").textContent = allLogs.length;

  if (logLevelFilter !== "all" && (log.level || "info").toLowerCase() !== logLevelFilter) {
    return;
  }

  const line = document.createElement("div");
  line.className = `log-line ${esc(log.level)}`;
  const t = new Date(log.created_at).toLocaleTimeString();
  line.innerHTML = `<span class="time">${esc(t)}</span><span class="lvl">[${esc((log.level || "info").toUpperCase())}]</span><span>${esc(log.message)}</span>${
    log.detail ? `<span class="detail">${esc(log.detail)}</span>` : ""
  }`;
  panel.appendChild(line);
  panel.scrollTop = panel.scrollHeight;
}

/* ==========================================================================
   Step Progress & Results Rendering
   ========================================================================== */

function updateStepPills(job) {
  const s1 = $("#stepPill1");
  const s2 = $("#stepPill2");
  const bar = $("#pipelineProgressFill");
  s1.className = "step-pill";
  s2.className = "step-pill";
  bar.className = "progress-fill";

  if (job.status === "running" && (job.step || 1) === 1) {
    s1.classList.add("active");
    bar.style.width = "28%";
  } else if (
    job.status === "awaiting_selection" ||
    (job.companies?.length && !job.hr_contacts?.length && (job.step || 1) === 1)
  ) {
    s1.classList.add("done");
    s2.classList.add("active");
    bar.style.width = "54%";
  } else if (job.status === "running" && job.step === 2) {
    s1.classList.add("done");
    s2.classList.add("active");
    bar.style.width = "76%";
  } else if (job.status === "completed") {
    s1.classList.add("done");
    s2.classList.add("done");
    bar.style.width = "100%";
    bar.classList.add("done");
  } else if (job.status === "partial" || job.hr_contacts?.length) {
    s1.classList.add("done");
    s2.classList.add("done");
    bar.style.width = "100%";
  } else if (job.status === "failed") {
    if (job.step === 2) {
      s1.classList.add("done");
      s2.classList.add("active");
      bar.style.width = "70%";
    } else {
      s1.classList.add("active");
      bar.style.width = "25%";
    }
    bar.classList.add("failed");
  } else {
    s1.classList.add("active");
    bar.style.width = "12%";
  }
}

function updateSelectedUI() {
  const count = selectedIds.size;
  $("#statSelected").textContent = count;
  const label = $("#findHrBtnLabel");
  if (label) {
    label.textContent = count > 0 ? `Find HR contacts (${count})` : "Find HR contacts";
  }
}

function toggleCompanySelect(id, checked) {
  if (checked) selectedIds.add(id);
  else selectedIds.delete(id);
  const card = document.querySelector(`.company-card[data-id="${id}"]`);
  card?.classList.toggle("selected", checked);
  updateSelectedUI();
}

function renderCompanies(job) {
  const el = $("#companyCards");
  const canSelect = job.status === "awaiting_selection";
  $("#step2Panel").classList.toggle("hidden", !canSelect);

  if (!job.companies?.length) {
    const emptyMsg =
      job.status === "running"
        ? "Searching LinkedIn and web indexes for companies…"
        : "No company records matched this query.";
    el.innerHTML = `<div class="inline-empty">
      <img src="/assets/hirely-mascot.png" alt="" class="mascot-inline" width="56" height="56" />
      <div>${esc(emptyMsg)}</div>
    </div>`;
    updateSelectedUI();
    return;
  }

  if (canSelect && selectedIds.size === 0 && !job.companies.some((c) => c.selected)) {
    for (const c of job.companies) selectedIds.add(c.id);
  }

  el.innerHTML = job.companies
    .map((c) => {
      const facts = [
        c.industry ? ["Industry", c.industry] : null,
        c.company_size ? ["Size", c.company_size] : null,
        c.headquarters ? ["HQ", c.headquarters] : null,
        c.follower_count ? ["Followers", c.follower_count] : null,
      ].filter(Boolean);

      return `<article class="company-card ${canSelect ? "selectable" : ""} ${
        selectedIds.has(c.id) ? "selected" : ""
      }" data-id="${c.id}">
        <div class="company-card-head">
          ${
            canSelect
              ? `<input type="checkbox" class="company-card-check" aria-label="Select ${esc(
                  c.name
                )}" data-cid="${c.id}" ${selectedIds.has(c.id) ? "checked" : ""} />`
              : ""
          }
          <div class="company-card-title">
            <h3>${esc(c.name)}</h3>
          </div>
        </div>
        ${
          facts.length
            ? `<div class="company-facts">${facts
                .map(
                  ([k, v]) =>
                    `<div class="fact-item"><span class="fact-k">${esc(
                      k
                    )}</span><span class="fact-v" title="${esc(v)}">${esc(v)}</span></div>`
                )
                .join("")}</div>`
            : ""
        }
        ${
          c.description
            ? `<p class="company-desc">${esc(String(c.description))}</p>`
            : ""
        }
        ${
          c.linkedin_url || c.website
            ? `<div class="company-links">
                ${c.linkedin_url ? extLink(c.linkedin_url, "LinkedIn page") : ""}
                ${c.website ? extLink(c.website, "Website") : ""}
              </div>`
            : ""
        }
      </article>`;
    })
    .join("");

  $$(".company-card.selectable input[type=checkbox]").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      e.stopPropagation();
      toggleCompanySelect(Number(cb.dataset.cid), cb.checked);
    });
  });

  $$(".company-card.selectable").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("a") || e.target.tagName === "INPUT") return;
      const id = Number(card.dataset.id);
      const cb = card.querySelector("input[type=checkbox]");
      cb.checked = !cb.checked;
      toggleCompanySelect(id, cb.checked);
    });
  });

  updateSelectedUI();
}

function renderSheet(job) {
  const body = $("#sheetBody");
  const table = $("#sheetTable");
  const contacts = job.hr_contacts || [];
  const q = ($("#sheetFilterInput")?.value || "").trim().toLowerCase();

  if (!contacts.length) {
    const msg =
      job.status === "awaiting_selection"
        ? "Select target companies in the Companies tab and click Find HR contacts."
        : job.status === "running" && job.step === 2
          ? "Scanning LinkedIn and search results for HR contacts…"
          : "No HR contacts recorded for this run yet.";
    body.innerHTML = `<tr class="empty-row"><td colspan="10">
      <div class="empty-table-box">
        <img src="/assets/hirely-mascot.png" alt="" class="mascot-inline" width="56" height="56" />
        <span>${esc(msg)}</span>
      </div>
    </td></tr>`;
    $("#sheetMatchCount").textContent = "";
    return;
  }

  const coMap = Object.fromEntries((job.companies || []).map((c) => [c.id, c]));
  const rows = [];

  for (const p of contacts) {
    const c = coMap[p.company_id] || job.companies?.find((x) => x.name === p.company_name);
    if (q) {
      const hay = [
        p.company_name,
        c?.industry,
        c?.headquarters,
        p.person_name,
        p.job_title,
        p.location,
        p.match_reason,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const sizeNum = parseNumericSize(c?.company_size);
    rows.push(`<tr>
      <td class="col-company col-sticky">${esc(p.company_name)}</td>
      <td>${esc(c?.industry || "-")}</td>
      <td class="mono tabular" data-value="${esc(sizeNum)}">${esc(c?.company_size || "-")}</td>
      <td>${esc(c?.headquarters || "-")}</td>
      <td>${extLink(c?.linkedin_url, "Company", true)}</td>
      <td class="col-person">${esc(p.person_name)}</td>
      <td class="col-title">${esc(p.job_title || "-")}</td>
      <td>${extLink(p.profile_url, "Profile", true)}</td>
      <td>${esc(p.location || "-")}</td>
      <td>${esc(p.match_reason || "-")}</td>
    </tr>`);
  }

  $("#sheetMatchCount").textContent = q
    ? `${rows.length} / ${contacts.length} rows`
    : `${contacts.length} rows`;

  if (!rows.length) {
    body.innerHTML = `<tr class="empty-row"><td colspan="10">No HR contacts match "${esc(q)}".</td></tr>`;
    return;
  }

  body.innerHTML = rows.join("");

  if (activeSort.colIndex != null && table?.tHead?.rows[0]?.cells[activeSort.colIndex]) {
    const btn = table.tHead.rows[0].cells[activeSort.colIndex].querySelector("button");
    if (btn) sortSheetByButton(btn, activeSort.direction);
  }
}

$("#sheetFilterInput")?.addEventListener("input", () => {
  if (currentJob) renderSheet(currentJob);
});

function renderJob(job, options = {}) {
  currentJob = job;
  $("#workspaceSkeleton").classList.add("hidden");
  $("#welcomeView").classList.add("hidden");
  $("#jobView").classList.remove("hidden");

  $("#jobTitle").textContent = job.company_query;
  $("#jobStatusBadge").innerHTML = badge(job.status);
  $("#jobMeta").textContent = `Step ${job.step || 1} of 2 | ${formatTime(
    job.started_at || job.created_at
  )}`;

  const cosCount = job.companies_found ?? job.companies?.length ?? 0;
  const hrCount = job.hr_contacts_found ?? job.hr_contacts?.length ?? 0;
  $("#statCompanies").textContent = cosCount;
  $("#statHr").textContent = hrCount;
  $("#statHrTarget").textContent = job.hr_per_company ?? "-";
  $("#tabCompaniesCount").textContent = job.companies?.length ?? cosCount;
  $("#tabSheetCount").textContent = job.hr_contacts?.length ?? hrCount;

  updateStepPills(job);

  const banner = $("#failureBanner");
  if (job.failure_reason && job.status !== "awaiting_selection") {
    banner.textContent = job.failure_reason;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }

  const hasHr = (job.hr_contacts?.length || 0) > 0;
  const exportBtn = $("#exportBtn");
  exportBtn.classList.toggle("hidden", !hasHr);
  exportBtn.onclick = () => window.open(`/api/jobs/${job.id}/export.csv`, "_blank");

  allLogs = Array.isArray(job.logs) ? [...job.logs] : [];
  renderLogs();

  renderCompanies(job);
  renderSheet(job);

  if (options.autoTab) {
    switchTab(hasHr && job.step === 2 ? "sheet" : "companies");
  } else {
    syncToolbarControls();
  }

  $("#submitBtn").disabled = job.status === "running";
  $("#findHrBtn").disabled =
    job.status === "running" || job.status !== "awaiting_selection";
}

/* ==========================================================================
   History List & Filter
   ========================================================================== */

function renderHistoryList() {
  const list = $("#historyList");
  const filter = ($("#historySearch")?.value || "").trim().toLowerCase();
  $("#historyCountBadge").textContent = allJobs.length;

  const filtered = filter
    ? allJobs.filter((j) =>
        `${j.company_query} ${j.status}`.toLowerCase().includes(filter)
      )
    : allJobs;

  if (!filtered.length) {
    list.innerHTML = `<div class="history-empty">${
      allJobs.length ? `No runs matching "${esc(filter)}".` : "No saved searches yet."
    }</div>`;
    return;
  }

  list.innerHTML = filtered
    .map(
      (j) => `<button type="button" class="history-item ${
        j.id === activeJobId ? "active" : ""
      }" data-id="${esc(j.id)}">
        <div class="history-item-top">
          <span class="history-query">${esc(j.company_query)}</span>
          ${badge(j.status)}
        </div>
        <div class="history-meta mono tabular">
          <span>${j.companies_found || 0} cos, ${j.hr_contacts_found || 0} HR</span>
          <span>${esc(formatTime(j.created_at))}</span>
        </div>
      </button>`
    )
    .join("");

  $$(".history-item").forEach((el) => {
    el.addEventListener("click", () => {
      selectJob(el.dataset.id);
      if (window.innerWidth <= 1024) setRailOpen(false);
    });
  });
}

$("#historySearch")?.addEventListener("input", renderHistoryList);

async function loadHistory() {
  try {
    allJobs = await (await fetch("/api/jobs")).json();
    renderHistoryList();
  } catch {
    showToast("Could not load run history", "error");
  }
}

async function selectJob(id) {
  activeJobId = id;
  selectedIds = new Set();
  activeSort = { colIndex: null, direction: "ascending" };
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  $("#welcomeView").classList.add("hidden");
  $("#jobView").classList.add("hidden");
  $("#workspaceSkeleton").classList.remove("hidden");

  try {
    const res = await fetch(`/api/jobs/${id}`);
    if (!res.ok) {
      throw new Error("Failed to load run details");
    }
    const job = await res.json();
    if (job.companies?.length) {
      for (const c of job.companies.filter((x) => x.selected)) {
        selectedIds.add(c.id);
      }
    }

    renderJob(job, { autoTab: true });
    renderHistoryList();

    if (job.status === "running" || job.status === "pending") {
      setConsoleCollapsed(false);
      connectStream(id);
    }
  } catch (err) {
    $("#workspaceSkeleton").classList.add("hidden");
    $("#welcomeView").classList.remove("hidden");
    showToast(err.message || "Failed to load run details", "error");
  }
}

/* ==========================================================================
   Live SSE Updates & Step Actions
   ========================================================================== */

function connectStream(id) {
  if (eventSource) {
    eventSource.close();
  }
  eventSource = new EventSource(`/api/jobs/${id}/stream`);
  eventSource.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.type === "log" && d.log) {
      appendLog(d.log);
    }
    if (d.type === "progress") {
      if (d.companies_found != null) $("#statCompanies").textContent = d.companies_found;
      if (d.total != null) $("#statHr").textContent = d.total;
    }
    if (
      d.type === "company" ||
      d.type === "hr_contacts" ||
      d.type === "done" ||
      d.type === "status"
    ) {
      fetch(`/api/jobs/${id}`)
        .then((r) => r.json())
        .then((j) => {
          const autoSwitch =
            d.type === "done" && j.step === 2 && (j.hr_contacts?.length || 0) > 0;
          renderJob(j, { autoTab: autoSwitch });
          if (d.type === "done") {
            eventSource?.close();
            eventSource = null;
            $("#submitBtn").disabled = false;
            $("#findHrBtn").disabled = j.status !== "awaiting_selection";
            loadHistory();
            if (j.status === "awaiting_selection") {
              showToast(`Step 1 ready: ${j.companies?.length || 0} companies discovered`, "success");
            } else if (j.status === "completed") {
              showToast(`Extracted ${j.hr_contacts?.length || 0} HR contacts`, "success");
            } else if (j.status === "failed") {
              showToast(j.failure_reason || "Job failed", "error");
            }
          }
        })
        .catch(() => {});
    }
  };
}

async function parseJsonResponse(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      res.ok
        ? "Invalid server response"
        : `Server error (${res.status}): ensure HIRELY server is running`
    );
  }
}

$("#searchForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  selectedIds = new Set();
  activeSort = { colIndex: null, direction: "ascending" };
  const btn = $("#submitBtn");
  btn.disabled = true;

  try {
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyQuery: $("#companyQuery").value.trim(),
        companyLimit: Number($("#companyLimit").value),
        hrPerCompany: Number($("#hrPerCompany")?.value || 10),
      }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) {
      showToast(data.reason || data.error || `Request failed (${res.status})`, "error");
      btn.disabled = false;
      return;
    }

    activeJobId = data.id;
    renderJob(data, { autoTab: true });
    setConsoleCollapsed(false);
    connectStream(data.id);
    if (window.innerWidth <= 1024) setRailOpen(false);
    await loadHistory();
  } catch (err) {
    showToast(err.message, "error");
    btn.disabled = false;
  }
});

$("#findHrBtn").addEventListener("click", async () => {
  if (!activeJobId || !selectedIds.size) {
    showToast("Select at least one company first", "error");
    return;
  }

  $("#findHrBtn").disabled = true;
  try {
    const res = await fetch(`/api/jobs/${activeJobId}/find-hr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyIds: [...selectedIds],
        hrPerCompany: Number($("#hrPerCompany").value),
        linkedinCookie: $("#linkedinCookie").value.trim() || undefined,
      }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) {
      showToast(data.error || `Request failed (${res.status})`, "error");
      $("#findHrBtn").disabled = false;
      return;
    }

    renderJob(data);
    setConsoleCollapsed(false);
    connectStream(activeJobId);
  } catch (err) {
    showToast(err.message, "error");
    $("#findHrBtn").disabled = false;
  }
});

$("#selectAllBtn")?.addEventListener("click", () => {
  $$(".company-card.selectable input[type=checkbox]").forEach((cb) => {
    cb.checked = true;
    selectedIds.add(Number(cb.dataset.cid));
    cb.closest(".company-card")?.classList.add("selected");
  });
  updateSelectedUI();
});

$("#clearSelBtn")?.addEventListener("click", () => {
  selectedIds.clear();
  $$(".company-card.selectable input[type=checkbox]").forEach((cb) => {
    cb.checked = false;
    cb.closest(".company-card")?.classList.remove("selected");
  });
  updateSelectedUI();
});

checkHealth();
loadHistory();
