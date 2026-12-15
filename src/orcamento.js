let anterior;
export async function solicitar(dados, produto, variacao, page) {
  const payload = {
    ...dados,
    product: produto?.id || "",
    variation: variacao?.name || "",
    page,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = String(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  );
  if (anterior?.digest !== digest || Date.now() - anterior.time > 300000)
    anterior = { digest, key: crypto.randomUUID(), time: Date.now() };
  const response = await fetch("/api/orcamento", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, key: anterior.key }),
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(String(response.status));
  const { id } = await response.json();
  if (!id) throw new Error("id");
  return id;
}
export function finalizar(id, url) {
  let abriu = false;
  const abrir = () => {
    if (!abriu) {
      abriu = true;
      window.location.href = url;
    }
  };
  const key = "nm-ads-" + id;
  try {
    if (window.gtag && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      window.gtag("event", "conversion", {
        send_to: "AW-18195282845/0LjFCOHi5r0cEJ33l-RD",
        transaction_id: id,
        event_callback: abrir,
      });
      setTimeout(abrir, 900);
      return;
    }
  } catch {
    /* O bloqueio de cookies não deve impedir o contato. */
  }
  abrir();
}
