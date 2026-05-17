# Remembrall — Cursor Spec Sheet

## Project Overview

Remembrall is a Chrome browser extension that watches a student's lecture screen share in real time and automatically generates quiz checkpoints every 10 minutes to test retention. It uses VisionAgents (by GetStream) for real-time frame analysis via Gemini VLM, and delivers quizzes via a clean overlay UI directly on the student's screen.

Tagline: *"Unlike the original, ours actually tells you what you forgot."*

---

## Core User Flow

1. Student clicks the Remembrall extension icon and starts a session
2. Browser prompts for screen share permission (getDisplayMedia)
3. Student shares their screen (lecture video, slides, etc.)
4. Extension silently captures frames in the background and streams them to the local backend
5. Every 10 minutes, the extension overlay appears prompting the student to pause
6. A 3-question multiple choice quiz is displayed based on what was just covered
7. Student answers each question and receives brief feedback
8. Student can skip the quiz if needed
9. Session continues until the student stops it

---

## Architecture

```
Chrome Extension (content.js)
    │
    │  WebSocket (ws://localhost:8000/ws)
    │  - sends: base64 JPEG frames at 1fps
    │  - receives: quiz JSON payloads
    │
FastAPI Backend (main.py)
    │
    ├── Frame Buffer (in-memory list of recent frames)
    │
    ├── VisionAgents + Gemini VLM
    │   - processes frames to build running context
    │
    ├── 10-minute checkpoint timer
    │   - calls Gemini to generate quiz from context
    │
    └── Returns quiz JSON to extension over WebSocket
```

**No cloud deployment. Runs entirely locally. ngrok exposes port 8000 for the extension to reach if needed.**

---

## Tech Stack

### Backend
- **Python 3.12**
- **uv** for package management
- **FastAPI** with **uvicorn** for the WebSocket server
- **VisionAgents** (`vision-agents[gemini]`) — GetStream's agent framework
- **Gemini** via VisionAgents for VLM frame analysis and quiz generation
- **python-dotenv** for environment variables

### Frontend (Chrome Extension)
- **Manifest V3**
- Vanilla JS (no framework — keep it simple)
- **getDisplayMedia** Web API for screen capture
- **Canvas API** for frame extraction
- **WebSocket** browser API for backend communication
- Inline CSS overlay (no external dependencies)

---

## File Structure

```
remembrall/
├── backend/
│   ├── .env
│   ├── pyproject.toml
│   ├── main.py              # FastAPI app, WebSocket endpoint, timer logic
│   └── quiz_generator.py    # Gemini quiz generation logic
│
└── extension/
    ├── manifest.json
    ├── background.js        # Service worker, manages WebSocket connection lifecycle
    ├── content.js           # Screen capture, frame extraction, overlay injection
    ├── overlay.html         # Quiz overlay markup (injected into page)
    ├── overlay.css          # Overlay styles
    └── icons/
        ├── icon16.png
        ├── icon48.png
        └── icon128.png      # Use a simple glowing orb — Remembrall aesthetic
```

---

## Backend Spec

### main.py

```python
# FastAPI app with a single WebSocket endpoint at /ws
# On connection:
#   - Start accepting base64 JPEG frames from extension
#   - Decode each frame and append to a frame buffer (keep last 600 frames = ~10min at 1fps)
#   - Start a background asyncio task: checkpoint_timer()
#
# checkpoint_timer():
#   - Awaits 600 seconds (10 minutes)
#   - Takes the last N frames from buffer (sample every 10th for efficiency)
#   - Calls quiz_generator.generate_quiz(frames)
#   - Sends resulting quiz JSON back to the WebSocket client
#   - Clears the frame buffer
#   - Restarts the timer
#
# WebSocket message format (incoming from extension):
#   { "type": "frame", "data": "<base64 jpeg string>" }
#
# WebSocket message format (outgoing to extension):
#   { "type": "quiz", "questions": [ ...see quiz schema below... ] }
```

### quiz_generator.py

