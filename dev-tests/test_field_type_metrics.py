"""The list of metrics the sidebar says use the field type (frontend/src/utils/fieldType.ts) is the one the backend really passes the field type to.

No server: reads the TypeScript constant and the AST of `_dispatch_metric` (a branch passes it when its call has a `diffuse=` or `soundfield=` argument).
Run from backend/ with the backend venv.
"""
import ast
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail) if detail != "" else ""))
    if not ok:
        fails.append(name)


ts = open(os.path.join(HERE, "..", "frontend", "src", "utils", "fieldType.ts"), encoding="utf-8").read()
block = re.search(r"FIELD_TYPE_METRICS[^=]*=\s*\[(.*?)\]", ts, re.S).group(1)
listed = set(re.findall(r"'([a-z0-9_]+)'", block))

src = open(os.path.join(HERE, "..", "backend", "services", "audio_service.py"), encoding="utf-8").read()
fn = next(n for n in ast.walk(ast.parse(src)) if isinstance(n, ast.FunctionDef) and n.name == "_dispatch_metric")
uses, all_keys = set(), set()
for node in fn.body:
    if not isinstance(node, ast.If):
        continue
    keys = {c.value for c in ast.walk(node.test) if isinstance(c, ast.Constant) and isinstance(c.value, str)}
    passes = any(isinstance(k, ast.keyword) and k.arg in ("diffuse", "soundfield") for c in ast.walk(node) if isinstance(c, ast.Call) for k in c.keywords)
    all_keys |= keys
    if passes:
        uses |= keys

check("the dispatcher was read (18 metrics found)", len(all_keys) == 18, sorted(all_keys))
check("the sidebar list = the metrics whose calculation receives the field type", listed == uses, {"only in the list": sorted(listed - uses), "only in the backend": sorted(uses - listed)})
print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
