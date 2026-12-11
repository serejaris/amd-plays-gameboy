# AMD Token Lab Plays Game Boy

Autonomous Game Boy Pokémon agent powered **100% by [AMD Token Lab](https://notebooks.amd.com/tokenlab)** (free open models served on AMD Instinct & Radeon GPUs) with a live interactive 3D Game Boy Color telemetry dashboard.

![AMD Token Lab Plays Game Boy Live Dashboard](docs/dashboard-live.png)

## Why This Architecture

Most LLM game harnesses ask a chat model to generate a paragraph of reasoning on every single button press — slow, noisy, and expensive.

AMD Token Lab exposes two complementary endpoints under `https://api.tokenlab.amd.com/v1`:

1. **System 1 — Fast Multimodal Decision Models (`/v1/systemone`):** `d3-flash` (9B), `d3` (27B), and `Clef` (27B). Each model accepts the **160×144 Game Boy frame + structured WRAM state** and returns a calibrated probability distribution over all 7 Game Boy buttons (`UP`, `DOWN`, `LEFT`, `RIGHT`, `A`, `B`, `START`) with **`output_tokens = 0`**.
2. **System 2 — Vision Strategist (`/v1/chat/completions`):** `MiniCPM-V-4.7-35B-A3B`, `DeepSeek-V4.1-Flash`, `Qwen3.8-27B`, or `Gemma-4-31B-IT`. Triggered only when the map changes, a scene stalls, or every `N` steps to inspect the screen and refresh the high-level subgoal.

```text
PyBoy (160x144 PNG + Gen 1 WRAM)
   ├──► System 2 (every N steps / map change / stall): MiniCPM-V-4.7-35B-A3B
   │       └─► concrete subgoal + visual observation
   └──► System 1 (every step): d3-flash / d3 / Clef via /v1/systemone
           └─► calibrated probabilities over 7 buttons (output_tokens = 0)
                   │
                   ▼
        Button press in PyBoy + live 3D Game Boy HUD (localhost:8787)
```

## Head-to-Head Benchmark on AMD Token Lab

Measured live on **2026-12-10** against `https://api.tokenlab.amd.com/v1` across 5 calibrated Pokémon Yellow gameplay scenes (`title_screen`, `oak_dialogue`, `bedroom_spawn`, `bedroom_stairs`, `pallet_town`). Full raw data: [`docs/benchmark-results.json`](docs/benchmark-results.json).

### System 1 (`/v1/systemone`, `output_tokens = 0`)

| Model | Input Mode | Accuracy | Median Latency | Avg Confidence | Avg Input Tokens | Total Cost (5 steps) |
|---|---|---:|---:|---:|---:|---:|
| **`d3-flash`** (9B) | `text-only` | **5/5** | **606 ms** | **0.834** | 304 | `0.0000533 pts` |
| **`d3`** (27B) | `text-only` | **5/5** | **735 ms** | 0.779 | 304 | `0.0000533 pts` |
| **`Clef`** (27B) | `text-only` | **5/5** | 1,190 ms | 0.803 | 370 | `0.0000649 pts` |
| **`d3-flash`** (9B) | `vision+state` | **5/5** | **1,502 ms** | **0.823** | 2,616 | `0.0004578 pts` |
| **`d3`** (27B) | `vision+state` | **5/5** | 2,265 ms | 0.770 | 2,616 | `0.0004578 pts` |
| **`Clef`** (27B) | `vision+state` | **5/5** | 2,595 ms | 0.784 | 2,693 | `0.0004713 pts` |

### System 2 Vision Strategists (`/v1/chat/completions`, `max_tokens = 220`)

| Model | Accuracy | Median Latency | Avg Prompt Tokens | Total Cost (5 calls) | Real-Time Behavior |
|---|---:|---:|---:|---:|---|
| **`MiniCPM-V-4.7-35B-A3B`** | **5/5** | **1,439 ms** | 285 | **`0.0000644 pts`** | Clean JSON + accurate spatial grounding on every scene |
| `DeepSeek-V4.1-Flash` | 2/5 | 7,009 ms | 433 | `0.0011091 pts` | Exhausted the `220`-token cap inside `reasoning_content` on 3 spatial scenes (needs `max_tokens >= 800`) |
| `Qwen3.8-27B` | 1/5 | 7,434 ms | 317 | `0.0001321 pts` | Same reasoning-budget truncation under tight `max_tokens = 220` |

### Practical Takeaways

- **All three `/v1/systemone` models accept native Game Boy PNG frames directly** and return calibrated probabilities with zero output tokens.
- **`d3-flash` + `MiniCPM-V-4.7-35B-A3B`** is the strongest real-time pair on AMD Token Lab: `100%` accuracy across all 5 test scenes, `~0.6–1.5 s` latency, and **tens to hundreds of thousands of turns inside the free 5.000-point Token Lab tier**.
- **Watch out for reasoning-budget starvation on thinking VLMs:** when using `DeepSeek-V4.1-Flash` or `Qwen3.8-27B` for structured JSON control loops, set `max_tokens >= 800` so reasoning tokens do not clip the final JSON payload.

## Quickstart

1. Join the [AMD AI Developer Program](https://developer.amd.com/ai-developer-program/) and grab a free API key in [AMD Token Lab](https://notebooks.amd.com/tokenlab).
2. Install and run with your own legally obtained Game Boy ROM (`.gb` / `.gbc` — **no ROM files are included in this repository**):

```bash
uv venv && source .venv/bin/activate
uv pip install -e .

export AMD_TOKENLAB_API_KEY="tl-..."

# Run live autonomous play + 3D Game Boy dashboard at http://127.0.0.1:8787
amd-gameboy --rom /path/to/your-rom.gb --s1 d3-flash --s2 MiniCPM-V-4.7-35B-A3B --steps 50 --hold

# Reproduce the 6-model head-to-head benchmark
amd-gameboy-bench --rom /path/to/your-rom.gb --out ./bench-out
```

Auto-detects both **Pokémon Red/Blue** and **Pokémon Yellow** Gen 1 WRAM offsets from the cartridge header (`pyboy.cartridge_title`).

## Next Steps

- Connect **AMD Instinct MI300X** (`AMD Developer Cloud`) for self-hosted `vLLM` + `Kimi K3.1 Pro` / `Qwen3` strategist runs.
- Add MCP tool wrappers so coding agents (`OpenCode`, `Hermes Agent`, `Claude Code`) can inspect live Game Boy state and intervene directly via AMD Token Lab.

## License

MIT — built by [Sereja Ris](https://github.com/serejaris) (`Personal Corp`).
