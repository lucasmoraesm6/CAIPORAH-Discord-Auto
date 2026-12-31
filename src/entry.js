import worker from "./index.js";
import { handleFounderCenter } from "./founder-center.js";

const hexToBytes = hex => new Uint8Array((hex.match(/.{1,2}/g) || []).map(value => parseInt(value, 16)));
async function verify(body, signature, timestamp, publicKey) {
  try {
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hexToBytes(signature), new TextEncoder().encode(timestamp + body));
  } catch { return false; }
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}
function isFounderCenter(interaction) {
  return (interaction?.type === 2 && [
    "fundador-painel", "fundador-estatisticas", "fundador-seguranca", "fundador-moderacao", "fundador-sentinela"
  ].includes(interaction.data?.name)) ||
    (interaction?.type === 3 && /^fc:(stats|security|moderation|sentinel|home)$/.test(interaction.data?.custom_id || ""));
}
export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return worker.fetch(request, env, ctx);
    const body = await request.clone().text();
    let interaction;
    try { interaction = JSON.parse(body); } catch { return worker.fetch(request, env, ctx); }
    if (!isFounderCenter(interaction)) return worker.fetch(request, env, ctx);

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    if (!signature || !timestamp || !env.DISCORD_PUBLIC_KEY ||
        !(await verify(body, signature, timestamp, env.DISCORD_PUBLIC_KEY))) {
      return new Response("Invalid Discord signature", { status: 401 });
    }

    ctx.waitUntil((async () => {
      const url = "https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original";
      try {
        const result = await handleFounderCenter(interaction, env);
        const responseBody = result ? await result.json() : null;
        const payload = responseBody?.data || { content: "Não consegui concluir esta operação." };
        const updated = await fetch(url, {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
        });
        if (!updated.ok) console.error("CAIPORAH Founder Center: falha ao concluir interação", updated.status, await updated.text());
      } catch (error) {
        console.error("CAIPORAH Founder Center:", error?.stack || error?.message || String(error));
        await fetch(url, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "Ocorreu uma falha no Painel do Fundador. A equipe pode consultar os logs do Worker." })
        }).catch(() => null);
      }
    })());
    return json({ type: 5, data: { flags: 64 } });
  },
  async scheduled(controller, env, ctx) {
    if (worker.scheduled) return worker.scheduled(controller, env, ctx);
  }
};
