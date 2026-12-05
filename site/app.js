/* DA Job Hunter – client app (no dependencies) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = s => String(s || "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const STATUSES = [
  ["saved", "Đã lưu"], ["applied", "Đã nộp"], ["interview", "Phỏng vấn"], ["offer", "Offer"], ["rejected", "Không đạt"],
];
const BANK_RE = /ngan hang|bank|tai chinh|finance|tin dung|credit|chung khoan|securities|bao hiem|insurance|fintech/;

let DATA = { jobs: [] }, HIST = [], CLOSED = {}, shown = 40;
let tracker = LS.get("djh_tracker", {});   // id -> {status, date, note, job}
let hidden = LS.get("djh_hidden", {});     // id -> true
let seen = LS.get("djh_seen", {});         // id -> date first viewed
let settings = LS.get("djh_settings", { name: "", email: "", phone: "", goal: 10 });
const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = localDate(new Date());
const daysLeft = d => d ? Math.round((new Date(d) - new Date(today)) / 864e5) : null;
const isExpired = j => !!j.deadline && j.deadline < today;
/* why a tracked job is no longer open, or "" if it still is */
function closedReason(id, job) {
  if (id.startsWith("manual:")) return "";
  const live = DATA.jobs.find(j => j.id === id || j.url === job?.url || (j.also_on || []).some(a => a.id === id || a.url === job?.url));
  if (live) return isExpired(live) ? "Hết hạn nộp hồ sơ" : "";
  return CLOSED[id]?.reason || (job && isExpired(job) ? "Hết hạn nộp hồ sơ" : "Không còn trong danh sách đang mở");
}
function deadlineText(j) {
  const n = daysLeft(j.deadline);
  if (n === null) return "";
  const d = j.deadline.split("-").reverse().slice(0, 2).join("/");
  return n < 0 ? `Đã hết hạn ${d}` : n <= 7 ? `<b class="soon">${n === 0 ? "Hết hạn hôm nay" : `Còn ${n} ngày`}</b>` : `Hạn ${d}`;
}
const cleanCo = c => String(c || "").replace(/\s*-\s*https?:\S*$/i, "").trim();
const chips = (list, cls) => list.map(s => `<span class="chip ${cls}" title="${cls === "has" ? "Bạn đã có" : "Còn thiếu"}">${cls === "has" ? "✓" : "+"} ${esc(s)}</span>`).join("");
const safeUrl = u => /^https?:\/\//i.test(u || "") ? esc(u) : "#";

/* ---------------------------------------------------------------- boot */
async function boot() {
  try {
    const [j, h] = await Promise.all([
      fetch("data/jobs.json?v=" + Date.now()).then(r => r.json()),
      fetch("data/history.json?v=" + Date.now()).then(r => r.json()).catch(() => []),
    ]);
    DATA = j; HIST = h;
    CLOSED = await fetch("data/closed.json?v=" + Date.now()).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  } catch (e) {
    $("#updated").textContent = "Không tải được dữ liệu: " + e.message;
    return;
  }
  const upd = new Date(DATA.updated);
  $("#updated").textContent = `Cập nhật ${upd.toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" })}, ${DATA.total} job đang mở`;
  const srcs = Object.keys(DATA.counts || {});
  $("#fSrc").innerHTML += srcs.map(s => `<option>${esc(s)}</option>`).join("");
  $("#log").textContent = (DATA.log || []).join("\n");
  bind();
  renderAll();
}

function renderAll() {
  renderHero(); renderGoal(); renderJobs(); renderBoard(); renderMarket(); renderTools();
  $("#trackCount").textContent = Object.keys(tracker).length;
}

/* ---------------------------------------------------------------- jobs tab */
const openJobs = () => DATA.jobs.filter(j => !isExpired(j));
const binOf = s => Math.min(19, Math.floor(s / 5));
function renderHero() {
  const J = openJobs(), todo = J.filter(j => !tracker[j.id] && !hidden[j.id]);
  const strong = todo.filter(j => j.score >= 70);
  const fresh = strong.filter(j => j.first_seen === DATA.updated.slice(0, 10)).length;
  $("#headline").textContent = strong.length ? `${strong.length} job khớp tốt đang chờ bạn nộp` : "Chưa có job khớp tốt nào đang chờ";
  $("#lede").textContent = `Trong ${J.length} job đang mở, đây là những job đạt từ 70 điểm và bạn chưa lưu, nộp hay ẩn.${fresh ? ` ${fresh} job mới xuất hiện hôm nay.` : ""}`;

  const bins = Array.from({ length: 20 }, () => []);
  J.forEach(j => bins[binOf(j.score)].push(j));
  let lo = bins.findIndex(b => b.length), hi = 19;
  while (hi > 0 && !bins[hi].length) hi--;
  lo = Math.max(0, lo);
  const cols = bins.slice(lo, hi + 1), tallest = Math.max(1, ...cols.map(b => b.length));
  const per = Math.max(1, Math.ceil(tallest / 24));   // dots per row, so the tallest column stays compact
  const min = +$("#minScore").value;
  $("#dots").style.setProperty("--per", per);
  if (!renderHero.done) { renderHero.done = true; $("#dots").classList.add("intro"); setTimeout(() => $("#dots").classList.remove("intro"), 2000); }
  $("#dots").innerHTML = cols.map((b, i) => {
    const from = (lo + i) * 5;
    b.sort((x, y) => x.score - y.score);
    return `<div class="col-dots ${from >= min ? "on" : ""} ${from >= 70 ? "strong" : ""}" style="--i:${i}">
      <span class="stack">${b.map(j => `<i data-id="${esc(j.id)}" class="${tracker[j.id] ? "mine" : hidden[j.id] ? "gone" : ""}"></i>`).join("")}</span>
      <button class="x" data-min="${from}" aria-label="Lọc job từ ${from} điểm (${b.length} job ở mức này)">${from % 10 ? "" : from}</button></div>`;
  }).join("");

  const urgency = j => { const n = daysLeft(j.deadline); return n !== null && n <= 7 ? 8 : 0; };
  const used = new Set();
  const picks = todo.filter(j => !j.stale && (j.location === "Hà Nội" || j.location === "Remote"))
    .sort((a, b) => b.score + urgency(b) - a.score - urgency(a))
    .filter(j => !used.has(norm(j.company).slice(0, 14)) && used.add(norm(j.company).slice(0, 14))).slice(0, 3);
  $("#picks").innerHTML = picks.length ? picks.map(j => `<li><button data-id="${esc(j.id)}">
      <b class="${scoreCls(j.score)}">${j.score}</b><span><strong>${esc(j.title)}</strong>
      <small>${esc(cleanCo(j.company))}${j.deadline ? `<br>${deadlineText(j)}` : ""}</small></span></button></li>`).join("")
    : `<li class="muted">Bạn đã xử lý hết job nổi bật ở Hà Nội.</li>`;
}

