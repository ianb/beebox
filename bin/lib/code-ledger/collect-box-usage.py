"""Count what boxes use, as aggregates. Reads only; prints one JSON object.

    ssh <server> 'nice -n 19 python3 -' < collect-box-usage.py server
    python3 -I collect-box-usage.py local <box>...

The output names no box, path, title or person. Counts by box are lists sorted
by size, so a box cannot be recognized by its position.
"""
import collections
import datetime
import glob
import gzip
import json
import os
import re
import sys

MODE = sys.argv[1] if len(sys.argv) > 1 else "server"
SKIP = {".git", "node_modules", ".beebox", "_tmp", "dist"}
VERB = re.compile(r"(?:^|[\s;&|(/])bbx\s+((?:engine\s+)?[a-z][a-z-]+)(?:\s+([a-z][a-z-]+))?")


def boxes():
    if MODE == "local":
        return [(b, os.path.expanduser("~")) for b in sys.argv[2:]]
    return [(b, os.path.dirname(b)) for b in sorted(glob.glob("/var/lib/beebox/*/box"))]


def cards(box):
    """Card type -> [count, newest mtime day]."""
    found = {}
    for root, dirs, files in os.walk(box):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for name in files:
            if not name.endswith(".card"):
                continue
            parts = name.split(".")
            # A singleton such as `nav.card` is named by its type alone.
            kind = parts[-2]
            day = datetime.date.fromtimestamp(os.lstat(os.path.join(root, name)).st_mtime).isoformat()
            entry = found.setdefault(kind, [0, ""])
            entry[0] += 1
            entry[1] = max(entry[1], day)
    return found


