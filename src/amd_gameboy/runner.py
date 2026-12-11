from __future__ import annotations

import argparse
import json
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .emulator import GameBoyEnv
from .tokenlab import TokenLabClient


class SharedState:
    def __init__(self, s1_model: str, s2_model: str) -> None:
        self.lock = threading.Lock()
        self.frame_png: bytes = b""
        self.data: dict[str, Any] = {
            "s1_model": s1_model,
            "s2_model": s2_model,
            "step": 0,
            "goal": "Start the game, finish Professor Oak's intro, and explore Pallet Town.",
            "observation": "Booting Game Boy...",
            "last_button": None,
            "confidence": 0.0,
            "probabilities": {},
            "s1_latency_ms": 0,
            "s2_latency_ms": 0,
            "s1_calls": 0,
            "s2_calls": 0,
            "total_points": 0.0,
            "total_input_tokens": 0,
            "wram": {},
            "history": [],
            "running": True,
            "updated_at": time.time(),
        }

    def update(self, png: bytes, patch: dict[str, Any]) -> None:
        with self.lock:
            self.frame_png = png
            self.data.update(patch)
            self.data["updated_at"] = time.time()

    def snapshot_json(self) -> bytes:
        with self.lock:
            return json.dumps(self.data, ensure_ascii=False).encode("utf-8")

    def snapshot_png(self) -> bytes:
        with self.lock:
            return self.frame_png


