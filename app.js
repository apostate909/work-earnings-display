"use strict";

const defaults = {
  start: "09:30",
  end: "18:00",
  breakEnabled: true,
  breakStart: "12:00",
  breakEnd: "13:00",
  days: [1, 2, 3, 4, 5],
  hourly: 17.24,
  useMonthlyIncome: false,
  monthlyIncome: null,
  goal: 129.30,
  peeGoal: 1,
  pooGoal: 1,
  waterGoal: 4,
};
const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const byId = (id) => document.getElementById(id);
const setText = (id, value) => {
  const element = byId(id);
  if (element.textContent !== String(value)) element.textContent = value;
};

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    document.querySelector(".local").textContent = "本机存储不可用";
    return false;
  }
}

const form = byId("settings-form");
const fields = form.elements;
const drawer = byId("settings");
const desktop = window.chrome?.webview;
const keys = {
  settings: "shift-ledger.settings",
  timer: "shift-ledger.timer",
  theme: "shift-ledger.theme",
  habits: "shift-ledger.habits",
  pinned: "shift-ledger.pinned",
};
let settings = { ...defaults, ...read(keys.settings, {}) };
let timer = read(keys.timer, { elapsed: 0, started: null });
let habits = read(keys.habits, {});
let pinned = read(keys.pinned, false);

const pad = (value) => String(value).padStart(2, "0");
const money = (value) => "¥" + value.toLocaleString("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function minuteOfDay(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function duration(seconds) {
  const value = Math.max(0, Math.ceil(seconds - 1e-8));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  return (hours ? hours + " 小时 " : "") + pad(minutes) + " 分 " + pad(value % 60) + " 秒";
}

function shiftTimes(config) {
  const start = minuteOfDay(config.start) * 60;
  const end = minuteOfDay(config.end) * 60;
  const breakStart = config.breakEnabled ? minuteOfDay(config.breakStart) * 60 : end;
  const breakEnd = config.breakEnabled ? minuteOfDay(config.breakEnd) * 60 : end;
  return { start, end, breakStart, breakEnd, planned: end - start - (breakEnd - breakStart) };
}

function monthSchedule(now, days) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  let totalDays = 0;
  let earlierDays = 0;
  for (let day = 1; day <= lastDay; day += 1) {
    if (days.includes(new Date(year, month, day).getDay())) {
      totalDays += 1;
      if (day < now.getDate()) earlierDays += 1;
    }
  }
  return { totalDays, earlierDays };
}

function calculate(now, config) {
  const { start, end, breakStart, breakEnd, planned } = shiftTimes(config);
  const current = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const isWorkday = config.days.includes(now.getDay());
  const shiftElapsed = Math.max(0, Math.min(current, end) - start);
  const breakElapsed = Math.max(0, Math.min(current, breakEnd) - breakStart);
  const paid = isWorkday ? shiftElapsed - breakElapsed : 0;
  const { totalDays, earlierDays } = monthSchedule(now, config.days);
  const perSecond = config.useMonthlyIncome ? config.monthlyIncome / (totalDays * planned) : config.hourly / 3600;
  const hourly = perSecond * 3600;
  const earned = paid * perSecond;
  const daily = planned * perSecond;

  let state = "off";
  let label = "休息日";
  let countdownLabel = "今日无排班";
  let countdown = "";
  if (isWorkday && current < start) {
    label = "未上班";
    countdownLabel = "距离上班";
    countdown = duration(start - current);
  } else if (isWorkday && current >= end) {
    label = "已下班";
    countdownLabel = "今日班次已结束";
  } else if (isWorkday && current >= breakStart && current < breakEnd) {
    state = "break";
    label = "休息中";
    countdownLabel = "距离复工";
    countdown = duration(breakEnd - current);
  } else if (isWorkday) {
    state = "working";
    label = "上班中";
    countdownLabel = "距离下班";
    countdown = duration(end - current);
  }
  return { isWorkday, state, label, countdownLabel, countdown, paid, planned, hourly, perSecond, earned, daily, monthly: earlierDays * daily + earned };
}

function goalNote(shift) {
  const remaining = settings.goal - shift.earned;
  if (remaining <= 1e-8) return "今日目标已达成";
  if (shift.isWorkday && settings.goal - shift.daily <= 1e-8) {
    return "还需计薪 " + duration(remaining / shift.perSecond);
  }
  return "距目标还差 " + money(remaining);
}

