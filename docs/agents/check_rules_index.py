#!/usr/bin/env python3
"""檢查 RULES_INDEX.yml：出處的檔案與標題還在不在、欄位對不對、編號有沒有重複。

用法（在程式庫任何位置都可以跑，只用 Python 標準函式庫，不連網、不寫檔）：
  python3 -B docs/agents/check_rules_index.py              檢查同資料夾的 RULES_INDEX.yml
  python3 -B docs/agents/check_rules_index.py --selfcheck  用臨時的假資料測檢查程式自己

RULES_INDEX.yml 只能用 YAML 的一小部分，看不懂的行一律報錯，不會跳過：
  - 最外層依序是 version、rules、conflicts；沒有衝突時寫 conflicts: []
  - 每一筆是「  - id: X」開頭，其他欄位縮排四格，一個欄位一行
  - 文字一律用雙引號（跳脫寫法同 JSON）；編號、domain、who_decides、conflict 不加引號
  - 註解只能獨立一行、從第一格開始
規則和某組衝突有關時，用 conflict 指到那組的編號；只寫其中一邊而不標，等於替人選邊。
出處寫成「檔案路徑 § 標題文字」：標題不含前面的 #，必須和 Markdown 原文完全相同，且在該檔只出現一次。
"""
import json
import re
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
INDEX_NAME = "RULES_INDEX.yml"
DOMAINS = {"governance", "security", "monitoring", "release", "data"}
DECIDERS = {"agent", "second-vendor", "owner"}
SECTIONS = {
    "rules": (("id", "domain", "when", "do", "never", "who_decides", "source", "conflict"), {"never", "conflict"}, ("source",)),
    "conflicts": (("id", "topic", "a_source", "a_says", "b_source", "b_says"), set(), ("a_source", "b_source")),
}
PLAIN_FIELDS = {"id", "domain", "who_decides", "conflict"}
ID_RE = re.compile(r"[A-Z]+-[0-9]{3}")
PLAIN_RE = re.compile(r"[A-Za-z][A-Za-z0-9-]*")
FIELD_RE = re.compile(r"(  - |    )([a-z_]+): (\S.*)")
HEADING_RE = re.compile(r" {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*")
FENCE_RE = re.compile(r" {0,3}(`{3,}|~{3,})(.*)")
SEPARATOR = " § "


def parse(text):
    """回傳 (資料, 錯誤)。任何看不懂的行都是錯誤。"""
    data, errors, section, item = {}, [], None, None
    for number, line in enumerate(text.split("\n"), 1):
        if line == "" or line.startswith("#"):
            continue

        def bad(why):
            errors.append(f"第 {number} 行：{why}")

        if any(ord(ch) < 32 or ord(ch) in (0x7F, 0x85, 0x2028, 0x2029, 0xFEFF) for ch in line):
            bad("有 Tab 或看不見的控制字元")
            continue
        if line != line.rstrip():
            bad("行尾有多餘空白")
            continue
        if not line.startswith(" "):
            section = item = None
            key = line.split(":", 1)[0]
            if key in data:
                bad(f"{key} 重複")
            elif line == "version: 1":
                data["version"] = 1
            elif line in ("rules:", "conflicts:"):
                data[key], section = [], key
            elif line == "conflicts: []":
                data[key] = []
            else:
                bad("看不懂的最外層內容")
            continue
        match = FIELD_RE.fullmatch(line)
        if not match or section is None:
            bad("看不懂的格式")
            continue
        lead, key, raw = match.groups()
        if lead == "  - ":
            item = {}
            data[section].append(item)
            if key != "id":
                bad("每一筆的第一個欄位必須是 id")
        elif item is None:
            bad("欄位不屬於任何一筆")
            continue
        if key not in SECTIONS[section][0]:
            bad(f"不認得的欄位 {key}")
            continue
        if key in item:
            bad(f"欄位 {key} 重複")
            continue
        item[key] = None  # 值有錯也記住欄位出現過，避免同一個錯報兩次
        if key in PLAIN_FIELDS:
            if PLAIN_RE.fullmatch(raw):
                item[key] = raw
            else:
                bad(f"{key} 只能是英數與連字號，不加引號")
            continue
        try:
            value = json.loads(raw) if raw.startswith('"') else None
        except ValueError:
            value = None
        if not isinstance(value, str):
            bad(f"{key} 必須是一行、用雙引號包住的文字")
        elif not value.strip():
            bad(f"{key} 是空的")
        elif re.search(r"[\x00-\x1f]", value):
            bad(f"{key} 不能換行或含控制字元")
        else:
            item[key] = value
    for key in ("version", "rules", "conflicts"):
        if key not in data:
            errors.append(f"缺少最外層的 {key}")
    if list(data) != [key for key in ("version", "rules", "conflicts") if key in data]:
        errors.append("最外層順序必須是 version、rules、conflicts")
    if data.get("rules") == []:
        errors.append("rules 是空的")
    if data.get("conflicts") == [] and "conflicts: []" not in text.split("\n"):
        errors.append("沒有衝突時要寫 conflicts: []，只寫 conflicts: 在 YAML 裡是空值")
    return data, errors


