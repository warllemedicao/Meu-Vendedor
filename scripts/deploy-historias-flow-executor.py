"""Deploy MANUAL da cópia fiel Histórias; não altera Produtos."""
import os
import sys
from pathlib import Path
import subprocess
import importlib.util
import modal

root=Path(__file__).resolve().parent.parent
if os.environ.get("HIST_FLOW_MIGRATION_APPROVED") != "true":
    raise SystemExit("Migração bloqueada: validar primeiro o contrato /control vs /session/*, autenticação e UI.")
secret=os.environ.get("HIST_FLOW_EXECUTOR_SECRET","")
origin=os.environ.get("HIST_FLOW_BROWSER_PUBLIC_ORIGIN","")
if len(secret)<32 or not origin.startswith("https://") or origin.endswith("/"):
    raise SystemExit("Configurar HIST_FLOW_EXECUTOR_SECRET e HIST_FLOW_BROWSER_PUBLIC_ORIGIN (origem HTTPS exata).")
spec=importlib.util.spec_from_file_location("historia_flow_modal",root/"executors/historia_flow/modal_app.py")
module=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=module
spec.loader.exec_module(module)
app=modal.App.lookup("meu-vendedor-historia-flow",create_if_missing=True)
image=module.image.build(app)
values={"MV_BROWSER_CONTROL_SECRET":secret,"MV_BROWSER_PUBLIC_ORIGIN":origin,"MV_FLOW_EXECUTOR_SECRET":secret,"MV_FLOW_BROWSER_IMAGE":image.object_id}
try:
    modal.Secret.from_name("mv-historia-flow-control").update(values)
except modal.exception.NotFoundError:
    modal.Secret.objects.create("mv-historia-flow-control",values)
raise SystemExit(subprocess.call([sys.executable,"-m","modal","deploy","executors/historia_flow/modal_app.py"],cwd=root))