function weekStart() { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return localDate(d); }
function renderGoal() {
  const ws = weekStart();
  const n = Object.values(tracker).filter(t => t.status !== "saved" && t.applied && t.applied >= ws).length;
  const g = +settings.goal || 10, pct = Math.min(100, Math.round(n / g * 100));
  const follow = Object.values(tracker).filter(needsFollowUp).length;
  $("#goal").innerHTML = `<p><span>Tuần này đã nộp</span><b>${n}/${g}</b></p><div class="bar"><i style="width:${pct}%"></i></div>
    <p class="muted">${pct >= 100 ? "Đã đạt mục tiêu tuần." : `Còn ${g - n} đơn nữa.`}${follow ? ` <span class="soon">${follow} đơn nên follow-up.</span>` : ""}</p>`;
}

function filtered() {
  const q = norm($("#q").value.trim()), loc = $("#fLoc").value, src = $("#fSrc").value;
  const soon = $("#fSoon").checked, min = +$("#minScore").value, onlyNew = $("#fNew").checked, bank = $("#fBank").checked, sal = $("#fSalary").checked, hideDone = $("#fHideDone").checked;
  const latest = DATA.updated.slice(0, 10);
  let J = DATA.jobs.filter(j => {
    if (isExpired(j) || j.score < min) return false;
    if (loc === "_other" ? ["Hà Nội", "Hồ Chí Minh", "Remote"].includes(j.location) : loc && j.location !== loc) return false;
    if (src && j.source !== src && !(j.also_on || []).some(a => a.source === src)) return false;
    if (onlyNew && j.first_seen !== latest) return false;
    if (sal && !j.salary_max) return false;
    if (soon && !(daysLeft(j.deadline) !== null && daysLeft(j.deadline) <= 7)) return false;
    if (hideDone && (tracker[j.id] || hidden[j.id])) return false;
    const hay = norm([j.title, j.company, j.skills.join(" "), j.matched.join(" "), j.missing.join(" "), j.desc.slice(0, 800)].join(" "));
    if (bank && !BANK_RE.test(hay)) return false;
    if (q && !q.split(/\s+/).every(w => hay.includes(w))) return false;
    return true;
  });
  const s = $("#fSort").value;
  if (s === "new") J.sort((a, b) => (b.first_seen + b.posted).localeCompare(a.first_seen + a.posted) || b.score - a.score);
  else if (s === "salary") J.sort((a, b) => (b.salary_max || 0) - (a.salary_max || 0) || b.score - a.score);
  else if (s === "deadline") J.sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || b.score - a.score);
  else J.sort((a, b) => b.score - a.score || b.posted.localeCompare(a.posted));
  return J;
}

function ago(d) {
  if (!d) return "";
  const days = Math.round((new Date(today) - new Date(d)) / 864e5);
  return days <= 0 ? "hôm nay" : days === 1 ? "hôm qua" : `${days} ngày trước`;
}
const scoreCls = s => s >= 75 ? "s-hi" : s >= 55 ? "s-md" : "s-lo";

function jobCard(j) {
  const t = tracker[j.id];
  const src = [esc(j.source), ...(j.also_on || []).map(x => `<a href="${safeUrl(x.url)}" target="_blank" rel="noopener">${esc(x.source)}</a>`)].join(", ");
  const flags = [...j.warnings.slice(0, 2).map(esc), j.stale ? "Có thể đã đóng" : "", !j.detail_known ? "Chưa có mô tả chi tiết" : ""].filter(Boolean);
  return `<article class="job" data-id="${esc(j.id)}">
    <div class="score ${scoreCls(j.score)}" title="Điểm khớp với CV"><b>${j.score}</b><span><i style="width:${j.score}%"></i></span></div>
    <div class="body">
      <h4><button data-act="detail">${esc(j.title)}</button>${j.first_seen === DATA.updated.slice(0, 10) ? ' <em class="new">Mới</em>' : ""}</h4>
      <p class="co">${esc(cleanCo(j.company) || "Chưa rõ công ty")}</p>
      <ul class="facts"><li>${esc(j.location)}</li><li>${esc(j.salary || "Không công bố")}</li><li>Đăng ${esc(ago(j.posted || j.first_seen))}</li>
        ${j.deadline ? `<li>${deadlineText(j)}</li>` : ""}<li>${src}</li>${t ? `<li><b>${esc(STATUSES.find(s => s[0] === t.status)[1])}</b></li>` : ""}</ul>
      ${j.matched.length || j.missing.length ? `<div class="chips">${chips(j.matched.slice(0, 7), "has")}${chips(j.missing.slice(0, 4), "lacks")}</div>` : ""}
      ${flags.length ? `<p class="skills flag">${flags.join(". ")}</p>` : ""}
    </div>
    <div class="jact">
      <a class="btn" href="${safeUrl(j.url)}" target="_blank" rel="noopener" data-act="open">Ứng tuyển</a>
      <div class="quiet">
        <button data-act="save">${t ? "Xem theo dõi" : "Lưu"}</button>
        <button data-act="applied">Đã nộp</button>
        <button data-act="letter">Viết thư</button>
        <button data-act="hide">${hidden[j.id] ? "Bỏ ẩn" : "Ẩn"}</button>
      </div>
    </div>
  </article>`;
}

function renderJobs() {
  $("#minScoreV").textContent = $("#minScore").value;
  const J = filtered();
  $("#resultCount").textContent = `${J.length} job khớp bộ lọc`;
  $("#jobList").innerHTML = J.length ? J.slice(0, shown).map(jobCard).join("") : `<div class="empty">Không có job nào khớp bộ lọc. Hạ điểm tối thiểu hoặc bỏ bớt điều kiện.</div>`;
  $("#more").hidden = J.length <= shown;
  $$(".col-dots").forEach(c => c.classList.toggle("on", +c.querySelector(".x").dataset.min >= +$("#minScore").value));
  const sel = selId && $(`.job[data-id="${CSS.escape(selId)}"]`);
  if (sel) sel.classList.add("sel");
  const state = { hn: $("#fLoc").value === "Hà Nội", bank: $("#fBank").checked, new: $("#fNew").checked, salary: $("#fSalary").checked, soon: $("#fSoon").checked };
  $$("#quick button").forEach(b => b.setAttribute("aria-pressed", state[b.dataset.q]));
}

