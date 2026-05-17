import json
import logging
import re
from typing import Any

from dotenv import load_dotenv
from vision_agents.plugins import gemini

from frame_utils import jpeg_bytes_to_video_frame

load_dotenv()

logger = logging.getLogger(__name__)

QUIZ_SYSTEM_PROMPT = """You are an educational assistant. You have been watching a student's lecture.
Based on the following frames from the last 10 minutes of lecture content,
generate exactly 3 multiple choice questions that test the student's understanding
of the key concepts covered. Each question must have 4 options (A-D) and one correct answer.
Also provide a one-sentence explanation for the correct answer.
Respond ONLY with valid JSON in this exact format:
{
  "questions": [
    {
      "question": "...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correct": "A",
      "explanation": "..."
    }
  ]
}"""

FALLBACK_QUIZ: dict[str, Any] = {
    "questions": [
        {
            "question": "What is active recall?",
            "options": [
                "A. Re-reading notes without testing yourself",
                "B. Testing yourself on material you just learned",
                "C. Watching lectures at 2x speed",
                "D. Highlighting every sentence in a textbook",
            ],
            "correct": "B",
            "explanation": "Active recall means retrieving information from memory, which strengthens retention.",
        },
        {
            "question": "Why are spaced checkpoints useful during a lecture?",
            "options": [
                "A. They pause buffering on streaming sites",
                "B. They replace the need to take any notes",
                "C. They interrupt passive watching and reinforce memory",
                "D. They automatically submit assignments",
            ],
            "correct": "C",
            "explanation": "Short quizzes at intervals force your brain to retrieve ideas while they are still fresh.",
        },
        {
            "question": "What should you do when a Remembrall checkpoint appears?",
            "options": [
                "A. Skip it and keep the video playing",
                "B. Pause the lecture and answer the quiz",
                "C. Close the browser tab immediately",
                "D. Mute the video only",
            ],
            "correct": "B",
            "explanation": "Pausing lets you focus on the questions instead of splitting attention with the lecture.",
        },
    ]
}


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


class QuizGenerator:
    """Quiz generation via VisionAgents Gemini VLM (GetStream)."""

    def __init__(self, api_key: str | None = None) -> None:
        self._api_key = api_key
        self.vlm: gemini.VLM | None = None

    async def start(self) -> None:
        """Initialize VisionAgents VLM on the active asyncio loop."""
        if self.vlm is not None:
            await self.close()

        self.vlm = gemini.VLM(
            api_key=self._api_key,
            fps=1,
            frame_buffer_seconds=600,
            frame_width=1280,
            frame_height=720,
        )
        self.vlm.set_instructions(QUIZ_SYSTEM_PROMPT)
        self.vlm.events._start_processing_task()
        logger.info("VisionAgents VLM started for session")

    async def close(self) -> None:
        """Shut down VisionAgents event processing and release resources."""
        if self.vlm is None:
            return

        try:
            await self.vlm.close()
        finally:
            await self.vlm.events.shutdown()
            self.vlm = None
            logger.info("VisionAgents VLM closed for session")

    async def generate_quiz(self, frames: list[bytes] | None = None) -> dict[str, Any]:
        if self.vlm is None:
            logger.warning("generate_quiz called before VLM start; using fallback")
            return FALLBACK_QUIZ

        if not frames:
            logger.warning("No frames provided for quiz generation; using fallback")
            return FALLBACK_QUIZ

        sampled_frames = frames
        logger.info("Sending %s frames to Gemini", len(sampled_frames))

        self.vlm._frame_buffer.clear()
        for jpeg_bytes in sampled_frames:
            self.vlm._frame_buffer.append(jpeg_bytes_to_video_frame(jpeg_bytes))

        response = await self.vlm.simple_response(
            "Generate the quiz JSON now from the buffered lecture frames."
        )
        text = (response.text or "").strip()
        if not text:
            logger.warning("Gemini returned empty quiz text; using fallback")
            return FALLBACK_QUIZ
        parsed = _extract_json(text)
        if "questions" not in parsed or len(parsed["questions"]) < 1:
            logger.warning("Gemini JSON missing questions; using fallback")
            return FALLBACK_QUIZ
        return parsed
