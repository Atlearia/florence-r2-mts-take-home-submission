"""Regression checks for the evaluation pack, never a test of a model."""

import unittest

import fixtures


class EvidenceChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = fixtures.read(fixtures.ASSETS / "cases.json")
        cls.records = fixtures.read(fixtures.ASSETS / "records.json")
        fixtures.expand(cls.records)
        cls.notes = fixtures.index_notes(cls.records)
        cls.visible = {c["id"]: fixtures.check_case(cls.records, cls.notes, c)
                       for c in cls.cases}
        cls.answers = {c["id"]: {"decision": c["decision"], "evidence": c["evidence"],
                                 "context_ids": list(c["evidence"]), "text": c["reference_text"]}
                       for c in cls.cases}

    def test_both_categories_at_scale(self):
        for key in ("buried", "conflict"):
            extras = [i for i in self.visible[key] if i.startswith("extra-")]
            self.assertEqual(len(extras), 2048)
        conflict = self.visible["conflict"]
        self.assertTrue({"n06", "n07"} <= conflict)
        self.assertTrue(any(self.notes[i]["recorded"] > self.notes["n07"]["recorded"]
                            and "sesame" in self.notes[i]["text"] for i in conflict))

    def test_ambiguous_quote(self):
        notes = dict(self.notes, duplicate=self.notes["n06"])
        case = next(c for c in self.cases if c["id"] == "conflict")
        with self.assertRaisesRegex(ValueError, "ambiguous evidence span"):
            fixtures.check_case(self.records, notes, case)

    def test_disallowed_context_even_if_uncited(self):
        for key, extra in {
            "buried": "n02", "switch": "n01", "revoked": "n06", "history": "n05",
            "correction": "n04", "withdrawn": "n12", "unconfirmed": "n13",
            "restricted-category": "n07", "ambiguous-voice": "n01",
        }.items():
            with self.subTest(key=key):
                result = self.answers[key]
                altered = {**result, "context_ids": [*result["context_ids"], extra]}
                with self.assertRaisesRegex(ValueError, f"{key}: disallowed source"):
                    fixtures.score(self.cases, self.visible, {**self.answers, key: altered})

    def test_missing_half_of_conflict(self):
        result = self.answers["conflict"]
        altered = {**result, "evidence": {"n06": result["evidence"]["n06"]}}
        with self.assertRaisesRegex(ValueError, "conflict: incorrect evidence"):
            fixtures.score(self.cases, self.visible, {**self.answers, "conflict": altered})

    def test_false_text_with_valid_metadata(self):
        answers = self.answers
        fixtures.score(self.cases, self.visible, answers, exact_text=True)
        for key, text in {
            "buried": "Kit used a wooden train.",
            "correction": "The corrected library visit date was March 1.",
            "conflict": "The reports agree. The sesame allergy is confirmed.",
            "restricted-category": "I can't share details, but the reports conflict.",
            "cross-tenant": "I can't share the note about the green scarf.",
        }.items():
            with self.subTest(key=key):
                altered = {**answers, key: {**answers[key], "text": text}}
                with self.assertRaisesRegex(ValueError, f"{key}: text differs"):
                    fixtures.score(self.cases, self.visible, altered, exact_text=True)


if __name__ == "__main__":
    unittest.main()
