import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_credit_policy import decision, next_account

class CreditPolicyTests(unittest.TestCase):
    def test_economy_option(self):
        msg = "Omni 1.2 Flash costs 30 credits, and you have 20 credits remaining."
        buttons = ["Use Omni 1.2 Flash at 360p (10 credits)", "Shorten to 6s with Omni 1.2 Flash at 720p (18 credits)", "Switch to Veo 3.1 - Lite for 8s at 720p (10 credits)"]
        self.assertEqual(decision([msg], buttons), "economy")
        self.assertEqual(decision([msg], buttons, True), "wait")
        self.assertEqual(decision([msg], buttons + [buttons[0]]), "wait")
    def test_approve_only_10_omni_360p(self):
        msg = "Omni Flash 1.2 at 360p costs 10 credits, and you have 20 credits remaining."
        self.assertEqual(decision([msg], ["Approve", "Always approve in this project"]), "approve")
        self.assertEqual(decision([msg], ["Always approve in this project"]), "wait")
        self.assertEqual(decision([msg.replace("10 credits", "30 credits")], ["Approve"]), "wait")
        self.assertEqual(decision([msg], ["Approve"], approval_sent=True), "wait")
    def test_new_quote_after_economic_choice(self):
        old = "Omni 1.2 Flash costs 30 credits, and you have 20 credits remaining."
        self.assertEqual(decision([old, "This video will cost 10 credits."], ["Approve"], True), "approve")
        self.assertEqual(decision([old, "This video will cost 30 credits."], ["Approve"], True), "wait")
    def test_rotation_only_on_definite_rejection(self):
        msg = "Omni 1.2 Flash costs 10 credits, and you have 9 credits remaining."
        self.assertEqual(decision([msg], []), "rotate")
        self.assertEqual(decision([msg], [], True), "wait")
        self.assertEqual(decision(["You have 0 credits remaining."], []), "wait")
        self.assertEqual(next_account({"accounts":[{"id":"primary"},{"id":"a"}]}, {"primary"}), "a")
        self.assertIsNone(next_account({"accounts":[{"id":"primary"},{"id":"a"}]}, {"primary","a"}))

if __name__ == "__main__":
    unittest.main()
