/**
 * CampusPilot Store & Firebase Firestore Persistence Layer
 * Persists immediately to localStorage and syncs to Firebase Firestore when configured.
 */
(function (global) {
  const STORAGE_KEY = "campuspilot_state_v1";
  const CONFIG_KEY = "campuspilot_config_v1";

  function offsetHoursISO(hoursFromNow, fixedHour = null, fixedMin = 59) {
    const d = new Date();
    d.setTime(d.getTime() + hoursFromNow * 3600 * 1000);
    if (fixedHour !== null) {
      d.setHours(fixedHour, fixedMin, 0, 0);
    }
    return d.toISOString();
  }

  function createSeedState() {
    return {
      courses: [
        { id: "c1", name: "CS301 Database Management Systems", attended: 22, total: 28 },
        { id: "c2", name: "CS302 Operating Systems", attended: 19, total: 27 }, // 70.4% -> warning!
        { id: "c3", name: "CS303 Computer Networks", attended: 24, total: 26 },
        { id: "c4", name: "MA301 Discrete Mathematics", attended: 20, total: 25 }
      ],
      timetable: [
        { id: "tt1", day: "Monday", start: "09:00", end: "10:00", course: "CS301 DBMS", type: "Lecture", room: "LH-201" },
        { id: "tt2", day: "Monday", start: "10:00", end: "12:00", course: "CS302 OS Lab", type: "Practical", room: "Lab-3" },
        { id: "tt3", day: "Monday", start: "14:00", end: "15:00", course: "CS303 Networks", type: "Lecture", room: "LH-104" },
        { id: "tt4", day: "Tuesday", start: "09:00", end: "10:30", course: "MA301 Discrete Math", type: "Lecture", room: "LH-205" },
        { id: "tt5", day: "Tuesday", start: "11:00", end: "13:00", course: "CS301 DBMS Lab", type: "Practical", room: "Lab-2" },
        // Intentional clash on Wednesday to demonstrate Clash Detector
        { id: "tt6", day: "Wednesday", start: "10:00", end: "11:00", course: "CS302 Operating Systems", type: "Lecture", room: "LH-202" },
        { id: "tt7", day: "Wednesday", start: "10:30", end: "12:00", course: "CS303 Networks Seminar", type: "Extra Lecture", room: "Sem-1" },
        { id: "tt8", day: "Thursday", start: "09:00", end: "10:00", course: "CS301 DBMS", type: "Lecture", room: "LH-201" },
        { id: "tt9", day: "Thursday", start: "14:00", end: "16:00", course: "CS303 Networks Lab", type: "Practical", room: "Lab-1" },
        { id: "tt10", day: "Friday", start: "10:00", end: "11:30", course: "MA301 Discrete Math", type: "Lecture", room: "LH-205" },
        { id: "tt11", day: "Friday", start: "13:30", end: "15:00", course: "CS302 Operating Systems", type: "Lecture", room: "LH-202" }
      ],
      tasks: [
        {
          id: "t1",
          title: "OS Practical 3: Banker's Algorithm Simulation",
          course: "CS302 Operating Systems",
          type: "Practical",
          deadline: offsetHoursISO(22, 17, 0), // Tomorrow 5 PM
          estimatedHours: 2.5,
          status: "pending",
          sourceDoc: "LMS Practical Portal",
          subtasks: ["Implement safety check", "Test deadlock scenario", "Export lab report PDF"],
          priorityScore: 0,
          priorityReason: ""
        },
        {
          id: "t2",
          title: "Discrete Math Quiz 2 Revision (Graph Theory)",
          course: "MA301 Discrete Math",
          type: "Exam",
          deadline: offsetHoursISO(28, 10, 0), // Tomorrow / Day+1 morning
          estimatedHours: 2,
          status: "pending",
          sourceDoc: "Department Notice",
          subtasks: ["Review Euler & Hamilton paths", "Solve 10 past questions"],
          priorityScore: 0,
          priorityReason: ""
        },
        {
          id: "t3",
          title: "Computer Networks Socket Programming Lab",
          course: "CS303 Computer Networks",
          type: "Assignment",
          deadline: offsetHoursISO(72, 23, 59),
          estimatedHours: 3,
          status: "in_progress",
          sourceDoc: "Course Handout",
          subtasks: ["Build TCP echo client/server", "Capture Wireshark trace"],
          priorityScore: 0,
          priorityReason: ""
        },
        {
          id: "t4",
          title: "CS301 Mid-Semester Examination",
          course: "CS301 DBMS",
          type: "Exam",
          deadline: offsetHoursISO(120, 9, 30),
          estimatedHours: 5,
          status: "pending",
          sourceDoc: "Exam Cell Schedule",
          subtasks: ["ER Diagrams & Normalization", "SQL Joins & Indexing", "Transaction ACID properties"],
          priorityScore: 0,
          priorityReason: ""
        }
      ],
      studyPlans: {}, // keyed by YYYY-MM-DD
      agentLogs: [
        {
          ts: new Date().toISOString(),
          stage: "Init",
          message: "CampusPilot initialized with semester timetable, tasks, and attendance records."
        }
      ]
    };
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      studentId: "student-demo-01",
      geminiApiKey: "",
      firebaseProjectId: "",
      firebaseApiKey: "",
      firebaseAppId: ""
    };
  }

  function saveConfig(cfg) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.tasks) && Array.isArray(parsed.timetable)) {
          return parsed;
        }
      }
    } catch (_) {}
    const seed = createSeedState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  let state = loadState();
  let config = loadConfig();
  let firebaseSyncState = { connected: false, lastSync: null, error: null };

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function addAgentLog(stage, message) {
    state.agentLogs.unshift({
      ts: new Date().toISOString(),
      stage,
      message
    });
    if (state.agentLogs.length > 40) state.agentLogs.length = 40;
    saveState();
  }

  function isFirebaseConfigured() {
    return Boolean(config.firebaseProjectId && config.firebaseApiKey);
  }

  function isGeminiConfigured() {
    return Boolean(config.geminiApiKey && config.geminiApiKey.trim().length > 10);
  }

  /**
   * Syncs state to Firebase Firestore.
   * Uses official Firebase Web SDK v11 when served over http/https with App ID,
   * and falls back to Firestore REST API (which also works from file://).
   */
  async function syncToFirebase() {
    saveState();
    if (!isFirebaseConfigured()) {
      firebaseSyncState = { connected: false, lastSync: null, error: null };
      return { ok: false, mode: "local" };
    }

    const studentId = (config.studentId || "student-demo-01").trim();

    try {
      // Try Web SDK v11 over http/https if appId is provided
      if (location.protocol.startsWith("http") && config.firebaseAppId) {
        const appMod = await import("https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js");
        const fsMod = await import("https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js");

        const existing = appMod.getApps().find((a) => a.name === "campuspilot");
        const app = existing || appMod.initializeApp(
          {
            apiKey: config.firebaseApiKey,
            projectId: config.firebaseProjectId,
            appId: config.firebaseAppId
          },
          "campuspilot"
        );
        const db = fsMod.getFirestore(app);
        const docRef = fsMod.doc(db, "campuspilot_students", studentId);
        await fsMod.setDoc(docRef, {
          updatedAt: new Date().toISOString(),
          payload: JSON.stringify(state)
        });
        firebaseSyncState = { connected: true, lastSync: new Date().toISOString(), error: null };
        return { ok: true, mode: "firebase-sdk" };
      }

      // Firestore REST API (works with Project ID + Web API Key even on file://)
      const url =
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.firebaseProjectId)}` +
        `/databases/(default)/documents/campuspilot_students/${encodeURIComponent(studentId)}` +
        `?key=${encodeURIComponent(config.firebaseApiKey)}`;

      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            updatedAt: { stringValue: new Date().toISOString() },
            payload: { stringValue: JSON.stringify(state) }
          }
        })
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Firestore HTTP ${res.status}: ${errText.slice(0, 140)}`);
      }
      firebaseSyncState = { connected: true, lastSync: new Date().toISOString(), error: null };
      return { ok: true, mode: "firebase-rest" };
    } catch (err) {
      firebaseSyncState = { connected: false, lastSync: null, error: err.message };
      return { ok: false, mode: "error", error: err.message };
    }
  }

  async function loadFromFirebase() {
    if (!isFirebaseConfigured()) return { ok: false, reason: "Not configured" };
    const studentId = (config.studentId || "student-demo-01").trim();
    try {
      const url =
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.firebaseProjectId)}` +
        `/databases/(default)/documents/campuspilot_students/${encodeURIComponent(studentId)}` +
        `?key=${encodeURIComponent(config.firebaseApiKey)}`;
      const res = await fetch(url);
      if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
      const doc = await res.json();
      const rawPayload = doc?.fields?.payload?.stringValue;
      if (rawPayload) {
        state = JSON.parse(rawPayload);
        saveState();
        firebaseSyncState = { connected: true, lastSync: new Date().toISOString(), error: null };
        return { ok: true };
      }
      return { ok: false, reason: "Empty document" };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }

  function resetToDemo() {
    state = createSeedState();
    saveState();
    return state;
  }

  global.CampusStore = {
    getState: () => state,
    setState: (next) => { state = next; saveState(); },
    saveState,
    getConfig: () => config,
    setConfig: (next) => { config = { ...config, ...next }; saveConfig(config); },
    isFirebaseConfigured,
    isGeminiConfigured,
    getFirebaseStatus: () => firebaseSyncState,
    syncToFirebase,
    loadFromFirebase,
    addAgentLog,
    resetToDemo
  };
})(window);