def headings(text):
    """列出 Markdown 標題文字，跳過程式碼區塊裡的 # 行。"""
    found, fence = [], None
    for line in text.splitlines():
        mark = FENCE_RE.fullmatch(line)
        if fence:
            if mark and mark[1][0] == fence[0] and len(mark[1]) >= len(fence) and not mark[2].strip():
                fence = None
            continue
        if mark and not (mark[1][0] == "`" and "`" in mark[2]):
            fence = mark[1]
            continue
        title = HEADING_RE.fullmatch(line)
        if title:
            found.append(title[1])
    return found


def check_source(root, value, cache):
    path, separator, title = value.partition(SEPARATOR)
    if not separator or not path.strip() or not title.strip():
        return f"出處要寫成「檔案路徑{SEPARATOR}標題」：{value}"
    target = (root / path).resolve()
    if path.startswith("/") or ".." in Path(path).parts or root not in target.parents:
        return f"出處必須是本庫裡的相對路徑：{path}"
    if not target.is_file():
        return f"檔案不存在：{path}"
    if path not in cache:
        cache[path] = headings(target.read_text(encoding="utf-8"))
    count = cache[path].count(title)
    if count != 1:
        return f"{path} 裡{'找不到標題' if count == 0 else f'有 {count} 個同名標題'}：{title}"
    return None


def check(index, root):
    """回傳 (錯誤清單, 規則數, 衝突數)。"""
    try:
        text = Path(index).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return [f"讀不到索引：{type(exc).__name__}"], 0, 0
    data, errors = parse(text)
    root, seen, cache = Path(root).resolve(), set(), {}
    for section, (fields, optional, sources) in SECTIONS.items():
        for item in data.get(section, []):
            name = item.get("id") or f"{section} 裡沒有編號的一筆"
            errors += [f"{name}：缺少 {field}" for field in fields if field not in item and field not in optional]
            if item.get("id"):
                if not ID_RE.fullmatch(name):
                    errors.append(f"{name}：編號格式要像 GOV-001")
                if name in seen:
                    errors.append(f"{name}：編號重複")
                seen.add(name)
            for field, allowed in (("domain", DOMAINS), ("who_decides", DECIDERS)):
                if item.get(field) and item[field] not in allowed:
                    errors.append(f"{name}：{field} 只能是 {'、'.join(sorted(allowed))}")
            for field in sources:
                problem = check_source(root, item[field], cache) if item.get(field) else None
                if problem:
                    errors.append(f"{name}：{problem}")
            if section == "conflicts" and item.get("a_source") and item["a_source"] == item.get("b_source"):
                errors.append(f"{name}：衝突的兩個出處不能相同")
    known = {item.get("id") for item in data.get("conflicts", [])}
    for item in data.get("rules", []):
        if item.get("conflict") and item["conflict"] not in known:
            errors.append(f"{item.get('id')}：conflict 指到不存在的 {item['conflict']}")
    return errors, len(data.get("rules", [])), len(data.get("conflicts", []))


