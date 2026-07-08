/* ============================================================
   StudyFlow — shared application logic
   Loaded on every page BEFORE the page-specific inline script.
   ============================================================ */
const App = (function () {
  "use strict";

  const TASKS_KEY = "studyflow.tasks.v2";
  const DAILY_ITEMS_KEY = "studyflow.dailyItems.v1";
  const DAILY_LOG_KEY = "studyflow.dailyLog.v1";
  const THEME_KEY = "studyflow.theme";

  /* ---------------- generic helpers ---------------- */
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.from((ctx || document).querySelectorAll(sel)); }
  function uid() { return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str == null ? "" : String(str);
    return div.innerHTML;
  }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function toDateStr(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function todayStr() { return toDateStr(new Date()); }
  function parseDate(str) { return new Date(str + "T00:00:00"); }
  function addDays(dateStr, n) {
    const d = parseDate(dateStr);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  }
  function daysUntil(dateStr) {
    if (!dateStr) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((parseDate(dateStr) - today) / 86400000);
  }
  function formatDate(dateStr, opts) {
    if (!dateStr) return "";
    return parseDate(dateStr).toLocaleDateString(undefined, opts || { month: "short", day: "numeric" });
  }
  function mondayOf(dateStr) {
    const d = parseDate(dateStr);
    const day = d.getDay(); // 0 = Sun
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return toDateStr(d);
  }

  /* ---------------- storage: tasks ---------------- */
  function loadTasks() {
    try { return JSON.parse(localStorage.getItem(TASKS_KEY)) || []; } catch (e) { return []; }
  }
  function saveTasks(tasks) {
    localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    document.dispatchEvent(new CustomEvent("tasks:changed"));
  }
  function addTask(data) {
    const tasks = loadTasks();
    const task = { id: uid(), createdAt: Date.now(), status: "todo", description: "", ...data };
    tasks.push(task);
    saveTasks(tasks);
    return task;
  }
  function updateTask(id, data) {
    const tasks = loadTasks();
    const t = tasks.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, data);
    saveTasks(tasks);
    return t;
  }
  function deleteTask(id) {
    const tasks = loadTasks().filter((t) => t.id !== id);
    saveTasks(tasks);
  }
  function getTask(id) { return loadTasks().find((t) => t.id === id) || null; }
  function tasksByDate(dateStr) { return loadTasks().filter((t) => t.dueDate === dateStr); }

  function dueInfo(task) {
    if (task.status === "done") return { cls: "done", text: "Done", icon: "fa-circle-check" };
    const diff = daysUntil(task.dueDate);
    if (diff === null) return { cls: "ok", text: "No date", icon: "fa-calendar" };
    if (diff < 0) return { cls: "over", text: `Overdue ${Math.abs(diff)}d`, icon: "fa-triangle-exclamation" };
    if (diff === 0) return { cls: "soon", text: "Due today", icon: "fa-bolt" };
    if (diff <= 3) return { cls: "soon", text: `Due in ${diff}d`, icon: "fa-clock" };
    return { cls: "ok", text: formatDate(task.dueDate), icon: "fa-calendar" };
  }
  function urgentClass(task) {
    if (task.status === "done") return "urgent-done";
    const diff = daysUntil(task.dueDate);
    if (diff === null) return "";
    if (diff < 0) return "urgent-over";
    if (diff <= 3) return "urgent-soon";
    return "";
  }

  /* ---------------- storage: daily checklist ---------------- */
  function loadDailyItems() {
    try { return JSON.parse(localStorage.getItem(DAILY_ITEMS_KEY)) || []; } catch (e) { return []; }
  }
  function saveDailyItems(items) {
    localStorage.setItem(DAILY_ITEMS_KEY, JSON.stringify(items));
    document.dispatchEvent(new CustomEvent("daily:changed"));
  }
  function addDailyItem(title) {
    const items = loadDailyItems();
    items.push({ id: uid(), title, createdAt: Date.now() });
    saveDailyItems(items);
  }
  function removeDailyItem(id) {
    saveDailyItems(loadDailyItems().filter((i) => i.id !== id));
    const log = loadDailyLog();
    Object.keys(log).forEach((date) => { delete log[date][id]; });
    saveDailyLog(log);
  }
  function loadDailyLog() {
    try { return JSON.parse(localStorage.getItem(DAILY_LOG_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveDailyLog(log) {
    localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(log));
    document.dispatchEvent(new CustomEvent("daily:changed"));
  }
  function toggleDailyCheck(dateStr, itemId) {
    const log = loadDailyLog();
    if (!log[dateStr]) log[dateStr] = {};
    log[dateStr][itemId] = !log[dateStr][itemId];
    saveDailyLog(log);
    return log[dateStr][itemId];
  }
  function isDayComplete(dateStr, items, log) {
    items = items || loadDailyItems();
    log = log || loadDailyLog();
    if (items.length === 0) return false;
    const day = log[dateStr] || {};
    return items.every((i) => day[i.id]);
  }
  function calculateStreak() {
    const items = loadDailyItems();
    const log = loadDailyLog();
    if (items.length === 0) return { current: 0, best: 0 };
    let current = 0;
    let cursor = todayStr();
    // if today isn't complete yet, start counting from yesterday (today still in progress)
    if (!isDayComplete(cursor, items, log)) cursor = addDays(cursor, -1);
    while (isDayComplete(cursor, items, log)) {
      current++;
      cursor = addDays(cursor, -1);
    }
    // best streak: scan all logged dates
    const dates = Object.keys(log).sort();
    let best = 0, run = 0, prev = null;
    dates.forEach((d) => {
      if (isDayComplete(d, items, log)) {
        run = prev && addDays(prev, 1) === d ? run + 1 : 1;
        best = Math.max(best, run);
      } else { run = 0; }
      prev = d;
    });
    best = Math.max(best, current);
    return { current, best };
  }
  function last14Days() {
    const items = loadDailyItems();
    const log = loadDailyLog();
    const out = [];
    for (let i = 13; i >= 0; i--) {
      const d = addDays(todayStr(), -i);
      const dayLog = log[d] || {};
      const doneCount = items.filter((it) => dayLog[it.id]).length;
      out.push({
        date: d,
        complete: items.length > 0 && doneCount === items.length,
        partial: doneCount > 0 && doneCount < items.length,
      });
    }
    return out;
  }

  /* ---------------- theme ---------------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    $all("[data-theme-knob]").forEach((k) => {
      k.innerHTML = theme === "dark" ? '<i class="fa-solid fa-moon"></i>' : '<i class="fa-solid fa-sun"></i>';
    });
  }
  function initTheme() {
    applyTheme(localStorage.getItem(THEME_KEY) || "dark");
    $all("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme");
        applyTheme(cur === "dark" ? "light" : "dark");
      });
    });
  }

  /* ---------------- sidebar active state ---------------- */
  function initSidebarActive() {
    const file = location.pathname.split("/").pop() || "index.html";
    $all(".nav-link").forEach((a) => {
      const href = a.getAttribute("href");
      if (href === file) a.classList.add("active");
      else a.classList.remove("active");
    });
  }

  /* ---------------- toasts ---------------- */
  function showToast(msg, type, icon) {
    const stack = $("#toastStack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `toast ${type || "default"}`;
    el.innerHTML = `<i class="fa-solid ${icon || "fa-circle-info"}"></i> <span>${escapeHtml(msg)}</span>`;
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 320);
    }, 2600);
  }

  /* ---------------- sound + confetti ---------------- */
  let audioCtx = null;
  function playChime() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      [523.25, 783.99].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, now + i * 0.09);
        gain.gain.linearRampToValueAtTime(0.12, now + i * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.35);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.4);
      });
    } catch (e) { /* audio unsupported */ }
  }
  function celebrate(anchorEl) {
    playChime();
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + 30;
    const colors = ["#F2B84B", "#57D9C7", "#6EE7B7", "#FF7576", "#ECECF3"];
    for (let i = 0; i < 26; i++) {
      const p = document.createElement("div");
      p.className = "confetti";
      p.style.left = cx + "px";
      p.style.top = cy + "px";
      p.style.background = colors[Math.floor(Math.random() * colors.length)];
      p.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      document.body.appendChild(p);
      const angle = Math.random() * Math.PI - Math.PI;
      const dist = 80 + Math.random() * 160;
      const dx = Math.cos(angle) * dist * (Math.random() > 0.5 ? 1 : -1);
      const dy = 60 + Math.random() * 140;
      const rot = Math.random() * 720 - 360;
      const dur = 700 + Math.random() * 500;
      p.animate(
        [
          { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 0 },
        ],
        { duration: dur, easing: "cubic-bezier(.22,.61,.36,1)" }
      );
      setTimeout(() => p.remove(), dur + 50);
    }
  }

  /* ---------------- task modal (shared across pages) ---------------- */
  let editingId = null;
  let modalRefs = null;

  function initTaskModal() {
    const overlay = $("#modalOverlay");
    if (!overlay) return;
    modalRefs = {
      overlay,
      title: $("#modalTitle"),
      close: $("#modalClose"),
      cancel: $("#modalCancel"),
      form: $("#taskForm"),
      fTitle: $("#fTitle"),
      fDesc: $("#fDesc"),
      fDate: $("#fDate"),
      fStatus: $("#fStatus"),
      submitLabel: $("#submitLabel"),
    };
    modalRefs.close.addEventListener("click", closeTaskModal);
    modalRefs.cancel.addEventListener("click", closeTaskModal);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeTaskModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("open")) closeTaskModal(); });

    modalRefs.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = modalRefs.fTitle.value.trim();
      if (!title) return;
      const data = {
        title,
        description: modalRefs.fDesc.value.trim(),
        dueDate: modalRefs.fDate.value,
        status: modalRefs.fStatus.value,
      };
      if (editingId) {
        const prev = getTask(editingId);
        const becameDone = prev && prev.status !== "done" && data.status === "done";
        updateTask(editingId, data);
        showToast("Task updated", "default", "fa-pen");
        if (becameDone) celebrate(document.querySelector('.column[data-status="done"]') || overlay);
      } else {
        addTask(data);
        showToast("Task added", "success", "fa-plus");
      }
      closeTaskModal();
    });
  }

  function openAddTaskModal(prefill) {
    if (!modalRefs) return;
    editingId = null;
    modalRefs.title.textContent = "Add Task";
    modalRefs.submitLabel.textContent = "Save Task";
    modalRefs.form.reset();
    modalRefs.fStatus.value = (prefill && prefill.status) || "todo";
    modalRefs.fDate.value = (prefill && prefill.dueDate) || todayStr();
    if (prefill && prefill.title) modalRefs.fTitle.value = prefill.title;
    openModal();
  }
  function openEditTaskModal(id) {
    const task = getTask(id);
    if (!task || !modalRefs) return;
    editingId = id;
    modalRefs.title.textContent = "Edit Task";
    modalRefs.submitLabel.textContent = "Update Task";
    modalRefs.fTitle.value = task.title;
    modalRefs.fDesc.value = task.description || "";
    modalRefs.fDate.value = task.dueDate || "";
    modalRefs.fStatus.value = task.status;
    openModal();
  }
  function openModal() {
    modalRefs.overlay.classList.add("open");
    setTimeout(() => modalRefs.fTitle.focus(), 150);
  }
  function closeTaskModal() {
    if (!modalRefs) return;
    modalRefs.overlay.classList.remove("open");
    editingId = null;
  }

  /* ---------------- mini/full calendar renderer ---------------- */
  // Renders a month grid into container. viewDate = any date string within the month to show.
  // opts: { mini: bool, selected: dateStr, onSelect: fn(dateStr) }
  function renderCalendar(container, viewDate, opts) {
    opts = opts || {};
    const d = parseDate(viewDate);
    const year = d.getFullYear(), month = d.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday-first
    const gridStart = new Date(year, month, 1 - startOffset);
    const tasks = loadTasks();
    const today = todayStr();

    const dowRow = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
      .map((s) => `<div class="cal-dow">${s}</div>`).join("");

    let cells = "";
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart);
      cellDate.setDate(gridStart.getDate() + i);
      const dateStr = toDateStr(cellDate);
      const inMonth = cellDate.getMonth() === month;
      const dayTasks = tasks.filter((t) => t.dueDate === dateStr);
      const classes = ["cal-cell"];
      if (!inMonth) classes.push("other-month");
      if (dateStr === today) classes.push("today");
      if (opts.selected === dateStr) classes.push("selected");
      if (dayTasks.length) classes.push("has-task");

      let dots = "";
      if (!opts.mini && dayTasks.length) {
        dots = '<div class="cal-dots">' + dayTasks.slice(0, 4).map((t) => {
          let c = "";
          if (t.status === "done") c = "done";
          else if (daysUntil(t.dueDate) < 0) c = "over";
          return `<span class="cal-dot ${c}"></span>`;
        }).join("") + "</div>";
      }

      cells += `<div class="${classes.join(" ")}" data-date="${dateStr}">
        <span class="dnum">${cellDate.getDate()}</span>${dots}
      </div>`;
      // stop after finishing the week that contains the last day of month, min 5 rows (35 cells)
      if (i >= 34 && cellDate.getMonth() !== month && (i + 1) % 7 === 0) break;
    }

    container.innerHTML = `<div class="cal-dow-row">${dowRow}</div><div class="cal-grid">${cells}</div>`;

    if (opts.onSelect) {
      $all(".cal-cell", container).forEach((cell) => {
        cell.addEventListener("click", () => opts.onSelect(cell.dataset.date));
      });
    }
  }

  return {
    $, $all, escapeHtml, uid,
    todayStr, addDays, daysUntil, formatDate, parseDate, toDateStr, mondayOf,
    loadTasks, saveTasks, addTask, updateTask, deleteTask, getTask, tasksByDate, dueInfo, urgentClass,
    loadDailyItems, saveDailyItems, addDailyItem, removeDailyItem,
    loadDailyLog, saveDailyLog, toggleDailyCheck, isDayComplete, calculateStreak, last14Days,
    initTheme, applyTheme,
    initSidebarActive,
    showToast, playChime, celebrate,
    initTaskModal, openAddTaskModal, openEditTaskModal, closeTaskModal,
    renderCalendar,
  };
})();