import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from build_ai_questions import (  # noqa: E402
    ParseError,
    build_vocabulary,
    clean_text,
    merge_supplement,
    parse_rows,
)

OPTIONS = "(A) 甲 (B) 乙 (C) 丙 (D) 丁"


def row(no, kind="常識題", question="題目?", options=OPTIONS, answer="(B)", explanation="解析", topic="主題"):
    return [str(no), kind, topic, question, options, answer, explanation]


def parse_one(**kwargs):
    bank, _ = parse_rows([row(1, **kwargs)])
    return bank["questions"][0]


class ParseRowsTest(unittest.TestCase):
    def test_question_is_output_with_expected_fields(self):
        bank, _ = parse_rows([row(7, question="什麼是 AI?", explanation="因為")])
        self.assertEqual(bank["questions"], [{
            "id": 7, "group": 1, "question": "什麼是 AI?",
            "options": ["甲", "乙", "丙", "丁"], "answer": 1, "explanation": "因為",
        }])

    def test_answer_letter_maps_to_option_index(self):
        self.assertEqual(parse_one(answer="(D)")["answer"], 3)

    def test_answer_accepts_bare_letter_with_whitespace(self):
        self.assertEqual(parse_one(answer=" C\n")["answer"], 2)

    def test_row_without_option_markers_is_skipped_and_counted(self):
        bank, stats = parse_rows([row(1, options="直接寫答案"), row(2)])
        self.assertEqual([q["id"] for q in bank["questions"]], [2])
        self.assertEqual(stats["skipped"], [1])

    def test_skipped_row_is_not_checked_for_kind(self):
        bank, _ = parse_rows([row(1, kind="問答題", options="直接寫答案"), row(2)])
        self.assertEqual([q["id"] for q in bank["questions"]], [2])

    def test_no_multiple_choice_question_raises(self):
        # 版面或 PyMuPDF 改版時可能一題都抽不到，不能只靠補充題產出一份縮水的題庫
        with self.assertRaisesRegex(ParseError, "沒有解析到"):
            parse_rows([row(1, options="直接寫答案")])

    def test_gap_in_row_numbers_raises_with_missing_numbers(self):
        # 表格列沒抽到時題目會悄悄消失，錯題本裡的這些題也會在載入時被清掉
        with self.assertRaisesRegex(ParseError, "3"):
            parse_rows([row(1), row(2, options="直接寫答案"), row(4)])

    def test_each_kind_maps_to_its_group_and_python_kinds_merge(self):
        kinds = ["常識題", "倫理題", "法規題", "理論基礎", "應用題", "Python 語法", "Python 應\n用"]
        bank, _ = parse_rows([row(i, kind=k) for i, k in enumerate(kinds, 1)])
        self.assertEqual([q["group"] for q in bank["questions"]], [1, 2, 3, 4, 5, 6, 6])
        self.assertEqual(bank["groups"][-1], {"id": 6, "name": "Python"})

    def test_groups_are_sorted_by_id(self):
        bank, _ = parse_rows([row(1, kind="應用題"), row(2, kind="常識題")])
        self.assertEqual([g["id"] for g in bank["groups"]], [1, 5])

    def test_empty_explanation_is_omitted(self):
        self.assertNotIn("explanation", parse_one(explanation=""))

    def test_questions_keep_same_text_when_ids_differ(self):
        # 兩題題目相同、選項不同，只有題號重複才算錯
        other = "(A) 一 (B) 二 (C) 三 (D) 四"
        bank, _ = parse_rows([row(83, question="同一題?"), row(84, question="同一題?", options=other)])
        self.assertEqual(len(bank["questions"]), 2)

    def test_unknown_kind_raises_with_number(self):
        with self.assertRaisesRegex(ParseError, "第 1 題"):
            parse_rows([row(1, kind="亂寫題")])

    def test_three_options_raises(self):
        with self.assertRaisesRegex(ParseError, "第 1 題"):
            parse_rows([row(1, options="(A) 甲 (B) 乙 (C) 丙")])

    def test_out_of_order_options_raises(self):
        with self.assertRaises(ParseError):
            parse_rows([row(1, options="(A) 甲 (C) 丙 (B) 乙 (D) 丁")])

    def test_repeated_option_marker_raises(self):
        with self.assertRaises(ParseError):
            parse_rows([row(1, options="(A) 甲 (B) 乙 (C) 丙 (D) 丁 (A) 戊")])

    def test_empty_option_raises(self):
        with self.assertRaises(ParseError):
            parse_rows([row(1, options="(A) 甲 (B) (C) 丙 (D) 丁")])

    def test_answer_outside_a_to_d_raises(self):
        with self.assertRaisesRegex(ParseError, "第 1 題"):
            parse_rows([row(1, answer="(E)")])

    def test_duplicate_id_raises_with_number(self):
        # 題號是錯題本的識別碼，重複會讓兩題共用同一筆紀錄
        with self.assertRaisesRegex(ParseError, "第 5 題"):
            parse_rows([row(5), row(5)])