function render(now = new Date()) {
  const shift = calculate(now, settings);
  const percent = shift.paid / shift.planned * 100;
  const [whole, decimal] = shift.earned.toFixed(4).split(".");
  setText("date", now.getFullYear() + "年" + (now.getMonth() + 1) + "月" + now.getDate() + "日 周" + weekdays[now.getDay()]);
  setText("clock", [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(":"));
  byId("status").dataset.state = shift.state;
  setText("status-label", shift.label);
  setText("countdown-label", shift.countdownLabel);
  setText("countdown", shift.countdown);
  setText("earnings-whole", Number(whole).toLocaleString("zh-CN"));
  byId("earnings-whole").parentElement.classList.toggle("wide-earnings", whole.length > 4);
  setText("earnings-decimal", "." + decimal);
  setText("rate", "¥" + (shift.state === "working" ? shift.perSecond : 0).toFixed(4));
  setText("progress", percent.toFixed(1) + "%");
  byId("ring-value").setAttribute("stroke-dasharray", percent + " 100");
  byId("ring-value").style.visibility = percent ? "" : "hidden";
  setText("worked", (shift.paid / 3600).toFixed(2));
  setText("planned", (shift.isWorkday ? shift.planned / 3600 : 0).toFixed(2));
  setText("month-total", money(shift.monthly));
  setText("daily-total", money(shift.daily));
  setText("hourly-rate", money(shift.hourly));
  byId("goal-card").hidden = settings.goal === 0;
  if (settings.goal > 0) {
    setText("goal-total", money(settings.goal));
    setText("goal-note", goalNote(shift));
  }
  renderHabits(now);
  if (drawer.open) renderHourlyPreview(now);
  renderTimer(now.getTime());
}

function todayHabits(now) {
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
  return habits.date === date ? habits : { date, pee: 0, poo: 0, water: 0 };
}

function renderHabits(now) {
  const today = todayHabits(now);
  for (const kind of ["pee", "poo"]) {
    const goal = settings[kind + "Goal"];
    const count = Math.min(today[kind], goal);
    byId(kind).hidden = goal === 0;
    byId(kind).classList.toggle("done", goal > 0 && count === goal);
    setText(kind + "-count", count + "/" + goal);
  }
  const cups = byId("cups");
  cups.parentElement.hidden = settings.waterGoal === 0;
  cups.closest(".habits").hidden = !settings.peeGoal && !settings.pooGoal && !settings.waterGoal;
  if (cups.children.length !== settings.waterGoal) {
    cups.replaceChildren();
    for (let number = 1; number <= settings.waterGoal; number += 1) {
      const cup = document.createElement("button");
      cup.type = "button";
      cup.className = "cup";
      cup.title = "第 " + number + " 杯";
      cup.setAttribute("aria-label", cup.title);
      cup.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-cup"/></svg>';
      cup.addEventListener("click", () => recordHabit("water", number));
      cups.append(cup);
    }
  }
  Array.from(cups.children).forEach((cup, index) => {
    const pressed = String(index < today.water);
    if (cup.getAttribute("aria-pressed") !== pressed) cup.setAttribute("aria-pressed", pressed);
  });
}

function recordHabit(kind, cup) {
  const now = new Date();
  const today = todayHabits(now);
  const count = Math.min(today[kind], settings[kind + "Goal"]);
  today[kind] = kind === "water"
    ? (cup === count ? count - 1 : cup)
    : (count === settings[kind + "Goal"] ? 0 : count + 1);
  habits = today;
  save(keys.habits, habits);
  renderHabits(now);
}

function timerElapsed(now) {
  return timer.elapsed + (timer.started === null ? 0 : Math.max(0, now - timer.started));
}

function renderTimer(now) {
  const seconds = Math.floor(timerElapsed(now) / 1000);
  const running = timer.started !== null;
  setText("stopwatch", [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(":"));
  setText("timer-action", running ? "暂停" : timer.elapsed ? "继续计时" : "开始计时");
  byId("timer-action-icon").setAttribute("href", running ? "#i-pause" : "#i-play");
  byId("reset-timer").disabled = !running && !timer.elapsed;
}

function showView(view) {
  if (view === "settings" && !drawer.open) {
    drawer.showModal();
    drawer.scrollTop = 0;
    loadForm();
    syncDrawer();
  } else if (view === "dashboard" && drawer.open) {
    drawer.close();
    syncDrawer();
  }
}

function syncDrawer() {
  document.querySelector("[data-view=settings]").setAttribute("aria-expanded", String(drawer.open));
  desktop?.postMessage(drawer.open ? "settings:open" : "settings:closed");
}

function toggleSettings() {
  showView(drawer.open ? "dashboard" : "settings");
}

function syncBreakFields() {
  const enabled = fields.breakEnabled.checked;
  byId("break-fields").hidden = !enabled;
  fields.breakStart.disabled = !enabled;
  fields.breakEnd.disabled = !enabled;
}

function loadForm() {
  ["start", "end", "breakStart", "breakEnd", "hourly", "monthlyIncome", "goal", "peeGoal", "pooGoal", "waterGoal"].forEach((name) => {
    fields[name].value = settings[name] ?? "";
  });
  fields.breakEnabled.checked = settings.breakEnabled;
  fields.useMonthlyIncome.checked = settings.useMonthlyIncome;
  form.querySelectorAll("[name=workday]").forEach((field) => {
    field.checked = settings.days.includes(Number(field.value));
  });
  setText("form-message", "");
  syncBreakFields();
  syncIncomeFields();
  renderHourlyPreview();
}

function syncIncomeFields() {
  const monthly = fields.useMonthlyIncome.checked;
  byId("hourly-field").hidden = monthly;
  fields.hourly.disabled = monthly;
  byId("monthly-income-field").hidden = !monthly;
  fields.monthlyIncome.disabled = !monthly;
  byId("hourly-preview").hidden = !monthly;
}

function readForm() {
  return {
    start: fields.start.value,
    end: fields.end.value,
    breakEnabled: fields.breakEnabled.checked,
    breakStart: fields.breakStart.value,
    breakEnd: fields.breakEnd.value,
    days: Array.from(form.querySelectorAll("[name=workday]:checked"), (field) => Number(field.value)),
    hourly: fields.hourly.value === "" ? settings.hourly : fields.hourly.valueAsNumber,
    useMonthlyIncome: fields.useMonthlyIncome.checked,
    monthlyIncome: fields.monthlyIncome.value === "" ? null : fields.monthlyIncome.valueAsNumber,
    goal: fields.goal.valueAsNumber,
    peeGoal: fields.peeGoal.valueAsNumber,
    pooGoal: fields.pooGoal.valueAsNumber,
    waterGoal: fields.waterGoal.valueAsNumber,
  };
}

function scheduleError(config) {
  if (!config.start || !config.end || config.start >= config.end) {
    return "下班时间须晚于上班时间，班次需在同一天内。";
  }
  if (config.breakEnabled && (!config.breakStart || !config.breakEnd ||
      config.breakStart < config.start || config.breakEnd > config.end ||
      config.breakStart >= config.breakEnd || (config.breakStart === config.start && config.breakEnd === config.end))) {
    return "休息时间须在班次内，并保留至少一分钟计薪时间。";
  }
  if (!config.days.length) return "请至少选择一个工作日。";
  return "";
}

function renderHourlyPreview(now = new Date()) {
  if (!fields.useMonthlyIncome.checked) return;
  const draft = readForm();
  if (scheduleError(draft)) {
    setText("hourly-preview", "设定有效班表后即可换算时薪。");
    return;
  }
  const { totalDays } = monthSchedule(now, draft.days);
  const hours = totalDays * shiftTimes(draft).planned / 3600;
  const basis = `${now.getMonth() + 1} 月有 ${totalDays} 个工作日，共 ${hours.toFixed(2)} 个计薪小时`;
  if (!fields.monthlyIncome.validity.valid) {
    setText("hourly-preview", basis + "。输入月收入后显示时薪。");
    return;
  }
  setText("hourly-preview", basis + "。换算时薪 " + money(draft.monthlyIncome / hours) + " / 小时。");
}

function applyTheme(theme) {
  const dark = theme !== "light";
  const label = dark ? "浅色模式" : "深色模式";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  byId("theme-icon").setAttribute("href", dark ? "#i-sun" : "#i-moon");
  byId("theme").setAttribute("aria-label", label);
  byId("theme").title = label;
  desktop?.postMessage(dark ? "theme:dark" : "theme:light");
}

function toggleTheme() {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  save(keys.theme, theme);
  applyTheme(theme);
}

function applyPin() {
  desktop?.postMessage(pinned ? "pin:on" : "pin:off");
}

function exportSettings() {
  const backup = { version: 1, settings, timer, theme: document.documentElement.dataset.theme };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "shift-ledger-settings.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function validBackup(backup) {
  if (backup?.version !== 1) return false;
  const config = backup.settings;
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!config || !["start", "end", "breakStart", "breakEnd"].every((name) => clock.test(config[name]))) return false;
  if (!Array.isArray(config.days) || !config.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return false;
  if (typeof config.breakEnabled !== "boolean" || typeof config.useMonthlyIncome !== "boolean" || scheduleError(config)) return false;
  const validMoney = (value) => Number.isFinite(value) && value >= 0 && value <= 1000000;
  if (!validMoney(config.hourly) || !validMoney(config.goal) ||
      ((config.useMonthlyIncome || config.monthlyIncome !== null) && !validMoney(config.monthlyIncome))) return false;
  for (const [name, limit] of [["peeGoal", 20], ["pooGoal", 20], ["waterGoal", 12]]) {
    if (name in config && (!Number.isInteger(config[name]) || config[name] < 0 || config[name] > limit)) return false;
  }
  const validTime = (value) => Number.isFinite(value) && value >= 0;
  return (backup.theme === "dark" || backup.theme === "light") && backup.timer &&
    validTime(backup.timer.elapsed) && (backup.timer.started === null || validTime(backup.timer.started));
}

async function importSettings(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const backup = file.size <= 16384 ? JSON.parse(await file.text()) : null;
    if (!validBackup(backup)) throw new Error("Invalid backup");
    const saved = save(keys.settings, backup.settings) && save(keys.timer, backup.timer) && save(keys.theme, backup.theme);
    settings = { ...defaults, ...read(keys.settings, settings) };
    timer = read(keys.timer, timer);
    applyTheme(read(keys.theme, "dark"));
    render();
    if (drawer.open) loadForm();
    setText("transfer-message", saved ? "已导入本机设置。" : "本机存储不可用。");
  } catch {
    setText("transfer-message", "请选择从旧版导出的设置文件。");
  }
}

for (const day of [1, 2, 3, 4, 5, 6, 0]) {
  const label = document.createElement("label");
  const field = document.createElement("input");
  field.type = "checkbox";
  field.name = "workday";
  field.value = day;
  label.append(field, "周" + weekdays[day]);
  byId("days").append(label);
}
document.querySelector("[data-view=settings]").addEventListener("click", toggleSettings);
byId("close-settings").addEventListener("click", () => showView("dashboard"));
drawer.addEventListener("close", syncDrawer);
drawer.addEventListener("click", (event) => {
  const rect = drawer.getBoundingClientRect();
  if (event.target === drawer && event.clientX > rect.right) showView("dashboard");
});
byId("pee").addEventListener("click", () => recordHabit("pee"));
byId("poo").addEventListener("click", () => recordHabit("poo"));
fields.breakEnabled.addEventListener("change", syncBreakFields);
form.addEventListener("input", (event) => {
  if (event.target === fields.useMonthlyIncome) syncIncomeFields();
  renderHourlyPreview();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const next = readForm();
  const error = scheduleError(next);
  if (error) {
    setText("form-message", error);
    return;
  }
  if (!next.breakEnabled) {
    next.breakStart ||= settings.breakStart;
    next.breakEnd ||= settings.breakEnd;
  }
  if (!save(keys.settings, next)) {
    setText("form-message", "本机存储不可用，设置未保存。");
    return;
  }
  settings = next;
  render();
  showView("dashboard");
});
byId("toggle-timer").addEventListener("click", () => {
  const now = Date.now();
  timer = timer.started === null ? { ...timer, started: now } : { elapsed: timerElapsed(now), started: null };
  save(keys.timer, timer);
  renderTimer(now);
});
byId("reset-timer").addEventListener("click", () => {
  timer = { elapsed: 0, started: null };
  save(keys.timer, timer);
  renderTimer(Date.now());
});
byId("theme").addEventListener("click", toggleTheme);
desktop?.addEventListener("message", (event) => {
  if (event.data === "settings:toggle") toggleSettings();
  if (event.data === "theme:toggle") toggleTheme();
  if (event.data === "pin:toggle") {
    pinned = !pinned;
    save(keys.pinned, pinned);
    applyPin();
  }
});
byId("browser-bar").hidden = Boolean(desktop);
byId("export-settings").hidden = Boolean(desktop);
byId("import-settings").hidden = !desktop;
byId("export-settings").addEventListener("click", exportSettings);
byId("import-settings").addEventListener("click", () => byId("settings-file").click());
byId("settings-file").addEventListener("change", importSettings);
window.addEventListener("storage", (event) => {
  if (event.key === keys.settings) settings = { ...defaults, ...read(keys.settings, {}) };
  if (event.key === keys.timer) timer = read(keys.timer, { elapsed: 0, started: null });
  if (event.key === keys.theme) applyTheme(read(keys.theme, "dark"));
  if (event.key === keys.habits) habits = read(keys.habits, {});
  if (event.key === keys.pinned) {
    pinned = read(keys.pinned, false);
    applyPin();
  }
  render();
});
applyTheme(read(keys.theme, "dark"));
applyPin();
render();
setInterval(render, 250);
