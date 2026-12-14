(() => {
  "use strict";

  const STATUSES = ["Reserved", "Queued", "Resume ready", "In progress", "Submitted", "Blocked", "Skipped", "Rejected", "Interview", "Assessment", "Offer"];
  const SOURCES = ["greenhouse", "lever", "ashby", "dice", "workday", "linkedin", "other"];
  const SENT = new Set(["Submitted", "Rejected", "Interview", "Assessment", "Offer"]);
  const REPLIED = new Set(["Rejected", "Interview", "Assessment", "Offer"]);
  const SOURCE_LABEL = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", dice: "Dice", workday: "Workday", linkedin: "LinkedIn", other: "Other" };
  const STATUS_RANK = Object.fromEntries(STATUSES.map((status, index) => [status, index]));
  const $ = (id) => document.getElementById(id);
  const state = { q: "", status: "", source: "", track: "", sort: "last_update", dir: -1, rows: [], demo: false };

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  const localISO = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  const addDays = (iso, days) => {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + days);
    return localISO(date);
  };

  const monday = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const offset = date.getDay() === 0 ? 6 : date.getDay() - 1;
    date.setDate(date.getDate() - offset);
    return localISO(date);
  };

  const formatDate = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };

  const formatStamp = (value) => {
    const time = Date.parse(value || "");
    if (!Number.isFinite(time)) return "not yet";
    return new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  };

  const safeUrl = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  };

  const sourceLabel = (source) => SOURCE_LABEL[source] || "Other";

  function demoRows() {
    const today = localISO(new Date());
    const day = (offset) => addDays(today, -offset);
    return [
      { id: "EX-1001", company: "Example Labs", role: "Data Analyst", track: "Analytics", source: "greenhouse", job_url: "https://example.com/jobs/analyst", status: "Interview", applied_at: day(2), last_update: day(0), notes_public: "Example only" },
      { id: "EX-1002", company: "Sample Systems", role: "Backend Engineer", track: "Software", source: "lever", job_url: "https://example.com/jobs/backend", status: "Submitted", applied_at: day(1), last_update: day(1), notes_public: "" },
      { id: "EX-1003", company: "Demo Health", role: "Product Analyst", track: "Product", source: "ashby", job_url: "https://example.com/jobs/product", status: "Assessment", applied_at: day(6), last_update: day(3), notes_public: "" },
      { id: "EX-1004", company: "Placeholder Inc", role: "Data Engineer", track: "Data", source: "workday", job_url: "https://example.com/jobs/data", status: "Rejected", applied_at: day(10), last_update: day(4), notes_public: "" },
      { id: "EX-1005", company: "Example Studio", role: "ML Engineer", track: "Software", source: "linkedin", job_url: "https://example.com/jobs/ml", status: "Offer", applied_at: day(14), last_update: day(1), notes_public: "" },
      { id: "EX-1006", company: "Sample Robotics", role: "Controls Engineer", track: "Hardware", source: "dice", job_url: "https://example.com/jobs/controls", status: "Queued", applied_at: day(0), last_update: day(0), notes_public: "" },
      { id: "EX-1007", company: "Example Cloud", role: "Site Reliability Engineer", track: "Software", source: "greenhouse", job_url: "https://example.com/jobs/sre", status: "Submitted", applied_at: day(0), last_update: day(0), notes_public: "" },
      { id: "EX-1008", company: "North Sample", role: "Business Analyst", track: "Analytics", source: "other", job_url: "https://example.com/jobs/ba", status: "Blocked", applied_at: day(20), last_update: day(8), notes_public: "" },
      { id: "EX-1009", company: "Example Finance", role: "Risk Analyst", track: "Finance", source: "workday", job_url: "", status: "Resume ready", applied_at: "", last_update: day(2), notes_public: "Example note" },
      { id: "EX-1010", company: "Sample Retail", role: "Analytics Intern", track: "Analytics", source: "lever", job_url: "https://example.com/jobs/intern", status: "Skipped", applied_at: day(18), last_update: day(18), notes_public: "" }
    ];
  }

  async function loadJson(name) {
    const urls = [`data/${name}`, `../data/${name}`];
    for (const url of urls) {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok) return await response.json();
      } catch {
        /* try the other location */
      }
    }
    throw new Error(`Could not load ${name}`);
  }

  function headline(rows) {
    const today = localISO(new Date());
    const week = monday(today);
    const sent = rows.filter((row) => SENT.has(row.status) && row.applied_at);
    const replied = rows.filter((row) => REPLIED.has(row.status));
    const sentTotal = rows.filter((row) => SENT.has(row.status)).length;
    const rate = sentTotal ? `${Math.round((replied.length / sentTotal) * 100)}%` : "—";
    return [
      ["Submitted", String(sentTotal), "Sent applications"],
      ["This week", String(sent.filter((row) => row.applied_at >= week && row.applied_at <= today).length), "Sent since Monday"],
      ["Today", String(sent.filter((row) => row.applied_at === today).length), "Sent today"],
      ["Interviews", String(rows.filter((row) => row.status === "Interview").length), "Current status"],
      ["Assessments", String(rows.filter((row) => row.status === "Assessment").length), "Current status"],
      ["Offers", String(rows.filter((row) => row.status === "Offer").length), "Current status"],
      ["Rejections", String(rows.filter((row) => row.status === "Rejected").length), "Current status"],
      ["Reply rate", rate, sentTotal ? `${replied.length} of ${sentTotal} sent got a response` : "No sent applications yet"]
    ];
  }

  function renderMetrics(rows) {
    $("metrics").replaceChildren(...headline(rows).map(([label, value, hint]) => {
      const card = el("article", "metric");
      card.title = hint;
      card.append(el("b", "", value), el("span", "", label));
      return card;
    }));
  }

  function renderBreakdown(rows) {
    const host = $("by-status");
    const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
    for (const row of rows) if (counts[row.status] != null) counts[row.status] += 1;
    const max = Math.max(1, ...Object.values(counts));
    host.replaceChildren();
    if (!rows.length) {
      host.append(el("p", "muted", "No applications yet."));
      return;
    }
    for (const status of STATUSES) {
      const line = el("div", "bar-row");
      const track = el("div", "bar-track");
      const fill = el("span", "bar-fill");
      fill.style.width = `${Math.round((counts[status] / max) * 100)}%`;
      track.append(fill);
      line.append(el("span", "", status), track, el("b", "", String(counts[status])));
      host.append(line);
    }
  }

  function renderChart(rows) {
    const today = localISO(new Date());
    const days = Array.from({ length: 30 }, (_, index) => addDays(today, index - 29));
    const counts = Object.fromEntries(days.map((day) => [day, 0]));
    for (const row of rows) {
      if (SENT.has(row.status) && counts[row.applied_at] != null) counts[row.applied_at] += 1;
    }
    const chart = $("chart");
    const total = days.reduce((sum, day) => sum + counts[day], 0);
    if (!total) {
      chart.replaceChildren(el("p", "muted", "No sent applications in the last 30 days."));
      chart.setAttribute("aria-label", "No sent applications in the last 30 days");
      return;
    }
    const max = Math.max(...Object.values(counts));
    chart.replaceChildren(...days.map((day, index) => {
      const count = counts[day];
      const col = el("div", "col");
      col.title = `${formatDate(day)}: ${count}`;
      const bar = el("div", count ? "bar on" : "bar");
      bar.style.height = `${Math.round((count / max) * 100)}%`;
      const showLabel = index === days.length - 1 || index % 5 === 0;
      col.append(bar, el("span", "col-label", showLabel ? day.slice(8) : ""));
      return col;
    }));
    chart.setAttribute("aria-label", `Sent applications per day for the last 30 days. ${total} total.`);
  }

  function renderGroup(host, rows, key, labelFor) {
    const counts = new Map();
    for (const row of rows) {
      const label = labelFor(row[key] || "");
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    host.replaceChildren();
    if (!counts.size) {
      host.append(el("p", "muted", "No applications yet."));
      return;
    }
    for (const [label, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const chip = el("span", "chip", label);
      chip.append(el("b", "", String(count)));
      host.append(chip);
    }
  }

  function options(select, values, current, labelFor) {
    const all = el("option", "", "All");
    all.value = "";
    select.replaceChildren(all, ...values.map((value) => {
      const option = el("option", "", labelFor(value));
      option.value = value;
      return option;
    }));
    select.value = current;
  }

  function visibleRows() {
    const query = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return state.rows.filter((row) => {
      if (state.status && row.status !== state.status) return false;
      if (state.source && row.source !== state.source) return false;
      if (state.track && (row.track || "Unspecified") !== state.track) return false;
      if (!query.length) return true;
      const hay = [row.company, row.role, row.track, row.source, row.status, row.notes_public, row.id].join(" ").toLowerCase();
      return query.every((part) => hay.includes(part));
    });
  }

  function compare(a, b) {
    const key = state.sort;
    const rank = (row) => key === "status" ? (STATUS_RANK[row.status] ?? 99) : key === "source" ? sourceLabel(row.source) : (row[key] || "");
    const left = rank(a);
    const right = rank(b);
    if (left === right) return (a.company || "").localeCompare(b.company || "");
    if (left === "" || left == null) return 1;
    if (right === "" || right == null) return -1;
    const order = left < right ? -1 : 1;
    return order * state.dir;
  }

  function renderTable() {
    const rows = visibleRows().sort(compare);
    $("row-count").textContent = `${rows.length} of ${state.rows.length}`;
    for (const button of document.querySelectorAll("th button")) {
      const th = button.parentElement;
      const active = button.dataset.sort === state.sort;
      button.dataset.label = button.dataset.label || button.textContent;
      th.setAttribute("aria-sort", active ? (state.dir < 0 ? "descending" : "ascending") : "none");
      button.textContent = button.dataset.label + (active ? (state.dir < 0 ? " ↓" : " ↑") : "");
    }
    const body = $("rows");
    body.replaceChildren(...rows.map((row) => {
      const tr = document.createElement("tr");
      const company = document.createElement("td");
      const href = safeUrl(row.job_url);
      if (href) {
        const link = el("a", "", row.company || "Untitled");
        link.href = href;
        link.rel = "noopener noreferrer";
        link.target = "_blank";
        company.append(link);
      } else company.textContent = row.company || "—";
      const status = el("td");
      if (row.status) {
        const pill = el("span", "pill", row.status);
        pill.dataset.status = row.status;
        status.append(pill);
      } else status.textContent = "—";
      const notes = el("td", "notes", row.notes_public || "—");
      tr.append(
        company,
        el("td", "", row.role || "—"),
        el("td", "", row.track || "—"),
        el("td", "", sourceLabel(row.source)),
        status,
        el("td", "", formatDate(row.applied_at)),
        el("td", "", formatDate(row.last_update)),
        notes
      );
      return tr;
    }));
    const empty = $("empty");
    if (!state.rows.length) {
      empty.hidden = false;
      empty.textContent = "No applications yet. This page fills in when data/applications.json is updated. Add ?demo=1 to the address to see example data.";
    } else if (!rows.length) {
      empty.hidden = false;
      empty.textContent = "Nothing matches these filters.";
    } else empty.hidden = true;
  }

  function render() {
    renderMetrics(state.rows);
    renderBreakdown(state.rows);
    renderChart(state.rows);
    renderGroup($("by-source"), state.rows, "source", sourceLabel);
    renderGroup($("by-track"), state.rows, "track", (track) => track || "Unspecified");
    const tracks = [...new Set(state.rows.map((row) => row.track || "Unspecified"))].sort();
    options($("f-status"), STATUSES, state.status, (value) => value);
    options($("f-source"), SOURCES, state.source, sourceLabel);
    options($("f-track"), tracks, state.track, (value) => value);
    renderTable();
  }

  function showError(message) {
    const node = $("error");
    node.hidden = false;
    node.textContent = message;
  }

  $("q").addEventListener("input", () => { state.q = $("q").value; renderTable(); });
  for (const [id, key] of [["f-status", "status"], ["f-source", "source"], ["f-track", "track"]]) {
    $(id).addEventListener("change", () => { state[key] = $(id).value; renderTable(); });
  }
  for (const button of document.querySelectorAll("th button")) {
    button.addEventListener("click", () => {
      if (state.sort === button.dataset.sort) state.dir *= -1;
      else { state.sort = button.dataset.sort; state.dir = button.dataset.sort.endsWith("_at") || button.dataset.sort === "last_update" ? -1 : 1; }
      renderTable();
    });
  }

  async function start() {
    const params = new URLSearchParams(location.search);
    state.demo = params.get("demo") === "1";
    try {
      if (state.demo) {
        state.rows = demoRows();
        $("banner").hidden = false;
        $("banner").textContent = "Example data. These are not real applications.";
        $("updated").textContent = "Last updated: example data";
      } else {
        const applications = await loadJson("applications.json");
        if (!Array.isArray(applications)) throw new Error("applications.json must be an array");
        state.rows = applications.filter((row) => row && typeof row === "object");
        let generated = null;
        try {
          const summary = await loadJson("summary.json");
          generated = summary && summary.generated_at;
        } catch {
          generated = null;
        }
        $("updated").textContent = `Last updated: ${formatStamp(generated)}`;
      }
      render();
    } catch {
      showError("The application list could not be loaded.");
      $("updated").textContent = "Last updated: unavailable";
      render();
    }
  }

  start();
})();
