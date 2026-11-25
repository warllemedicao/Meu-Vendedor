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
