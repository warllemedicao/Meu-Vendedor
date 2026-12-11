"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { marketplaceAction } from "@/lib/marketplace";
import type { ShopeePerformanceReport } from "@/types/marketplace";
import { ProductCatalog } from "./ProductCatalog";
import { PublicProductCatalog } from "./PublicProductCatalog";

const tabs = ["Produtos", "Ofertas", "Performance"] as const;
const control = "rounded-md border border-border bg-surface px-3 py-2 text-sm";
const action = "rounded-md bg-[#b93620] px-3 py-2 text-sm font-medium text-white disabled:opacity-50";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const isoDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const periodChoices = [["today", "Hoje"], ["week", "Últimos 7 dias"], ["month", "Últimos 30 dias"], ["custom", "Período personalizado"]];

export function ShopeeWorkspace({ connected, signedIn }: { connected: boolean; signedIn: boolean }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Produtos");
  return <section className="space-y-4" aria-label="Shopee">
    <header className="rounded-lg border border-[#EE4D2D]/50 bg-surface px-3 pt-3">
      <div className="inline-flex rounded-md bg-white px-2 py-1">
        <Image unoptimized src="/products/shopee/commercial-logo.svg" alt="Shopee" width={140} height={40} className="h-8 w-auto max-w-44" />
      </div>
      <nav aria-label="Seções da Shopee" className="mt-2 flex gap-2 border-t border-border">
        {tabs.map(item => <button type="button" key={item} aria-current={item === tab ? "page" : undefined}
          onClick={() => setTab(item)} className={`flex-1 border-b-2 px-2 py-3 text-center text-sm sm:flex-none sm:px-5 ${item === tab ? "border-[#EE4D2D] bg-[#EE4D2D]/10 font-semibold text-[#b93620] dark:text-[#ff927b]" : "border-transparent text-muted"}`}>{item}</button>)}
      </nav>
    </header>
    <div hidden={tab !== "Produtos"}>
      {connected ? <ProductCatalog shopeeStyle /> : <PublicProductCatalog platformFilter="shopee" />}
    </div>
    {tab !== "Produtos" && (!connected
      ? <p className="text-sm text-muted">{signedIn ? "Conecte sua conta Shopee para consultar esta seção." : "Entre para consultar sua conta Shopee."} <Link href={signedIn ? "/contas" : "/entrar"} className="underline">{signedIn ? "Conta e conexões" : "Entrar"}</Link></p>
      : tab === "Ofertas" ? <ProductCatalog shopeeStyle promotional /> : <Performance />)}
  </section>;
}

function todayAndPrevious(days = 1) {
  const now = Date.now();
  return { from: isoDate.format(now - (days - 1) * 86_400_000), to: isoDate.format(now) };
}

