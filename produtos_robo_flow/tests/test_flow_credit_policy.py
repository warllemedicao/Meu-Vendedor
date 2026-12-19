import sys
import os
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_credit_policy import decision, next_account, inspect, snapshot, verified_project_quote, confirmation_timed_out, fresh_confirmation_timeout, approval_still_verified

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
        self.assertEqual(decision([msg], ["Always approve in this project"]), "approve")
        self.assertEqual(decision([msg], ["Approve"]), "wait")
        self.assertEqual(decision([msg.replace("10 credits", "30 credits")], ["Approve"]), "wait")
        self.assertEqual(decision([msg], ["Approve"], approval_sent=True), "wait")
    def test_new_quote_after_economic_choice(self):
        old = "Omni 1.2 Flash costs 30 credits, and you have 20 credits remaining."
        self.assertEqual(decision([old, "Omni 1.2 Flash at 360p will cost 10 credits."], ["Always approve in this project"], True), "approve")
        self.assertEqual(decision([old, "This video will cost 10 credits."], ["Always approve in this project"], True), "wait")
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
        self.assertEqual(decision(["Omni 1.2 Flash em 360p requer 10 créditos."], ["Sempre aprovar no projeto"], economy_sent=True), "approve")

    def test_never_approve_stale_price_or_conflicting_quote(self):
        old = "Omni 1.2 Flash at 360p costs 10 credits and you have 20 credits remaining."
        self.assertEqual(decision([old, "This video requires 30 credits."], ["Approve"]), "wait")
        self.assertEqual(decision(["This video requires 10 credits and costs 30 credits."], ["Approve"], economy_sent=True), "wait")
        self.assertEqual(decision(["This video requires 10 credits and you have 0 credits remaining."], ["Approve"], economy_sent=True), "wait")

    def test_nested_duplicate_quote_retains_balance(self):
        parent = "You have 20 credits remaining. This video requires 30 credits."
        self.assertEqual(decision([parent, "This video requires 30 credits."],
            ["Use Omni 1.2 Flash at 360p (10 credits)"]), "economy")

    def test_verified_quote_and_explicit_cancellation(self):
        quote = "Quer que eu inicie essa 1 geração de vídeo, que custa 10 créditos?"
        context = "I'll generate 1 10-second video at 360p in 9:16 using your default model Omni 1.2 Flash. " + quote
        self.assertTrue(verified_project_quote(quote, context))
        for other in (context.replace("360p", "720p"), context.replace("Omni 1.2 Flash", "Veo"), context + " This costs 20 credits.", context + " You have 0 credits remaining."):
            self.assertFalse(verified_project_quote(quote, other))
        self.assertFalse(verified_project_quote(quote.replace("10", "30"), context))
        self.assertTrue(confirmation_timed_out("The generation was cancelled because the confirmation timed out, and no credits were spent. Let me know if you'd like to change anything before trying again."))
        self.assertFalse(confirmation_timed_out("No credits were spent."))
        self.assertFalse(confirmation_timed_out("The generation was cancelled because the confirmation timed out."))

PERMISSION = """
<flow-chat-bubble style="display:block">
<p>I'll generate 1 10-second video at 360p in 9:16 using your default model Omni 1.2 Flash and the attached box image as a reference.</p>
<flow-permission-message style="display:block">
<p>Quer que eu inicie essa 1 geração de vídeo, que custa 10 créditos?</p>
<div role="radiogroup" aria-label="Opções de permissão">
<div role="radio" aria-label="Aprovar" onclick="window.clicked='once'">check Aprovar</div>
<div role="radio" aria-label="Sempre aprovar no projeto" onclick="window.clicked='project'">check Sempre aprovar no projeto</div>
<div role="radio" aria-label="Rejeitar" onclick="window.clicked='reject'">close Rejeitar</div>
</div>
</flow-permission-message>
</flow-chat-bubble>
"""
CANCELLED = "<flow-chat-bubble style='display:block'>The generation was cancelled because the confirmation timed out, and no credits were spent. Let me know if you'd like to change anything before trying again.</flow-chat-bubble>"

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
                await page.set_content("<p>Omni 1.2 Flash em 360p requer 10 créditos.</p><button>Aprovar</button><button>Sempre aprovar no projeto</button>")
                action, control = await inspect(page, economy_sent=True, baseline=baseline)
                self.assertEqual(action, "wait")
                self.assertIsNone(control)
                await page.set_content("<p>Este vídeo requer 30 créditos.</p><button>Aprovar</button>")
                self.assertEqual(await inspect(page, economy_sent=True, baseline=baseline), ("wait", None))
            finally:
                await browser.close()

    async def test_real_radio_permission_and_account_restart(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content("<p>New project</p>")
                baseline = await snapshot(page)
                for account in range(2):
                    await page.set_content(PERMISSION)
                    probe = {}
                    action, control = await inspect(page, baseline=baseline, diagnostic=probe)
                    self.assertEqual(action, "approve")
                    self.assertEqual(await control.get_attribute("aria-label"), "Sempre aprovar no projeto")
                    self.assertTrue(await approval_still_verified(control))
                    await control.click()
                    self.assertEqual(await page.evaluate("window.clicked"), "project")
                    self.assertEqual(probe["projectApprovalControls"], 1)
                    self.assertEqual(await inspect(page, approval_sent=True, baseline=baseline), ("wait", None))
                    await page.set_content("<p>New account project</p>")
                    baseline = await snapshot(page)
            finally:
                await browser.close()

    async def test_permission_ambiguity_disabled_stale_and_timeout(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content(PERMISSION)
                baseline = await snapshot(page)
                self.assertEqual(await inspect(page, baseline=baseline), ("wait", None))
                for bad in (
                    PERMISSION.replace("10 créditos", "30 créditos"),
                    PERMISSION.replace("360p", "720p"),
                    PERMISSION.replace("Omni 1.2 Flash", "Veo"),
                    PERMISSION.replace('aria-label="Sempre aprovar no projeto"', 'aria-disabled="true" aria-label="Sempre aprovar no projeto"'),
                    PERMISSION.replace('aria-label="Sempre aprovar no projeto"', 'aria-label="Aprovar uma vez"'),
                    PERMISSION + PERMISSION,
                ):
                    await page.set_content(bad + "<button>Aprovar</button>")
                    self.assertEqual(await inspect(page), ("wait", None))
                await page.set_content(PERMISSION)
                action, control = await inspect(page)
                self.assertEqual(action, "approve")
                await page.locator("flow-permission-message p").evaluate("e=>e.innerText=e.innerText.replace('10 créditos','30 créditos')")
                self.assertFalse(await approval_still_verified(control))
                await page.set_content(CANCELLED)
                baseline = await snapshot(page)
                self.assertEqual(await inspect(page, baseline=baseline), ("wait", None))
                self.assertFalse(await fresh_confirmation_timeout(page, baseline))
                self.assertTrue(await fresh_confirmation_timeout(page))
                self.assertEqual(await inspect(page), ("cancelled", None))
            finally:
                await browser.close()

if __name__ == "__main__":
    unittest.main()

