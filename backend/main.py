import asyncio
import json
import logging
import os
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from frame_utils import decode_frame_payload, sample_frames_for_quiz
from quiz_generator import FALLBACK_QUIZ, QuizGenerator

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Demo: 120 frames at 1fps ≈ 2 minutes of playback (production: 600)
CHECKPOINT_FRAME_COUNT = 120
MAX_FRAMES = 600
QUIZ_SAMPLE_STEP = 12
QUIZ_MAX_FRAMES = 10

gemini_key = os.environ.get("GEMINI_API_KEY")
if gemini_key:
    os.environ.setdefault("GOOGLE_API_KEY", gemini_key)

app = FastAPI(title="Remembrall Backend")


class SessionState:
    def __init__(self, quiz_generator: QuizGenerator, websocket: WebSocket) -> None:
        self.frame_buffer: list[bytes] = []
        self.frame_counter = 0
        self.closed = False
        self.quiz_generator = quiz_generator
        self.websocket = websocket
        self.pending_quiz_tasks: set[asyncio.Task[None]] = set()

    def append_frame(self, jpeg_bytes: bytes) -> None:
        self.frame_buffer.append(jpeg_bytes)
        if len(self.frame_buffer) > MAX_FRAMES:
            self.frame_buffer.pop(0)

        self.frame_counter += 1
        buffer_size = self.frame_counter

        logger.info(
            "Frame appended to buffer; frame_counter=%s, stored_frames=%s",
            buffer_size,
            len(self.frame_buffer),
        )

        # Checkpoint advances only when frames arrive; reset counter before Gemini returns.
        if (
            buffer_size % CHECKPOINT_FRAME_COUNT == 0
            and buffer_size > 0
            and not self.closed
        ):
            frames_snapshot = list(self.frame_buffer)
            self.frame_counter = 0
            self.frame_buffer.clear()

            logger.info(
                "Checkpoint threshold reached at frame_counter=%s; "
                "snapshot %s frames, counter reset",
                buffer_size,
                len(frames_snapshot),
            )

            task = asyncio.create_task(
                generate_and_send_quiz(self.websocket, self, frames_snapshot)
            )
            self.pending_quiz_tasks.add(task)
            task.add_done_callback(self.pending_quiz_tasks.discard)

    async def cancel_pending_quizzes(self) -> None:
        for task in list(self.pending_quiz_tasks):
            task.cancel()
        if self.pending_quiz_tasks:
            await asyncio.gather(*self.pending_quiz_tasks, return_exceptions=True)
        self.pending_quiz_tasks.clear()


async def generate_and_send_quiz(
    websocket: WebSocket,
    state: SessionState,
    frames_snapshot: list[bytes],
) -> None:
    if state.closed:
        return

    sampled = sample_frames_for_quiz(
        frames_snapshot,
        step=QUIZ_SAMPLE_STEP,
        max_frames=QUIZ_MAX_FRAMES,
    )
    quiz: dict[str, Any] = FALLBACK_QUIZ

    try:
        logger.info(
            "Starting quiz generation from %s sampled frames (%s total in snapshot)",
            len(sampled),
            len(frames_snapshot),
        )
        quiz = await state.quiz_generator.generate_quiz(sampled)
    except Exception:
        logger.exception("Quiz generation failed")
        quiz = FALLBACK_QUIZ

    if state.closed:
        return

    try:
        payload: dict[str, Any] = {"type": "quiz", "questions": quiz["questions"]}
        await websocket.send_json(payload)
        logger.info("Sent checkpoint quiz with %s questions", len(quiz["questions"]))
    except Exception:
        logger.exception("Failed to send quiz payload over WebSocket")


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    quiz_generator = QuizGenerator(api_key=gemini_key)
    await quiz_generator.start()
    state = SessionState(quiz_generator, websocket)
    logger.info(
        "WebSocket connected; checkpoint every %s frames (~%ss playback at 1fps)",
        CHECKPOINT_FRAME_COUNT,
        CHECKPOINT_FRAME_COUNT,
    )

    try:
        while True:
            data = await websocket.receive_text()
            logger.info("Raw message received, length: %s", len(data))

            try:
                message = json.loads(data)
            except json.JSONDecodeError:
                logger.warning("Ignoring non-JSON WebSocket message")
                continue

            if message.get("type") != "frame":
                logger.info("Ignoring message type: %s", message.get("type"))
                continue

            frame_data = message.get("data")
            if not frame_data:
                logger.warning("Frame message missing data field")
                continue

            try:
                jpeg_bytes = decode_frame_payload(frame_data)
                state.append_frame(jpeg_bytes)
            except Exception:
                logger.exception("Failed to decode incoming frame")
    except WebSocketDisconnect:
        logger.info("WebSocket disconnected")
    finally:
        state.closed = True
        await state.cancel_pending_quizzes()
        await quiz_generator.close()


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
