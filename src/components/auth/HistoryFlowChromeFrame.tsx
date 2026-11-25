"use client";

/**
 * The HIST_FLOW Chrome viewer is shared by Redes and Histórias.
 * The remote desktop remains 1280×800; its screenshot is only scaled to fit
 * the available panel width. Never change the remote browser viewport here.
 */
export function HistoryFlowChromeFrame({ src }: { src: string }) {
  return <div className="min-w-0 w-full overflow-hidden rounded-lg border border-border"
    aria-label="Tela incorporada do Chrome de Histórias">
    <iframe
      title="Navegador Google Flow de Histórias"
      src={src}
      referrerPolicy="no-referrer"
      className="block aspect-[8/5] w-full border-0"
    />
  </div>;
}
