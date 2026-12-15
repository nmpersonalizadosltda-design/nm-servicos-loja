import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("rotas carregam sem require de módulos ESM como na Vercel", () => {
  const routes = ["orcamento", "pedido", "whatsapp", "fila", "meta-status"];
  const script = routes.map(name => "await import('./api/" + name + ".js')").join(";\n");
  assert.doesNotThrow(() => execFileSync(process.execPath, [
    "--no-experimental-require-module", "--input-type=module", "-e", script
  ]));
});