let selId = null;
function selectJob(step) {
  const cards = $$(".job"); if (!cards.length) return;
  const i = Math.max(0, Math.min(cards.length - 1, cards.findIndex(c => c.dataset.id === selId) + step));
  cards.forEach(c => c.classList.remove("sel"));
  cards[i].classList.add("sel"); selId = cards[i].dataset.id;
  cards[i].scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
}
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* every quick action can be undone from the toast */
let toastTimer;
function toast(msg, undo) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Hoàn tác</button>' : ""}`;
  t.hidden = false; t.classList.remove("in"); void t.offsetWidth; t.classList.add("in");
  if (undo) t.querySelector("button").onclick = () => { undo(); t.hidden = true; };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 5000);
}
function act(id, kind) {
  const prevT = tracker[id] ? JSON.parse(JSON.stringify(tracker[id])) : null, prevH = !!hidden[id];
  const title = (byId(id)?.title || "").slice(0, 48);
  if (kind === "hide") { prevH ? delete hidden[id] : (hidden[id] = true); LS.set("djh_hidden", hidden); renderAll(); }
  else setStatus(id, kind);
  const msg = { saved: "Đã lưu", applied: "Đã đánh dấu đã nộp", hide: prevH ? "Đã bỏ ẩn" : "Đã ẩn" }[kind];
  toast(`${msg}: ${title}`, () => {
    prevT ? tracker[id] = prevT : delete tracker[id];
    prevH ? hidden[id] = true : delete hidden[id];
    LS.set("djh_tracker", tracker); LS.set("djh_hidden", hidden); renderAll();
  });
}

const byId = id => DATA.jobs.find(j => j.id === id) || tracker[id]?.job;
function snapshot(j) { const { desc, log, ...rest } = j; return rest; }

function setStatus(id, status) {
  const j = byId(id);
  const t = tracker[id] || { note: "", added: today, job: snapshot(j) };
  t.status = status;
  if (status !== "saved" && !t.applied) t.applied = today;
  t.updated = today;
  tracker[id] = t; LS.set("djh_tracker", tracker);
  renderAll();
}

function markSeen(id) { if (!seen[id]) { seen[id] = today; LS.set("djh_seen", seen); } }

function showDetail(id) {
  const j = byId(id); markSeen(id);
  const list = filtered().map(x => x.id), idx = list.indexOf(id);
  selId = id;
  $("#modalBody").innerHTML = `<div class="mtop">${idx >= 0 ? `<div class="mnav"><button data-m="prev" aria-label="Job trước" ${idx <= 0 ? "disabled" : ""}>‹</button>
      <span>${idx + 1} / ${list.length}</span><button data-m="next" aria-label="Job sau" ${idx >= list.length - 1 ? "disabled" : ""}>›</button></div>` : "<span></span>"}
      <button class="close" data-m="close" aria-label="Đóng">×</button></div>
    <div class="mhead"><div class="mscore ${scoreCls(j.score)}"><b>${j.score}</b><span>điểm khớp</span></div><div><h3>${esc(j.title)}</h3><p class="co">${esc(cleanCo(j.company))}</p></div></div>
    <ul class="facts"><li>${esc(j.location)}</li><li>${esc(j.salary)}</li>${j.level ? `<li>${esc(j.level)}</li>` : ""}${j.deadline ? `<li>${deadlineText(j)}</li>` : ""}</ul>
    <div class="actions"><a class="btn" href="${safeUrl(j.url)}" target="_blank" rel="noopener">Ứng tuyển</a>
      <button class="btn ghost" data-m="letter">Viết thư</button>
      <button class="btn ghost" data-m="saved">Lưu</button>
      <button class="btn ghost" data-m="applied">Đánh dấu đã nộp</button></div>
    ${j.matched?.length || j.missing?.length ? `<div class="chips">${chips(j.matched || [], "has")}${chips(j.missing || [], "lacks")}</div>` : ""}
    ${j.warnings?.length ? `<p class="skills flag">${j.warnings.map(esc).join(". ")}</p>` : ""}
    <p class="tip"><b>Gợi ý khi nộp:</b> ${tips(j)}</p>
    <div class="desc">${esc(j.desc || "Nguồn này không cung cấp mô tả. Mở trang ứng tuyển để xem chi tiết.")}</div>`;
  $("#modal").dataset.id = id;
  $("#modal").dataset.prev = list[idx - 1] || ""; $("#modal").dataset.next = list[idx + 1] || "";
  if (!$("#modal").open) $("#modal").showModal();
  $("#modalBody").scrollTop = 0;
}

function tips(j) {
  const t = [];
  const txt = norm(j.title + " " + j.desc);
  if (BANK_RE.test(txt)) t.push("nhấn mạnh 2+ năm ở Agribank: Credit Risk DWH, AML, EWS, mô hình EAD/LGD, ICAAP");
  if (j.matched.includes("Power BI") || j.matched.includes("Dashboard / Visualization")) t.push("đưa dự án Power BI QA dashboard ở FPT (thay báo cáo Excel) lên đầu");
  if (j.matched.includes("Machine Learning") || j.matched.includes("Statistics")) t.push("nhắc đồ án Quantile Regression cho CLV (9.3/10) và K-Means segmentation");
  if (j.matched.includes("ETL / Data pipeline") || j.matched.includes("Data Warehouse")) t.push("nêu pipeline xử lý 1–10 triệu bản ghi/tháng và chứng chỉ Azure Data Engineer");
  if (j.missing.length) t.push(`chuẩn bị 1 câu trả lời về cách bạn sẽ học nhanh ${j.missing.slice(0, 2).join(", ")}`);
  if (j.warnings.some(w => w.includes("tiếng Anh"))) t.push("luyện phần giới thiệu bản thân bằng tiếng Anh trước khi nộp");
  return t.length ? t.join("; ") + "." : "đọc kỹ JD và chỉnh CV theo từ khoá của JD.";
}

