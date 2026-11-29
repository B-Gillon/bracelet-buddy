"""Write the Python solver's answers, the "golden file" for utils/solver's tests.

Output goes to prototypes/ortools/data/ (ignored by git: it is real pattern data).
Run from this folder:  python golden.py
"""
import json
from dataclasses import asdict
from pathlib import Path

from explain import end_notice
from lattice import is_complete
from model import solve
from parser import load_export

DATA = Path(__file__).resolve().parent / "data"


def main() -> None:
    patterns = [p for p in load_export() if is_complete(p)]
    verdicts = {p.display_number: solve(p, prefer_matching_ends=False).verdict for p in patterns}
    golden = {
        "rules": "new",
        "boundary": ["none", "none"],
        "palette": "painted",
        "verdicts": verdicts,
        "notices": {
            p.display_number: bool(end_notice(p)["applies"])
            for p in patterns
            if verdicts[p.display_number] == "valid"
        },
    }
    (DATA / "golden.json").write_text(json.dumps(golden, indent=1), encoding="utf-8")
    (DATA / "golden-patterns.json").write_text(json.dumps([asdict(p) for p in patterns]), encoding="utf-8")
    print(len(patterns), "patterns written")


if __name__ == "__main__":
    main()
