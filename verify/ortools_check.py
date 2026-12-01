"""Verdicts from the ortools-solver prototype (prototypes/ortools), which shares
no code with the app's solver. Reads a JSON list of plain patterns
{id, main, gap} on stdin and prints one JSON line per pattern."""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent.parent / "prototypes" / "ortools"))

try:
    from model import solve
    from parser import Pattern
except ImportError as error:
    print(f"cannot load the prototype or OR-Tools: {error}", file=sys.stderr)
    sys.exit(3)

LIMIT_S = 60.0

for item in json.load(sys.stdin):
    painted = list(dict.fromkeys(c for row in item["main"] + item["gap"] for c in row))
    pattern = Pattern(item["id"], "", painted, item["main"], item["gap"])
    try:
        result = solve(pattern, time_limit=LIMIT_S, prefer_matching_ends=False)
        line = {"id": item["id"], "verdict": result.verdict, "seconds": result.seconds}
    except Exception as error:  # reported as a disagreement, never dropped
        line = {"id": item["id"], "verdict": f"crash: {error}", "seconds": 0}
    print(json.dumps(line), flush=True)
