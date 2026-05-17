# Remembrall 🔮

> *Unlike the original, ours actually tells you what you forgot.*

Remembrall is a Chrome extension that watches your lecture in real time and automatically generates quiz checkpoints every 10 minutes to test your retention — right in your browser, no workflow change required.

Built with [VisionAgents](https://visionagents.ai) by GetStream and powered by Gemini VLM.

---

## The Problem

Passive lecture watching has terrible retention. Students zone out, videos play in the background, and nobody re-watches. The science is clear: active recall at spaced intervals is the single most effective learning technique — but nothing enforces it automatically.

## The Solution

Remembrall intercepts your lecture at 10-minute checkpoints, auto-pauses the video, and presents a 3-question quiz based on what was actually on screen. Answer, get feedback, and resume — all without leaving the tab.

---

## Features

- **Automatic checkpoints** — quiz triggers every 10 minutes of actual playback time, not wall clock time. Pausing the lecture pauses the timer.
- **Vision-based understanding** — VisionAgents' Gemini VLM analyzes sampled frames from your screen share to generate contextually accurate questions
- **Auto-pause and auto-resume** — the video pauses the moment the quiz overlay appears and resumes when you finish or skip
- **3-question MCQ format** — multiple choice with A-D options, instant feedback, and a one-sentence explanation for each answer
- **Review answers** — see all your answers, correct answers, and explanations after completing the quiz
- **Skip option** — dismiss the quiz if you're in a rush, with a confirmation prompt to prevent accidental skips
- **Session indicator** — subtle "Session Active" badge shows the extension is running
- **Stop session** — end the session at any time from the overlay
- **Fallback quiz** — if Gemini fails, a fallback quiz is served so the experience never breaks
- **Works on any site** — YouTube, Panopto, Kaltura, Canvas, MIT OCW, Khan Academy — anything with a `<video>` tag

---

## How It Works

```
Chrome Extension (content.js)
    │
    │  WebSocket — 1fps JPEG frames
    │
FastAPI Backend (main.py)
    │
    ├── Frame buffer (up to 600 frames)
    │
    ├── VisionAgents Gemini VLM
    │   └── processes 10 sampled frames per checkpoint
    │
    ├── Checkpoint trigger (every 120 frames of active playback)
    │   └── asyncio.create_task → non-blocking quiz generation
    │
    └── Quiz JSON sent back to extension over WebSocket
```

1. Student clicks the Remembrall icon and grants screen share
2. Extension captures frames at 1fps and streams them to the local backend over WebSocket
3. Backend feeds frames into VisionAgents' Gemini VLM
4. Every 120 frames (~10 minutes of playback), 10 evenly-sampled frames are sent to Gemini to generate a quiz
5. Quiz JSON is pushed back to the extension over WebSocket
6. Overlay appears, video auto-pauses, student takes the quiz
7. On completion, video auto-resumes

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Browser Extension | Chrome MV3, Vanilla JS, Canvas API, WebSocket API |
| Screen Capture | `getDisplayMedia` Web API |
| Backend | Python 3.12, FastAPI, uvicorn |
| Package Management | uv |
| AI Framework | VisionAgents by GetStream |
| Vision Model | Gemini VLM (via VisionAgents) |
| Local Tunnel | ngrok |

---

## Getting Started

### Prerequisites

- Python 3.12+
- uv
- ngrok
- Chrome
- Gemini API key (from [Google AI Studio](https://aistudio.google.com))

### Backend Setup

```bash
cd backend
cp .env.example .env
# Add your GEMINI_API_KEY to .env

uv sync
uv run uvicorn main:app --port 8080
```

### ngrok (optional, for remote access)

```bash
ngrok http 8080
# Update WS_URL in extension/content.js with your ngrok URL
```

### Extension Setup

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer Mode** (top right toggle)
3. Click **Load unpacked** and select the `extension/` folder
4. The Remembrall icon appears in your toolbar

### Running a Session

1. Open a lecture video in Chrome (YouTube, OCW, etc.)
2. Click the Remembrall icon on that tab
3. Grant screen share — select the lecture tab
4. Watch normally — Remembrall runs in the background
5. After 10 minutes of playback, the quiz overlay appears automatically

---

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `GEMINI_API_KEY` | — | Your Gemini API key |
| `WEBSOCKET_PORT` | `8080` | Port for the FastAPI WebSocket server |

For demo purposes, the checkpoint interval is set to **120 frames (~2 minutes)**. Change `CHECKPOINT_FRAMES = 120` in `main.py` to `600` for production (10 minutes).

---

## What's Next

- **Audio transcription** — integrating Deepgram or Whisper so Remembrall listens to the lecture, not just watches it. This is the single biggest quality improvement and VisionAgents natively supports both.
- **Playback speed awareness** — multiplying the frame counter by `video.playbackRate` so students watching at 2x speed get checkpoints calibrated to content consumed, not time elapsed.
- **Spaced repetition across sessions** — storing wrong answers and resurfacing them in future sessions, turning Remembrall from a one-time tool into a persistent learning companion.
- **Voice Q&A** — using VisionAgents' full voice pipeline to let students ask questions about the lecture content conversationally, already supported by the framework.
- **LMS integrations** — official support for Canvas, Panopto, and Coursera to unlock institutional adoption.
- **Monetization** — freemium model with unlimited checkpoints free, advanced analytics and spaced repetition behind a subscription.

---

## Sponsor Integration

Remembrall is built on **VisionAgents** by GetStream — the open-source Python framework for real-time voice and video AI agents. VisionAgents is the core of what makes Remembrall possible: its Gemini VLM integration handles real-time frame analysis, and its agent architecture manages the session lifecycle. Removing VisionAgents would require rebuilding the entire vision pipeline from scratch.

---

## Built At

SCU Hack-a-Stack 2026 — GetStream Sprint Track