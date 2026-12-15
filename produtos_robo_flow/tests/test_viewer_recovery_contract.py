"""Viewer bridge must preserve private access and recover from transient upstream readiness."""
import unittest
from pathlib import Path
SOURCE = (Path(__file__).resolve().parents[1]/"app.py").read_text()
VIEW = SOURCE[SOURCE.index('@app.websocket("/viewer/ws")'):]

class ViewerRecoveryContract(unittest.TestCase):
    def test_private_ticket_and_origin_preserved(self):
        self.assertIn("origin != expected_origin", VIEW)
        self.assertIn("consume_view_ticket(ticket)", VIEW)
        self.assertIn("active_viewers", VIEW)
        self.assertIn("code=1008", VIEW)
    def test_vnc_upstream_first_and_retry(self):
        self.assertLess(VIEW.index("await websockets.connect("),
                        VIEW.index("await socket.accept("))
        self.assertIn("for attempt in range(1, 5):", VIEW)
        self.assertIn("viewer_upstream_unavailable", VIEW)
        self.assertIn("subprotocols=[\"binary\"]", VIEW)
    def test_cleanup_cannot_leave_occupied_viewer_slot(self):
        self.assertIn("active_viewers = max(0, active_viewers - 1)", VIEW)
        self.assertIn("await asyncio.gather(*pending, return_exceptions=True)", VIEW)
    def test_diagnostics_are_sanitized_and_do_not_close_chrome(self):
        self.assertIn("mv_viewer_failure", VIEW)
        self.assertIn('"errorType": type(exc).__name__', VIEW)
        self.assertNotIn("stop_browser(", VIEW)
        self.assertNotIn("chrome_process.terminate(", VIEW)

if __name__ == "__main__":
    unittest.main()
