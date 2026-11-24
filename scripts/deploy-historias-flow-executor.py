"""Implanta apenas o Histórias Flow: reutiliza Secrets do GitHub e URL pública já verificada."""
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

import modal

ROOT = Path(__file__).resolve().parent.parent
EXPECTED_ORIGIN = "https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run"
APP_NAME = "meu-vendedor-historia-flow"
SECRET_NAME = "mv-historia-flow-control"

if os.getenv("HIST_FLOW_MIGRATION_APPROVED") != "true":
    raise SystemExit("Publicação de Histórias não autorizada.")
secret = os.getenv("HIST_FLOW_EXECUTOR_SECRET", "")
origin = os.getenv("HIST_FLOW_BROWSER_PUBLIC_ORIGIN", "")
parsed = urlsplit(origin)
if len(secret) < 32 or origin != EXPECTED_ORIGIN or (
    parsed.scheme != "https" or parsed.path or parsed.query or parsed.fragment
):
    raise SystemExit("Secret ausente ou origem do Modal diferente do endereço previamente confirmado.")

# Modal Secret inclui variáveis exclusivamente do executor de Histórias.
# Não altera Secret, volume nem aplicativo de Produtos.
values = {
    "MV_BROWSER_CONTROL_SECRET": secret,
    "MV_BROWSER_PUBLIC_ORIGIN": origin,
}
# This is a code-only update. Reuse the existing Modal Secret without
# overwriting or rotating its values: rotating this Secret also changes the
# per-user profile binding derived by the Supabase Edge Function.
modal.Secret.from_name(SECRET_NAME)
print("Histórias: reutilizando Secret existente, sem rotação.", flush=True)

command = [sys.executable, "-m", "modal", "deploy", "executors/historia_flow/modal_app.py"]
result = subprocess.run(command, cwd=ROOT, check=False)
raise SystemExit(result.returncode)
