"""把 CoreLab 題庫 docx 轉成網站使用的 data/questions.json。

用法：python tools/build_questions.py <題庫.docx> [輸出.json]
只用標準庫，不需另外安裝套件。
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

GROUP_RE = re.compile(r"^(第\s*\d+\s*組|綜合測驗)$")
SOURCE_RE = re.compile(r"^新增題庫\s*(\d{4}-\d{2}-\d{2})$")
QUESTION_RE = re.compile(r"^(\d+)\.\s*(.+)$")
OPTION_RE = re.compile(r"^\(([A-D])\)\s*(.*)$")
ANSWER_RE = re.compile(r"^答案[：:]\s*\(([A-D])\)\s*(.*)$")

LETTERS = "ABCD"


class ParseError(ValueError):
    pass


def main(argv):
    if len(argv) < 2:
        print("用法：python tools/build_questions.py <題庫.docx> [輸出.json]", file=sys.stderr)
        return 2
    out_path = Path(argv[2]) if len(argv) > 2 else Path(__file__).resolve().parent.parent / "data" / "questions.json"
    bank = parse_paragraphs(read_docx_paragraphs(argv[1]))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(bank, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    warns = sum(1 for q in bank["questions"] if q.get("answerMismatch"))
    print(f"輸出 {len(bank['questions'])} 題、{len(bank['groups'])} 組 → {out_path}（答案文字與選項不一致 {warns} 題）")
    return 0


def read_docx_paragraphs(docx_path):
    with zipfile.ZipFile(docx_path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    paragraphs = []
    for p in root.iter(W + "p"):
        text = "".join(t.text or "" for t in p.iter(W + "t")).strip()
        if text:
            paragraphs.append(text)
    return paragraphs


def parse_paragraphs(paragraphs):
    """依「組別標題 → [新增題庫標記] → 題目 → 四個選項 → 答案」的順序解析。"""
    groups, questions = [], []
    group = None
    pending_source = None
    current = None

    for line in paragraphs:
        if m := GROUP_RE.match(line):
            _ensure_closed(current)
            group = len(groups) + 1
            groups.append({"id": group, "name": re.sub(r"\s+", " ", m.group(1))})
            continue
        if m := SOURCE_RE.match(line):
            pending_source = m.group(1)
            continue
        if group is None:
            continue  # 文件標題、副標題
        if m := ANSWER_RE.match(line):
            if current is None:
                raise ParseError(f"答案前沒有題目：{line}")
            if any(q["id"] == current["no"] for q in questions):
                raise ParseError(f"題號重複：{current['no']}（題號是錯題本的識別碼，不可重複）")
            questions.append(_finish_question(current, m.group(1), m.group(2)))
            current = None
            continue
        if m := OPTION_RE.match(line):
            if current is None:
                raise ParseError(f"選項前沒有題目：{line}")
            expected = LETTERS[len(current["options"])] if len(current["options"]) < 4 else None
            if m.group(1) != expected:
                raise ParseError(f"第 {current['no']} 題選項順序不符：{line}")
            current["options"].append(m.group(2).strip())
            continue
        if m := QUESTION_RE.match(line):
            _ensure_closed(current)
            current = {"no": int(m.group(1)), "group": group, "question": m.group(2).strip(), "options": []}
            if pending_source:
                current["source"] = pending_source
                pending_source = None
            continue
        if current is not None and not current["options"]:
            current["question"] += "\n" + line  # 題幹換行
            continue
        raise ParseError(f"無法辨識的段落：{line}")

    _ensure_closed(current)
    if not questions:
        raise ParseError("沒有解析到任何題目")
    return {"groups": groups, "questions": questions}


def _ensure_closed(current):
    if current is not None:
        raise ParseError(f"第 {current['no']} 題缺少答案")


def _finish_question(current, letter, answer_text):
    if len(current["options"]) != 4:
        raise ParseError(f"第 {current['no']} 題選項數為 {len(current['options'])}")
    q = {
        "id": current["no"],
        "group": current["group"],
        "question": current["question"],
        "options": current["options"],
        "answer": LETTERS.index(letter),
    }
    if "source" in current:
        q["source"] = current["source"]
    if _normalize(answer_text) != _normalize(current["options"][q["answer"]]):
        q["answerMismatch"] = answer_text.strip()
    return q


def _normalize(text):
    return re.sub(r"\s+", "", text).replace("（", "(").replace("）", ")")


if __name__ == "__main__":
    sys.exit(main(sys.argv))
