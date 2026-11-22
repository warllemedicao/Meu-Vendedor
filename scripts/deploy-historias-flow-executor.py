"""Deploy only the isolated Histórias Flow executor using the second Modal account."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import modal

root = Path(__file__).resolve().parent.parent
secret = os.environ.get("HIST_FLOW_EXECUTOR_SECRET", "")
if len(secret) < 32:
    raise SystemExit("HIST_FLOW_EXECUTOR_SECRET must contain at least 32 characters.")
spec = importlib.util.spec_from_file_location("historia_flow_executor_deploy", root / "executors/robo_historia_flow/modal_app.py")
module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = module
spec.loader.exec_module(module)
app = modal.App.lookup("meu-vendedor-historia-flow", create_if_missing=True)
image = module.image.build(app)
values = {"MV_FLOW_EXECUTOR_SECRET": secret, "MV_FLOW_BROWSER_IMAGE": image.object_id}
try:
    modal.Secret.from_name("mv-historia-flow-control").update(values)
except modal.exception.NotFoundError:
    modal.Secret.objects.create("mv-historia-flow-control", values)
raise SystemExit(subprocess.call([sys.executable, "-m", "modal", "deploy", "executors/robo_historia_flow/modal_app.py"], cwd=root))
