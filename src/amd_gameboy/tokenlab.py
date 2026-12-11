from __future__ import annotations

import base64
import json
import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

DEFAULT_BASE_URL = "https://api.tokenlab.amd.com/v1"

SYSTEM1_MODELS = ("d3-flash", "d3", "Clef")
SYSTEM2_MODELS = (
    "DeepSeek-V4.1-Flash",
    "Qwen3.8-27B",
    "Gemma-4-31B-IT",
    "MiniCPM-V-4.7-35B-A3B",
)

BUTTON_CRITERIA: dict[str, str] = {
    "UP": "Move player north or move menu cursor up",
    "DOWN": "Move player south or move menu cursor down",
    "LEFT": "Move player west or move menu cursor left",
    "RIGHT": "Move player east or move menu cursor right",
    "A": "Confirm menu choice, interact, pick up item, or advance open dialogue box",
    "B": "Cancel, close menu, back out, or skip prompt",
    "START": "Open start/pause menu or start game from title screen",
}


def load_api_key() -> str:
    key = os.environ.get("AMD_TOKENLAB_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if key:
        return key.strip()
    env_path = Path.home() / ".config" / "amd" / "tokenlab.env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            if line.startswith("AMD_TOKENLAB_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError(
        "Set AMD_TOKENLAB_API_KEY in environment or ~/.config/amd/tokenlab.env"
    )


def png_to_data_uri(png_bytes: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")


@dataclass
class System1Decision:
    button: str
    confidence: float
    probabilities: dict[str, float]
    latency_ms: int
    input_tokens: int
    model: str
    points_est: float
    raw: dict[str, Any] = field(default_factory=dict, repr=False)


@dataclass
class System2Plan:
    goal: str
    observation: str
    recommended_button: str | None
    latency_ms: int
    prompt_tokens: int
    completion_tokens: int
    model: str
    points_cost: float


class TokenLabClient:
    def __init__(
        self,
        api_key: str | None = None,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 35.0,
        max_retries: int = 3,
    ) -> None:
        self.api_key = api_key or load_api_key()
        self.base_url = base_url.rstrip("/")
        self.max_retries = max_retries
        self._http = httpx.Client(
            timeout=timeout,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
        )

    def close(self) -> None:
        self._http.close()

    def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.base_url}{path}"
        last_err: Exception | None = None
        for attempt in range(self.max_retries):
            try:
                r = self._http.post(url, json=body)
                if r.status_code in (429, 502, 503, 504):
                    last_err = RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
                    time.sleep(min(2.0 * (attempt + 1), 6.0))
                    continue
                r.raise_for_status()
                return r.json()
            except httpx.TimeoutException as exc:
                last_err = exc
                time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"Token Lab request failed: {last_err}")

    def decide_button(
        self,
        model: str,
        game_state: dict[str, Any],
        goal: str,
        png_bytes: bytes | None = None,
        criteria: dict[str, str] | None = None,
    ) -> System1Decision:
        state_text = json.dumps(game_state, ensure_ascii=False)
        if png_bytes is not None:
            state_payload: Any = [
                {"type": "text", "text": f"Game Boy state: {state_text}"},
                {"type": "image_url", "image_url": {"url": png_to_data_uri(png_bytes)}},
            ]
        else:
            state_payload = game_state

        body = {
            "model": model,
            "state": state_payload,
            "questions": {
                "button": {
                    "type": "choice",
                    "instructions": (
                        "You are playing Pokemon on a Game Boy. "
                        "Inspect the screen image and structured state, then press the single best button. "
                        f"Current goal: {goal}"
                    ),
                    "criteria": dict(criteria or BUTTON_CRITERIA),
                }
            },
        }
        t0 = time.perf_counter()
        resp = self._post("/systemone", body)
        ms = int((time.perf_counter() - t0) * 1000)

        ans = resp["answers"]["button"]
        usage = resp.get("usage") or {}
        in_tok = int(usage.get("input_tokens", 0))
        pts = in_tok * 0.035 / 1_000_000
        return System1Decision(
            button=str(ans["choice"]),
            confidence=float(ans.get("confidence", 0.0)),
            probabilities={k: float(v) for k, v in (ans.get("probabilities") or {}).items()},
            latency_ms=ms,
            input_tokens=in_tok,
            model=str(resp.get("model", model)),
            points_est=pts,
            raw=resp,
        )

    def strategize(
        self,
        model: str,
        game_state: dict[str, Any],
        recent_actions: list[str],
        current_goal: str,
        png_bytes: bytes,
    ) -> System2Plan:
        prompt = (
            "You are the System 2 vision strategist for a Game Boy Pokemon agent.\n"
            f"Current goal: {current_goal}\n"
            f"Recent button presses: {', '.join(recent_actions[-10:]) or 'none'}\n"
            f"WRAM telemetry: {json.dumps(game_state, ensure_ascii=False)}\n\n"
            "Look carefully at the Game Boy screen. Reply ONLY with compact JSON:\n"
            '{"observation": "what is visibly on screen right now (max 18 words)", '
            '"goal": "concrete next subgoal for the button model (max 18 words)", '
            '"recommended_button": "UP|DOWN|LEFT|RIGHT|A|B|START"}'
        )
        body: dict[str, Any] = {
            "model": model,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": png_to_data_uri(png_bytes)},
                        },
                    ],
                }
            ],
            "max_tokens": 220,
            "temperature": 0.2,
        }
        if model in ("DeepSeek-V4.1-Flash", "Qwen3.8-27B", "Gemma-4-31B-IT"):
            body["reasoning_effort"] = "low"

        t0 = time.perf_counter()
        resp = self._post("/chat/completions", body)
        ms = int((time.perf_counter() - t0) * 1000)

        msg = resp["choices"][0]["message"]
        content = (msg.get("content") or "").strip()
        if not content:
            content = (msg.get("reasoning_content") or msg.get("reasoning") or "").strip()

        parsed = _extract_json(content)
        usage = resp.get("usage") or {}
        cost = float(usage.get("cost") or 0.0)
        return System2Plan(
            goal=str(parsed.get("goal") or current_goal)[:160],
            observation=str(parsed.get("observation") or content[:120] or "Screen analyzed")[:160],
            recommended_button=parsed.get("recommended_button"),
            latency_ms=ms,
            prompt_tokens=int(usage.get("prompt_tokens", 0)),
            completion_tokens=int(usage.get("completion_tokens", 0)),
            model=str(resp.get("model", model)),
            points_cost=cost,
        )


def _extract_json(text: str) -> dict[str, Any]:
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            obj = json.loads(text[start : end + 1])
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            pass
    return {}