/* ---------------------------------------------------------------- tracker */
function needsFollowUp(t) {
  if (t.status !== "applied" || !t.applied) return false;
  return (new Date(today) - new Date(t.updated || t.applied)) / 864e5 >= 7;
}
function renderBoard() {
  const items = Object.entries(tracker);
  $("#board").innerHTML = STATUSES.map(([k, label]) => {
    const list = items.filter(([, t]) => t.status === k).sort((a, b) => (b[1].updated || "").localeCompare(a[1].updated || ""));
    return `<div class="col" data-status="${k}"><h4><span>${label}</span><span>${list.length}</span></h4>${list.map(([id, t]) => `
      <div class="tcard" data-id="${esc(id)}" draggable="true">
        <b>${t.job?.url ? `<a href="${esc(t.job.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(t.job.title)}</a>` : esc(t.job?.title)}</b>
        <div class="muted">${esc(cleanCo(t.job?.company))}${t.job?.location ? ", " + esc(t.job.location) : ""}<br>
          ${t.applied ? `Nộp: ${esc(t.applied.split("-").reverse().join("/"))}` : `Lưu: ${esc((t.added || "").split("-").reverse().join("/"))}`}</div>
        ${closedReason(id, t.job) ? `<div class="closed">${esc(closedReason(id, t.job))}</div>` : t.job?.deadline ? `<div class="muted">${deadlineText(DATA.jobs.find(j => j.id === id) || t.job)}</div>` : ""}
        ${needsFollowUp(t) ? `<div class="follow">Đã ${Math.round((new Date(today) - new Date(t.updated || t.applied)) / 864e5)} ngày – nên gửi email follow-up</div>` : ""}
        <select data-act="status">${STATUSES.map(([v, l]) => `<option value="${v}" ${v === t.status ? "selected" : ""}>${l}</option>`).join("")}</select>
        <textarea data-act="note" rows="2" placeholder="Ghi chú: người liên hệ, lịch PV, lương deal…">${esc(t.note || "")}</textarea>
        <div class="trow"><button class="btn ghost sm" data-act="letter">Viết thư</button><button class="btn ghost sm" data-act="remove">Xoá</button></div>
      </div>`).join("")}</div>`;
  }).join("");
}

/* ---------------------------------------------------------------- market */
function bars(el, rows, max, clsFn = () => "") {
  el.innerHTML = rows.map(([k, v]) => `<div class="brow ${clsFn(k)}"><span>${esc(k)}</span><div class="t"><i style="width:${(v / max * 100).toFixed(1)}%"></i></div><span>${v}</span></div>`).join("");
}
const LEARN = {
  "Tableau": "Tableau Public miễn phí – làm lại 1 dashboard Power BI cũ bằng Tableau (1 tuần).",
  "Looker / Looker Studio": "Looker Studio miễn phí, nối Google Sheets/BigQuery – học trong 2–3 ngày.",
  "dbt": "dbt Fundamentals (courses.getdbt.com, miễn phí) – rất hợp với nền tảng SQL + DWH của bạn.",
  "Airflow": "Học Airflow qua Astronomer Academy (miễn phí); tương tự NiFi bạn đã dùng.",
  "BigQuery / GCP": "BigQuery sandbox miễn phí + Google Cloud Skills Boost.",
  "AWS": "AWS Cloud Practitioner / Data Engineer Associate – chuyển từ kiến thức Azure.",
  "Snowflake": "Snowflake 30 ngày trial + Hands-on Essentials badges miễn phí.",
  "Tiếng Anh tốt": "Mục tiêu IELTS 6.5: luyện speaking giới thiệu dự án data bằng tiếng Anh mỗi ngày.",
  "Product analytics (A/B test)": "Khoá 'A/B Testing' của Udacity (miễn phí) – bổ sung cho nền tảng thống kê.",
  "Google Analytics": "Google Analytics Certification (Skillshop, miễn phí).",
  "Qlik": "Qlik Sense Business trial + Qlik Continuous Classroom.",
  "Metabase": "Metabase open-source, cài bằng Docker trong 10 phút – giống Superset bạn đã dùng.",
  "Kafka": "Confluent Developer courses (miễn phí).",
  "Docker": "Docker 101 – hữu ích cho vai trò Data Engineer.",
  "SAS / SPSS": "Phổ biến ở ngân hàng: SAS OnDemand for Academics miễn phí.",
};
function renderMarket() {
  const mine = new Set(DATA.my_skills);
  const sd = Object.entries(DATA.skill_demand || {}).sort((a, b) => b[1] - a[1]).slice(0, 22);
  bars($("#skillChart"), sd, sd[0]?.[1] || 1, k => mine.has(k) ? "ok" : "gap");
  const gaps = sd.filter(([k]) => !mine.has(k));
  $("#gapList").innerHTML = gaps.length ? gaps.slice(0, 5).map(([k, v]) =>
    `<div class="gapitem"><b>${esc(k)}</b> <span class="muted">có trong ${v} job</span><br>${esc(LEARN[k] || "")}</div>`).join("") : "<p class='muted'>Không có khoảng trống lớn</p>";
  const c = Object.entries(DATA.counts || {}).sort((a, b) => b[1] - a[1]);
  bars($("#srcChart"), c, c[0]?.[1] || 1);
  // companies
  const cos = {};
  DATA.jobs.filter(j => j.score >= 50).forEach(j => { const k = j.company.replace(/\s*-\s*https?:.*$/i, "").replace(/^(tổng\s+)?(công ty|ngân hàng|tập đoàn)(\s+(tnhh|cổ phần|tmcp|cp|tài chính|một thành viên|mtv|thương mại))*\s*/i, "").slice(0, 32); if (k) cos[k] = (cos[k] || 0) + 1; });
  const top = Object.entries(cos).sort((a, b) => b[1] - a[1]).slice(0, 8);
  bars($("#topCos"), top, top[0]?.[1] || 1);
  // salary buckets (million VND, monthly)
  const sal = DATA.jobs.filter(j => j.salary_max && j.salary_max > 3e6 && j.salary_max < 2e8).map(j => (j.salary_min || j.salary_max) / 2 / 1e6 + j.salary_max / 2 / 1e6);
  if (sal.length) {
    const b = [["<15", 0, 15], ["15–20", 15, 20], ["20–30", 20, 30], ["30–45", 30, 45], ["45+", 45, 1e9]].map(([l, a, z]) => [l, sal.filter(s => s >= a && s < z).length]);
    const sorted = [...sal].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
    $("#salary").innerHTML = `<p class="muted">${sal.length} job công bố lương, trung vị ≈ <b>${med.toFixed(0)} triệu</b></p><div class="bars" id="salBars"></div>`;
    bars($("#salBars"), b, Math.max(...b.map(x => x[1])) || 1);
  } else $("#salary").innerHTML = "<p class='muted'>Chưa đủ dữ liệu.</p>";
  // trend
  const H = HIST.slice(-30);
  if (H.length < 2) { $("#trend").innerHTML = `<p class="muted">Biểu đồ sẽ xuất hiện sau vài ngày thu thập (hiện có ${H.length} ngày).</p>`; return; }
  const W = 520, Hh = 300, P = 28, mx = Math.max(...H.map(h => h.total)) || 1;
  const x = i => P + i * (W - 2 * P) / (H.length - 1), y = v => Hh - P - v / mx * (Hh - 2 * P);
  const line = k => H.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(h[k]).toFixed(1)}`).join("");
  $("#trend").innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" width="100%">
    <path d="${line("total")}" fill="none" stroke="var(--brand)" stroke-width="2"/>
    <path d="${line("good")}" fill="none" stroke="var(--ok)" stroke-width="2"/>
    <path d="${line("new")}" fill="none" stroke="var(--gap)" stroke-width="2" stroke-dasharray="4 3"/>
    <text x="${P}" y="14">${mx}</text><text x="${P}" y="${Hh - 8}">${H[0].date.slice(5)}</text><text x="${W - P - 30}" y="${Hh - 8}">${H.at(-1).date.slice(5)}</text></svg>
    <p class="muted"><span class="dot" style="background:var(--brand)"></span> tổng job &nbsp; <span class="dot ok"></span> job từ 70 điểm &nbsp; <span class="dot gap"></span> job mới</p>`;
}