function Performance() {
  const [period, setPeriod] = useState("week");
  const [range, setRange] = useState(() => todayAndPrevious(7));
  const [report, setReport] = useState<ShopeePerformanceReport | null>(null);
  const [validated, setValidated] = useState<ShopeePerformanceReport | null>(null);
  const [validationId, setValidationId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [validating, setValidating] = useState(false);
  const sequence = useRef(0);

  useEffect(() => {
    let active = true;
    const requestId = ++sequence.current;
    void marketplaceAction("shopee_performance", range).then(value => {
      if (active && requestId === sequence.current) setReport(value);
    }).catch(error => {
      if (active && requestId === sequence.current) setError(error instanceof Error ? error.message : "Relatório indisponível.");
    }).finally(() => { if (active && requestId === sequence.current) setBusy(false); });
    return () => { active = false; };
  }, [range]);

  function load(next: typeof range) {
    sequence.current++;
    setReport(null); setValidated(null); setError(""); setBusy(true); setRange(next);
  }

  const value = (cents: number) => currency.format(cents / 100);
  return <div className="space-y-3">
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      load({ from: String(data.get("from")), to: String(data.get("to")) });
    }}>
      <label className="grid gap-1 text-sm">Período
        <select className={control} value={period} onChange={event => {
          const next = event.target.value;
          setPeriod(next);
          if (next !== "custom") load(todayAndPrevious(next === "week" ? 7 : next === "month" ? 30 : 1));
        }}>{periodChoices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      </label>
      {period === "custom" && <>
        <label className="grid gap-1 text-sm">De<input type="date" name="from" className={control} defaultValue={range.from} required /></label>
        <label className="grid gap-1 text-sm">Até<input type="date" name="to" className={control} defaultValue={range.to} max={todayAndPrevious().to} required /></label>
        <button className={action} type="submit">Consultar</button>
      </>}
    </form>
    {busy && <p role="status" className="text-sm">Carregando performance…</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {report && <>
      {report.partial && <p role="status" className="text-sm text-muted">Resultado parcial. Escolha um período menor para conferir o total.</p>}
      <dl className="divide-y divide-border rounded-lg border border-border bg-surface px-3 text-sm">
        {[
          ["Pedidos registrados", report.orders], ["Confirmados", report.confirmed], ["Cancelados", report.cancelled],
          ["Valor dos pedidos confirmados", report.sales === null ? null : value(report.sales)],
          ["Comissão estimada (bruta)", report.estimated === null ? null : value(report.estimated)],
          ["Comissão validada (líquida)", validated?.validated == null ? null : value(validated.validated)],
        ].filter(([, amount]) => amount !== null).map(([label, amount]) =>
          <div key={label} className="flex justify-between gap-2 py-2"><dt>{label}</dt><dd className="font-semibold">{amount}</dd></div>
        )}
      </dl>
      {report.daily.length > 1 && <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm">Evolução por dia</summary>
        <DailyChart points={report.daily} />
        <div className="overflow-x-auto"><table className="mt-2 w-full text-left text-xs">
          <thead><tr>{["Dia", "Confirmados", "Vendas", "Comissão estimada"].map(column => <th key={column} className="p-1">{column}</th>)}</tr></thead>
          <tbody>{report.daily.map(point => <tr key={point.day}>
            <td className="p-1">{point.day.split("-").slice(1).reverse().join("/")}</td><td className="p-1">{point.confirmed}</td>
            <td className="p-1">{point.sales === null ? "—" : value(point.sales)}</td><td className="p-1">{point.estimated === null ? "—" : value(point.estimated)}</td>
          </tr>)}</tbody>
        </table></div>
      </details>}
      <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm">Consultar comissão validada</summary>
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async event => {
          event.preventDefault();
          const current = sequence.current;
          setValidating(true); setValidated(null); setError("");
          try {
            const result = await marketplaceAction("shopee_performance", { ...range, validationId });
            if (sequence.current === current) setValidated(result);
          } catch (failure) {
            if (sequence.current === current) setError(failure instanceof Error ? failure.message : "Comissão validada indisponível.");
          } finally { setValidating(false); }
        }}>
          <label className="grid gap-1 text-sm">Código de validação da Shopee
            <input className={control} inputMode="numeric" pattern="[1-9][0-9]{0,18}" value={validationId} onChange={event => setValidationId(event.target.value)} required />
          </label>
          <button className={action} disabled={validating} type="submit">{validating ? "Consultando…" : "Consultar"}</button>
        </form>
        {validated?.partial && <p className="mt-2 text-xs text-muted">Comissão validada parcial neste período.</p>}
      </details>
    </>}
  </div>;
}

function DailyChart({ points }: { points: ShopeePerformanceReport["daily"] }) {
  const metrics = [
    { name: "Pedidos confirmados", values: points.map(point => point.confirmed), color: "bg-[#EE4D2D]" },
    { name: "Comissão estimada", values: points.map(point => point.estimated ?? 0), color: "bg-orange-400" },
  ].filter(metric => metric.values.some(value => value > 0));
  if (!metrics.length) return null;
  return <div aria-hidden="true" className="mt-3 grid gap-2 sm:grid-cols-2">
    {metrics.map(metric => {
      const maximum = Math.max(...metric.values);
      return <div key={metric.name} className="text-xs text-muted">
        <p>{metric.name}</p>
        <div className="mt-1 flex h-12 items-end gap-1 border-b border-border">
          {metric.values.map((value, index) => <span key={points[index].day} className={`flex-1 rounded-t ${metric.color}`}
            style={{ height: `${value * 100 / maximum}%` }} />)}
        </div>
      </div>;
    })}
  </div>;
}
