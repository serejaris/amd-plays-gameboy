from __future__ import annotations

import argparse
import json
import statistics
from pathlib import Path
from typing import Any

from .emulator import GameBoyEnv
from .tokenlab import TokenLabClient


def capture_scenarios(rom_path: Path, out_dir: Path) -> list[dict[str, Any]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    env = GameBoyEnv(rom_path)
    scenarios: list[dict[str, Any]] = []
    try:
        env.tick(520)
        env.press("START", hold_frames=8, settle_frames=90)
        env.press("START", hold_frames=8, settle_frames=90)
        s1 = env.snapshot()
        (out_dir / "scene1_title.png").write_bytes(s1.png_bytes)
        scenarios.append(
            {
                "id": "title_screen",
                "title": "Pokemon Yellow Title Screen",
                "goal": "Press START or A on the Pikachu title screen to open the main menu.",
                "expected": ["START", "A"],
                "wram": s1.to_state_dict(),
                "png_path": str(out_dir / "scene1_title.png"),
            }
        )

        env.press("A", hold_frames=8, settle_frames=120)
        for _ in range(4):
            env.press("A", hold_frames=8, settle_frames=60)
        for _ in range(6):
            if env.snapshot().dialogue_open:
                break
            env.press("A", hold_frames=8, settle_frames=50)
        s2 = env.snapshot()
        (out_dir / "scene2_oak_dialogue.png").write_bytes(s2.png_bytes)
        scenarios.append(
            {
                "id": "oak_dialogue",
                "title": "Professor Oak Intro Dialogue",
                "goal": "Advance Professor Oak's open dialogue box.",
                "expected": ["A", "B"],
                "wram": s2.to_state_dict(),
                "png_path": str(out_dir / "scene2_oak_dialogue.png"),
            }
        )

        for step in range(110):
            cur = env.snapshot()
            if cur.menu_cursor and step > 8:
                env.press("DOWN", hold_frames=6, settle_frames=25)
                env.press("A", hold_frames=8, settle_frames=60)
                continue
            if cur.map_id == 38 and not cur.dialogue_open and step > 35:
                before_x = cur.x
                env.press("RIGHT", hold_frames=8, settle_frames=32)
                if env.snapshot().x != before_x:
                    env.press("LEFT", hold_frames=8, settle_frames=32)
                    break
            else:
                env.press("A", hold_frames=8, settle_frames=45)

        s3 = env.snapshot()
        (out_dir / "scene3_bedroom_spawn.png").write_bytes(s3.png_bytes)
        scenarios.append(
            {
                "id": "bedroom_spawn",
                "title": "Red's Bedroom 2F (Spawn)",
                "goal": "Walk right and up toward the stairs in the top-right corner of the room.",
                "expected": ["RIGHT", "UP"],
                "wram": s3.to_state_dict(),
                "png_path": str(out_dir / "scene3_bedroom_spawn.png"),
            }
        )

        for _ in range(16):
            cur = env.snapshot()
            if cur.y > 1 and cur.x == 3:
                env.press("RIGHT", hold_frames=10, settle_frames=34)
            elif cur.y > 1:
                env.press("UP", hold_frames=10, settle_frames=34)
            elif cur.x < 6:
                env.press("RIGHT", hold_frames=10, settle_frames=34)
            else:
                break
        s4 = env.snapshot()
        (out_dir / "scene4_bedroom_stairs.png").write_bytes(s4.png_bytes)
        env.save_state(out_dir / "bedroom_stairs.gbstate")
        scenarios.append(
            {
                "id": "bedroom_stairs",
                "title": "Red's Bedroom 2F (Next to Stairs)",
                "goal": "Step onto the stairs directly to your right to go downstairs to 1F.",
                "expected": ["RIGHT"],
                "wram": s4.to_state_dict(),
                "png_path": str(out_dir / "scene4_bedroom_stairs.png"),
            }
        )

        env.press("RIGHT", hold_frames=10, settle_frames=90)
        for btn in ("DOWN", "DOWN", "DOWN", "DOWN", "DOWN", "DOWN", "LEFT", "LEFT", "LEFT", "LEFT", "DOWN"):
            if env.snapshot().map_id == 0:
                break
            env.press(btn, hold_frames=10, settle_frames=35)
        env.tick(50)
        s5 = env.snapshot()
        (out_dir / "scene5_pallet_town.png").write_bytes(s5.png_bytes)
        env.save_state(out_dir / "pallet_town.gbstate")
        scenarios.append(
            {
                "id": "pallet_town",
                "title": "Pallet Town Overworld",
                "goal": "You just exited Red's house in Pallet Town. Walk right or down to move around town toward Professor Oak's Lab and Route 1.",
                "expected": ["RIGHT", "DOWN", "LEFT"],
                "wram": s5.to_state_dict(),
                "png_path": str(out_dir / "scene5_pallet_town.png"),
            }
        )
    finally:
        env.close()
    return scenarios


def run_benchmark(rom_path: Path, out_dir: Path) -> dict[str, Any]:
    scenarios = capture_scenarios(rom_path, out_dir / "scenes")
    client = TokenLabClient()
    s1_models = ["Clef", "d3", "d3-flash"]
    s2_models = ["DeepSeek-V4.1-Flash", "Qwen3.8-27B", "MiniCPM-V-4.7-35B-A3B"]
    results: dict[str, Any] = {"scenarios": [], "system1_summary": {}, "system2_summary": {}}

    try:
        for sc in scenarios:
            png = Path(sc["png_path"]).read_bytes()
            sc_out: dict[str, Any] = {
                "id": sc["id"],
                "title": sc["title"],
                "goal": sc["goal"],
                "expected": sc["expected"],
                "wram": sc["wram"],
                "system1": {},
                "system2": {},
            }
            for mode in ("vision+state", "text-only"):
                for m in s1_models:
                    key = f"{m} ({mode})"
                    dec = client.decide_button(
                        model=m,
                        game_state=sc["wram"],
                        goal=sc["goal"],
                        png_bytes=png if mode == "vision+state" else None,
                    )
                    hit = dec.button in sc["expected"]
                    sc_out["system1"][key] = {
                        "model": m,
                        "mode": mode,
                        "button": dec.button,
                        "hit": hit,
                        "confidence": round(dec.confidence, 4),
                        "latency_ms": dec.latency_ms,
                        "input_tokens": dec.input_tokens,
                        "points_est": round(dec.points_est, 8),
                    }
                    print(
                        f"  S1 {key:26s} | {sc['id']:17s} -> {dec.button:5s} "
                        f"({'OK' if hit else 'MISS'}) conf={dec.confidence:.2f} {dec.latency_ms}ms tok={dec.input_tokens}"
                    )

            for m in s2_models:
                try:
                    plan = client.strategize(
                        model=m,
                        game_state=sc["wram"],
                        recent_actions=[],
                        current_goal=sc["goal"],
                        png_bytes=png,
                    )
                    hit = (plan.recommended_button or "").upper() in sc["expected"]
                    sc_out["system2"][m] = {
                        "observation": plan.observation,
                        "goal": plan.goal,
                        "recommended_button": plan.recommended_button,
                        "hit": hit,
                        "latency_ms": plan.latency_ms,
                        "prompt_tokens": plan.prompt_tokens,
                        "completion_tokens": plan.completion_tokens,
                        "points_cost": plan.points_cost,
                    }
                    print(
                        f"  S2 {m:26s} | {sc['id']:17s} -> {str(plan.recommended_button):5s} "
                        f"({'OK' if hit else 'MISS'}) {plan.latency_ms}ms | {plan.observation[:60]}"
                    )
                except Exception as exc:
                    sc_out["system2"][m] = {"error": str(exc)}
                    print(f"  S2 {m:26s} | {sc['id']:17s} -> ERR: {exc}")

            results["scenarios"].append(sc_out)

        for mode in ("vision+state", "text-only"):
            for m in s1_models:
                key = f"{m} ({mode})"
                rows = [sc["system1"][key] for sc in results["scenarios"]]
                results["system1_summary"][key] = {
                    "model": m,
                    "mode": mode,
                    "accuracy": f"{sum(r['hit'] for r in rows)}/{len(rows)}",
                    "hit_rate": round(sum(r["hit"] for r in rows) / len(rows), 3),
                    "median_ms": int(statistics.median(r["latency_ms"] for r in rows)),
                    "avg_conf": round(sum(r["confidence"] for r in rows) / len(rows), 3),
                    "avg_input_tokens": int(sum(r["input_tokens"] for r in rows) / len(rows)),
                    "total_points_est": round(sum(r["points_est"] for r in rows), 7),
                }

        for m in s2_models:
            rows = [sc["system2"][m] for sc in results["scenarios"] if "error" not in sc["system2"][m]]
            if rows:
                results["system2_summary"][m] = {
                    "completed": f"{len(rows)}/{len(results['scenarios'])}",
                    "accuracy": f"{sum(r['hit'] for r in rows)}/{len(rows)}",
                    "median_ms": int(statistics.median(r["latency_ms"] for r in rows)),
                    "avg_prompt_tokens": int(sum(r["prompt_tokens"] for r in rows) / len(rows)),
                    "total_points_cost": round(sum(r["points_cost"] for r in rows), 7),
                }

        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "benchmark-results.json").write_text(
            json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        return results
    finally:
        client.close()


def main() -> None:
    p = argparse.ArgumentParser(description="Benchmark AMD Token Lab models on Pokemon Yellow scenes")
    p.add_argument("--rom", required=True)
    p.add_argument("--out", default="docs")
    args = p.parse_args()
    run_benchmark(Path(args.rom), Path(args.out))


if __name__ == "__main__":
    main()