/* ---------------------------------------------------------------- tools */
const EXT = [
  ["TopCV", (q, l) => `https://www.topcv.vn/tim-viec-lam-${slug(q)}${l ? "-tai-" + l : ""}`],
  ["ITviec", (q, l) => `https://itviec.com/it-jobs/${slug(q)}${l ? "/" + l : ""}`],
  ["Indeed", (q, l) => `https://vn.indeed.com/jobs?q=${encodeURIComponent(q)}&l=${encodeURIComponent(l === "ha-noi" ? "Hà Nội" : l === "ho-chi-minh" ? "Hồ Chí Minh" : "")}&fromage=7`],
  ["JobsGO", q => `https://jobsgo.vn/viec-lam-${slug(q)}.html`],
  ["LinkedIn (24h)", (q, l) => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(q)}&location=${encodeURIComponent(l === "ha-noi" ? "Hanoi, Vietnam" : l === "ho-chi-minh" ? "Ho Chi Minh City, Vietnam" : "Vietnam")}&f_TPR=r86400`],
  ["Vieclam24h", q => `https://vieclam24h.vn/tim-kiem-viec-lam-nhanh?q=${encodeURIComponent(q)}`],
  ["CareerLink", q => `https://www.careerlink.vn/viec-lam/k/${encodeURIComponent(q)}`],
  ["Joboko", q => `https://vn.joboko.com/jobs?q=${encodeURIComponent(q)}`],
  ["Google Jobs", (q, l) => `https://www.google.com/search?q=${encodeURIComponent(q + " jobs " + (l ? l.replace("-", " ") : "vietnam"))}&ibp=htl;jobs`],
  ["Ngân hàng (careers)", q => `https://www.google.com/search?q=${encodeURIComponent(`"${q}" tuyển dụng ngân hàng site:vn`)}&tbs=qdr:w`],
  ["Facebook groups", q => `https://www.facebook.com/search/posts/?q=${encodeURIComponent("tuyển " + q)}`],
];
const slug = s => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function renderExt() {
  const q = $("#extQ").value || "data analyst", l = $("#extLoc").value;
  $("#extLinks").innerHTML = EXT.map(([n, f]) => `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(f(q, l))}">${esc(n)}</a>`).join("");
}

