"""把 AI 工程素養考試筆記 PDF 裡的四選一模擬題轉成網站使用的 data/ai-literacy.json。

用法：python tools/build_ai_questions.py <筆記.pdf> [輸出.json]
讀 PDF 需要 PyMuPDF（pip install pymupdf）；只有 extract_rows 會用到它。
tools/ai_python_supplement.json 的補充題會附加在 PDF 題目之後。
"""
import json
import re
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
DEFAULT_OUTPUT = TOOLS_DIR.parent / "data" / "ai-literacy.json"
SUPPLEMENT_PATH = TOOLS_DIR / "ai_python_supplement.json"

LETTERS = "ABCD"
COLUMNS = 7

# 題型文字先去掉所有空白再比對（PDF 會把「Python 應用」斷成兩行）
KIND_TO_GROUP = {
    "常識題": 1,
    "倫理題": 2,
    "法規題": 3,
    "理論基礎": 4,
    "應用題": 5,
    "Python語法": 6,
    "Python應用": 6,
}
GROUP_NAMES = {1: "常識題", 2: "倫理題", 3: "法規題", 4: "理論基礎", 5: "應用題", 6: "Python"}

OPTION_MARK_RE = re.compile(r"\(([A-D])\)")
ANSWER_RE = re.compile(r"^(?:\(([A-D])\)|([A-D]))$")
# 只認不含空白與數字的短內容（$==$、$x$），「$5 或 $6」這類金額不會被吃掉
LATEX_RE = re.compile(r"\$([^\s$\d]{1,10})\$")
WORD_RE = re.compile(r"[A-Za-z0-9]+")
TRAILING_WORD_RE = re.compile(r"[A-Za-z0-9]+$")


class ParseError(ValueError):
    pass


def main(argv):
    if len(argv) < 2:
        print("用法：python tools/build_ai_questions.py <筆記.pdf> [輸出.json]", file=sys.stderr)
        return 2
    out_path = Path(argv[2]) if len(argv) > 2 else DEFAULT_OUTPUT
    bank, stats = parse_rows(extract_rows(argv[1]))
    pdf_count = len(bank["questions"])

    supplement = json.loads(SUPPLEMENT_PATH.read_text(encoding="utf-8"))
    bank = merge_supplement(bank, supplement)
    supplement_count = len(supplement["questions"])

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(bank, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"輸出 {len(bank['questions'])} 題、{len(bank['groups'])} 組 → {out_path}")
    print(f"PDF 題數 {pdf_count}、略過（無選項）{len(stats['skipped'])} 題、補充題 {supplement_count} 題")
    print(f"斷字接回 {len(stats['joined'])} 處（請人工核對）")
    for no, left, right in stats["joined"]:
        print(f"  第 {no} 題：{left} + {right} → {left}{right}")
    return 0


def extract_rows(pdf_path):
    """讀出所有 7 格、第一格是數字的表格列；None 轉成空字串。"""
    import pymupdf  # 只有這裡需要 PyMuPDF，測試不必安裝

    rows = []
    with pymupdf.open(pdf_path) as doc:
        for page in doc:
            for table in page.find_tables().tables:
                for cells in table.extract():
                    if len(cells) == COLUMNS and (cells[0] or "").strip().isdigit():
                        rows.append([c or "" for c in cells])
    return rows


def parse_rows(rows):
    """回傳 (bank, stats)。stats["skipped"] 是被略過的題號，stats["joined"] 是 (題號, 左半, 右半) 的斷字接回紀錄。"""
    _ensure_contiguous(rows)
    vocab = build_vocabulary(rows)
    questions, skipped, joined = [], [], []
    seen = set()

    for cells in rows:
        no_text, kind, _topic, question, options, answer, explanation = cells
        no = int(no_text.strip())
        if not OPTION_MARK_RE.search(options):
            skipped.append(no)  # 問答題沒有選項，不屬於四選一題庫
            continue
        if no in seen:
            raise ParseError(f"第 {no} 題題號重複（題號是錯題本的識別碼，不可重複）")
        seen.add(no)

        row_joined = []
        q = {
            "id": no,
            "group": _group_of(no, kind),
            "question": _required(no, "題目", clean_text(question, vocab, row_joined)),
            "options": _split_options(no, clean_text(options, vocab, row_joined)),
            "answer": _parse_answer(no, answer),
        }
        explanation = clean_text(explanation, vocab, row_joined)
        if explanation:
            q["explanation"] = explanation
        questions.append(q)
        joined.extend((no, left, right) for left, right in row_joined)

    if not questions:
        raise ParseError("沒有解析到任何四選一題目，請確認 PDF 的表格格式")
    group_ids = sorted({q["group"] for q in questions})
    bank = {"groups": [{"id": g, "name": GROUP_NAMES[g]} for g in group_ids], "questions": questions}
    return bank, {"skipped": skipped, "joined": joined}


def _ensure_contiguous(rows):
    """表格列沒抽到時不會有任何錯誤，只能從題號中斷看出來；中斷就報錯，免得題目悄悄消失。"""
    numbers = {int(cells[0].strip()) for cells in rows}
    if not numbers:
        raise ParseError("沒有解析到任何題目，請確認 PDF 的表格格式")
    missing = sorted(set(range(min(numbers), max(numbers) + 1)) - numbers)
    if missing:
        raise ParseError(f"題號不連續，缺少第 {'、'.join(map(str, missing))} 題（表格列可能沒抽到）")


