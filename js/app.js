/**
 * CampusPilot UI Controller
 */
(function (global) {
  const Store = global.CampusStore;
  const PdfAI = global.CampusPdfAI;
  const Agent = global.CampusAgent;

  const VIEW_META = {
    dashboard: { title: "Student Dashboard", sub: "Unified lectures, practicals, deadlines, attendance & AI study plans" },
    upload: { title: "PDF & Timetable Upload", sub: "Upload assignment PDFs or timetables for AI extraction & clash checks" },
    schedule: { title: "Personalized Daily Study Plan", sub: "AI-packed study blocks around your fixed lectures & practicals" },
    timetable: { title: "Timetable & Extra Lectures", sub: "Detect clashes and automatically generate clash-free extra lecture timings" },
    tasks: { title: "Tasks & Deadlines", sub: "Priority-ranked assignments, practicals & exams with missed-deadline recovery" },
    attendance: { title: "Attendance & Exams", sub: "Track 75% attendance threshold and upcoming examinations" },
    assistant: { title: "Agentic AI & Q&A", sub: "Ask CampusPilot questions or run the live end-to-end Agentic PDF pipeline" }
  };

  const PIPELINE_LABELS = [
    "1. Upload & Read Assignment PDF",
    "2. AI Extract Deadlines, Effort & Subtasks",
    "3. Store Task & Sync to Firebase",
    "4. Check Student Timetable & Clashes",
    "5. Prioritize Tasks & Generate Study Plan",
    "6. Trigger Alerts & Ready for Student Q&A"
  ];

  let activeView = "dashboard";
  let pipelineStatus = PIPELINE_LABELS.map((label) => ({ label, state: "pending", detail: "" }));
  let chatHistory = [
    {
      role: "ai",
      text: "Hi! I'm CampusPilot. Ask me things like \"What do I have to complete tomorrow?\", \"Do I have any timetable clashes?\", or click \"Run Agentic PDF Demo\" in the top bar!"
    }
  ];

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtDeadline(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function toast(msg) {
    const box = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function switchView(viewName) {
    activeView = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === viewName);
    });

    const meta = VIEW_META[viewName] || VIEW_META.dashboard;
    document.getElementById("page-title").textContent = meta.title;
    document.getElementById("page-subtitle").textContent = meta.sub;
    document.getElementById("sidebar").classList.remove("open");
    renderAll();
  }

  function updateStatusPills() {
    const aiPill = document.getElementById("ai-mode-pill");
    const aiLabel = document.getElementById("ai-mode-label");
    if (Store.isGeminiConfigured()) {
      aiPill.querySelector(".dot").className = "dot dot-green";
      aiLabel.textContent = "Gemini 4 Hydrogen Live";
    } else {
      aiPill.querySelector(".dot").className = "dot dot-amber";
      aiLabel.textContent = "Demo AI Engine";
    }

    const fbPill = document.getElementById("fb-mode-pill");
    const fbLabel = document.getElementById("fb-mode-label");
    const fbStatus = Store.getFirebaseStatus();
    if (Store.isFirebaseConfigured()) {
      fbPill.querySelector(".dot").className = fbStatus.error ? "dot dot-amber" : "dot dot-green";
      fbLabel.textContent = fbStatus.connected
        ? "Firebase Synced"
        : fbStatus.error
        ? "Firebase Config Error"
        : "Firebase Ready";
    } else {
      fbPill.querySelector(".dot").className = "dot dot-slate";
      fbLabel.textContent = "Local Store (Firebase Ready)";
    }
  }

  function renderAlertsAndBadges() {
    const state = Store.getState();
    const alerts = Agent.getAlerts();
    const { pairs } = Agent.detectClashes(state.timetable);
    const urgentCount = state.tasks.filter((t) => {
      if (t.status === "completed") return false;
      const hrs = (new Date(t.deadline).getTime() - Date.now()) / 3600000;
      return hrs <= 48 || t.status === "missed";
    }).length;

    const clashBadge = document.getElementById("nav-clash-badge");
    clashBadge.textContent = pairs.length;
    clashBadge.classList.toggle("hidden", pairs.length === 0);

    const urgentBadge = document.getElementById("nav-urgent-badge");
    urgentBadge.textContent = urgentCount;
    urgentBadge.classList.toggle("hidden", urgentCount === 0);

    const strip = document.getElementById("alert-strip");
    if (alerts.length > 0) {
      strip.classList.remove("hidden");
      const top = alerts[0];
      strip.innerHTML = `
        <div><strong>⚠️ ${alerts.length} Active Alert(s):</strong> ${esc(top.title)} — <span class="muted" style="color:#7c2d12">${esc(top.detail)}</span></div>
        <button class="btn btn-sm btn-outline" id="strip-view-tasks">Inspect</button>
      `;
      document.getElementById("strip-view-tasks").onclick = () =>
        switchView(pairs.length > 0 && top.title.includes("Clash") ? "timetable" : "tasks");
    } else {
      strip.classList.add("hidden");
    }
  }

  function renderDashboard() {
    const state = Store.getState();
    Agent.prioritizeTasks();
    const cap = Number(document.getElementById("daily-study-cap")?.value) || 4;
    const todayPlan = Agent.generateDailySchedule(0, cap);
    const alerts = Agent.getAlerts();
    const { pairs } = Agent.detectClashes(state.timetable);

    const pending = state.tasks.filter((t) => t.status !== "completed");
    const avgAtt = state.courses.length
      ? state.courses.reduce((acc, c) => acc + (c.total ? (c.attended / c.total) * 100 : 100), 0) / state.courses.length
      : 100;

    document.getElementById("dashboard-stats").innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Pending Deadlines</div>
        <div class="stat-value">${pending.length}</div>
        <div class="stat-meta">${pending.filter((t) => t.status === "missed").length} missed recovery</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Timetable Clashes</div>
        <div class="stat-value" style="color:${pairs.length ? "var(--danger)" : "var(--success)"}">${pairs.length}</div>
        <div class="stat-meta">${pairs.length ? "Needs resolution" : "All classes clash-free"}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Today's Scheduled Blocks</div>
        <div class="stat-value">${todayPlan.blocks.length}</div>
        <div class="stat-meta">${todayPlan.blocks.filter((b) => b.kind === "Study" || b.kind === "Recovery").length} AI study blocks</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Average Attendance</div>
        <div class="stat-value" style="color:${avgAtt < 75 ? "var(--danger)" : "var(--success)"}">${avgAtt.toFixed(1)}%</div>
        <div class="stat-meta">Target minimum: 75%</div>
      </div>
    `;

    // Priority Tasks
    const prioEl = document.getElementById("dashboard-priority-list");
    prioEl.innerHTML = pending.slice(0, 4).map((t) => `
      <div class="list-item ${t.status === "missed" ? "missed-item" : ""}">
        <div>
          <div class="item-title">${esc(t.title)}</div>
          <div class="item-meta">
            <span class="badge ${t.status === "missed" ? "badge-danger" : "badge-primary"}">Priority ${t.priorityScore}/100</span>
            <span>${esc(t.course)}</span>
            <span>• Due ${esc(fmtDeadline(t.deadline))}</span>
          </div>
          <p class="muted mt-sm">${esc(t.priorityReason)}</p>
        </div>
        <div class="item-actions">
          <button class="btn btn-sm btn-outline" data-complete-task="${esc(t.id)}">✓ Done</button>
        </div>
      </div>
    `).join("") || `<p class="muted">No pending tasks. Upload an assignment PDF or add one!</p>`;

    // Today's Schedule
    document.getElementById("today-date-label").textContent = `${todayPlan.weekday} (${todayPlan.dateKey})`;
    document.getElementById("dashboard-today-plan").innerHTML = todayPlan.blocks.map((b) => {
      const cls = b.kind === "Study" ? "type-study" : b.kind === "Practical" ? "type-practical" : b.kind === "Exam" ? "type-exam" : b.kind === "Recovery" ? "type-recovery" : "";
      return `
        <div class="timeline-block ${cls}">
          <div class="timeline-time">${esc(b.start)} – ${esc(b.end)}</div>
          <div>
            <div class="item-title">${esc(b.title)}</div>
            <div class="muted">${esc(b.meta)}</div>
          </div>
          <span class="badge ${b.kind === "Study" ? "badge-success" : b.kind === "Recovery" ? "badge-warn" : "badge-primary"}">${esc(b.kind)}</span>
        </div>
      `;
    }).join("") || `<p class="muted">No blocks scheduled today.</p>`;

    // Alerts List
    document.getElementById("dashboard-alerts-list").innerHTML = alerts.slice(0, 5).map((a) => `
      <div class="list-item ${a.severity === "danger" ? "clash-item" : ""}">
        <div>
          <div class="item-title">${a.severity === "danger" ? "🔴" : "🟠"} ${esc(a.title)}</div>
          <p class="muted">${esc(a.detail)}</p>
        </div>
      </div>
    `).join("") || `<p class="muted">All clear! No upcoming deadline emergencies or clashes.</p>`;
  }

  function renderScheduleView() {
    const sel = document.getElementById("schedule-day-select").value;
    const offset = sel === "tomorrow" ? 1 : sel === "day2" ? 2 : 0;
    const cap = Number(document.getElementById("daily-study-cap").value) || 4;
    const plan = Agent.generateDailySchedule(offset, cap);

    const container = document.getElementById("daily-schedule-timeline");
    container.innerHTML = `
      <div class="muted mb-sm">Showing schedule for <strong>${esc(plan.weekday)}, ${esc(plan.dateKey)}</strong> (target ${cap}h study cap)</div>
      ${plan.blocks.map((b) => {
        const cls = b.kind === "Study" ? "type-study" : b.kind === "Practical" ? "type-practical" : b.kind === "Exam" ? "type-exam" : b.kind === "Recovery" ? "type-recovery" : "";
        return `
          <div class="timeline-block ${cls}">
            <div class="timeline-time">${esc(b.start)} – ${esc(b.end)}</div>
            <div>
              <div class="item-title">${esc(b.title)}</div>
              <div class="muted">${esc(b.meta)}</div>
            </div>
            <span class="badge ${b.kind === "Study" ? "badge-success" : b.kind === "Recovery" ? "badge-warn" : "badge-primary"}">${esc(b.kind)}</span>
          </div>
        `;
      }).join("")}
    `;
  }

  function renderTimetableView() {
    const state = Store.getState();
    const { clashMap, pairs } = Agent.detectClashes(state.timetable);

    const banner = document.getElementById("clash-banner-box");
    if (pairs.length) {
      banner.innerHTML = `
        <div class="list-item clash-item mb-sm">
          <div>
            <div class="item-title">⚠️ ${pairs.length} Timetable Clash(es) Detected</div>
            ${pairs.map((p) => `<div class="muted">${esc(p.day)}: ${esc(p.a.course)} (${esc(p.a.start)}-${esc(p.a.end)}) overlaps ${esc(p.b.course)} (${esc(p.b.start)}-${esc(p.b.end)})</div>`).join("")}
          </div>
          <button class="btn btn-sm btn-danger" id="inline-fix-clash-btn">Auto-Fix Clashes</button>
        </div>
      `;
      document.getElementById("inline-fix-clash-btn").onclick = () => {
        const res = Agent.generateClashFreeTimetable();
        Store.syncToFirebase();
        toast(`Resolved ${res.fixedCount} clash(es) automatically.`);
        renderAll();
      };
    } else {
      banner.innerHTML = `<div class="badge badge-success mb-sm">✅ Zero clashes in weekly timetable</div>`;
    }

    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    document.getElementById("weekly-timetable-grid").innerHTML = days.map((day) => {
      const slots = state.timetable
        .filter((s) => s.day === day)
        .sort((a, b) => a.start.localeCompare(b.start));

      return `
        <div class="day-col">
          <div class="day-col-title">${day}</div>
          ${slots.map((s) => {
            const isClash = Boolean(clashMap[s.id]);
            const extraCls = s.type === "Extra Lecture" ? "tt-extra" : s.type === "Practical" ? "tt-practical" : "";
            return `
              <div class="tt-slot ${isClash ? "tt-clash" : extraCls}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong>${esc(s.start)}–${esc(s.end)}</strong>
                  <button class="icon-btn" title="Remove slot" data-del-slot="${esc(s.id)}">✕</button>
                </div>
                <div>${esc(s.course)}</div>
                <div class="muted">${esc(s.type)} • ${esc(s.room || "TBD")} ${isClash ? "• ⚠️ CLASH" : ""}</div>
              </div>
            `;
          }).join("") || `<div class="muted">No classes</div>`}
        </div>
      `;
    }).join("");
  }

  function renderTasksView() {
    const state = Store.getState();
    Agent.prioritizeTasks();
    const filter = document.getElementById("tasks-filter").value;
    const filtered = state.tasks.filter((t) => {
      if (filter === "pending") return t.status === "pending" || t.status === "in_progress";
      if (filter === "missed") return t.status === "missed";
      if (filter === "completed") return t.status === "completed";
      return true;
    });

    document.getElementById("tasks-table-list").innerHTML = filtered.map((t) => {
      const isDone = t.status === "completed";
      const isMissed = t.status === "missed";
      return `
        <div class="list-item ${isMissed ? "missed-item" : ""} ${isDone ? "done-item" : ""}">
          <div>
            <div class="item-title">${esc(t.title)}</div>
            <div class="item-meta">
              <span class="badge ${isDone ? "badge-success" : isMissed ? "badge-danger" : "badge-primary"}">
                ${isDone ? "Completed" : isMissed ? "MISSED • Recovery" : `Priority ${t.priorityScore}/100`}
              </span>
              <span class="badge badge-muted">${esc(t.type)}</span>
              <span>${esc(t.course)}</span>
              <span>• Due: ${esc(fmtDeadline(t.deadline))}</span>
              <span>• ~${esc(t.estimatedHours)}h</span>
              <span>• Source: ${esc(t.sourceDoc || "Manual")}</span>
            </div>
            ${t.priorityReason && !isDone ? `<p class="muted mt-sm">Agent Reason: ${esc(t.priorityReason)}</p>` : ""}
            ${Array.isArray(t.subtasks) && t.subtasks.length ? `<p class="muted">Subtasks: ${t.subtasks.map(esc).join(" → ")}</p>` : ""}
          </div>
          <div class="item-actions">
            ${!isDone ? `<button class="btn btn-sm btn-primary" data-complete-task="${esc(t.id)}">✓ Complete</button>` : ""}
            <button class="btn btn-sm btn-outline" data-del-task="${esc(t.id)}">Delete</button>
          </div>
        </div>
      `;
    }).join("") || `<p class="muted">No tasks in this filter.</p>`;
  }

  function renderAttendanceView() {
    const state = Store.getState();
    document.getElementById("attendance-list").innerHTML = state.courses.map((c) => {
      const pct = c.total > 0 ? (c.attended / c.total) * 100 : 100;
      const low = pct < 75;
      const safeBunks = low ? 0 : Math.floor((c.attended - 0.75 * c.total) / 0.75);
      const needClasses = low ? Math.ceil((0.75 * c.total - c.attended) / 0.25) : 0;

      return `
        <div class="list-item ${low ? "missed-item" : ""}">
          <div style="flex:1;">
            <div class="item-title">${esc(c.name)}</div>
            <div class="item-meta">
              <span class="badge ${low ? "badge-danger" : "badge-success"}">${pct.toFixed(1)}%</span>
              <span>${c.attended} / ${c.total} classes</span>
              <span>• ${low ? `Attend next ${Math.max(1, needClasses)} class(es) to hit 75%` : `Can miss ${Math.max(0, safeBunks)} class(es)`}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${low ? "low" : ""}" style="width:${Math.min(100, pct)}%"></div>
            </div>
          </div>
          <div class="item-actions">
            <button class="btn btn-sm btn-outline" data-att-present="${esc(c.id)}">+ Present</button>
            <button class="btn btn-sm btn-outline" data-att-absent="${esc(c.id)}">+ Absent</button>
          </div>
        </div>
      `;
    }).join("");

    const exams = state.tasks.filter((t) => t.type === "Exam");
    document.getElementById("exams-list").innerHTML = exams.map((e) => `
      <div class="list-item">
        <div>
          <div class="item-title">${esc(e.title)}</div>
          <div class="item-meta">
            <span class="badge badge-danger">Exam</span>
            <span>${esc(e.course)}</span>
            <span>• ${esc(fmtDeadline(e.deadline))}</span>
          </div>
        </div>
        <span class="badge badge-primary">Priority ${e.priorityScore}/100</span>
      </div>
    `).join("") || `<p class="muted">No upcoming exams found.</p>`;
  }

  function renderTracesAndChat() {
    const state = Store.getState();
    const logsHtml = state.agentLogs.slice(0, 12).map((l) => `
      <div class="trace-entry">
        <strong>[${esc(l.stage)}]</strong> ${esc(l.message)}
        <div class="muted" style="font-size:0.73rem;">${new Date(l.ts).toLocaleTimeString()}</div>
      </div>
    `).join("");

    const uploadTrace = document.getElementById("upload-agent-trace");
    if (uploadTrace) uploadTrace.innerHTML = logsHtml;
    const auditLog = document.getElementById("agent-audit-log");
    if (auditLog) auditLog.innerHTML = logsHtml;

    const pipeEl = document.getElementById("demo-pipeline-steps");
    if (pipeEl) {
      pipeEl.innerHTML = pipelineStatus.map((s) => `
        <div class="pipe-step ${s.state}">
          <span>${s.state === "done" ? "✅" : s.state === "active" ? "⏳" : "⚪"}</span>
          <div>
            <div><strong>${esc(s.label)}</strong></div>
            ${s.detail ? `<div class="muted">${esc(s.detail)}</div>` : ""}
          </div>
        </div>
      `).join("");
    }

    const chatEl = document.getElementById("chat-log");
    if (chatEl) {
      chatEl.innerHTML = chatHistory.map((m) => `
        <div class="chat-msg ${m.role === "user" ? "chat-user" : "chat-ai"}">${esc(m.text)}</div>
      `).join("");
      chatEl.scrollTop = chatEl.scrollHeight;
    }
  }

  function renderAll() {
    updateStatusPills();
    renderAlertsAndBadges();
    renderDashboard();
    renderScheduleView();
    renderTimetableView();
    renderTasksView();
    renderAttendanceView();
    renderTracesAndChat();
  }

  async function handleAssignmentFile(file) {
    if (!file) return;
    toast(`Reading ${file.name}...`);
    const fileData = await PdfAI.readUploadedFile(file);
    document.getElementById("assignment-text-input").value = fileData.text;
    await runDemoWorkflow({ fileData, rawText: fileData.text, sourceName: file.name });
  }

  async function handleTimetableFile(file) {
    if (!file) return;
    toast(`Parsing timetable ${file.name}...`);
    const fileData = await PdfAI.readUploadedFile(file);
    document.getElementById("timetable-text-input").value = fileData.text;
    const res = await PdfAI.extractTimetableFromDocument({ fileData, rawText: fileData.text });
    applyImportedTimetable(res.slots, file.name, res.engine);
  }

  function applyImportedTimetable(slots, sourceName, engine) {
    if (!slots.length) {
      toast("No timetable rows matched. Try format: Monday | 09:00-10:00 | CS301 | Lecture | LH-201");
      return;
    }
    const state = Store.getState();
    for (const s of slots) {
      state.timetable.push({
        id: "tt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
        ...s
      });
    }
    const { pairs } = Agent.detectClashes(state.timetable);
    Store.addAgentLog("Timetable Import", `Imported ${slots.length} slot(s) from ${sourceName} (${engine}). Clashes detected: ${pairs.length}.`);
    Agent.generateDailySchedule(0, 4);
    Store.syncToFirebase();
    renderAll();
    toast(`Imported ${slots.length} timetable slot(s). ${pairs.length} clash(es) found.`);
  }

  async function runDemoWorkflow({ fileData = null, rawText = "", sourceName = "Assignment PDF" }) {
    pipelineStatus = PIPELINE_LABELS.map((label) => ({ label, state: "pending", detail: "" }));
    renderTracesAndChat();

    try {
      const result = await Agent.runAgenticPdfWorkflow({
        fileData,
        rawText,
        sourceName,
        onStep: (idx, msg) => {
          pipelineStatus.forEach((p, i) => {
            if (i + 1 < idx) p.state = "done";
            else if (i + 1 === idx) {
              p.state = idx === 6 ? "done" : "active";
              p.detail = msg;
            }
          });
          renderTracesAndChat();
        }
      });
      renderAll();
      const first = result.addedTasks[0];
      toast(`Added "${first ? first.title : "task"}" & updated daily study schedule!`);
    } catch (err) {
      toast(`Extraction error: ${err.message}`);
    }
  }

  async function runSamplePdfDemo(gotoAssistant = false) {
    const samplePdf = PdfAI.createSampleAssignmentPdfFile();
    if (gotoAssistant) switchView("assistant");
    await handleAssignmentFile(samplePdf);
  }

  async function submitQuestion(qText, targetBox = null) {
    const q = qText.trim();
    if (!q) return;
    chatHistory.push({ role: "user", text: q });
    renderTracesAndChat();
    if (targetBox) {
      targetBox.classList.remove("hidden");
      targetBox.textContent = "Thinking...";
    }
    const res = await Agent.answerStudentQuestion(q);
    chatHistory.push({ role: "ai", text: res.answer });
    if (targetBox) {
      targetBox.textContent = res.answer;
    }
    renderTracesAndChat();
  }

  function wireEvents() {
    // Sidebar & navigation
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.goto));
    });
    document.getElementById("mobile-menu-btn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });

    // Topbar actions
    document.getElementById("quick-demo-btn").addEventListener("click", () => runSamplePdfDemo(true));
    document.getElementById("run-demo-pipeline-btn").addEventListener("click", () => runSamplePdfDemo(false));
    document.getElementById("reorg-missed-btn").addEventListener("click", () => {
      const affected = Agent.reorganizeMissedDeadlines(false);
      renderAll();
      toast(affected.length
        ? `Auto-reorganized ${affected.length} missed deadline(s) into Today & Tomorrow's study plan.`
        : "No missed deadlines right now — study plan refreshed!");
    });

    // Upload view
    const assignInput = document.getElementById("assignment-file-input");
    assignInput.addEventListener("change", (e) => handleAssignmentFile(e.target.files[0]));
    document.getElementById("sample-assignment-btn").addEventListener("click", () => runSamplePdfDemo(false));
    document.getElementById("extract-assignment-btn").addEventListener("click", async () => {
      const txt = document.getElementById("assignment-text-input").value.trim();
      if (!txt) return toast("Paste assignment text or upload a PDF first.");
      await runDemoWorkflow({ rawText: txt, sourceName: "Pasted Assignment Notice" });
    });

    const ttInput = document.getElementById("timetable-file-input");
    ttInput.addEventListener("change", (e) => handleTimetableFile(e.target.files[0]));
    document.getElementById("sample-timetable-btn").addEventListener("click", () => {
      const sample = [
        "Monday | 15:00-16:00 | CS304 AI & ML | Lecture | LH-301",
        "Wednesday | 14:00-15:00 | CS301 DBMS | Extra Lecture | LH-201"
      ].join("\n");
      document.getElementById("timetable-text-input").value = sample;
      toast("Loaded sample timetable lines. Click 'Import Timetable' to add & check clashes.");
    });
    document.getElementById("parse-timetable-btn").addEventListener("click", async () => {
      const txt = document.getElementById("timetable-text-input").value.trim();
      if (!txt) return toast("Paste timetable text or upload a file first.");
      const res = await PdfAI.extractTimetableFromDocument({ rawText: txt });
      applyImportedTimetable(res.slots, "Pasted Timetable", res.engine);
    });

    // Drag-and-drop dropzones
    [
      ["assignment-dropzone", handleAssignmentFile],
      ["timetable-dropzone", handleTimetableFile]
    ].forEach(([id, handler]) => {
      const dz = document.getElementById(id);
      dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
      dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
      dz.addEventListener("drop", (e) => {
        e.preventDefault();
        dz.classList.remove("dragover");
        if (e.dataTransfer.files[0]) handler(e.dataTransfer.files[0]);
      });
    });

    // Schedule controls
    document.getElementById("schedule-day-select").addEventListener("change", renderScheduleView);
    document.getElementById("regenerate-plan-btn").addEventListener("click", () => {
      renderScheduleView();
      toast("Personalized daily study schedule regenerated.");
    });

    // Timetable controls & Extra Lecture Generator
    document.getElementById("auto-generate-tt-btn").addEventListener("click", () => {
      const res = Agent.generateClashFreeTimetable();
      Store.syncToFirebase();
      renderAll();
      toast(res.fixedCount ? `Auto-resolved ${res.fixedCount} clash(es)!` : "Timetable is already clash-free.");
    });

    document.getElementById("extra-lecture-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const course = document.getElementById("extra-course").value.trim();
      const durationMins = Number(document.getElementById("extra-duration").value);
      const preference = document.getElementById("extra-preference").value;
      const suggestions = Agent.suggestExtraLectures({ course, durationMins, preference });

      const box = document.getElementById("extra-slot-suggestions");
      box.innerHTML = suggestions.map((s, idx) => `
        <div class="list-item">
          <div>
            <div class="item-title">${esc(s.day)} • ${esc(s.start)}–${esc(s.end)}</div>
            <div class="muted">${esc(s.reason)}</div>
          </div>
          <button class="btn btn-sm btn-primary" data-add-extra="${idx}">+ Add</button>
        </div>
      `).join("") || `<p class="muted">No clash-free slots found in that time window.</p>`;

      box.querySelectorAll("[data-add-extra]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pick = suggestions[Number(btn.dataset.addExtra)];
          Store.getState().timetable.push({
            id: "tt_" + Date.now(),
            day: pick.day,
            start: pick.start,
            end: pick.end,
            course: pick.course,
            type: "Extra Lecture",
            room: "LH-TBD"
          });
          Store.addAgentLog("Extra Lecture", `Added extra lecture for ${pick.course} on ${pick.day} ${pick.start}-${pick.end}.`);
          Store.syncToFirebase();
          renderAll();
          toast(`Added extra lecture on ${pick.day} ${pick.start}-${pick.end}`);
        });
      });
    });

    // Tasks controls
    document.getElementById("tasks-filter").addEventListener("change", renderTasksView);
    document.getElementById("simulate-missed-btn").addEventListener("click", () => {
      const affected = Agent.reorganizeMissedDeadlines(true);
      renderAll();
      toast(affected.length
        ? `Simulated missed deadline for "${affected[0].title}" & auto-reorganized study plan!`
        : "No pending tasks to simulate.");
    });

    // Delegated click actions (complete/delete task, delete slot, attendance +/-)
    document.body.addEventListener("click", (e) => {
      const completeId = e.target.dataset.completeTask;
      if (completeId) {
        const task = Store.getState().tasks.find((t) => t.id === completeId);
        if (task) {
          task.status = "completed";
          Store.addAgentLog("Task Completed", `Marked "${task.title}" completed and re-balanced schedule.`);
          Store.syncToFirebase();
          renderAll();
          toast("Task completed!");
        }
      }

      const delTaskId = e.target.dataset.delTask;
      if (delTaskId) {
        const st = Store.getState();
        st.tasks = st.tasks.filter((t) => t.id !== delTaskId);
        Store.syncToFirebase();
        renderAll();
      }

      const delSlotId = e.target.dataset.delSlot;
      if (delSlotId) {
        const st = Store.getState();
        st.timetable = st.timetable.filter((s) => s.id !== delSlotId);
        Store.syncToFirebase();
        renderAll();
      }

      const attPres = e.target.dataset.attPresent;
      if (attPres) {
        const c = Store.getState().courses.find((x) => x.id === attPres);
        if (c) { c.attended++; c.total++; Store.syncToFirebase(); renderAll(); }
      }
      const attAbs = e.target.dataset.attAbsent;
      if (attAbs) {
        const c = Store.getState().courses.find((x) => x.id === attAbs);
        if (c) { c.total++; Store.syncToFirebase(); renderAll(); }
      }
    });

    // Q&A forms & chips
    document.getElementById("dashboard-qa-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("dashboard-qa-input");
      submitQuestion(inp.value, document.getElementById("dashboard-qa-answer"));
      inp.value = "";
    });
    document.querySelectorAll("#dashboard-qa-chips .chip").forEach((c) => {
      c.addEventListener("click", () => submitQuestion(c.dataset.q, document.getElementById("dashboard-qa-answer")));
    });

    document.getElementById("assistant-chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("assistant-chat-input");
      submitQuestion(inp.value);
      inp.value = "";
    });
    document.querySelectorAll("#assistant-chips .chip").forEach((c) => {
      c.addEventListener("click", () => submitQuestion(c.dataset.q));
    });

    // Modals open/close
    document.querySelectorAll("[data-close-modal]").forEach((b) => {
      b.addEventListener("click", () => document.getElementById(b.dataset.closeModal).classList.add("hidden"));
    });

    document.getElementById("open-settings-btn").addEventListener("click", () => {
      const cfg = Store.getConfig();
      document.getElementById("cfg-student-id").value = cfg.studentId || "student-demo-01";
      document.getElementById("cfg-gemini-key").value = cfg.geminiApiKey || "";
      document.getElementById("cfg-fb-project").value = cfg.firebaseProjectId || "";
      document.getElementById("cfg-fb-apikey").value = cfg.firebaseApiKey || "";
      document.getElementById("cfg-fb-appid").value = cfg.firebaseAppId || "";
      document.getElementById("settings-modal").classList.remove("hidden");
    });

    document.getElementById("open-add-task-btn").addEventListener("click", () => {
      const tmr = new Date(Date.now() + 24 * 3600 * 1000);
      tmr.setHours(23, 59, 0, 0);
      document.getElementById("task-deadline").value = new Date(tmr.getTime() - tmr.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      document.getElementById("task-modal").classList.remove("hidden");
    });
    document.getElementById("open-add-slot-btn").addEventListener("click", () => document.getElementById("slot-modal").classList.remove("hidden"));
    document.getElementById("open-add-course-btn").addEventListener("click", () => document.getElementById("course-modal").classList.remove("hidden"));

    // Modal form submits
    document.getElementById("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      Store.setConfig({
        studentId: document.getElementById("cfg-student-id").value.trim() || "student-demo-01",
        geminiApiKey: document.getElementById("cfg-gemini-key").value.trim(),
        firebaseProjectId: document.getElementById("cfg-fb-project").value.trim(),
        firebaseApiKey: document.getElementById("cfg-fb-apikey").value.trim(),
        firebaseAppId: document.getElementById("cfg-fb-appid").value.trim()
      });
      const res = await Store.syncToFirebase();
      updateStatusPills();
      document.getElementById("settings-status").innerHTML = res.ok
        ? `<span class="badge badge-success">Connected & synced via ${esc(res.mode)}</span>`
        : Store.isFirebaseConfigured()
        ? `<span class="badge badge-danger">Sync failed: ${esc(res.error)}</span>`
        : `<span class="badge badge-primary">Saved locally (Demo Mode)</span>`;
      toast("Settings saved.");
    });

    document.getElementById("test-fb-sync-btn").addEventListener("click", async () => {
      const res = await Store.syncToFirebase();
      updateStatusPills();
      document.getElementById("settings-status").innerHTML = res.ok
        ? `<span class="badge badge-success">Firestore write succeeded (${esc(res.mode)})</span>`
        : `<span class="badge badge-warn">${esc(res.error || "Enter Firebase Project ID & API Key first")}</span>`;
    });

    document.getElementById("reset-demo-data-btn").addEventListener("click", () => {
      Store.resetToDemo();
      renderAll();
      document.getElementById("settings-modal").classList.add("hidden");
      toast("Reset to fresh demo semester data.");
    });

    document.getElementById("add-task-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const notes = document.getElementById("task-notes").value.split(",").map((s) => s.trim()).filter(Boolean);
      Store.getState().tasks.unshift({
        id: "t_" + Date.now(),
        title: document.getElementById("task-title").value.trim(),
        course: document.getElementById("task-course").value.trim(),
        type: document.getElementById("task-type").value,
        deadline: new Date(document.getElementById("task-deadline").value).toISOString(),
        estimatedHours: Number(document.getElementById("task-hours").value) || 2,
        status: "pending",
        sourceDoc: "Manual Entry",
        subtasks: notes,
        priorityScore: 0,
        priorityReason: ""
      });
      Store.addAgentLog("Task Added", `Added "${document.getElementById("task-title").value.trim()}" & updated schedule.`);
      Store.syncToFirebase();
      document.getElementById("task-modal").classList.add("hidden");
      e.target.reset();
      renderAll();
      toast("Task added & study plan updated!");
    });

    document.getElementById("add-slot-form").addEventListener("submit", (e) => {
      e.preventDefault();
      Store.getState().timetable.push({
        id: "tt_" + Date.now(),
        day: document.getElementById("slot-day").value,
        type: document.getElementById("slot-type").value,
        start: document.getElementById("slot-start").value,
        end: document.getElementById("slot-end").value,
        course: document.getElementById("slot-course").value.trim(),
        room: document.getElementById("slot-room").value.trim() || "TBD"
      });
      Store.syncToFirebase();
      document.getElementById("slot-modal").classList.add("hidden");
      e.target.reset();
      renderAll();
      toast("Timetable slot added & clash check complete.");
    });

    document.getElementById("add-course-form").addEventListener("submit", (e) => {
      e.preventDefault();
      Store.getState().courses.push({
        id: "c_" + Date.now(),
        name: document.getElementById("course-name").value.trim(),
        attended: Number(document.getElementById("course-attended").value),
        total: Number(document.getElementById("course-total").value)
      });
      Store.syncToFirebase();
      document.getElementById("course-modal").classList.add("hidden");
      e.target.reset();
      renderAll();
      toast("Subject added to attendance tracker.");
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    wireEvents();
    renderAll();
  });
})(window);