const EXP = {
  bank_en: "At Agribank (2024–present) I build data pipelines for the Credit Risk Data Warehouse and the AML system, engineer 20–50 features for Early Warning credit-risk models, and run EAD/LGD estimation workflows on 1–10 million records per month.",
  bank_vi: "Tại Agribank (2024–nay), tôi xây dựng pipeline dữ liệu cho Kho dữ liệu Rủi ro tín dụng và hệ thống AML, phát triển 20–50 biến đầu vào cho mô hình cảnh báo sớm (EWS) và vận hành quy trình ước tính EAD/LGD trên 1–10 triệu bản ghi mỗi tháng.",
  bi_en: "At FPT Software I designed Power BI dashboards for QA performance monitoring that replaced Excel-based reporting, and integrated a Python K-Means clustering API into Power BI to enrich project-level insights.",
  bi_vi: "Tại FPT Software, tôi thiết kế dashboard Power BI theo dõi hiệu suất QA thay thế quy trình báo cáo Excel, đồng thời tích hợp API phân cụm K-Means (Python) vào Power BI để bổ sung insight cấp dự án.",
  ml_en: "My Applied Mathematics background (HUST, thesis on Quantile Regression for Customer Lifetime Value, graded 9.3/10) lets me move comfortably between statistics, forecasting and machine learning – e.g. the regression-based NPL/FX/IRR forecasts I operationalised for ICAAP stress testing.",
  ml_vi: "Nền tảng Toán ứng dụng (ĐH Bách khoa Hà Nội, đồ án Quantile Regression cho Customer Lifetime Value đạt 9.3/10) giúp tôi làm tốt các bài toán thống kê, dự báo và machine learning – ví dụ mô hình hồi quy dự báo NPL/FX/IRR cho ICAAP.",
  de_en: "I hold the Microsoft Certified: Azure Data Engineer Associate certification and work daily with SQL, Python, Oracle and Apache NiFi to design end-to-end flows from source tables to reporting datasets.",
  de_vi: "Tôi có chứng chỉ Microsoft Azure Data Engineer Associate và làm việc hằng ngày với SQL, Python, Oracle, Apache NiFi để thiết kế luồng dữ liệu end-to-end từ bảng nguồn tới dataset báo cáo.",
};
function letter(j, lang) {
  const s = settings, m = new Set(j.matched), txt = norm(j.title + " " + j.desc);
  const parts = [];
  const bank = BANK_RE.test(txt) || m.has("Credit risk / Banking");
  if (bank) parts.push(EXP["bank_" + lang]);
  if (m.has("Power BI") || m.has("Dashboard / Visualization") || m.has("DAX") || m.has("Excel")) parts.push(EXP["bi_" + lang]);
  if (m.has("Machine Learning") || m.has("Statistics") || m.has("Forecasting / Time series")) parts.push(EXP["ml_" + lang]);
  if (m.has("ETL / Data pipeline") || m.has("Data Warehouse") || m.has("Azure") || m.has("Spark/PySpark")) parts.push(EXP["de_" + lang]);
  if (!bank && parts.length < 3) parts.unshift(EXP["bank_" + lang]);
  if (parts.length < 2) parts.push(EXP["bi_" + lang]);
  const skills = j.matched.slice(0, 6).join(", ") || "SQL, Python, Power BI";
  const gap = j.missing[0];
  const sig = [s.name || "[Họ tên]", s.email, s.phone].filter(Boolean).join("\n");
  if (lang === "vi") return `Kính gửi Bộ phận Tuyển dụng ${j.company || ""},

Tôi viết thư này để ứng tuyển vị trí ${j.title}. Với gần 4,5 năm kinh nghiệm làm việc với dữ liệu trong lĩnh vực ngân hàng và công nghệ, cùng thế mạnh về ${skills}, tôi tin mình có thể đóng góp ngay cho đội ngũ của Quý công ty.

${parts.slice(0, 3).map(p => "• " + p).join("\n\n")}
${gap ? `\nTôi cũng đang chủ động trau dồi thêm ${gap} và luôn sẵn sàng học nhanh công cụ mới theo nhu cầu của đội ngũ.\n` : ""}
Tôi rất mong có cơ hội trao đổi thêm về cách mình có thể hỗ trợ ${j.company || "Quý công ty"} ra quyết định dựa trên dữ liệu. Xin chân thành cảm ơn Quý công ty đã dành thời gian xem xét hồ sơ.

Trân trọng,
${sig}`;
  return `Dear ${j.company ? j.company + " " : ""}Hiring Team,

I am excited to apply for the ${j.title} position. I bring nearly 4.5 years of hands-on data experience across banking and technology, with strong skills in ${skills}.

${parts.slice(0, 3).map(p => "• " + p).join("\n\n")}
${gap ? `\nI am also actively strengthening my ${gap} skills and pick up new tools quickly.\n` : ""}
I would welcome the opportunity to discuss how I can help ${j.company || "your team"} turn data into better decisions. Thank you for your time and consideration.

Best regards,
${sig}`;
}
function renderLetter() {
  const id = $("#clJob").value, j = byId(id);
  $("#clText").value = j ? letter(j, $("#clLang").value) : "";
}
function openLetter(id) {
  $("#modal").open && $("#modal").close();
  switchTab("tools");
  if (![...$("#clJob").options].some(o => o.value === id)) {
    const j = byId(id); $("#clJob").insertAdjacentHTML("afterbegin", `<option value="${esc(id)}">${esc(j.title)} – ${esc(j.company)}</option>`);
  }
  $("#clJob").value = id; renderLetter();
  $("#clText").scrollIntoView({ behavior: "smooth", block: "center" });
}