GOOD = """# 說明
version: 1

rules:
  - id: GOV-001
    domain: governance
    when: "要改 \\"規則\\" 時：先看 # 這裡"
    do: "照做"
    never: "不要跳過"
    who_decides: agent
    source: "docs/a.md § 一、標題 `x`"
  - id: SEC-001
    domain: security
    when: "發現漏洞"
    do: "私下通報"
    who_decides: owner
    source: "docs/a.md § 第二節 § 之二"
    conflict: CON-001

conflicts:
  - id: CON-001
    topic: "天數"
    a_source: "docs/a.md § 一、標題 `x`"
    a_says: "三天"
    b_source: "b.md § 天數"
    b_says: "七天"
"""
DOC_A = "# 甲\n## 一、標題 `x`\n```bash\n# 只是註解\n```\n### 第二節 § 之二 ##\n## 重複\n## 重複\n"
# (名稱, 要換掉的字, 換成什麼, 錯誤訊息裡一定要有的字)
FAILING = [
    ("檔案不見", "docs/a.md § 一、標題 `x`\"\n  - id", "docs/no.md § 一、標題 `x`\"\n  - id", "檔案不存在"),
    ("標題不見", "§ 第二節 § 之二", "§ 第三節", "找不到標題"),
    ("標題只差一字", "一、標題 `x`\"\n  - id", "一、標題 x\"\n  - id", "找不到標題"),
    ("標題在程式碼區塊", "§ 第二節 § 之二", "§ 只是註解", "找不到標題"),
    ("同名標題", "§ 第二節 § 之二", "§ 重複", "2 個同名標題"),
    ("衝突的檔案不見", "b.md § 天數", "c.md § 天數", "CON-001：檔案不存在"),
    ("衝突的標題不見", "b.md § 天數", "b.md § 日數", "CON-001：b.md 裡找不到標題"),
    ("衝突兩邊相同", "b.md § 天數", "docs/a.md § 一、標題 `x`", "不能相同"),
    ("出處缺標題", "b.md § 天數", "b.md", "出處要寫成"),
    ("出處跑到庫外", "b.md § 天數", "../b.md § 天數", "相對路徑"),
    ("domain 錯", "domain: security", "domain: safety", "domain 只能是"),
    ("who_decides 錯", "who_decides: owner", "who_decides: boss", "who_decides 只能是"),
    ("缺必填", "    do: \"私下通報\"\n", "", "SEC-001：缺少 do"),
    ("衝突缺必填", "    b_says: \"七天\"\n", "", "CON-001：缺少 b_says"),
    ("必填是空的", "do: \"照做\"", "do: \" \"", "do 是空的"),
    ("編號重複", "id: SEC-001", "id: GOV-001", "編號重複"),
    ("規則與衝突編號重複", "id: CON-001", "id: GOV-001", "編號重複"),
    ("conflict 指錯", "conflict: CON-001", "conflict: CON-009", "指到不存在的 CON-009"),
    ("編號格式", "id: SEC-001", "id: sec-1", "編號格式"),
    ("欄位重複", "    do: \"照做\"\n", "    do: \"照做\"\n    do: \"再做\"\n", "欄位 do 重複"),
    ("不認得的欄位", "never:", "nevr:", "不認得的欄位"),
    ("沒加引號", "do: \"照做\"", "do: 照做", "雙引號"),
    ("引號後有註解", "do: \"照做\"", "do: \"照做\" # 註解", "雙引號"),
    ("引號沒關", "do: \"照做\"", "do: \"照做", "雙引號"),
    ("多行文字", "do: \"照做\"", "do: |", "雙引號"),
    ("縮排錯", "    do: \"照做\"", "     do: \"照做\"", "看不懂的格式"),
    ("用 Tab", "    do: \"照做\"", "\tdo: \"照做\"", "Tab"),
    ("多出來的行", "    do: \"照做\"", "    隨便一行\n    do: \"照做\"", "看不懂的格式"),
    ("最外層多一段", "version: 1", "version: 1\nextra: 1", "看不懂的最外層"),
    ("版本不對", "version: 1", "version: 2", "缺少最外層的 version"),
    ("缺衝突段", GOOD[GOOD.index("conflicts:"):], "", "缺少最外層的 conflicts"),
    ("沒有規則", GOOD[GOOD.index("  - id: GOV"):GOOD.index("\nconflicts:")], "", "rules 是空的"),
    ("第一個欄位不是編號", "  - id: SEC-001\n    domain: security", "  - domain: security\n    id: SEC-001", "必須是 id"),
]


def selfcheck():
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        (root / "docs").mkdir()
        (root / "docs" / "a.md").write_text(DOC_A, encoding="utf-8")
        (root / "b.md").write_text("## 天數\n", encoding="utf-8")
        index = root / INDEX_NAME

        def run(text):
            index.write_text(text, encoding="utf-8")
            return check(index, root)

        if run(GOOD) != ([], 2, 1):
            return [f"正確的索引沒通過：{run(GOOD)}"]
        failures = []
        empty = run(GOOD[:GOOD.index("    conflict: CON-001")] + "\nconflicts: []\n")
        if empty != ([], 2, 0):
            failures.append(f"沒有衝突的索引沒通過：{empty}")
        bare = run(GOOD[:GOOD.index("    conflict: CON-001")] + "\nconflicts:\n")[0]
        if not any("conflicts: []" in error for error in bare):
            failures.append(f"空的 conflicts 沒有擋下來：{bare}")
        for name, old, new, expected in FAILING:
            changed = GOOD.replace(old, new, 1)
            errors = run(changed)[0]
            if changed == GOOD or not any(expected in error for error in errors):
                failures.append(f"{name}：沒有擋下來，得到 {errors}")
        index.unlink()
        if not check(index, root)[0]:
            failures.append("索引不存在卻通過")
        return failures


def main(argv):
    if argv == ["--selfcheck"]:
        failures = selfcheck()
        summary = f"自我測試通過：2 個該過、{len(FAILING) + 2} 個該擋"
    elif not argv:
        failures, rules, conflicts = check(HERE / INDEX_NAME, HERE.parents[1])
        summary = f"規則索引通過：{rules} 條規則、{conflicts} 組衝突"
    else:
        print(__doc__, file=sys.stderr)
        return 2
    for failure in failures:
        print(f"FAIL {failure}", file=sys.stderr)
    if failures:
        return 1
    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
