from __future__ import annotations

import hashlib
import io
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pyboy import PyBoy

W_IS_IN_BATTLE = 0xD057
W_PLAYER_FACING = 0xC109
W_TILE_MAP = 0xC3A0
W_TILE_MAP_LEN = 360
W_CUR_MAP = 0xD35E
W_Y_COORD = 0xD361
W_X_COORD = 0xD362
W_BADGES = 0xD356
W_PARTY_COUNT = 0xD163
W_JOY_IGNORE = 0xCD6B

TILE_TEXTBOX_BORDER = 0x7C
TILE_MENU_CURSOR = 0xED
TILE_TEXT_WAITING = 0xEE

FACING = {0x0: "down", 0x4: "up", 0x8: "left", 0xC: "right"}

MAP_NAMES = {
    0: "Pallet Town",
    1: "Viridian City",
    2: "Pewter City",
    12: "Route 1",
    13: "Route 2",
    37: "Red's House 1F",
    38: "Red's House 2F",
    39: "Blue's House",
    40: "Professor Oak's Lab",
    41: "Viridian Pokecenter",
    42: "Viridian Mart",
}

BUTTON_MAP = {
    "UP": "up",
    "DOWN": "down",
    "LEFT": "left",
    "RIGHT": "right",
    "A": "a",
    "B": "b",
    "START": "start",
    "SELECT": "select",
}


@dataclass
class GameSnapshot:
    step: int
    frame_hash: str
    map_id: int
    map_name: str
    x: int
    y: int
    facing: str
    in_battle: int
    party_count: int
    badges: int
    dialogue_open: bool
    menu_cursor: bool
    waiting_input: bool
    png_bytes: bytes

    def to_state_dict(self) -> dict[str, Any]:
        scene = "overworld"
        if self.in_battle > 0:
            scene = "wild_battle" if self.in_battle == 1 else "trainer_battle"
        elif self.dialogue_open:
            scene = "dialogue_or_menu"
        elif self.map_id == 0 and self.x == 0 and self.y == 0 and self.party_count == 0:
            scene = "title_or_intro"
        return {
            "scene": scene,
            "map_id": self.map_id,
            "map_name": self.map_name,
            "pos": [self.x, self.y],
            "facing": self.facing,
            "in_battle": self.in_battle,
            "party_count": self.party_count,
            "badges": self.badges,
            "dialogue_open": self.dialogue_open,
            "menu_cursor": self.menu_cursor,
            "text_waiting_arrow": self.waiting_input,
        }


class GameBoyEnv:
    def __init__(self, rom_path: str | Path, speed: int = 0) -> None:
        self.rom_path = Path(rom_path)
        self.pyboy = PyBoy(str(self.rom_path), window="null")
        self.pyboy.set_emulation_speed(speed)
        self.step_count = 0
        raw_title = self.pyboy.cartridge_title
        title = (raw_title() if callable(raw_title) else str(raw_title or "")).upper()
        self.is_yellow = "YELLOW" in title
        self._shift = -1 if self.is_yellow else 0

    def close(self) -> None:
        self.pyboy.stop(save=False)

    def tick(self, frames: int = 1) -> None:
        for _ in range(frames):
            self.pyboy.tick()

    def press(self, button: str, hold_frames: int = 8, settle_frames: int = 36) -> None:
        key = BUTTON_MAP.get(button.upper())
        if not key:
            raise ValueError(f"Unsupported button: {button}")
        self.pyboy.button(key, delay=hold_frames)
        self.tick(hold_frames + settle_frames)
        self.step_count += 1

    def save_state(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as f:
            self.pyboy.save_state(f)

    def load_state(self, path: Path) -> None:
        with path.open("rb") as f:
            self.pyboy.load_state(f)

    def capture_png(self) -> bytes:
        buf = io.BytesIO()
        self.pyboy.screen.image.save(buf, format="PNG")
        return buf.getvalue()

    def snapshot(self) -> GameSnapshot:
        mem = self.pyboy.memory
        sh = self._shift
        map_id = int(mem[W_CUR_MAP + sh])
        y = int(mem[W_Y_COORD + sh])
        x = int(mem[W_X_COORD + sh])
        facing = FACING.get(int(mem[W_PLAYER_FACING]), "down")
        in_battle = int(mem[W_IS_IN_BATTLE + sh])
        party_count = int(mem[W_PARTY_COUNT + sh])
        if party_count > 6:
            party_count = 0
        badges = bin(int(mem[W_BADGES + sh])).count("1")
        tiles = bytes(mem[W_TILE_MAP : W_TILE_MAP + W_TILE_MAP_LEN])
        dialogue_open = TILE_TEXTBOX_BORDER in tiles
        menu_cursor = TILE_MENU_CURSOR in tiles
        waiting_input = TILE_TEXT_WAITING in tiles
        png = self.capture_png()
        return GameSnapshot(
            step=self.step_count,
            frame_hash=hashlib.sha1(png).hexdigest()[:10],
            map_id=map_id,
            map_name=MAP_NAMES.get(map_id, f"Map #{map_id}"),
            x=x,
            y=y,
            facing=facing,
            in_battle=in_battle,
            party_count=party_count,
            badges=badges,
            dialogue_open=dialogue_open,
            menu_cursor=menu_cursor,
            waiting_input=waiting_input,
            png_bytes=png,
        )