const PREP = [
  ["SQL", "Tìm top 3 khách hàng có dư nợ cao nhất mỗi chi nhánh.", "Dùng ROW_NUMBER()/DENSE_RANK() OVER (PARTITION BY branch ORDER BY balance DESC) rồi lọc ≤3. Nói rõ khác biệt RANK vs DENSE_RANK khi bằng nhau."],
  ["SQL", "Tính tỷ lệ khách hàng quay lại (retention) theo cohort tháng.", "CTE lấy tháng giao dịch đầu tiên mỗi khách → join với các tháng sau → đếm DISTINCT theo (cohort, month_diff) / quy mô cohort."],
  ["SQL", "Phân biệt WHERE vs HAVING, LEFT JOIN bị biến thành INNER JOIN khi nào?", "Điều kiện trên bảng phải ở WHERE sau LEFT JOIN sẽ loại NULL → đưa điều kiện vào ON."],
  ["Power BI", "Khác biệt giữa calculated column và measure? CALCULATE hoạt động thế nào?", "Column tính lúc refresh theo row context; measure tính lúc query theo filter context. CALCULATE thay đổi filter context; nêu ví dụ YoY với SAMEPERIODLASTYEAR."],
  ["Power BI", "Kể về dashboard QA bạn làm ở FPT – người dùng là ai, KPI gì, tác động?", "Dùng STAR: báo cáo Excel thủ công → Power BI tự động; KPI defect rate, on-time delivery; thêm phân cụm K-Means từ API Python."],
  ["Thống kê", "Giải thích p-value và sai lầm loại I/II cho người không chuyên.", "p-value: xác suất thấy kết quả cực đoan như vậy nếu giả thuyết H0 đúng. Loại I: báo động giả; loại II: bỏ sót."],
  ["Thống kê", "Vì sao bạn dùng Quantile Regression cho CLV thay vì hồi quy tuyến tính?", "CLV lệch phải và nhiều outlier; QR ước lượng các phân vị (ví dụ nhóm khách giá trị cao) và bền vững với outlier."],
  ["Ngân hàng", "PD, LGD, EAD là gì? Expected Loss tính thế nào?", "EL = PD × LGD × EAD. Bạn đã làm feature cho EWS và chạy mô hình EAD/LGD cho khách hàng bán lẻ."],
  ["Ngân hàng", "Mô tả quy trình kiểm định tính dừng và chọn biến cho mô hình dự báo NPL (ICAAP).", "ADF/KPSS test → sai phân/biến đổi; tạo biến trễ; chọn biến theo ý nghĩa kinh tế + Adjusted R²; kiểm tra dấu hệ số."],
  ["Case", "Doanh thu tháng này giảm 15%. Bạn phân tích thế nào?", "Xác nhận dữ liệu → tách theo chiều (sản phẩm, kênh, vùng, khách mới/cũ) → volume × price × mix → so sánh mùa vụ → giả thuyết & đề xuất."],
  ["Case", "Thiết kế bộ KPI cho dashboard khách hàng của ngân hàng bán lẻ.", "North-star (active customers), acquisition, activation (CASA), engagement (giao dịch/tháng), cross-sell ratio, churn, NPL theo segment."],
  ["Hành vi", "Vì sao bạn muốn chuyển từ Data Engineer sang Data Analyst?", "Bạn đã làm cả hai: DA ở FPT, DE ở Agribank; muốn gần hơn với ra quyết định kinh doanh, và nền tảng pipeline giúp bạn tự chủ dữ liệu."],
  ["Hành vi", "Kể về lần bạn giải thích kết quả phân tích cho người không chuyên.", "Ví dụ hướng dẫn 2 học viên (100% đạt), hoặc trình bày dự báo ICAAP cho khối rủi ro – nhấn mạnh trực quan hoá & câu chuyện."],
];
function renderPrep() {
  $("#prep").innerHTML = PREP.map(([t, q, a]) => `<details class="prepq"><summary><span class="tag">${t}</span>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("");
}

function renderTools() {
  const opts = [...Object.entries(tracker).map(([id, t]) => [id, t.job]), ...filtered().slice(0, 60).map(j => [j.id, j])];
  const seenIds = new Set(), cur = $("#clJob").value;
  $("#clJob").innerHTML = opts.filter(([id]) => !seenIds.has(id) && seenIds.add(id))
    .map(([id, j]) => `<option value="${esc(id)}">${tracker[id] ? "⭐ " : ""}${esc(j.title)} – ${esc(j.company)}</option>`).join("");
  if (cur) $("#clJob").value = cur;
  if (!$("#clText").value) renderLetter();
  ["name", "email", "phone", "goal"].forEach(k => { const el = $("#set" + k[0].toUpperCase() + k.slice(1)); if (document.activeElement !== el) el.value = settings[k] ?? ""; });
  renderExt(); renderPrep();
}

/* ---------------------------------------------------------------- events */
function switchTab(t) {
  $$(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  $$(".panel").forEach(p => p.classList.toggle("active", p.id === "tab-" + t));
  history.replaceState(null, "", "#" + t);
  window.scrollTo({ top: 0 });
}
const THEMES = [["", "Tự động"], ["light", "Sáng"], ["dark", "Tối"]];
function applyTheme(t) {
  t ? document.documentElement.dataset.theme = t : delete document.documentElement.dataset.theme;
  t ? localStorage.setItem("djh_theme", t) : localStorage.removeItem("djh_theme");
  $("#themeBtn").textContent = "Giao diện: " + THEMES.find(x => x[0] === t)[1];
  $("#themeBtn").setAttribute("aria-label", "Đổi giao diện sáng, tối hoặc tự động (đang: " + THEMES.find(x => x[0] === t)[1].toLowerCase() + ")");
  const dark = t === "dark" || (!t && matchMedia("(prefers-color-scheme: dark)").matches);
  $$('meta[name="theme-color"]').forEach(m => m.content = dark ? "#162042" : "#ffffff");
}
function bind() {
  applyTheme(localStorage.getItem("djh_theme") || "");
  $("#themeBtn").onclick = () => { const cur = document.documentElement.dataset.theme || ""; applyTheme(THEMES[(THEMES.findIndex(x => x[0] === cur) + 1) % 3][0]); };
  $$(".tab").forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  if (location.hash && $("#tab-" + location.hash.slice(1))) switchTab(location.hash.slice(1));
  const saveF = () => LS.set("djh_filters", { q: $("#q").value, loc: $("#fLoc").value, src: $("#fSrc").value, sort: $("#fSort").value, min: $("#minScore").value, nw: $("#fNew").checked, bank: $("#fBank").checked, sal: $("#fSalary").checked, hd: $("#fHideDone").checked, soon: $("#fSoon").checked });
  const f = LS.get("djh_filters", null);
  if (f) { $("#q").value = f.q; $("#fLoc").value = f.loc; $("#fSrc").value = f.src; $("#fSort").value = f.sort; $("#minScore").value = f.min; $("#fNew").checked = f.nw; $("#fBank").checked = f.bank; $("#fSalary").checked = f.sal; $("#fHideDone").checked = f.hd; $("#fSoon").checked = !!f.soon; }
  ["q", "fLoc", "fSrc", "fSort", "minScore", "fNew", "fBank", "fSalary", "fSoon", "fHideDone"].forEach(id => $("#" + id).addEventListener("input", () => { shown = 40; saveF(); renderJobs(); }));
  $("#more").onclick = () => { shown += 40; renderJobs(); };

  $("#jobList").addEventListener("click", e => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    const id = a.closest(".job").dataset.id;
    switch (a.dataset.act) {
      case "detail": e.preventDefault(); showDetail(id); break;
      case "open": markSeen(id); break;
      case "save": tracker[id] ? switchTab("tracker") : act(id, "saved"); break;
      case "applied": act(id, "applied"); break;
      case "letter": openLetter(id); break;
      case "hide": act(id, "hide"); break;
    }
  });
  $("#board").addEventListener("change", e => {
    const c = e.target.closest(".tcard"); if (!c) return;
    const id = c.dataset.id;
    if (e.target.dataset.act === "status") setStatus(id, e.target.value);
  });
  $("#board").addEventListener("input", e => {
    if (e.target.dataset.act !== "note") return;
    const id = e.target.closest(".tcard").dataset.id;
    tracker[id].note = e.target.value; tracker[id].updated = today; LS.set("djh_tracker", tracker);
  });
  $("#board").addEventListener("click", e => {
    const a = e.target.closest("button[data-act]"); if (!a) return;
    const id = a.closest(".tcard").dataset.id;
    if (a.dataset.act === "remove" && confirm("Xoá job này khỏi danh sách theo dõi?")) { delete tracker[id]; LS.set("djh_tracker", tracker); renderAll(); }
    if (a.dataset.act === "letter") openLetter(id);
  });
  $("#exportBtn").onclick = () => {
    const blob = new Blob([JSON.stringify({ tracker, hidden, seen, settings, exported: new Date().toISOString() }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `job-tracker-${today}.json`; a.click();
  };
  $("#importFile").onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      tracker = { ...tracker, ...(d.tracker || {}) }; hidden = { ...hidden, ...(d.hidden || {}) }; seen = { ...seen, ...(d.seen || {}) };
      if (d.settings) settings = { ...settings, ...d.settings };
      LS.set("djh_tracker", tracker); LS.set("djh_hidden", hidden); LS.set("djh_seen", seen); LS.set("djh_settings", settings);
      renderAll(); alert("Đã nhập dữ liệu.");
    } catch (err) { alert("File không hợp lệ: " + err.message); }
  };
  $("#addManual").onclick = () => {
    const title = prompt("Tên vị trí:"); if (!title) return;
    const company = prompt("Công ty:") || "", url = prompt("Link (tuỳ chọn):") || "";
    const id = "manual:" + Date.now();
    tracker[id] = { status: "saved", added: today, updated: today, note: "", job: { id, title, company, url, location: "", source: "Thủ công", matched: [], missing: [], warnings: [], desc: "", skills: [] } };
    LS.set("djh_tracker", tracker); renderAll();
  };
  $("#clJob").onchange = renderLetter; $("#clLang").onchange = renderLetter;
  $("#clCopy").onclick = async () => { await navigator.clipboard.writeText($("#clText").value); $("#clCopy").textContent = "Đã chép ✓"; setTimeout(() => $("#clCopy").textContent = "Sao chép", 1500); };
  $("#extQ").oninput = renderExt; $("#extLoc").onchange = renderExt;
  $("#saveSettings").onclick = () => {
    settings = { name: $("#setName").value.trim(), email: $("#setEmail").value.trim(), phone: $("#setPhone").value.trim(), goal: +$("#setGoal").value || 10 };
    LS.set("djh_settings", settings); renderGoal(); renderLetter();
    $("#savedMsg").textContent = "Đã lưu ✓"; setTimeout(() => $("#savedMsg").textContent = "", 1500);
  };
  $("#logToggle").onclick = () => $("#log").hidden = !$("#log").hidden;
  if (matchMedia("(max-width: 860px)").matches) $("#filterBox").open = false;
  $("#modal").addEventListener("click", e => {
    const m = $("#modal"), act = e.target.closest("[data-m]")?.dataset.m;
    if (e.target === m || act === "close") return m.close();
    if (act === "letter") openLetter(m.dataset.id);
    if (act === "saved" || act === "applied") { const id = m.dataset.id; m.close(); window.act(id, act); }
    if ((act === "prev" || act === "next") && m.dataset[act]) showDetail(m.dataset[act]);
  });
  $("#dots").addEventListener("click", e => {
    const dot = e.target.closest("i[data-id]");
    if (dot) return showDetail(dot.dataset.id);
    const x = e.target.closest(".x"); if (!x) return;
    $("#minScore").value = x.dataset.min;
    $("#minScore").dispatchEvent(new Event("input"));
    $(".workspace").scrollIntoView({ behavior: reduced() ? "auto" : "smooth" });
  });
  $("#dots").addEventListener("mouseover", e => {
    const dot = e.target.closest("i[data-id]"), tip = $("#tipPop");
    if (!dot) return;
    const j = byId(dot.dataset.id), wrap = $(".field-wrap").getBoundingClientRect(), r = dot.getBoundingClientRect();
    tip.innerHTML = `<b class="${scoreCls(j.score)}">${j.score}</b><span><strong>${esc(j.title)}</strong><small>${esc(cleanCo(j.company))}, ${esc(j.location)}</small>
      ${tracker[j.id] ? `<em>${esc(STATUSES.find(s => s[0] === tracker[j.id].status)[1])}</em>` : ""}</span>`;
    tip.hidden = false;
    const left = Math.min(Math.max(r.left - wrap.left - 120, 0), wrap.width - tip.offsetWidth);
    tip.style.left = left + "px";
    tip.style.top = (r.top - wrap.top - tip.offsetHeight - 10) + "px";
  });
  $("#dots").addEventListener("mouseleave", () => $("#tipPop").hidden = true);
  $("#quick").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const on = b.getAttribute("aria-pressed") !== "true";
    const ctl = { hn: "#fLoc", bank: "#fBank", new: "#fNew", salary: "#fSalary", soon: "#fSoon" }[b.dataset.q];
    if (b.dataset.q === "hn") $(ctl).value = on ? "Hà Nội" : ""; else $(ctl).checked = on;
    $(ctl).dispatchEvent(new Event("input"));
  });
  $("#keysBtn").onclick = () => $("#keys").showModal();
  $("#keys").addEventListener("click", e => { if (e.target.id === "keys") e.target.close(); });
  document.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const m = $("#modal");
    if (m.open) {
      const dir = { ArrowRight: "next", ArrowLeft: "prev" }[e.key];
      if (dir && m.dataset[dir]) { e.preventDefault(); showDetail(m.dataset[dir]); }
      return;
    }
    if ($("#keys").open) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key === "Escape") document.activeElement.blur(); return; }
    if (e.key === "?") return $("#keys").showModal();
    if (!$("#tab-jobs").classList.contains("active")) return;
    const id = selId && $(`.job[data-id="${CSS.escape(selId)}"]`) ? selId : null;
    const keys = {
      "/": () => $("#q").focus(), j: () => selectJob(1), k: () => selectJob(-1),
      Enter: () => id && showDetail(id), o: () => id && window.open(byId(id).url, "_blank", "noopener"),
      s: () => id && !tracker[id] && act(id, "saved"), a: () => id && act(id, "applied"), h: () => id && act(id, "hide"),
    };
    if (keys[e.key] && !(e.key === "Enter" && document.activeElement.closest("button,a"))) { e.preventDefault(); keys[e.key](); }
  });
  // tracker board drag & drop
  const board = $("#board");
  board.addEventListener("dragstart", e => { const c = e.target.closest(".tcard"); if (!c) return; e.dataTransfer.setData("text/plain", c.dataset.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
  board.addEventListener("dragend", e => { e.target.closest?.(".tcard")?.classList.remove("dragging"); $$(".col.over").forEach(c => c.classList.remove("over")); });
  board.addEventListener("dragover", e => { const col = e.target.closest(".col"); if (!col) return; e.preventDefault(); $$(".col.over").forEach(c => c !== col && c.classList.remove("over")); col.classList.add("over"); });
  board.addEventListener("drop", e => {
    const col = e.target.closest(".col"), id = e.dataTransfer.getData("text/plain"); if (!col || !tracker[id]) return;
    e.preventDefault();
    if (tracker[id].status !== col.dataset.status) { setStatus(id, col.dataset.status); toast(`Đã chuyển sang ${STATUSES.find(s => s[0] === col.dataset.status)[1]}`); }
    $$(".col.over").forEach(c => c.classList.remove("over"));
  });
  $("#picks").addEventListener("click", e => { const b = e.target.closest("button[data-id]"); if (b) showDetail(b.dataset.id); });
}
window.act = act;
boot();
