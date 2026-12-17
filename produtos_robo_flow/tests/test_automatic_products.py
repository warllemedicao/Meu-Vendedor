import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from auto_products import install

JOB = "01234567-89ab-4cde-8fab-0123456789ab"
OTHER = "11234567-89ab-4cde-8fab-0123456789ab"

class AutomaticProductsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.running = False
        self.download_count = 0
        self.app = FastAPI()
        def authorize(request):
            if request.headers.get("authorization") != "Bearer test-secret":
                raise HTTPException(401)
        async def stop():
            self.running = False
        async def train(request):
            self.download_count += 1
            return {"status":"download_completed","video":{"id":"download"}}
        self.source = self.root / "test.mp4"
        self.source.write_bytes(b"\x00\x00\x00\x18ftypisom" + b"\x00"*20)
        self.robot = SimpleNamespace(PROFILE_ROOT=self.root, authorize=authorize,
            chrome_running=lambda: self.running, active_viewers=0, lock=asyncio.Lock(),
            stop_browser=stop, view_tickets={}, video_download_tickets={},
            generation_watch={"active":True,"ready":True},MAX_MANUAL_VIDEO_BYTES=100000,
            train_flow_download=train,finished_mp4_files=lambda:[{"id":"download","bytes":self.source.stat().st_size,"path":self.source}])
        @self.app.post("/session/start")
        async def start(request:Request):
            authorize(request)
            self.running=True
            return {"status":"running"}
        install(self.app,self.robot)
        self.client=TestClient(self.app)
    def tearDown(self):
        self.tmp.cleanup()
    def post(self,path,job=None):
        headers={"Authorization":"Bearer test-secret"}
        if job:headers["x-mv-auto-job"]=job
        return self.client.post(path,headers=headers,json={})
    def test_reservation_query_is_private_and_reports_owner(self):
        self.assertEqual(self.client.get("/session/automatic/reservation").status_code,401)
        headers={"Authorization":"Bearer test-secret","x-mv-auto-job":JOB}
        self.assertIsNone(self.client.get("/session/automatic/reservation",headers=headers).json()["owner"])
        self.post("/session/automatic/claim",OTHER)
        self.assertEqual(self.client.get("/session/automatic/reservation",headers=headers).json()["owner"],OTHER)
        self.post("/session/automatic/release",OTHER)
        self.assertIsNone(self.client.get("/session/automatic/reservation",headers=headers).json()["owner"])
    def test_manual_browser_is_never_taken_over(self):
        self.running=True
        self.assertEqual(self.post("/session/automatic/claim",JOB).json()["status"],"busy")
        self.assertTrue(self.running)
    def test_reserved_browser_blocks_manual_and_other_jobs(self):
        self.assertEqual(self.post("/session/automatic/claim",JOB).json()["status"],"reserved")
        self.assertFalse(self.robot.generation_watch["active"])
        self.assertEqual(self.post("/session/start").status_code,409)
        self.assertEqual(self.post("/session/automatic/claim",OTHER).json()["status"],"busy")
        self.assertEqual(self.post("/session/start",JOB).status_code,200)
        self.assertEqual(self.post("/session/automatic/release",OTHER).status_code,409)
        self.assertTrue(self.running)
        self.assertEqual(self.post("/session/automatic/release",JOB).json()["status"],"released")
        self.assertFalse(self.running)
        self.assertEqual(self.post("/session/start").status_code,200)
    def test_download_is_idempotent_and_survives_release(self):
        self.post("/session/automatic/claim",JOB)
        self.post("/session/start",JOB)
        self.assertEqual(self.post("/session/automatic/download",JOB).json()["outputId"],JOB)
        self.assertEqual(self.post("/session/automatic/download",JOB).json()["outputId"],JOB)
        self.assertEqual(self.download_count,1)
        self.post("/session/automatic/release",JOB)
        self.assertTrue((self.root/"automatic-products"/(JOB+".mp4")).is_file())
    def test_delete_only_owned_completed_file_and_is_idempotent(self):
        self.post("/session/automatic/claim",JOB)
        self.post("/session/automatic/download",JOB)
        target=self.root/"automatic-products"/(JOB+".mp4")
        other=self.root/"automatic-products"/(OTHER+".mp4")
        other.write_bytes(target.read_bytes())
        headers={"Authorization":"Bearer test-secret","x-mv-auto-job":JOB}
        delete=lambda: self.client.post("/session/automatic/delete",headers=headers,json={"confirm":True})
        self.assertEqual(delete().status_code,409)
        self.post("/session/automatic/release",JOB)
        self.assertFalse(self.source.exists())
        self.assertEqual(self.post("/session/automatic/delete",JOB).status_code,400)
        self.assertEqual(self.client.post("/session/automatic/delete",headers={"x-mv-auto-job":JOB},json={"confirm":True}).status_code,401)
        ticket=self.client.post("/session/automatic/ticket",headers=headers,json={"appOrigin":"https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev"}).json()["ticket"]
        ticket_path=Path(self.robot.video_download_tickets[ticket]["path"])
        self.assertTrue(ticket_path.exists())
        self.assertEqual(delete().json()["status"],"deleted")
        self.assertFalse(ticket_path.exists())
        self.assertNotIn(ticket,self.robot.video_download_tickets)
        self.assertFalse(target.exists())
        self.assertTrue(other.exists())
        self.assertEqual(delete().json()["status"],"deleted")
        self.assertEqual(self.post("/session/automatic/ticket",JOB).status_code,404)
    def test_untrusted_job_and_unauthorized_claim_rejected(self):
        self.assertEqual(self.post("/session/automatic/claim","../../not-job").status_code,400)
        self.assertEqual(self.client.post("/session/automatic/claim",headers={"x-mv-auto-job":JOB}).status_code,401)

if __name__=="__main__":
    unittest.main()
