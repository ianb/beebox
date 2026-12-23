"""Count which options boxes chose and which old formats they still hold.

Same use and rules as collect-box-usage.py: reads only, prints one JSON object
of counts. Every key is a name written in this file or in the public code, so
no box, path, title or person can appear.
"""
import collections
import glob
import json
import os
import re
import sys

MODE = sys.argv[1] if len(sys.argv) > 1 else "server"
SKIP = {".git", "node_modules", "_tmp", "dist"}
THEMES = set("plain spectrum paper post-it candy letter-set bloom ribbon deck night-atlas rose-trellis gold-thread goldfish doodlebit phosphor overprint posy tempest veil gilt".split())
RUNTIMES = {"p5js", "three", "d3", "dapple"}
VOICES = set("alloy ash ballad cedar coral echo fable marin nova onyx sage shimmer verse".split())
MODEL = re.compile(r'"model"\s*:\s*"((?:claude|glm|gpt)-[a-z0-9.\-]{1,30}|[a-z\-]+/[a-z0-9.\-]{1,40})"')
FLAGS = {
    "triage --engine jev": re.compile(r"bbx\s+triage\b[^\n\"]{0,80}--engine[ =]jev"),
    "triage --engine agent": re.compile(r"bbx\s+triage\b[^\n\"]{0,80}--engine[ =]agent"),
    "triage, no engine named": re.compile(r"bbx\s+triage\b(?![^\n\"]{0,80}--engine)"),
    "validate --canonical": re.compile(r"bbx\s+validate\b[^\n\"]{0,80}--canonical"),
    "validate --fix": re.compile(r"bbx\s+validate\b[^\n\"]{0,80}--fix"),
    "chat retranscribe --service": re.compile(r"retranscribe\b[^\n\"]{0,80}--service"),
    "schedule tag written": re.compile(r"<schedule[ >]"),
}
TEXT = {
    "view: link": re.compile(r"\]\(view:"),
    "[imageN] token": re.compile(r"\[image\d+\]"),
    "XML-era card body": re.compile(r"^\s*<[a-z-]+[ >]"),
}

n = collections.defaultdict(collections.Counter)
in_boxes = collections.defaultdict(set)


def hit(group, key, box, by=1):
    n[group][key] += by
    in_boxes[(group, key)].add(box)


def box_dirs():
    if MODE == "local":
        return [(b, None) for b in sys.argv[2:]]
    return [(b, os.path.dirname(b)) for b in sorted(glob.glob("/var/lib/beebox/*/box"))]


def field(head, name):
    m = re.search(rf"^{name}:[ \t]*[\"']?([A-Za-z0-9_\-/.]+)", head, re.M)
    return m.group(1) if m else None


def scan_card(box, path, name):
    with open(path, errors="replace") as f:
        text = f.read(400_000)
    parts = name.split(".")
    kind = parts[-2] if len(parts) > 2 else "?"
    end = text.find("\n---", 4) if text.startswith("---") else -1
    head = text[:end] if end > 0 else ""
    for m in re.finditer(r"^(system-theme|theme):[ \t]*(\S*)((?:\n[ \t]+.*){0,8})", head, re.M):
        for word in set(re.findall(r"[a-z0-9\-]+", m.group(2) + m.group(3))) & THEMES:
            hit(m.group(1), word, box)
    if kind == "figure" and (field(head, "runtime") in RUNTIMES):
        hit("figure runtime", field(head, "runtime"), box)
    if kind == "personality":
        m = re.search(r"^speaking-voice:.*(?:\n[ \t]+.*){0,8}", head, re.M)
        words = set(re.findall(r"[a-z]+", m.group(0))) & VOICES if m else set()
        hit("speaking voice", ",".join(sorted(words)) or "none or another", box)
    for key, rx in TEXT.items():
        if key != "XML-era card body" or end < 0:
            if rx.search(text):
                hit("old format in cards", key, box)
    if kind == "feedback" and re.search(r"audio", head):
        hit("old format in cards", "feedback card with audio", box)


def scan_config(box, path):
    base = os.path.basename(path)
    if path.endswith(".secret.json") or ".secret." in base:
        if "/connectors/" in path:
            hit("old files", "connectors/*.secret.json", box)
        return
    if base == "box.json":
        with open(path) as f:
            chrome = (json.load(f).get("presentation") or {}).get("chrome") or {}
        name = chrome.get("name") if isinstance(chrome, dict) else chrome
        hit("box theme", name if name in THEMES else "none set", box)
    if base == "google-drive.json":
        try:
            with open(path) as f:
                value = json.load(f)
        except ValueError:
            return
        if isinstance(value, dict) and value.get("folders"):
            hit("old files", "google-drive.json folders", box)


for box, home in box_dirs():
    for root, dirs, files in os.walk(box):
        dirs[:] = [d for d in dirs if d not in SKIP and d != ".beebox"]
        for name in files:
            path = os.path.join(root, name)
            if name in ("CLAUDE.md", "CLAUDE_SCANS.md") and not os.path.islink(path):
                hit("old files", name, box)
            if os.path.islink(path):
                continue
            if name.endswith(".card"):
                scan_card(box, path, name)
            elif "/_config/" in path and name.endswith(".json"):
                scan_config(box, path)
            elif "/schemas/" in path and name.endswith((".ts", ".tsx")):
                with open(path, errors="replace") as f:
                    if re.search(r"\bsubmissions\b", f.read()):
                        hit("box code", "schema declares submissions", box)
    if home is None:
        continue
    for pattern in (".claude/projects/*/*.jsonl", ".codex/sessions/*/*/*/*.jsonl"):
        for path in glob.glob(os.path.join(home, pattern)):
            models = set()
            with open(path, errors="replace") as f:
                for line in f:
                    models.update(MODEL.findall(line))
                    if "bbx" in line or "<schedule" in line:
                        for key, rx in FLAGS.items():
                            if rx.search(line):
                                hit("transcript lines", key, box)
            for model in models:
                hit("sessions by model", model, box)

print(json.dumps({g: {k: {"n": v, "boxes": len(in_boxes[(g, k)])} for k, v in c.most_common()} for g, c in n.items()}, indent=1))
