import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from build_questions import ParseError, parse_paragraphs  # noqa: E402

OPTS = ["(A) 甲", "(B) 乙", "(C) 丙", "(D) 丁"]


def question(no, answer="答案：(B) 乙", opts=OPTS):
    return [f"{no}. 題目{no}?", *opts, answer]


class ParseParagraphsTest(unittest.TestCase):
    def test_answer_letter_maps_to_option_index(self):
        bank = parse_paragraphs(["第 1 組", *question(1, "答案：(C) 丙")])
        self.assertEqual(bank["questions"][0]["answer"], 2)

    def test_question_belongs_to_preceding_group(self):
        bank = parse_paragraphs(["第 1 組", *question(1), "第 2 組", *question(2)])
        self.assertEqual([q["group"] for q in bank["questions"]], [1, 2])

    def test_comprehensive_section_is_a_group(self):
        bank = parse_paragraphs(["第 1 組", *question(1), "綜合測驗", *question(2)])
        self.assertEqual([g["name"] for g in bank["groups"]], ["第 1 組", "綜合測驗"])

    def test_title_lines_before_first_group_are_ignored(self):
        bank = parse_paragraphs(["題庫標題", "副標題", "第 1 組", *question(1)])
        self.assertEqual(len(bank["questions"]), 1)

    def test_new_bank_tag_applies_only_to_next_question(self):
        bank = parse_paragraphs(["第 1 組", "新增題庫 2026-08-21", *question(1), *question(2)])
        self.assertEqual([q.get("source") for q in bank["questions"]], ["2026-08-21", None])

    def test_answer_text_not_matching_option_is_flagged(self):
        bank = parse_paragraphs(["第 1 組", *question(1, "答案：(C) 虛擬實境")])
        self.assertEqual(bank["questions"][0]["answerMismatch"], "虛擬實境")

    def test_answer_text_matching_ignores_whitespace_and_fullwidth_parens(self):
        opts = ["(A) 甲", "(B) 乙 (X)", "(C) 丙", "(D) 丁"]
        bank = parse_paragraphs(["第 1 組", *question(1, "答案：(B) 乙（X）", opts)])
        self.assertNotIn("answerMismatch", bank["questions"][0])

    def test_multiline_stem_is_joined(self):
        bank = parse_paragraphs(["第 1 組", "1. 第一行", "第二行", *OPTS, "答案：(A) 甲"])
        self.assertEqual(bank["questions"][0]["question"], "第一行\n第二行")

    def test_missing_answer_raises(self):
        with self.assertRaises(ParseError):
            parse_paragraphs(["第 1 組", "1. 題目?", *OPTS, "2. 下一題?", *OPTS, "答案：(A) 甲"])

    def test_three_options_raises(self):
        with self.assertRaises(ParseError):
            parse_paragraphs(["第 1 組", *question(1, opts=OPTS[:3])])

    def test_out_of_order_option_raises(self):
        with self.assertRaises(ParseError):
            parse_paragraphs(["第 1 組", *question(1, opts=[OPTS[0], OPTS[2], OPTS[1], OPTS[3]])])

    def test_duplicate_question_number_raises(self):
        # 題號就是錯題本的 key，重複會讓兩題共用同一筆錯題紀錄
        with self.assertRaises(ParseError):
            parse_paragraphs(["第 1 組", *question(1), "第 2 組", *question(1)])

    def test_unrecognized_line_after_options_raises(self):
        with self.assertRaises(ParseError):
            parse_paragraphs(["第 1 組", "1. 題目?", *OPTS, "雜訊", "答案：(A) 甲"])


class GeneratedBankContract:
    """網站讀的是產出的 JSON；題庫重轉後若結構跑掉，前端不會報錯只會顯示異常。

    不繼承 TestCase，避免基底類別本身被當成測試執行。
    """

    data_file = None

    @classmethod
    def setUpClass(cls):
        import json
        path = Path(__file__).resolve().parent.parent / "data" / cls.data_file
        if not path.exists():
            raise unittest.SkipTest(f"data/{cls.data_file} 尚未產生")
        cls.bank = json.loads(path.read_text(encoding="utf-8"))

    def test_ids_are_unique(self):
        ids = [q["id"] for q in self.bank["questions"]]
        self.assertEqual(len(ids), len(set(ids)))

    def test_every_question_references_existing_group(self):
        group_ids = {g["id"] for g in self.bank["groups"]}
        self.assertTrue(all(q["group"] in group_ids for q in self.bank["questions"]))

    def test_every_question_has_four_options_and_valid_answer(self):
        bad = [q["id"] for q in self.bank["questions"] if len(q["options"]) != 4 or q["answer"] not in range(4)]
        self.assertEqual(bad, [])

    def test_explanation_when_present_is_non_empty_string(self):
        bad = [q["id"] for q in self.bank["questions"]
               if "explanation" in q and not (isinstance(q["explanation"], str) and q["explanation"].strip())]
        self.assertEqual(bad, [])


class DocxBankContractTest(GeneratedBankContract, unittest.TestCase):
    data_file = "questions.json"


class AiLiteracyBankContractTest(GeneratedBankContract, unittest.TestCase):
    data_file = "ai-literacy.json"


if __name__ == "__main__":
    unittest.main()
