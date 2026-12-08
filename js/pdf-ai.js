/**
 * CampusPilot PDF Parser & Gemini 4 Hydrogen Extraction Module
 * Supports:
 * 1) Live Gemini Interactions API (`gemini-4-hydrogen`) with native inline PDF (`DocumentContent`) & JSON schema
 * 2) Client-side PDF.js text extraction + pure-JS fallback + smart local NLP parser (Demo Mode)
 * 3) Valid in-browser Sample Assignment PDF generator for 1-click Agentic AI Demonstration
 */
(function (global) {
  if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions) {
    global.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  /**
   * Generates a real valid single-page PDF file containing realistic college assignment details.
   */
  function createSampleAssignmentPdfFile() {
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const yyyy = tomorrow.getFullYear();
    const mm = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const dd = String(tomorrow.getDate()).padStart(2, "0");
    const dueStr = `${yyyy}-${mm}-${dd} 23:59`;

    const lines = [
      "DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING",
      "CS301 Database Management Systems - Assignment 5",
      "Topic: B+ Tree Indexing & SQL Query Optimization",
      `Submission Deadline: ${dueStr}`,
      "Type: Assignment (Weightage: 15% Internal Marks)",
      "Estimated Effort: 3.5 hours",
      "Deliverables & Subtasks:",
      "1. Implement B+ Tree insertion & range query trace",
      "2. Benchmark EXPLAIN ANALYZE on 3 composite SQL queries",
      "3. Submit PDF report and SQL script on LMS before 11:59 PM"
    ];

    const streamLines = ["BT", "/F1 11 Tf", "50 750 Td", "16 TL"];
    lines.forEach((line, idx) => {
      const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      if (idx === 0) streamLines.push(`(${escaped}) Tj`);
      else streamLines.push(`T* (${escaped}) Tj`);
    });
    streamLines.push("ET");
    const contentStream = streamLines.join("\n");

    const objs = [
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
      `4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
      "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
    ];

    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    for (const obj of objs) {
      offsets.push(pdf.length);
      pdf += obj;
    }
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) {
      pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

    const bytes = new TextEncoder().encode(pdf);
    return new File([bytes], "CS301_DBMS_Assignment_5.pdf", { type: "application/pdf" });
  }

  /**
   * Extracts readable text from a PDF ArrayBuffer using PDF.js if available,
   * otherwise falls back to lightweight PDF literal-string extraction.
   */
  async function extractTextFromPdfBuffer(buffer) {
    if (global.pdfjsLib) {
      try {
        const loadingTask = global.pdfjsLib.getDocument({ data: buffer.slice(0) });
        const pdfDoc = await loadingTask.promise;
        const pages = [];
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          const page = await pdfDoc.getPage(p);
          const tc = await page.getTextContent();
          pages.push(tc.items.map((it) => it.str).join(" "));
        }
        const joined = pages.join("\n").trim();
        if (joined.length > 0) return joined;
      } catch (_) {
        // Fall through to pure-JS PDF text extractor
      }
    }

    const raw = new TextDecoder("latin1").decode(buffer);
    const matches = [];
    const regex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let m;
    while ((m = regex.exec(raw)) !== null) {
      const cleaned = m[1].replace(/\\([()\\])/g, "$1");
      if (cleaned.trim()) matches.push(cleaned.trim());
    }
    if (matches.length > 0) return matches.join("\n");

    // Generic fallback for uncompressed text tokens
    return raw.replace(/[^\x20-\x7E\n]/g, " ").replace(/\s{2,}/g, " ").slice(0, 6000);
  }

  async function readUploadedFile(file) {
    const buffer = await file.arrayBuffer();
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const base64 = arrayBufferToBase64(buffer);
    let text = "";
    if (isPdf) {
      text = await extractTextFromPdfBuffer(buffer);
    } else {
      text = new TextDecoder("utf-8").decode(buffer);
    }
    return { name: file.name, isPdf, base64, text };
  }

  /**
   * Calls Gemini Interactions API (`gemini-4-hydrogen`) via REST.
   */
  async function callGeminiInteractions({ apiKey, input, responseSchema = null, systemInstruction = null }) {
    const body = {
      model: "gemini-4-hydrogen",
      input
    };
    if (systemInstruction) {
      body.system_instruction = systemInstruction;
    }
    if (responseSchema) {
      body.response_format = {
        type: "text",
        mime_type: "application/json",
        schema: responseSchema
      };
    }

    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey.trim()
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    // Extract text from Interactions response (`output_text` or outputs array)
    if (data.output_text) return data.output_text;
    const outputs = data.outputs || [];
    const textParts = outputs
      .filter((o) => o.type === "text" && o.text)
      .map((o) => o.text);
    if (textParts.length) return textParts.join("\n");
    throw new Error("Empty response from Gemini Interactions API");
  }

  function parseNaturalDeadline(text) {
    const lower = text.toLowerCase();
    const now = new Date();

    // Check explicit YYYY-MM-DD [HH:MM]
    const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})(?:[\sT]+(\d{1,2}:\d{2}))?/);
    if (isoMatch) {
      const timePart = isoMatch[2] ? isoMatch[2].padStart(5, "0") : "23:59";
      const dt = new Date(`${isoMatch[1]}T${timePart}:00`);
      if (!isNaN(dt.getTime())) return dt.toISOString();
    }

    // Check DD Mon YYYY or Mon DD, YYYY
    const monthMatch = text.match(
      /(?:(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{4})?)|((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:,\s*(\d{4}))?)/i
    );
    if (monthMatch) {
      const parsed = new Date(monthMatch[0].includes("202") ? monthMatch[0] : `${monthMatch[0]} ${now.getFullYear()}`);
      if (!isNaN(parsed.getTime())) {
        parsed.setHours(23, 59, 0, 0);
        return parsed.toISOString();
      }
    }

    // Check relative words
    const target = new Date(now);
    if (lower.includes("tomorrow")) {
      target.setDate(target.getDate() + 1);
    } else if (lower.includes("today") || lower.includes("tonight")) {
      // keep today
    } else if (lower.includes("next week")) {
      target.setDate(target.getDate() + 7);
    } else {
      target.setDate(target.getDate() + 2);
    }

    const time12 = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
    const time24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (time12) {
      let hr = parseInt(time12[1], 10);
      const min = parseInt(time12[2] || "0", 10);
      if (time12[3].toLowerCase() === "pm" && hr < 12) hr += 12;
      if (time12[3].toLowerCase() === "am" && hr === 12) hr = 0;
      target.setHours(hr, min, 0, 0);
    } else if (time24) {
      target.setHours(parseInt(time24[1], 10), parseInt(time24[2], 10), 0, 0);
    } else {
      target.setHours(23, 59, 0, 0);
    }
    return target.toISOString();
  }

  function localExtractTasks(text, sourceName) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const courseMatch = text.match(/\b([A-Z]{2,4}\s?\d{3})\b/);
    const course = courseMatch ? courseMatch[1].replace(/\s+/, "") : "General Course";

    let type = "Assignment";
    const lower = text.toLowerCase();
    if (lower.includes("exam") || lower.includes("quiz") || lower.includes("mid-sem") || lower.includes("test")) {
      type = "Exam";
    } else if (lower.includes("practical") || lower.includes("lab")) {
      type = "Practical";
    }

    const hoursMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:hours|hrs|hr)\b/i);
    const estimatedHours = hoursMatch ? Math.min(20, Math.max(0.5, parseFloat(hoursMatch[1]))) : (type === "Exam" ? 4 : 2.5);

    const titleCandidate =
      lines.find((l) => /assignment|practical|lab|exam|quiz|project|submission/i.test(l) && l.length < 110) ||
      lines.find((l) => l.length > 8 && l.length < 100) ||
      `${course} ${type}`;

    const subtasks = lines
      .filter((l) => /^(\d+[\.\)]|-|\*)\s+/.test(l))
      .map((l) => l.replace(/^(\d+[\.\)]|-|\*)\s+/, "").slice(0, 90))
      .slice(0, 5);

    return [
      {
        title: titleCandidate.slice(0, 95),
        course,
        type,
        deadline: parseNaturalDeadline(text),
        estimatedHours,
        sourceDoc: sourceName || "Uploaded Document",
        subtasks: subtasks.length ? subtasks : ["Review requirements", "Complete core deliverable", "Verify & submit before deadline"]
      }
    ];
  }

  /**
   * Extracts structured tasks & deadlines from a PDF file or text using Gemini 4 Hydrogen (if key set)
   * or smart local extraction fallback.
   */
  async function extractTasksFromDocument({ fileData = null, rawText = "", sourceName = "Uploaded PDF" }) {
    const cfg = global.CampusStore.getConfig();
    const todayIso = new Date().toISOString();

    if (global.CampusStore.isGeminiConfigured()) {
      const schema = {
        type: "object",
        properties: {
          tasks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                course: { type: "string" },
                type: { type: "string", enum: ["Assignment", "Practical", "Exam", "Lecture Prep"] },
                deadline: { type: "string", description: "ISO 8601 timestamp" },
                estimatedHours: { type: "number" },
                subtasks: { type: "array", items: { type: "string" } }
              },
              required: ["title", "course", "type", "deadline", "estimatedHours", "subtasks"]
            }
          }
        },
        required: ["tasks"]
      };

      const prompt =
        `Current date/time is ${todayIso}. Extract all academic assignments, practicals, exams, and deadlines from this document. ` +
        `Convert relative dates like 'tomorrow' using the current date. Estimate realistic study hours and break each task into 2-4 concise subtasks.`;

      const input = [];
      if (fileData && fileData.isPdf && fileData.base64) {
        input.push({ type: "document", data: fileData.base64, mime_type: "application/pdf" });
      }
      input.push({
        type: "text",
        text: rawText ? `${prompt}\n\nDocument text:\n${rawText}` : prompt
      });

      const jsonText = await callGeminiInteractions({
        apiKey: cfg.geminiApiKey,
        input,
        responseSchema: schema
      });
      const parsed = JSON.parse(jsonText);
      const list = Array.isArray(parsed.tasks) ? parsed.tasks : [];
      return {
        engine: "gemini-4-hydrogen",
        tasks: list.map((t) => ({ ...t, sourceDoc: sourceName }))
      };
    }

    // Demo / Offline smart extraction
    const textToParse = (rawText || (fileData && fileData.text) || "").trim();
    return {
      engine: "local-nlp-demo",
      tasks: localExtractTasks(textToParse, sourceName)
    };
  }

  function localParseTimetable(text) {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const slots = [];
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    for (const line of lines) {
      // Pipe or CSV format: Day | Start-End | Course | Type | Room
      const parts = line.split(/[|,]/).map((p) => p.trim());
      const dayFound = days.find((d) => line.toLowerCase().includes(d.toLowerCase()) || line.toLowerCase().includes(d.slice(0, 3).toLowerCase()));
      const timeRange = line.match(/(\d{1,2}:\d{2})\s*[-–to]+\s*(\d{1,2}:\d{2})/i);
      if (dayFound && timeRange) {
        const start = timeRange[1].padStart(5, "0");
        const end = timeRange[2].padStart(5, "0");
        let course = parts.length >= 3 ? parts[2] : line.replace(dayFound, "").replace(timeRange[0], "").trim();
        let type = "Lecture";
        if (/practical|lab/i.test(line)) type = "Practical";
        else if (/exam|quiz/i.test(line)) type = "Exam";
        else if (/extra/i.test(line)) type = "Extra Lecture";
        const room = parts.length >= 5 ? parts[4] : ((line.match(/\b(?:LH|Lab|Room|Sem)[-\s]?\w+\b/i) || ["TBD"])[0]);
        slots.push({
          day: dayFound,
          start,
          end,
          course: course.slice(0, 48) || "Course",
          type,
          room
        });
      }
    }
    return slots;
  }

  async function extractTimetableFromDocument({ fileData = null, rawText = "" }) {
    const cfg = global.CampusStore.getConfig();

    if (global.CampusStore.isGeminiConfigured()) {
      const schema = {
        type: "object",
        properties: {
          slots: {
            type: "array",
            items: {
              type: "object",
              properties: {
                day: { type: "string", enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] },
                start: { type: "string", description: "24h HH:MM" },
                end: { type: "string", description: "24h HH:MM" },
                course: { type: "string" },
                type: { type: "string", enum: ["Lecture", "Practical", "Extra Lecture", "Exam"] },
                room: { type: "string" }
              },
              required: ["day", "start", "end", "course", "type", "room"]
            }
          }
        },
        required: ["slots"]
      };

      const input = [];
      if (fileData && fileData.isPdf && fileData.base64) {
        input.push({ type: "document", data: fileData.base64, mime_type: "application/pdf" });
      }
      input.push({
        type: "text",
        text: `Extract all weekly classes, lectures, labs/practicals, and exams into structured timetable slots.\n${rawText || ""}`
      });

      const jsonText = await callGeminiInteractions({
        apiKey: cfg.geminiApiKey,
        input,
        responseSchema: schema
      });
      const parsed = JSON.parse(jsonText);
      return { engine: "gemini-4-hydrogen", slots: parsed.slots || [] };
    }

    const textToParse = (rawText || (fileData && fileData.text) || "").trim();
    return { engine: "local-parser-demo", slots: localParseTimetable(textToParse) };
  }

  async function askGeminiWithContext({ question, contextSummary }) {
    const cfg = global.CampusStore.getConfig();
    return callGeminiInteractions({
      apiKey: cfg.geminiApiKey,
      systemInstruction:
        "You are CampusPilot, an agentic AI assistant for college students. Answer concisely and accurately using ONLY the student's provided timetable, tasks, deadlines, study schedule, clashes, and attendance data. Give exact times, course names, and actionable next steps.",
      input: `Student Academic Context:\n${contextSummary}\n\nStudent Question: ${question}`
    });
  }

  global.CampusPdfAI = {
    createSampleAssignmentPdfFile,
    readUploadedFile,
    extractTasksFromDocument,
    extractTimetableFromDocument,
    askGeminiWithContext
  };
})(window);
