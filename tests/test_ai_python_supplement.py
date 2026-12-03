import contextlib
import io
import json
import unittest
from pathlib import Path

SUPPLEMENT = Path(__file__).resolve().parent.parent / "tools" / "ai_python_supplement.json"


def run_snippet(code):
    """回傳程式片段印出的內容（多行以「、」連接）；沒有輸出時回傳「沒有輸出」，丟出例外時回傳例外類別名稱。"""
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            exec(code, {})
    except Exception as err:  # noqa: BLE001 - 題目就是在問會丟出哪種例外
        return type(err).__name__
    lines = [line.strip() for line in out.getvalue().splitlines() if line.strip()]
    return "、".join(lines) if lines else "沒有輸出"


class SupplementAnswerKeyTest(unittest.TestCase):
    """補充題的錯誤選項是自行撰寫的；答案標錯時畫面照常運作，只能靠實際執行程式片段來發現。"""

    def test_marked_answer_is_the_only_option_matching_real_output(self):
        questions = json.loads(SUPPLEMENT.read_text(encoding="utf-8"))["questions"]
        for q in questions:
            with self.subTest(id=q["id"]):
                actual = run_snippet(q["code"])
                self.assertEqual([o for o in q["options"] if o == actual], [q["options"][q["answer"]]])


if __name__ == "__main__":
    unittest.main()