class CleanTextTest(unittest.TestCase):
    def clean(self, text, vocab=()):
        return clean_text(text, {w.lower() for w in vocab})

    def test_newline_beside_cjk_joins_directly(self):
        self.assertEqual(self.clean("人工\n智慧 AI\n工程"), "人工智慧 AI工程")

    def test_newline_between_english_words_becomes_space(self):
        self.assertEqual(self.clean("Black\nBox"), "Black Box")

    def test_split_word_is_rejoined_when_whole_word_is_in_vocabulary(self):
        self.assertEqual(self.clean("Halluc\nination", ["hallucination"]), "Hallucination")

    def test_vocabulary_match_ignores_case(self):
        self.assertEqual(self.clean("Transfo\nrmer", build_vocabulary([row(1, question="transformer")])), "Transformer")

    def test_split_word_stays_apart_when_joined_form_unseen(self):
        self.assertEqual(self.clean("Pandas\nDataFrame", ["pandas", "dataframe"]), "Pandas DataFrame")

    def test_vocabulary_ignores_words_that_are_cut_by_a_newline(self):
        vocab = build_vocabulary([row(1, question="Halluc\nination"), row(2, question="Halluc\nination")])
        self.assertNotIn("hallucination", vocab)

    def test_vocabulary_keeps_word_next_to_newline_when_other_side_is_not_ascii_alnum(self):
        vocab = build_vocabulary([row(1, question="Pandas\n(Table) 中文\nPython")])
        self.assertTrue({"pandas", "table", "python"} <= vocab)

    def test_newline_beside_punctuation_becomes_space(self):
        self.assertEqual(self.clean("(C)\nZero Pandas\n(Table)"), "(C) Zero Pandas (Table)")

    def test_newline_after_hyphen_inside_english_word_joins_directly(self):
        self.assertEqual(self.clean("Non-\nmaleficence"), "Non-maleficence")

    def test_existing_whitespace_beside_newline_collapses_to_one_space(self):
        self.assertEqual(self.clean("甲 \n  乙"), "甲 乙")

    def test_bold_markers_are_removed(self):
        self.assertEqual(self.clean("**《個人資料保護法》(PDPA)** 規定"), "《個人資料保護法》(PDPA) 規定")

    def test_latex_span_is_replaced_by_its_content(self):
        self.assertEqual(self.clean("$==$"), "==")

    def test_dollar_amounts_are_not_treated_as_latex(self):
        self.assertEqual(self.clean("價格 $5 或 $6"), "價格 $5 或 $6")

    def test_latex_span_does_not_cross_lines(self):
        self.assertEqual(self.clean("價格 $5\n價格 $6"), "價格 $5價格 $6")

    def test_whitespace_runs_collapse_and_ends_are_trimmed(self):
        self.assertEqual(self.clean("  a   b\t c  "), "a b c")

    def test_rejoined_words_are_reported(self):
        joined = []
        clean_text("Halluc\nination", {"hallucination"}, joined)
        self.assertEqual(joined, [("Halluc", "ination")])

    def test_every_cell_of_a_question_is_cleaned(self):
        rows = [row(1, question="Black\nBox **模型**", options="(A) Python\n(List) (B) 乙 (C) 丙 (D) $=$",
                    explanation="人工\n智慧")]
        bank, stats = parse_rows(rows)
        q = bank["questions"][0]
        self.assertEqual(
            (q["question"], q["options"], q["explanation"]),
            ("Black Box 模型", ["Python (List)", "乙", "丙", "="], "人工智慧"),
        )

    def test_parse_rows_rejoins_split_word_using_other_rows_and_reports_it(self):
        rows = [row(1, question="Halluc\nination 是什麼"), row(2, question="Hallucination 的成因")]
        bank, stats = parse_rows(rows)
        self.assertEqual(bank["questions"][0]["question"], "Hallucination 是什麼")
        self.assertEqual(stats["joined"], [(1, "Halluc", "ination")])


