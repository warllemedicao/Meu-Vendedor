"""Regression tests: read-only Google Flow notices do not touch training."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_notifications import classify_flow_notice


class FlowNoticeTests(unittest.TestCase):
    def test_zero_credits_message_from_flow_chat(self):
        notices = [{"text": (
            "Você possui 0 créditos restantes (necessários 30 créditos para "
            "gerar este vídeo de 10s) e sua renovação ocorrerá em 26/11/2026 "
            "às 07:36 UTC. Você pode aguardar a renovação ou fazer um upgrade."
        ), "live": False}]
        result = classify_flow_notice(notices)
        self.assertEqual(result["kind"], "credits_exhausted")
        self.assertIn("26/11/2026", result["text"])

    def test_normal_chat_not_forwarded(self):
        self.assertIsNone(classify_flow_notice([
            {"text": "Aparência do produto e do personagem preservada.", "live": False}
        ]))

    def test_new_unknown_assistant_response_is_forwarded(self):
        result = classify_flow_notice([{
            "text": "Sua solicitação não está disponível nesta conta no momento.",
            "observed": True, "live": False
        }])
        self.assertEqual(result["kind"], "flow_notice")
        self.assertIn("solicitação", result["text"])

    def test_existing_unknown_chat_is_not_forwarded(self):
        self.assertIsNone(classify_flow_notice([{
            "text": "Esta é uma conversa anterior e não uma nova resposta.",
            "observed": False, "live": False
        }]))

    def test_observer_does_not_click_or_edit(self):
        from flow_notifications import _NOTICE_DOM_JS
        self.assertIn("MutationObserver", _NOTICE_DOM_JS)
        self.assertIn("const latest = initial.find", _NOTICE_DOM_JS)
        self.assertIn("Baseline the conversation", _NOTICE_DOM_JS)
        self.assertIn("characterData:true", _NOTICE_DOM_JS)
        self.assertNotIn(".click(", _NOTICE_DOM_JS)
        self.assertNotIn(".fill(", _NOTICE_DOM_JS)
        self.assertNotIn(".setAttribute(", _NOTICE_DOM_JS)

    def test_new_credit_error_can_close_only_after_stage(self):
        error = classify_flow_notice([{
            "text": "Você possui 0 créditos restantes para gerar este vídeo.",
            "fresh": True, "observed": True
        }])
        self.assertTrue(error["terminal"])
        self.assertTrue(error["fresh"])

    def test_old_credit_error_must_not_autoclose(self):
        error = classify_flow_notice([{
            "text": "Você possui 0 créditos restantes para gerar este vídeo.",
            "fresh": False, "observed": True
        }])
        self.assertTrue(error["terminal"])
        self.assertFalse(error["fresh"])

    def test_generic_notice_must_not_autoclose(self):
        note = classify_flow_notice([{
            "text": "Sua solicitação está sendo analisada pelo Google Flow.",
            "fresh": True, "observed": True
        }])
        self.assertFalse(note["terminal"])

    def test_retry_advice_must_not_autoclose(self):
        error = classify_flow_notice([{
            "text": "Tente novamente mais tarde.", "fresh": True, "observed": True
        }])
        self.assertFalse(error["terminal"])

    def test_flow_error_can_be_displayed(self):
        self.assertEqual(classify_flow_notice([
            {"text": "Não foi possível concluir a geração. Tente novamente.", "live": False}
        ])["kind"], "flow_error")

    def test_links_and_emails_redacted(self):
        result = classify_flow_notice([{"text": (
            "Ocorreu um erro: entre em contato com teste@example.com "
            "ou acesse https://example.com/privado"
        ), "live": True}])
        self.assertNotIn("teste@example.com", result["text"])
        self.assertNotIn("https://", result["text"])

    def test_no_arbitrary_assistant_message(self):
        self.assertIsNone(classify_flow_notice([
            {"text": "Seu produto é ótimo e agora vou editar a cena.", "live": False}
        ]))


if __name__ == "__main__":
    unittest.main()
