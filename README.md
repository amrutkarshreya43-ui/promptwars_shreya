# CampusPilot — Agentic AI Student Command Center

A self-contained web app that unifies scattered college schedules, assignments, practicals, deadlines, examinations, and attendance into one agentic workspace.

## Features Implemented
1. **Student Dashboard**: Unified overview of priority deadlines, today's AI-packed study & class plan, active alerts, and inline Q&A.
2. **PDF & Timetable Uploads**: Drag-and-drop `.pdf`, `.txt`, `.md`, `.csv` files (with PDF.js + local fallback) or paste announcements. Includes a 1-click valid **Sample Assignment PDF** generator.
3. **AI Task & Deadline Extraction**: Uses **Gemini 4 Hydrogen** (`gemini-4-hydrogen` via Interactions API with inline PDF `DocumentContent` & structured JSON schema) when an API key is provided, plus a smart local NLP extractor in Demo Mode.
4. **Firebase Firestore Sync**: Instant local persistence out of the box + real **Firebase Firestore** sync (Web SDK v11 over HTTP/HTTPS and Firestore REST API fallback for `file://`).
5. **Prioritizing Agent & Missed-Deadline Auto-Reorganizer**: Scores tasks by urgency, type, effort, and low-attendance risk; automatically flags missed deadlines and injects `[Recovery]` study blocks into Today & Tomorrow.
6. **Timetable Clash Detector & Extra Lecture Generator**: Highlights overlapping classes/practicals, resolves clashes in 1 click, and finds optimal clash-free extra lecture timings.
7. **Personalized Daily Study Schedule & Q&A**: Packs study sprints around fixed lectures and answers questions like *"What do I have to complete tomorrow?"*.

## Quick Start
Open `index.html` directly in any modern browser, or serve the folder over a local static server.

Click **✨ Run Agentic PDF Demo** in the top bar to watch CampusPilot create & read an assignment PDF, extract deadlines, sync storage, check your timetable, and generate a personalized study plan.