def walk_tools(value):
    """Shell commands an agent ran, from a transcript line of any engine."""
    if isinstance(value, dict):
        command = value.get("command", value.get("cmd"))
        if isinstance(command, str):
            yield command
        elif isinstance(command, list):
            yield " ".join(str(x) for x in command)
        for child in value.values():
            yield from walk_tools(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk_tools(child)


def transcripts(box, home):
    verbs, tags, models = collections.Counter(), collections.Counter(), collections.Counter()
    oldest, files = "", 0
    roots = [home + "/.claude/projects", home + "/.codex/sessions"]
    if MODE == "local":
        roots = [home + "/.claude/projects/" + re.sub(r"[^A-Za-z0-9]", "-", box)]
    for path in (p for r in roots for p in glob.glob(r + "/**/*.jsonl", recursive=True)):
        files += 1
        with open(path, encoding="utf-8", errors="replace") as handle:
            for line in handle:
                if not oldest or files:
                    m = re.search(r'"timestamp":"(\d{4}-\d\d-\d\d)', line[-400:] + line[:400])
                    if m and (not oldest or m.group(1) < oldest):
                        oldest = m.group(1)
                if '"model":"' in line:
                    m = re.search(r'"model":"([^"]+)"', line)
                    models[m.group(1)] += 1
                if '"type":"user"' in line and "tool_result" not in line:
                    for tag in set(re.findall(r"<(voice|speech|capture|upload|typed|quick-chat|browser|scan|commentary)[ >]", line)):
                        tags[tag] += 1
                if "bbx" not in line or not ("tool_use" in line or "function_call" in line or "exec" in line):
                    continue
                try:
                    parsed = json.loads(line)
                except ValueError:
                    continue
                for command in walk_tools(parsed):
                    for verb, sub in VERB.findall(command):
                        verbs[verb] += 1
                        if sub:
                            verbs[verb + " " + sub] += 1
    return {"verbs": verbs, "tags": tags, "models": models, "files": files, "oldest": oldest}


def access():
    """Requests that succeeded, by tRPC procedure and by route shape."""
    calls, routes, days = collections.Counter(), collections.Counter(), set()
    last = {}
    for path in glob.glob("/var/log/nginx/access.log*"):
        opener = gzip.open if path.endswith(".gz") else open
        with opener(path, "rt", errors="replace") as handle:
            for line in handle:
                m = re.search(r'\[(\d\d)/(\w{3})/(\d{4}).*?\] "([A-Z]+) (\S+) [^"]*" (\d{3})', line)
                if not m or m.group(6)[0] not in "123":
                    continue
                day = datetime.datetime.strptime(" ".join(m.group(1, 2, 3)), "%d %b %Y").date().isoformat()
                days.add(day)
                url = m.group(5).split("?")[0].split("/")
                if len(url) < 3:
                    continue
                if url[2] == "api" and len(url) > 4 and url[3] == "trpc":
                    for name in url[4].split(","):
                        if re.fullmatch(r"[A-Za-z]+(\.[A-Za-z]+)+", name):
                            calls[name] += 1
                            last[name] = max(last.get(name, ""), day)
                elif url[2] == "api" and len(url) > 3:
                    part = url[4] if len(url) > 4 and url[3] in ("chat", "browser", "scan", "capture", "bulk", "pairing", "cards", "secrets", "push", "actions", "figure") else ""
                    routes[m.group(4) + " " + "/".join(x for x in (url[3], part) if x)] += 1
                elif re.fullmatch(r"[a-z-]+", url[2]) and m.group(4) == "GET":
                    routes["page " + url[2]] += 1
    return {"calls": calls, "last": last, "routes": routes, "first": min(days, default=""), "until": max(days, default="")}


def settings(box):
    """Values of settings that hold an option, never free text."""
    out = {}
    config = {}
    for path in glob.glob(box + "/_config/*.json"):
        if ".secret." not in path:
            config[os.path.basename(path)[:-5]] = json.load(open(path))

    def visit(value, key):
        if isinstance(value, dict):
            for k, v in value.items():
                if k not in ("allowedEmails", "publicUrl", "name", "title"):
                    visit(v, key + "." + k if key else k)
        elif isinstance(value, bool) or (isinstance(value, str) and re.fullmatch(r"[a-z0-9][a-z0-9./:_-]{0,40}", value)):
            out[key] = value
    visit(config, "")
    return out


def count_lines(path, field):
    seen = collections.Counter()
    if not os.path.exists(path):
        return seen
    for line in open(path, errors="replace"):
        try:
            value = json.loads(line).get(field)
        except (ValueError, AttributeError):
            continue
        if isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9_.:-]{0,40}", value):
            seen[value] += 1
    return seen


def merge(maps):
    joined = collections.defaultdict(list)
    for one in maps:
        for key, value in one.items():
            joined[key].append(value)
    return {k: sorted(v, reverse=True) if all(isinstance(x, int) for x in v) else sorted(map(str, v)) for k, v in sorted(joined.items())}


def main():
    per = []
    for box, home in boxes():
        kinds = cards(box)
        talk = transcripts(box, home)
        per.append({
            "cards": {k: v[0] for k, v in kinds.items()},
            "cardsLast": {k: v[1] for k, v in kinds.items()},
            "settings": settings(box),
            "kinds": count_lines(box + "/.beebox/notifications.jsonl", "kind"),
            "scheduler": count_lines(box + "/.beebox/scheduler.jsonl", "event"),
            "activity": count_lines(box + "/.beebox/activity.jsonl", "kind"),
            "state": {n: 1 for n in os.listdir(box + "/.beebox")} if os.path.isdir(box + "/.beebox") else {},
            "ownCode": {d: 1 for d in ("schemas", "views", "tricks", "figures", "scripts") if os.path.isdir(box + "/src/" + d) and os.listdir(box + "/src/" + d)},
            **{k: talk[k] for k in ("verbs", "tags", "models")},
            "span": {"transcripts": talk["files"], "since": talk["oldest"]},
        })
    keys = per[0].keys() if per else []
    out = {"boxes": len(per), **{k: merge([p[k] for p in per]) for k in keys}}
    if MODE == "server":
        out["access"] = access()
    print(json.dumps(out))


main()