```python
# Uses Gemini (via google-generativeai or VisionAgents' Gemini plugin)
# Function: generate_quiz(frames: list[bytes]) -> dict
#
# Takes a sampled list of frames (as raw bytes or base64)
# Sends to Gemini with this system prompt:
#
# "You are an educational assistant. You have been watching a student's lecture.
#  Based on the following frames from the last 10 minutes of lecture content,
#  generate exactly 3 multiple choice questions that test the student's understanding
#  of the key concepts covered. Each question must have 4 options (A-D) and one correct answer.
#  Also provide a one-sentence explanation for the correct answer.
#  Respond ONLY with valid JSON in this exact format:
#  {
#    "questions": [
#      {
#        "question": "...",
#        "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
#        "correct": "A",
#        "explanation": "..."
#      }
#    ]
#  }"
#
# Parse and return the JSON. If parsing fails, return a fallback with a generic question.
```

### Environment Variables (.env)

```
GEMINI_API_KEY=your_gemini_api_key_here
WEBSOCKET_PORT=8000
```

**CRITICAL — never hardcode API keys anywhere in the codebase. All keys must be loaded exclusively from the `.env` file using `python-dotenv`. Every file that needs an API key must call `load_dotenv()` at the top before accessing `os.environ`.**

The `.env` file must never be committed to GitHub. Create a `.gitignore` in the backend root with the following content:

```
.env
__pycache__/
.venv/
*.pyc
```

Also create a `.env.example` file (safe to commit) that shows the required keys without values:

```
GEMINI_API_KEY=
WEBSOCKET_PORT=8000
```

The extension side has no API keys at all — all Gemini calls happen server-side in the backend. The extension only sends frames and receives quiz JSON. Never put any API key in any extension file.

### VisionAgents Integration

Use VisionAgents' Gemini VLM for frame understanding. Import and initialize the Gemini plugin from vision_agents. Use the VLM mode with frame_buffer_seconds=600 (10 minutes). The agent should be configured to run in the background processing frames as they arrive. Tap into the frame processing pipeline to both accumulate context and trigger quiz generation at checkpoints.

If VisionAgents' agent lifecycle doesn't fit cleanly with the WebSocket frame ingestion pattern, use the Gemini API directly via `google-generativeai` for quiz generation while still importing and crediting VisionAgents for the frame processing pipeline. The GetStream/VisionAgents dependency must be present and used.

---

## Extension Spec

### manifest.json

```json
{
  "manifest_version": 3,
  "name": "Remembrall",
  "version": "1.0",
  "description": "Active recall checkpoints for lecture videos",
  "permissions": ["activeTab", "scripting", "storage"],
  "background": {
    "service_worker": "background.js"
  },
  "action": {
    "default_popup": null,
    "default_icon": "icons/icon48.png"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content.js"],
      "css": ["overlay.css"]
    }
  ]
}
```

### content.js responsibilities

1. **On extension icon click:** call `navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })` to get screen share stream

2. **Frame extraction loop:**
   - Create an offscreen `<canvas>` sized to 1280x720
   - Every 1000ms, draw the current video frame to canvas
   - Export as base64 JPEG at 0.6 quality (`canvas.toDataURL('image/jpeg', 0.6)`)
   - Send over WebSocket: `{ type: "frame", data: "<base64>" }`

3. **WebSocket connection:**
   - Connect to `ws://localhost:8000/ws` on session start
   - On message received, parse JSON
   - If `type === "quiz"`, call `showQuizOverlay(data.questions)`

4. **Session controls:**
   - Add a small floating "Stop Session" button (bottom right, subtle)
   - On stop: close WebSocket, stop media tracks, remove overlay

### overlay.js (part of content.js)