def make_handler(shared: SharedState, web_dir: Path):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _send(self, code: int, ctype: str, body: bytes) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = self.path.split("?", 1)[0]
            if path in ("/", "/index.html"):
                self._send(HTTPStatus.OK, "text/html; charset=utf-8", (web_dir / "index.html").read_bytes())
            elif path == "/gameboy.js":
                self._send(HTTPStatus.OK, "application/javascript; charset=utf-8", (web_dir / "gameboy.js").read_bytes())
            elif path == "/api/state":
                self._send(HTTPStatus.OK, "application/json; charset=utf-8", shared.snapshot_json())
            elif path == "/api/frame.png":
                png = shared.snapshot_png()
                if not png:
                    self._send(HTTPStatus.NO_CONTENT, "image/png", b"")
                else:
                    self._send(HTTPStatus.OK, "image/png", png)
            else:
                self._send(HTTPStatus.NOT_FOUND, "text/plain", b"not found")

    return Handler


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def run_agent(
    rom_path: Path,
    s1_model: str = "d3-flash",
    s2_model: str = "MiniCPM-V-4.7-35B-A3B",
    steps: int = 30,
    s2_every: int = 6,
    vision_s1: bool = True,
    boot_frames: int = 360,
    state_path: Path | None = None,
    host: str = "127.0.0.1",
    port: int = 8787,
    out_dir: Path | None = None,
    hold_server: bool = False,
) -> dict[str, Any]:
    web_dir = Path(__file__).resolve().parents[2] / "web"
    shared = SharedState(s1_model=s1_model, s2_model=s2_model)
    server = ReusableHTTPServer((host, port), make_handler(shared, web_dir))
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    env = GameBoyEnv(rom_path)
    client = TokenLabClient()
    run_log: list[dict[str, Any]] = []
    recent_actions: list[str] = []
    goal = shared.data["goal"]
    observation = "Game Boy booted."
    s1_calls = 0
    s2_calls = 0
    total_pts = 0.0
    total_in_tok = 0
    last_hash = ""
    stuck_streak = 0
    last_map_id = -1
    s2_latency = 0

    try:
        if state_path and state_path.exists():
            env.load_state(state_path)
            env.tick(10)
            goal = "Explore Pallet Town, walk north into the tall grass toward Route 1 to trigger Professor Oak and get Pikachu."
        else:
            env.tick(boot_frames)
        snap = env.snapshot()
        shared.update(snap.png_bytes, {"wram": snap.to_state_dict(), "observation": observation})

        if out_dir:
            out_dir.mkdir(parents=True, exist_ok=True)

        for i in range(1, steps + 1):
            snap = env.snapshot()
            wram = snap.to_state_dict()
            if snap.frame_hash == last_hash:
                stuck_streak += 1
            else:
                stuck_streak = 0
            last_hash = snap.frame_hash

            need_s2 = (
                i == 1
                or (s2_every > 0 and i % s2_every == 0)
                or stuck_streak >= 3
                or (last_map_id != -1 and snap.map_id != last_map_id)
            )
            last_map_id = snap.map_id

            if need_s2 and s2_model != "none":
                try:
                    plan = client.strategize(
                        model=s2_model,
                        game_state=wram,
                        recent_actions=recent_actions,
                        current_goal=goal,
                        png_bytes=snap.png_bytes,
                    )
                    goal = plan.goal
                    observation = plan.observation
                    s2_calls += 1
                    s2_latency = plan.latency_ms
                    total_pts += plan.points_cost
                    total_in_tok += plan.prompt_tokens
                except Exception as exc:
                    observation = f"System 2 fallback ({type(exc).__name__})"

            dec = client.decide_button(
                model=s1_model,
                game_state=wram,
                goal=goal,
                png_bytes=snap.png_bytes if vision_s1 else None,
            )
            s1_calls += 1
            total_pts += dec.points_est
            total_in_tok += dec.input_tokens
            recent_actions.append(dec.button)

            entry = {
                "step": i,
                "button": dec.button,
                "confidence": round(dec.confidence, 4),
                "latency_ms": dec.latency_ms,
                "input_tokens": dec.input_tokens,
                "map_name": snap.map_name,
                "pos": [snap.x, snap.y],
                "scene": wram["scene"],
                "goal": goal,
                "observation": observation,
                "probabilities": {k: round(v, 4) for k, v in dec.probabilities.items()},
            }
            run_log.append(entry)

            env.press(dec.button)
            after = env.snapshot()
            shared.update(
                after.png_bytes,
                {
                    "step": i,
                    "goal": goal,
                    "observation": observation,
                    "last_button": dec.button,
                    "confidence": round(dec.confidence, 4),
                    "probabilities": {k: round(v, 4) for k, v in dec.probabilities.items()},
                    "s1_latency_ms": dec.latency_ms,
                    "s2_latency_ms": s2_latency,
                    "s1_calls": s1_calls,
                    "s2_calls": s2_calls,
                    "total_points": round(total_pts, 6),
                    "total_input_tokens": total_in_tok,
                    "wram": after.to_state_dict(),
                    "history": run_log[-14:],
                },
            )

            if out_dir and (i == 1 or i % 5 == 0 or i == steps):
                (out_dir / f"step-{i:03d}.png").write_bytes(after.png_bytes)

            print(
                f"[{i:02d}/{steps}] {dec.model} -> {dec.button:5s} "
                f"(conf={dec.confidence:.2f}, {dec.latency_ms}ms) | "
                f"{after.map_name} ({after.x},{after.y}) {after.to_state_dict()['scene']}"
            )

        summary = {
            "s1_model": s1_model,
            "s2_model": s2_model,
            "vision_s1": vision_s1,
            "steps": steps,
            "s1_calls": s1_calls,
            "s2_calls": s2_calls,
            "avg_s1_latency_ms": round(sum(r["latency_ms"] for r in run_log) / max(len(run_log), 1), 1),
            "avg_confidence": round(sum(r["confidence"] for r in run_log) / max(len(run_log), 1), 4),
            "total_points": round(total_pts, 6),
            "total_input_tokens": total_in_tok,
            "final_wram": env.snapshot().to_state_dict(),
            "steps_log": run_log,
        }
        if out_dir:
            (out_dir / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

        shared.update(env.snapshot().png_bytes, {"running": False})
        if hold_server:
            print(f"Dashboard active at http://{host}:{port}/ — Ctrl+C to stop")
            try:
                while True:
                    time.sleep(1.0)
            except KeyboardInterrupt:
                pass
        return summary
    finally:
        server.shutdown()
        server.server_close()
        client.close()
        env.close()


def main() -> None:
    p = argparse.ArgumentParser(description="AMD Token Lab plays Game Boy Pokemon")
    p.add_argument("--rom", required=True, help="Path to Game Boy .gb/.gbc ROM")
    p.add_argument("--s1", default="d3-flash", help="SystemOne decision model: d3-flash, d3, Clef")
    p.add_argument("--s2", default="MiniCPM-V-4.7-35B-A3B", help="System 2 VLM strategist model or 'none'")
    p.add_argument("--steps", type=int, default=30)
    p.add_argument("--s2-every", type=int, default=6)
    p.add_argument("--text-only", action="store_true")
    p.add_argument("--boot-frames", type=int, default=360)
    p.add_argument("--state", default=None, help="Optional .gbstate checkpoint to resume from")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8787)
    p.add_argument("--out", default=None)
    p.add_argument("--hold", action="store_true")
    args = p.parse_args()

    run_agent(
        rom_path=Path(args.rom),
        s1_model=args.s1,
        s2_model=args.s2,
        steps=args.steps,
        s2_every=args.s2_every,
        vision_s1=not args.text_only,
        boot_frames=args.boot_frames,
        state_path=Path(args.state) if args.state else None,
        host=args.host,
        port=args.port,
        out_dir=Path(args.out) if args.out else None,
        hold_server=args.hold,
    )


if __name__ == "__main__":
    main()
