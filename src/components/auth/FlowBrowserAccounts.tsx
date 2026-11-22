"use client";

import { useState } from "react";
import { PrivateBrowserConnection } from "./PrivateBrowserConnection";
import { Clapperboard, Film } from "lucide-react";

type FlowModule = "products" | "stories";

/** Product and story sessions must never share an executor or browser profile. */
export function FlowBrowserAccounts() {
  const [module, setModule] = useState<FlowModule>("products");
  return <section className="space-y-3 sm:col-span-2" aria-label="Contas Google Flow">
    <div role="tablist" aria-label="Navegadores Google Flow" className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface p-2">
      <button type="button" role="tab" id="flow-products-tab" aria-controls="flow-products-panel"
        aria-selected={module === "products"} onClick={() => setModule("products")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "products" ? "bg-primary text-background" : "text-muted"}`}>
        <Clapperboard className="h-4 w-4" /> Flow de Produtos
      </button>
      <button type="button" role="tab" id="flow-stories-tab" aria-controls="flow-stories-panel"
        aria-selected={module === "stories"} onClick={() => setModule("stories")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "stories" ? "bg-primary text-background" : "text-muted"}`}>
        <Film className="h-4 w-4" /> Flow de Histórias
      </button>
    </div>
    <div role="tabpanel" id="flow-products-panel" aria-labelledby="flow-products-tab" hidden={module !== "products"}>
      {module === "products" && <PrivateBrowserConnection />}
    </div>
    <div role="tabpanel" id="flow-stories-panel" aria-labelledby="flow-stories-tab" hidden={module !== "stories"}>
      {module === "stories" && <article className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h3 className="font-semibold">Google Flow de Histórias · navegador independente</h3>
        <p className="text-sm text-muted">Esta área será conectada exclusivamente à nova conta Modal de Histórias. O navegador e o login de Produtos não serão utilizados aqui.</p>
        <p role="status" className="text-sm">Aguardando implantação e configuração do executor de Histórias. O login ficará disponível após a validação da conexão segura.</p>
        <p className="text-xs text-muted">Quando habilitado, você poderá entrar ou sair da sua conta Google diretamente no navegador oficial, respeitando os limites de uso do Flow. Não informe senhas ao Meu Vendedor.</p>
      </article>}
    </div>
  </section>;
}
