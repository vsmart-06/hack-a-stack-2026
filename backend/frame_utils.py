import base64
import io

import av
import numpy
from PIL import Image


def decode_frame_payload(data: str) -> bytes:
    """Decode base64 JPEG from extension (with or without data URL prefix)."""
    if "," in data:
        data = data.split(",", 1)[1]
    return base64.b64decode(data)


def jpeg_bytes_to_video_frame(jpeg_bytes: bytes) -> av.VideoFrame:
    image = Image.open(io.BytesIO(jpeg_bytes)).convert("RGB")
    return av.VideoFrame.from_ndarray(numpy.array(image), format="rgb24")


def sample_frames_for_quiz(
    frames: list[bytes],
    step: int = 12,
    max_frames: int = 10,
) -> list[bytes]:
    """Pick 8-10 frames spread evenly across the checkpoint buffer."""
    if not frames:
        return []

    sampled = frames[::step]
    if not sampled:
        return [frames[-1]]

    if len(sampled) > max_frames:
        last_index = len(sampled) - 1
        indices = [int(round(i * last_index / (max_frames - 1))) for i in range(max_frames)]
        sampled = [sampled[i] for i in indices]

    return sampled
