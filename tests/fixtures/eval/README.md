# Helper evaluation sets (made up)

Made-up cases for the helper accuracy tests (D-122, `tests/integration/helper-eval.test.ts`).
They are modelled on the layouts of the synthetic receipts in `tests/fixtures/ocr/` and on common
shop and item names in Bangladesh. No case comes from a real person's receipt or ledger: there are
no personal names, phone numbers other than `01700-000000`-style placeholders, or real BIN numbers.

They stand in until the owner's real receipts arrive (session R), when D-122 asks for sets built
from them. Each case names the answer a careful person would pick from the default categories.
Keep the sets balanced: about half the cases should be ones the rules already get right, so the
score shows whether the model helps where rules are silent without hurting where they are not.
