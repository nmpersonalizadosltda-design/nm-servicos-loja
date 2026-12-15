import { auth } from "./firebase/config";
export async function criarPedido(body) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/pedido", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error("Falha ao confirmar pedido");
  const result = await response.json();
  if (!result.id) throw new Error("Pedido sem identificação");
  return result;
}
