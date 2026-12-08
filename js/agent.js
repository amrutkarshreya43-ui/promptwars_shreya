/**
 * CampusPilot Agentic AI Engine
 * Handles task prioritization, clash detection, auto extra-lecture generation,
 * personalized daily study scheduling, missed-deadline reorganization, and Q&A.
 */
(function (global) {
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function toMins(hhmm) {
    const [h, m] = String(hhmm).split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function toHHMM(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function dateForOffset(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d;
  }

  function dateKey(d) {
    return d.toISOString().slice(0, 10);
  }

  function detectClashes(timetable) {
    const clashMap = {};
    const pairs = [];
    const byDay = {};

    for (const slot of timetable) {
      if (!byDay[slot.day]) byDay[slot.day] = [];
      byDay[slot.day].push(slot);
    }

    for (const day of Object.keys(byDay)) {
      const list = byDay[day].slice().sort((a, b) => toMins(a.start) - toMins(b.start));
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (toMins(b.start) < toMins(a.end)) {
            clashMap[a.id] = true;
            clashMap[b.id] = true;
            pairs.push({ day, a, b });
          }
        }
      }
    }
    return { clashMap, pairs };
  }

  function suggestExtraLectures({ course, durationMins = 60, preference = "any" }) {
    const state = global.CampusStore.getState();
    const suggestions = [];
    const winStart = preference === "afternoon" ? 13 * 60 + 30 : 8 * 60;
    const winEnd = preference === "morning" ? 12 * 60 + 30 : 18 * 60;

    for (const day of WEEKDAYS) {
      const busy = state.timetable
        .filter((s) => s.day === day)
        .map((s) => ({ start: toMins(s.start), end: toMins(s.end) }))
        // Keep 13:00-13:30 protected as lunch break
        .concat([{ start: 13 * 60, end: 13 * 60 + 30 }])
        .sort((a, b) => a.start - b.start);

      let cursor = winStart;
      for (const block of busy) {
        if (block.start - cursor >= durationMins && cursor + durationMins <= winEnd) {
          suggestions.push({
            day,
            start: toHHMM(cursor),
            end: toHHMM(cursor + durationMins),
            course,
            reason: `Clash-free ${durationMins}m gap on ${day}`
          });
          break; // 1 top recommendation per day
        }
        if (block.end > cursor) cursor = block.end;
      }

      if (suggestions.length < 5 && winEnd - cursor >= durationMins) {
        const already = suggestions.some((s) => s.day === day);
        if (!already) {
          suggestions.push({
            day,
            start: toHHMM(cursor),
            end: toHHMM(cursor + durationMins),
            course,
            reason: `Open ${durationMins}m slot after classes on ${day}`
          });
        }
      }
    }
    return suggestions.slice(0, 6);
  }

  function generateClashFreeTimetable() {
    const state = global.CampusStore.getState();
    const { pairs } = detectClashes(state.timetable);
    if (pairs.length === 0) {
      global.CampusStore.addAgentLog("Timetable", "Verified weekly timetable — already 100% clash-free.");
      return { fixedCount: 0 };
    }

    let fixedCount = 0;
    for (const pair of pairs) {
      // Prefer moving Extra Lecture or shorter slot to a free gap
      const toMove = pair.b.type === "Extra Lecture" ? pair.b : pair.a.type === "Extra Lecture" ? pair.a : pair.b;
      const dur = Math.max(60, toMins(toMove.end) - toMins(toMove.start));
      const candidates = suggestExtraLectures({ course: toMove.course, durationMins: dur, preference: "any" });
      if (candidates.length > 0) {
        const pick = candidates[0];
        toMove.day = pick.day;
        toMove.start = pick.start;
        toMove.end = pick.end;
        fixedCount++;
      }
    }
    global.CampusStore.saveState();
    global.CampusStore.addAgentLog("Clash Resolver", `Auto-rescheduled ${fixedCount} conflicting slot(s) into clash-free gaps.`);
    return { fixedCount };
  }

  function prioritizeTasks() {
    const state = global.CampusStore.getState();
    const now = Date.now();
    const lowAttendanceCourses = new Set(
      state.courses
        .filter((c) => c.total > 0 && (c.attended / c.total) * 100 < 75)
        .map((c) => c.name.toLowerCase())
    );

    const typeWeights = { Exam: 20, Practical: 14, Assignment: 10, "Lecture Prep": 6 };

    for (const task of state.tasks) {
      if (task.status === "completed") {
        task.priorityScore = 0;
        task.priorityReason = "Completed";
        continue;
      }

      const dueMs = new Date(task.deadline).getTime();
      const hoursLeft = (dueMs - now) / 3600000;
      const reasons = [];

      let score = 20;
      if (hoursLeft <= 0 || task.status === "missed") {
        score += 65;
        reasons.push("Overdue / Recovery needed");
      } else if (hoursLeft <= 24) {
        score += 55;
        reasons.push(`Due in ${Math.max(1, Math.round(hoursLeft))}h`);
      } else if (hoursLeft <= 48) {
        score += 42;
        reasons.push(`Due in ${Math.round(hoursLeft)}h`);
      } else if (hoursLeft <= 96) {
        score += 28;
        reasons.push(`Due in ${Math.round(hoursLeft / 24)}d`);
      } else {
        score += 12;
        reasons.push(`Due in ${Math.round(hoursLeft / 24)}d`);
      }

      score += typeWeights[task.type] || 8;
      reasons.push(task.type);

      if (task.estimatedHours >= 3) {
        score += 8;
        reasons.push(`${task.estimatedHours}h effort`);
      }

      const isLowAtt = Array.from(lowAttendanceCourses).some((cn) =>
        cn.includes((task.course || "").toLowerCase().split(" ")[0])
      );
      if (isLowAtt) {
        score += 5;
        reasons.push("Low attendance course");
      }

      task.priorityScore = Math.min(100, Math.round(score));
      task.priorityReason = reasons.join(" • ");
    }

    state.tasks.sort((a, b) => {
      if (a.status === "completed" && b.status !== "completed") return 1;
      if (b.status === "completed" && a.status !== "completed") return -1;
      return b.priorityScore - a.priorityScore;
    });

    global.CampusStore.saveState();
    return state.tasks;
  }

  function generateDailySchedule(offsetDays = 0, studyCapHours = 4) {
    const state = global.CampusStore.getState();
    prioritizeTasks();

    const targetDate = dateForOffset(offsetDays);
    const key = dateKey(targetDate);
    const weekday = DAYS[targetDate.getDay()];

    // Fixed timetable blocks
    const fixedSlots = state.timetable
      .filter((s) => s.day === weekday)
      .map((s) => ({
        start: toMins(s.start),
        end: toMins(s.end),
        title: s.course,
        kind: s.type,
        meta: `${s.type} • ${s.room || "Campus"}`
      }))
      .sort((a, b) => a.start - b.start);

    // Protected break windows (lunch + evening recharge)
    const occupied = fixedSlots.map((f) => ({ start: f.start, end: f.end })).concat([
      { start: 13 * 60, end: 13 * 60 + 30 },
      { start: 18 * 60 + 30, end: 19 * 60 + 15 }
    ]);
    occupied.sort((a, b) => a.start - b.start);

    // Find free gaps between 08:00 and 21:30
    const freeGaps = [];
    let cursor = 8 * 60;
    const dayEnd = 21 * 60 + 30;
    for (const blk of occupied) {
      if (blk.start - cursor >= 45) {
        freeGaps.push({ start: cursor, end: blk.start });
      }
      if (blk.end > cursor) cursor = blk.end;
    }
    if (dayEnd - cursor >= 45) {
      freeGaps.push({ start: cursor, end: dayEnd });
    }

    // Allocate prioritized tasks into free gaps up to studyCapHours
    const activeTasks = state.tasks.filter((t) => t.status !== "completed");
    const remainingEffort = {};
    activeTasks.forEach((t) => {
      remainingEffort[t.id] = Math.max(0.5, Number(t.estimatedHours) || 1.5);
    });

    let remainingStudyMins = Math.round(studyCapHours * 60);
    const studyBlocks = [];

    for (const gap of freeGaps) {
      if (remainingStudyMins < 45) break;
      let gapCursor = gap.start;
      while (gap.end - gapCursor >= 45 && remainingStudyMins >= 45) {
        const nextTask = activeTasks.find((t) => remainingEffort[t.id] > 0.2);
        if (!nextTask) break;

        const desiredMins = Math.min(90, Math.round(remainingEffort[nextTask.id] * 60));
        const allocMins = Math.min(desiredMins, gap.end - gapCursor, remainingStudyMins);
        if (allocMins < 45) break;

        const isRecovery = nextTask.status === "missed";
        studyBlocks.push({
          start: gapCursor,
          end: gapCursor + allocMins,
          title: `${isRecovery ? "[Recovery] " : "Study: "}${nextTask.title}`,
          kind: isRecovery ? "Recovery" : "Study",
          meta: `${nextTask.course} • Priority ${nextTask.priorityScore}/100`
        });

        remainingEffort[nextTask.id] -= allocMins / 60;
        remainingStudyMins -= allocMins;
        gapCursor += allocMins + 15; // 15-min break between study sprints
      }
    }

    const combined = fixedSlots
      .concat(studyBlocks)
      .sort((a, b) => a.start - b.start)
      .map((item) => ({
        start: toHHMM(item.start),
        end: toHHMM(item.end),
        title: item.title,
        kind: item.kind,
        meta: item.meta
      }));

    state.studyPlans[key] = combined;
    global.CampusStore.saveState();
    return { dateKey: key, weekday, blocks: combined };
  }

  function reorganizeMissedDeadlines(forceSimulate = false) {
    const state = global.CampusStore.getState();
    const now = Date.now();
    let affected = [];

    for (const task of state.tasks) {
      if (task.status === "completed") continue;
      if (new Date(task.deadline).getTime() < now || task.status === "missed") {
        task.status = "missed";
        affected.push(task);
      }
    }

    // If user clicks "Simulate Missed Deadline" and none are currently overdue, mark top pending task as missed
    if (forceSimulate && affected.length === 0) {
      const candidate = state.tasks.find((t) => t.status !== "completed");
      if (candidate) {
        candidate.status = "missed";
        candidate.deadline = new Date(now - 2 * 3600 * 1000).toISOString();
        affected.push(candidate);
      }
    }

    if (affected.length > 0) {
      for (const task of affected) {
        // Assign an immediate 24h recovery target so it gets scheduled first
        task.recoveryDeadline = new Date(now + 24 * 3600 * 1000).toISOString();
      }
      prioritizeTasks();
      generateDailySchedule(0, 5);
      generateDailySchedule(1, 5);
      global.CampusStore.addAgentLog(
        "Auto-Reorganizer",
        `Detected ${affected.length} missed deadline(s) (${affected.map((a) => a.title).join(", ")}). Bumped to Critical recovery & regenerated Today + Tomorrow study blocks.`
      );
    } else {
      prioritizeTasks();
      generateDailySchedule(0, 4);
      generateDailySchedule(1, 4);
      global.CampusStore.addAgentLog("Auto-Reorganizer", "Checked all deadlines — none missed. Study schedule refreshed.");
    }

    global.CampusStore.syncToFirebase();
    return affected;
  }

  function getAlerts() {
    const state = global.CampusStore.getState();
    const now = Date.now();
    const alerts = [];

    // 1. Missed deadlines
    for (const t of state.tasks) {
      if (t.status === "completed") continue;
      const hrs = (new Date(t.deadline).getTime() - now) / 3600000;
      if (t.status === "missed" || hrs < 0) {
        alerts.push({
          severity: "danger",
          title: `Missed Deadline: ${t.title}`,
          detail: `${t.course} • Auto-scheduled into recovery study blocks`
        });
      } else if (hrs <= 24) {
        alerts.push({
          severity: "danger",
          title: `Due in ${Math.max(1, Math.round(hrs))}h: ${t.title}`,
          detail: `${t.course} (${t.type})`
        });
      } else if (hrs <= 48) {
        alerts.push({
          severity: "warn",
          title: `Upcoming Submission (${Math.round(hrs)}h left): ${t.title}`,
          detail: `${t.course} (${t.type})`
        });
      }
    }

    // 2. Timetable clashes
    const { pairs } = detectClashes(state.timetable);
    for (const p of pairs) {
      alerts.push({
        severity: "danger",
        title: `Timetable Clash on ${p.day}`,
        detail: `${p.a.course} (${p.a.start}-${p.a.end}) overlaps with ${p.b.course} (${p.b.start}-${p.b.end})`
      });
    }

    // 3. Attendance < 75%
    for (const c of state.courses) {
      if (c.total > 0) {
        const pct = (c.attended / c.total) * 100;
        if (pct < 75) {
          const needed = Math.ceil((0.75 * c.total - c.attended) / 0.25);
          alerts.push({
            severity: "warn",
            title: `Low Attendance (${pct.toFixed(1)}%): ${c.name}`,
            detail: `Attend next ${Math.max(1, needed)} class(es) continuously to reach 75%`
          });
        }
      }
    }

    return alerts;
  }

  function buildContextSummary() {
    const state = global.CampusStore.getState();
    const today = dateForOffset(0);
    const tomorrow = dateForOffset(1);
    const todayPlan = generateDailySchedule(0, 4);
    const tomorrowPlan = generateDailySchedule(1, 4);
    const { pairs } = detectClashes(state.timetable);

    return JSON.stringify(
      {
        todayDate: `${dateKey(today)} (${DAYS[today.getDay()]})`,
        tomorrowDate: `${dateKey(tomorrow)} (${DAYS[tomorrow.getDay()]})`,
        tasks: state.tasks.map((t) => ({
          title: t.title,
          course: t.course,
          type: t.type,
          deadline: t.deadline,
          status: t.status,
          priorityScore: t.priorityScore,
          estimatedHours: t.estimatedHours
        })),
        clashes: pairs.map((p) => `${p.day}: ${p.a.course} (${p.a.start}-${p.a.end}) vs ${p.b.course} (${p.b.start}-${p.b.end})`),
        todaySchedule: todayPlan.blocks,
        tomorrowSchedule: tomorrowPlan.blocks,
        attendance: state.courses.map((c) => ({
          name: c.name,
          pct: c.total ? ((c.attended / c.total) * 100).toFixed(1) + "%" : "N/A"
        }))
      },
      null,
      2
    );
  }

  async function answerStudentQuestion(question) {
    prioritizeTasks();
    if (global.CampusStore.isGeminiConfigured()) {
      try {
        const ans = await global.CampusPdfAI.askGeminiWithContext({
          question,
          contextSummary: buildContextSummary()
        });
        return { engine: "gemini-4-hydrogen", answer: ans };
      } catch (err) {
        // Fall through cleanly with note
        const local = answerLocally(question);
        return {
          engine: "local-fallback",
          answer: `(Gemini error: ${err.message} — answered locally)\n\n${local}`
        };
      }
    }
    return { engine: "local-agent", answer: answerLocally(question) };
  }

  function answerLocally(question) {
    const q = question.toLowerCase();
    const state = global.CampusStore.getState();
    const tomorrow = dateForOffset(1);
    const tmrKey = dateKey(tomorrow);
    const tmrPlan = generateDailySchedule(1, 4);

    if (q.includes("tomorrow")) {
      const dueTomorrow = state.tasks.filter((t) => {
        if (t.status === "completed") return false;
        const dKey = new Date(t.deadline).toISOString().slice(0, 10);
        return dKey === tmrKey || new Date(t.deadline).getTime() <= tomorrow.getTime() + 18 * 3600000;
      });
      const lines = [`📅 Tomorrow (${DAYS[tomorrow.getDay()]}, ${tmrKey}) Checklist:`];
      if (dueTomorrow.length) {
        lines.push("\n🎯 Deadlines / Priority Work:");
        dueTomorrow.forEach((t) => {
          const dt = new Date(t.deadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          lines.push(`• ${t.title} (${t.course} • ${t.type}) — due ${dt}, Priority ${t.priorityScore}/100`);
        });
      } else {
        lines.push("\n• No hard submissions due tomorrow, focus on upcoming priority prep.");
      }
      lines.push("\n🗓️ Tomorrow's Auto-Scheduled Classes & Study Blocks:");
      tmrPlan.blocks.forEach((b) => {
        lines.push(`• ${b.start}–${b.end}: ${b.title} (${b.kind})`);
      });
      return lines.join("\n");
    }

    if (q.includes("clash") || q.includes("conflict") || q.includes("overlap")) {
      const { pairs } = detectClashes(state.timetable);
      if (pairs.length === 0) return "✅ Good news: your current timetable has zero clashes!";
      const lines = [`⚠️ Detected ${pairs.length} timetable clash(es):`];
      pairs.forEach((p, idx) => {
        lines.push(`${idx + 1}. ${p.day}: "${p.a.course}" (${p.a.start}-${p.a.end}) overlaps with "${p.b.course}" (${p.b.start}-${p.b.end}).`);
      });
      lines.push("\nTip: Click 'Auto-Generate Clash-Free Timetable' in the Timetable tab to resolve them automatically.");
      return lines.join("\n");
    }

    if (q.includes("extra") || q.includes("free slot")) {
      const slots = suggestExtraLectures({ course: "Extra Lecture", durationMins: 60, preference: "any" });
      if (!slots.length) return "No 60-minute gaps found between 08:00 and 18:00.";
      return "➕ Best clash-free extra lecture timings this week:\n" +
        slots.slice(0, 4).map((s) => `• ${s.day} ${s.start}–${s.end} (${s.reason})`).join("\n");
    }

    if (q.includes("attendance") || q.includes("lowest") || q.includes("75")) {
      const sorted = state.courses
        .map((c) => ({ ...c, pct: c.total ? (c.attended / c.total) * 100 : 100 }))
        .sort((a, b) => a.pct - b.pct);
      const lines = ["🎓 Attendance Summary (75% target):"];
      sorted.forEach((c) => {
        const flag = c.pct < 75 ? "⚠️ BELOW 75%" : "✅ Safe";
        lines.push(`• ${c.name}: ${c.attended}/${c.total} (${c.pct.toFixed(1)}%) — ${flag}`);
      });
      return lines.join("\n");
    }

    if (q.includes("miss") || q.includes("reorgan") || q.includes("overdue")) {
      return (
        "🔄 When a deadline is missed, CampusPilot:\n" +
        "1. Flags the task as 'Missed (Recovery)' and elevates its Priority Score.\n" +
        "2. Assigns an immediate 24-hour recovery window.\n" +
        "3. Scans Today & Tomorrow's timetable gaps and inserts high-focus [Recovery] study blocks automatically.\n" +
        "Click '🔄 Auto-Reorganize Missed' in the top bar (or 'Simulate Missed Deadline' in Tasks) to watch it run!"
      );
    }

    // Default: Urgent tasks summary
    const top = state.tasks.filter((t) => t.status !== "completed").slice(0, 4);
    if (!top.length) return "🎉 All tasks are completed!";
    return (
      "🎯 Top Prioritized Tasks Right Now:\n" +
      top.map((t, i) => `${i + 1}. ${t.title} (${t.course}) — Priority ${t.priorityScore}/100 • ${t.priorityReason}`).join("\n")
    );
  }

  /**
   * Executes the full Agentic AI Demonstration pipeline end-to-end.
   */
  async function runAgenticPdfWorkflow({ fileData = null, rawText = "", sourceName = "Assignment PDF", onStep = null }) {
    const step = (idx, msg) => {
      global.CampusStore.addAgentLog(`Step ${idx}`, msg);
      if (onStep) onStep(idx, msg);
    };

    step(1, `Reading "${sourceName}" and preparing document input...`);
    await new Promise((r) => setTimeout(r, 250));

    step(2, global.CampusStore.isGeminiConfigured()
      ? "Sending PDF to Gemini 4 Hydrogen to extract deadlines, effort & subtasks..."
      : "Parsing PDF content with local NLP extractor (Demo AI Engine)...");

    const extracted = await global.CampusPdfAI.extractTasksFromDocument({ fileData, rawText, sourceName });
    const state = global.CampusStore.getState();

    const addedTasks = [];
    for (const item of extracted.tasks) {
      const newTask = {
        id: "t_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        title: item.title,
        course: item.course,
        type: item.type || "Assignment",
        deadline: item.deadline,
        estimatedHours: Number(item.estimatedHours) || 2,
        status: "pending",
        sourceDoc: sourceName,
        subtasks: Array.isArray(item.subtasks) ? item.subtasks : [],
        priorityScore: 0,
        priorityReason: ""
      };
      state.tasks.unshift(newTask);
      addedTasks.push(newTask);
    }

    step(3, `Added ${addedTasks.length} extracted task(s) and syncing to ${global.CampusStore.isFirebaseConfigured() ? "Firebase Firestore" : "Local Store"}...`);
    await global.CampusStore.syncToFirebase();

    step(4, "Checking student's weekly timetable & detecting class clashes...");
    const { pairs } = detectClashes(state.timetable);

    step(5, "Running Priority Agent & generating personalized study plan around lectures/labs...");
    prioritizeTasks();
    const todayPlan = generateDailySchedule(0, 4);
    const tomorrowPlan = generateDailySchedule(1, 4);

    step(6, `Complete! Alerts updated (${pairs.length} clash(es) flagged) and study schedule ready.`);
    return { extracted, addedTasks, clashes: pairs, todayPlan, tomorrowPlan };
  }

  global.CampusAgent = {
    detectClashes,
    suggestExtraLectures,
    generateClashFreeTimetable,
    prioritizeTasks,
    generateDailySchedule,
    reorganizeMissedDeadlines,
    getAlerts,
    answerStudentQuestion,
    runAgenticPdfWorkflow,
    dateForOffset,
    dateKey
  };
})(window);