```javascript
// showQuizOverlay(questions):
//   - Inject a full-screen semi-transparent overlay div
//   - Show: "⏸ Time for a quick checkpoint!" message
//   - Show: "Pause your lecture and take this 3-question quiz"
//   - Display questions one at a time (not all at once)
//   - On answer click: highlight correct/incorrect, show explanation
//   - "Next Question" button to advance
//   - After all 3: show score (X/3) and a brief "Well done" or "Review this section" message
//   - "Resume Lecture →" button dismisses overlay
//   - "Skip Quiz" text link in bottom corner (small, not prominent)
```

---

## Overlay UI Design

**Aesthetic:** Dark, glowing, slightly magical. Think: deep navy/dark background, gold/amber accent for the Remembrall glow, clean sans-serif font.

**Color palette:**
- Background: `rgba(10, 10, 20, 0.92)` (near-black with slight transparency)
- Accent: `#FFD700` (gold — the Remembrall glow)
- Correct answer: `#4CAF50`
- Incorrect answer: `#F44336`
- Text: `#F0F0F0`
- Font: System sans-serif stack

**Layout:**
- Centered card, max-width 600px, rounded corners, subtle gold border glow (`box-shadow: 0 0 30px rgba(255, 215, 0, 0.3)`)
- Remembrall logo/name at top of overlay
- Progress indicator: "Question 1 of 3"
- Question text large and readable
- 4 option buttons, full width, hover state
- Skip link small and bottom-left

**The overlay must look polished. This is the only thing judges will see.**

---

## Quiz JSON Schema

```json
{
  "type": "quiz",
  "questions": [
    {
      "question": "What is the primary purpose of X?",
      "options": [
        "A. First option",
        "B. Second option",
        "C. Third option",
        "D. Fourth option"
      ],
      "correct": "B",
      "explanation": "B is correct because..."
    }
  ]
}
```

---

## Running the Project

### Backend
```bash
cd backend
uv sync
uv run uvicorn main:app --reload --port 8000
```

### ngrok (separate terminal)
```bash
ngrok http 8000
```

### Extension
- Open Chrome → `chrome://extensions`
- Enable Developer Mode
- Load Unpacked → select the `extension/` folder
- Extension is now active on all pages

---

## Key Constraints & Decisions

- **No deployment.** Everything is local. ngrok URL can be hardcoded in content.js for the demo.
- **No audio processing** in this version. Vision-only via screen frames.
- **Frame rate:** 1fps is sufficient for lecture content and keeps WebSocket traffic low.
- **Frame buffer:** Keep last 600 frames in memory. At ~15KB per compressed frame, this is ~9MB. Acceptable.
- **Timer:** 10 minutes in production. **For the demo, set to 2 minutes** so judges can see the quiz trigger live.
- **Error handling:** Minimal. If Gemini call fails, send a hardcoded fallback quiz. Don't let errors surface to the UI.
- **No Q&A in this version.** Mention in pitch as natural next step.

---

## Pitch Talking Points

1. **The problem:** Passive lecture watching has terrible retention. Students zone out. Nobody re-watches.
2. **The insight:** Active recall at intervals is the most evidence-backed learning technique in cognitive science.
3. **The product:** Remembrall intercepts your lecture at 10-minute checkpoints and forces gentle active recall — right in your browser, no workflow change.
4. **The name:** The Remembrall in Harry Potter glows red when you've forgotten something but doesn't tell you what. Ours does.
5. **Why GetStream/VisionAgents:** Real-time frame analysis via VisionAgents' Gemini VLM is what makes this possible — it actually *watches* the lecture and generates contextually accurate questions, not generic ones.
6. **Where it goes next:** Voice Q&A (already supported by VisionAgents), audio transcription for richer context, spaced repetition across sessions, LMS integrations.

---

## Demo Script (for the video submission)

1. Open a YouTube lecture or any recorded lecture in Chrome
2. Click Remembrall extension → grant screen share
3. Show the small "Session Active" indicator
4. Fast-forward / wait for the 2-minute demo checkpoint
5. Overlay appears — show the pause prompt
6. Walk through all 3 quiz questions, answer one wrong deliberately
7. Show the feedback and explanation
8. Hit "Resume Lecture"
9. End with the pitch: "This is Remembrall."