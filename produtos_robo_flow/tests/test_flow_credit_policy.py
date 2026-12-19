import sys
import os
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_credit_policy import decision, next_account, inspect, snapshot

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

    def test_portuguese_zero_credit_notice_previously_missed(self):
        # Actual Portuguese notice already captured in test_flow_notifications.
        msg = ("Você possui 0 créditos restantes (necessários 30 créditos para "
               "gerar este vídeo de 10s) e sua renovação ocorrerá em 26/11/2026 "
               "às 07:36 UTC. Você pode aguardar a renovação ou fazer um upgrade.")
        self.assertEqual(decision([msg], []), "rotate")
        self.assertEqual(decision([msg], [], economy_sent=True), "wait")
        self.assertEqual(decision(["You have 0 credits remaining (30 credits required)."], []), "rotate")

    def test_portuguese_economy_selection_and_approval(self):
        self.assertEqual(decision(["Você possui 20 créditos restantes (necessários 30 créditos para gerar este vídeo de 10s)."],
            ["Usar Omni 1.2 Flash em 360p (10 créditos)"]), "economy")
        self.assertEqual(decision(["Este vídeo requer 10 créditos."], ["Aprovar"], economy_sent=True), "approve")

    def test_never_approve_stale_price_or_conflicting_quote(self):
        old = "Omni 1.2 Flash at 360p costs 10 credits and you have 20 credits remaining."
        self.assertEqual(decision([old, "This video requires 30 credits."], ["Approve"]), "wait")
        self.assertEqual(decision(["This video requires 10 credits and costs 30 credits."], ["Approve"], economy_sent=True), "wait")
        self.assertEqual(decision(["This video requires 10 credits and you have 0 credits remaining."], ["Approve"], economy_sent=True), "wait")

    def test_nested_duplicate_quote_retains_balance(self):
        parent = "You have 20 credits remaining. This video requires 30 credits."
        self.assertEqual(decision([parent, "This video requires 30 credits."],
            ["Use Omni 1.2 Flash at 360p (10 credits)"]), "economy")

@unittest.skipUnless(os.getenv("MV_RUN_BROWSER_FIXTURES") == "1", "requires installed Playwright Chromium")
class CreditPolicyDOMTests(unittest.IsolatedAsyncioTestCase):
    async def test_economy_control_in_portuguese_and_old_chat_excluded(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content("<p>Você possui 0 créditos restantes (necessários 30 créditos).</p>")
                baseline = await snapshot(page)
                await page.set_content("""<p>Você possui 0 créditos restantes (necessários 30 créditos).</p>
                <p>Você possui 20 créditos restantes (necessários 30 créditos para gerar este vídeo de 10s).</p>
                <button>Usar Omni 1.2 Flash em 360p (10 créditos)</button><button>Aprovar</button>""")
                probe = {}
                action, control = await inspect(page, baseline=baseline, diagnostic=probe)
                self.assertEqual(action, "economy")
                self.assertIn("10 créditos", await control.inner_text())
                self.assertEqual(probe["economyControls"], 1)
                await page.set_content("<p>Este vídeo requer 10 créditos.</p><button>Aprovar</button>")
                action, control = await inspect(page, economy_sent=True, baseline=baseline)
                self.assertEqual(action, "approve")
                self.assertEqual(await control.inner_text(), "Aprovar")
                await page.set_content("<p>Este vídeo requer 30 créditos.</p><button>Aprovar</button>")
                self.assertEqual(await inspect(page, economy_sent=True, baseline=baseline), ("wait", None))
            finally:
                await browser.close()

if __name__ == "__main__":
    unittest.main()