def pdf_bank():
    return {
        "groups": [{"id": 1, "name": "常識題"}],
        "questions": [{"id": 1, "group": 1, "question": "q", "options": list("abcd"), "answer": 0}],
    }


def supplement(**overrides):
    q = {"id": 1001, "question": "print(25 % 4) 的結果?", "options": ["1", "4", "6", "0"],
         "answer": 0, "explanation": "餘數", "code": "print(25 % 4)"}
    q.update(overrides)
    return {"group": {"id": 7, "name": "Python 補充題"}, "questions": [q]}


class MergeSupplementTest(unittest.TestCase):
    def test_supplement_questions_follow_pdf_questions_in_new_group(self):
        merged = merge_supplement(pdf_bank(), supplement())
        self.assertEqual([g["id"] for g in merged["groups"]], [1, 7])
        self.assertEqual([q["id"] for q in merged["questions"]], [1, 1001])
        self.assertEqual(merged["questions"][1]["group"], 7)

    def test_code_field_is_dropped(self):
        merged = merge_supplement(pdf_bank(), supplement())
        self.assertNotIn("code", merged["questions"][1])

    def test_original_bank_is_not_modified(self):
        bank = pdf_bank()
        merge_supplement(bank, supplement())
        self.assertEqual(len(bank["questions"]), 1)

    def test_id_colliding_with_pdf_question_raises(self):
        with self.assertRaisesRegex(ParseError, "1"):
            merge_supplement(pdf_bank(), supplement(id=1))

    def test_id_colliding_between_supplement_questions_raises(self):
        data = supplement()
        data["questions"].append(dict(data["questions"][0]))
        with self.assertRaisesRegex(ParseError, "1001"):
            merge_supplement(pdf_bank(), data)

    def test_non_integer_id_raises(self):
        with self.assertRaises(ParseError):
            merge_supplement(pdf_bank(), supplement(id="1001"))

    def test_option_count_not_four_raises(self):
        with self.assertRaisesRegex(ParseError, "1001"):
            merge_supplement(pdf_bank(), supplement(options=["1", "4", "6"]))

    def test_blank_option_raises(self):
        with self.assertRaises(ParseError):
            merge_supplement(pdf_bank(), supplement(options=["1", " ", "6", "0"]))

    def test_answer_out_of_range_raises(self):
        with self.assertRaises(ParseError):
            merge_supplement(pdf_bank(), supplement(answer=4))

    def test_boolean_answer_raises(self):
        with self.assertRaises(ParseError):
            merge_supplement(pdf_bank(), supplement(answer=True))

    def test_group_id_colliding_with_pdf_group_raises(self):
        data = supplement()
        data["group"]["id"] = 1
        with self.assertRaises(ParseError):
            merge_supplement(pdf_bank(), data)


if __name__ == "__main__":
    unittest.main()
