"""Compatibility-only HTTP control layer. Never modify the trained app.py routines."""
import hashlib
import hmac
import json
import os
import re
from pathlib import Path
from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse
import httpx


def register_compat(api, profile_volume, owner_dir=None):
    """Register the legacy Histórias control contract without altering trained routes."""
    owner_path = Path(owner_dir or "/data/browser") / "historia-owner.sha256"
    secret = os.environ.get("MV_BROWSER_CONTROL_SECRET", "")
    origin = os.environ.get("MV_BROWSER_PUBLIC_ORIGIN", "").rstrip("/")

    async def native(method, path, payload=None):
        headers = {"Authorization": "Bearer " + secret}
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=api),
            base_url="http://localhost",
            timeout=105,
        ) as client:
            response = await client.request(method, path, headers=headers, json=payload)
        if response.status_code >= 400:
            # Return only fixed codes produced by the original trained controller.
            # Never return page content, prompts, or credentials.
            code = "hist_flow_native_operation_failed"
            try:
                candidate = response.json().get("detail")
                if isinstance(candidate, str) and re.fullmatch(
                    r"(?:flow_[a-z_]{3,64}|browser_not_running|invalid_draft|image_rights_confirmation_required)",
                    candidate,
                ):
                    code = candidate
            except (ValueError, AttributeError, TypeError):
                pass
            raise HTTPException(409 if response.status_code < 500 else 503, code)
        return response.json()

    @api.post("/control")
    async def story_control(request: Request):
        if len(secret) < 32 or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + secret
        ):
            raise HTTPException(401, "unauthorized")
        raw = await request.body()
        if len(raw) > 4_100_000:
            raise HTTPException(413, "payload_too_large")
        try:
            body = json.loads(raw)
        except (ValueError, TypeError):
            raise HTTPException(400, "invalid_request") from None
        if not isinstance(body, dict):
            raise HTTPException(400, "invalid_request")
        action, key = body.get("action"), body.get("userKey")
        if action not in ("start", "status", "disconnect", "verify", "health", "save", "run-test"):
            raise HTTPException(400, "invalid_action")
        if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{64}", key):
            raise HTTPException(400, "invalid_user_key")
        digest = hashlib.sha256(key.encode("ascii")).hexdigest()

        # Personal browser: persist one owner, never allow another user to see
        # the shared native Chrome profile. Pinning uses an exclusive file create.
        if not owner_path.exists():
            if action != "start":
                return {"active": False, "ready": action == "health", "generationReady": False}
            owner_path.parent.mkdir(parents=True, exist_ok=True)
            try:
                fd = os.open(str(owner_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "w", encoding="ascii") as file:
                    file.write(digest)
                await profile_volume.commit.aio()
            except FileExistsError:
                pass
        saved = owner_path.read_text(encoding="ascii").strip()
        if not hmac.compare_digest(saved, digest):
            raise HTTPException(403, "hist_flow_owner_mismatch")

        if action == "health":
            result = await native("GET", "/health")
            return {"ready": bool(result.get("configured")), "generationReady": bool(result.get("ready"))}
        if action == "status":
            result = await native("GET", "/session/status")
            return {"active": bool(result.get("running"))}
        if action == "start":
            await native("POST", "/session/start", {"purpose": "flow"})
            ticket = await native("POST", "/session/view-ticket")
            token = ticket.get("ticket")
            if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
                raise HTTPException(503, "view_ticket_unavailable")
            return {"active": True, "liveViewUrl": origin + "/view#" + token}
        if action in ("disconnect", "save"):
            await native("POST", "/session/stop")
            if action == "save":
                return {"active": False, "loginSaved": True, "cookieCount": 0}
            return {"active": False}
        if action == "verify":
            status = await native("GET", "/session/status")
            if not status.get("running"):
                return {"active": False}
            result = await native("GET", "/session/inspect")
            return {"active": True, "observed": {
                "editor": bool(result.get("flowProjectOpen")),
                "loginRequired": False,
                "credits": None,
            }}
        if action == "run-test":
            if body.get("generateConfirmed") is not True:
                raise HTTPException(400, "generation_confirmation_required")
            images = body.get("images", [])
            if not isinstance(images, list) or len(images) > 3:
                raise HTTPException(400, "invalid_images")
            if images and body.get("imageRightsConfirmed") is not True:
                raise HTTPException(400, "image_rights_confirmation_required")
            staged = await native("POST", "/session/stage", {
                "prompt": body.get("prompt"),
                "images": images,
                "imageRightsConfirmed": body.get("imageRightsConfirmed"),
                "configureSettings": True,
            })
            status = await native("GET", "/session/status")
            diagnostic_events = (status.get("diagnostics") or {}).get("events", [])
            events = [{"code": str(x.get("code", ""))[:64]}
                      for x in diagnostic_events[-60:]
                      if isinstance(x, dict) and isinstance(x.get("code"), str)]
            submitted = staged.get("generationStarted") is True
            return {
                "stage": "generation" if submitted else "references",
                "generated": False,
                "detail": "flow_generation_submitted_not_verified" if submitted else "flow_draft_staged_without_confirmed_generation",
                "events": events,
            }
        raise HTTPException(400, "invalid_action")

    @api.get("/view", response_class=HTMLResponse)
    async def legacy_view():
        # The original native /viewer uses a one-time server-generated ticket.
        return HTMLResponse("""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <meta name="referrer" content="no-referrer"></head><body>
        <p>Redirecionando para a tela privada…</p>
        <script>
        const token=location.hash.slice(1);
        history.replaceState(null,"",location.pathname);
        if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
            location.replace("/viewer?ticket="+encodeURIComponent(token));
        } else document.body.textContent="Acesso não autorizado";
        </script></body></html>""", headers={"Cache-Control": "no-store"})