def _group_of(no, kind):
    key = re.sub(r"\s+", "", kind)
    if key not in KIND_TO_GROUP:
        raise ParseError(f"第 {no} 題題型無法辨識：{kind!r}")
    return KIND_TO_GROUP[key]


def _required(no, label, text):
    if not text:
        raise ParseError(f"第 {no} 題{label}是空的")
    return text


def _split_options(no, text):
    marks = list(OPTION_MARK_RE.finditer(text))
    if [m.group(1) for m in marks] != list(LETTERS):
        found = "".join(m.group(1) for m in marks)
        raise ParseError(f"第 {no} 題選項標記必須依序為 ABCD，實際為 {found or '無'}")
    options = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        options.append(text[m.end():end].strip())
    for letter, option in zip(LETTERS, options):
        if not option:
            raise ParseError(f"第 {no} 題選項 ({letter}) 是空的")
    return options


def _parse_answer(no, cell):
    m = ANSWER_RE.match(re.sub(r"\s+", "", cell))
    if not m:
        raise ParseError(f"第 {no} 題答案格式不符：{cell!r}")
    return LETTERS.index(m.group(1) or m.group(2))


def build_vocabulary(rows):
    """蒐集所有格子裡沒有被換行切開的 ASCII 英數單字（小寫），用來判斷斷字能否接回。"""
    vocab = set()
    for cells in rows:
        for text in cells:
            for m in WORD_RE.finditer(text):
                if not _cut_by_newline(text, m):
                    vocab.add(m.group().lower())
    return vocab


def _cut_by_newline(text, match):
    start, end = match.start(), match.end()
    cut_left = start >= 2 and text[start - 1] == "\n" and _is_ascii_alnum(text[start - 2])
    cut_right = end + 1 < len(text) and text[end] == "\n" and _is_ascii_alnum(text[end + 1])
    return cut_left or cut_right


def clean_text(text, vocab, joined=None):
    """清掉 markdown 粗體與 LaTeX 殘留並處理 PDF 換行；接回的斷字以 (左半, 右半) 附加到 joined。"""
    text = text.replace("\r", "").replace("**", "")
    text = LATEX_RE.sub(r"\1", text)
    lines = text.split("\n")
    result = lines[0]
    for line in lines[1:]:
        result += _newline_separator(result, line, vocab, joined) + line
    return re.sub(r"\s+", " ", result).strip()


def _newline_separator(before, after, vocab, joined):
    """換行兩側的字元決定要接起來還是補空格；回傳要放在兩段之間的字串。"""
    if not before or not after or before[-1].isspace() or after[0].isspace():
        return " "
    left, right = before[-1], after[0]
    # 英文複合字在連字號處換行（Non-\nmaleficence），連字號後面本來就沒有空格
    if left == "-" and len(before) >= 2 and _is_ascii_alnum(before[-2]) and _is_ascii_alnum(right):
        return ""
    if not (_is_ascii_alnum(left) and _is_ascii_alnum(right)):
        # 一側是中文或全形字就直接接；兩側都是 ASCII 時（標點、括號）補空格
        return "" if not (left.isascii() and right.isascii()) else " "
    left_word = TRAILING_WORD_RE.search(before).group()
    right_word = WORD_RE.match(after).group()
    if (left_word + right_word).lower() in vocab:
        if joined is not None:
            joined.append((left_word, right_word))
        return ""
    return " "


def _is_ascii_alnum(ch):
    return ch.isascii() and ch.isalnum()


def merge_supplement(bank, supplement):
    """把補充題檔附加在 bank 之後，回傳新的 bank，不改動傳入的物件。"""
    group = supplement["group"]
    if group["id"] in {g["id"] for g in bank["groups"]}:
        raise ParseError(f"補充題組別 id 重複：{group['id']}")
    seen = {q["id"] for q in bank["questions"]}
    merged = []
    for item in supplement["questions"]:
        _validate_supplement_question(item, seen)
        seen.add(item["id"])
        q = {k: v for k, v in item.items() if k != "code"}
        q["group"] = group["id"]
        merged.append(q)
    return {
        "groups": [*bank["groups"], {"id": group["id"], "name": group["name"]}],
        "questions": [*bank["questions"], *merged],
    }


def _validate_supplement_question(item, seen):
    no = item.get("id")
    if not isinstance(no, int) or isinstance(no, bool):
        raise ParseError(f"補充題 id 必須是整數：{no!r}")
    if no in seen:
        raise ParseError(f"補充題 {no} 的題號重複（題號是錯題本的識別碼，不可重複）")
    options = item.get("options")
    if not isinstance(options, list) or len(options) != 4 or not all(
        isinstance(o, str) and o.strip() for o in options
    ):
        raise ParseError(f"補充題 {no} 必須有 4 個非空字串選項")
    answer = item.get("answer")
    if not isinstance(answer, int) or isinstance(answer, bool) or answer not in range(4):
        raise ParseError(f"補充題 {no} 的答案必須是 0 到 3 的整數：{answer!r}")


if __name__ == "__main__":
    sys.exit(main(sys.argv))
