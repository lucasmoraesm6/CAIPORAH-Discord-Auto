const GUILD = "1579525325849763842";
const API = "https://discord.com/api/v10";
const MARK = "CAIPORAH_BUNKER_CONTROL_STATE:";
const PANEL_MARK = "CAIPORAH • BUNKER CONTROL CENTER";
const reply = data => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
async function api(env, path, options = {}) {
  return fetch(API + path, { ...options, headers: { Authorization: "Bot " + env.DISCORD_TOKEN, "Content-Type": "application/json", ...(options.headers || {}) } });
}
const norm = s => (s || "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]/g, "");
const esc = s => String(s || "").replace(/([_*~|])/g, "\\$1").slice(0, 900);
const pct = p => Math.max(0, Math.min(100, Math.round(Number(p) || 0)));
function progressBar(value) { const n = Math.round(pct(value) / 5); return "▰".repeat(n) + "▱".repeat(20 - n); }
function currentProgress(prod, now = Date.now()) {
  if (!prod) return 0;
  const elapsed = (prod.elapsedMs || 0) + (prod.startedAt && !prod.paused ? Math.max(0, now - prod.startedAt) : 0);
  return pct(elapsed / prod.durationMs * 100);
}
function remaining(prod, now = Date.now()) {
  if (!prod) return "—";
  const elapsed = (prod.elapsedMs || 0) + (prod.startedAt && !prod.paused ? Math.max(0, now - prod.startedAt) : 0);
  const mins = Math.ceil(Math.max(0, prod.durationMs - elapsed) / 60000);
  return mins >= 60 ? Math.floor(mins / 60) + "h " + (mins % 60) + "min" : mins + " min";
}
async function getChannels(env) {
  const r = await api(env, "/guilds/" + GUILD + "/channels");
  if (!r.ok) throw new Error("Não consegui consultar os canais do servidor.");
  return r.json();
}
async function staffAllowed(env, userId) {
  if (!userId) return false;
  const [rolesRes, memberRes, guildRes] = await Promise.all([api(env, "/guilds/" + GUILD + "/roles"), api(env, "/guilds/" + GUILD + "/members/" + userId), api(env, "/guilds/" + GUILD)]);
  if (!rolesRes.ok || !memberRes.ok || !guildRes.ok) return false;
  const [roles, member, guild] = await Promise.all([rolesRes.json(), memberRes.json(), guildRes.json()]);
  if (guild.owner_id === userId) return true;
  const allowed = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores"].includes(norm(r.name))).map(r => r.id);
  return (member.roles || []).some(id => allowed.includes(id));
}
async function findControlChannel(env, create = false) {
  const list = await getChannels(env);
  let channel = list.find(c => c.type === 0 && norm(c.name) === "controlebunker");
  if (channel || !create) return channel;
  const category = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
  if (!category) throw new Error('Não encontrei a categoria existente "Brabos RP". Não criei outra categoria.');
  const rolesRes = await api(env, "/guilds/" + GUILD + "/roles");
  if (!rolesRes.ok) throw new Error("Não consegui consultar os cargos.");
  const roles = await rolesRes.json();
  const staff = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores"].includes(norm(r.name)));
  if (!staff.length) throw new Error("Não encontrei os cargos Staff/ADM para proteger o painel.");
  const meRes = await api(env, "/users/@me");
  const me = meRes.ok ? await meRes.json() : null;
  const botId = me?.id || env.DISCORD_APP_ID;
  const overwrites = [{ id: GUILD, type: 0, deny: "1024" }, ...staff.map(r => ({ id: r.id, type: 0, allow: "84992" })), ...(botId ? [{ id: botId, type: 1, allow: "84992" }] : [])];
  const made = await api(env, "/guilds/" + GUILD + "/channels", { method: "POST", body: JSON.stringify({ name: "controle-bunker", type: 0, parent_id: category.id, topic: "Central privada da Staff • produção, progresso e encomendas do Bunker.", permission_overwrites: overwrites }) });
  if (!made.ok) throw new Error("Não consegui criar #controle-bunker. Confira a permissão Gerenciar Canais do bot.");
  return made.json();
}
async function messages(env, channelId) {
  const r = await api(env, "/channels/" + channelId + "/messages?limit=100");
  if (!r.ok) throw new Error("Não consegui ler as mensagens do painel.");
  return r.json();
}
async function loadState(env, channelId) {
  const list = await messages(env, channelId);
  const stored = list.filter(m => (m.content || "").startsWith(MARK));
  if (stored.length) {
    try {
      const first = stored[0].content.slice(MARK.length);
      let raw;
      if (/^\d+\/\d+:/.test(first)) {
        const ordered = stored.map(m => {
          const match = m.content.slice(MARK.length).match(/^(\d+)\/(\d+):(.*)$/s);
          return match ? { index: Number(match[1]), chunk: match[3] } : null;
        }).filter(Boolean).sort((x, y) => x.index - y.index);
        raw = ordered.map(x => x.chunk).join("");
      } else raw = first;
      return { state: JSON.parse(raw), stateMessageIds: stored.slice().sort((a, b) => { const ai = Number((a.content.slice(MARK.length).match(/^(\\d+)\\//) || [0, 0])[1]); const bi = Number((b.content.slice(MARK.length).match(/^(\\d+)\\//) || [0, 0])[1]); return ai - bi; }).map(m => m.id), list };
    } catch {}
  }
  return { state: { production: null, orders: [], history: [], nextOrder: 1 }, stateMessageIds: [], list };
}
async function saveState(env, channelId, state, stateMessageIds = []) {
  const raw = JSON.stringify(state), size = 1700, chunks = [];
  for (let i = 0; i < raw.length; i += size) chunks.push(raw.slice(i, i + size));
  if (!chunks.length) chunks.push("{}");
  const ids = [];
  for (let i = 0; i < chunks.length; i++) {
    const content = MARK + i + "/" + chunks.length + ":" + chunks[i], oldId = stateMessageIds[i];
    const r = oldId
      ? await api(env, "/channels/" + channelId + "/messages/" + oldId, { method: "PATCH", body: JSON.stringify({ content }) })
      : await api(env, "/channels/" + channelId + "/messages", { method: "POST", body: JSON.stringify({ content }) });
    if (!r.ok) throw new Error("Não consegui salvar os dados do Bunker.");
    ids.push((await r.json()).id);
  }
  for (const extra of stateMessageIds.slice(chunks.length)) await api(env, "/channels/" + channelId + "/messages/" + extra, { method: "DELETE" });
  return ids;
}
function statusLabel(status) { return ({ aguardando: "🕓 Aguardando", em_producao: "🔧 Em produção", pronto: "📬 Pronto", entregue: "✅ Entregue", cancelado: "❌ Cancelado" })[status] || status; }
function panelPayload(state) {
  const prod = state.production, now = Date.now(), percent = currentProgress(prod, now);
  const active = !!prod && !prod.paused && percent < 100;
  const productionStatus = !prod ? "SEM PRODUÇÃO" : percent >= 100 ? "CONCLUÍDA" : prod.paused ? "PAUSADA" : "ATIVA";
  const color = active ? 0x8B5CF6 : prod && percent >= 100 ? 0x22C55E : 0x6B7280;
  const productionText = !prod ? "Nenhum produto em fabricação no momento.\nUse **Iniciar produção** para cadastrar um novo ciclo." :
    "**Produto:** " + esc(prod.product) + "\n**Quantidade:** " + esc(prod.quantity || "Não informada") +
    "\n**Status:** " + (active ? "🟢 ATIVO" : prod.paused && percent < 100 ? "🟡 PAUSADO" : "✅ CONCLUÍDO") +
    "\n**Progresso:** " + percent + "%\n" + progressBar(percent) +
    "\n**Tempo restante:** " + (percent >= 100 ? "Finalizado" : remaining(prod, now)) +
    (prod.notes ? "\n**Observações:** " + esc(prod.notes) : "");
  const pending = (state.orders || []).filter(o => !["entregue", "cancelado"].includes(o.status)).slice(0, 8);
  const orderText = pending.length ? pending.map(o => "**" + o.id + " • " + esc(o.product) + "**\nCliente: " + esc(o.customer) + " • Qtd: " + esc(o.quantity) + "\nStatus: " + statusLabel(o.status) + " • Prioridade: " + esc(o.priority) + (o.deadline ? " • Prazo: " + esc(o.deadline) : "")).join("\n\n") : "Nenhuma encomenda pendente.";
  const waiting = (state.orders || []).filter(o => o.status === "aguardando").length;
  const working = (state.orders || []).filter(o => o.status === "em_producao").length;
  const completed = (state.orders || []).filter(o => o.status === "entregue").length;
  const activeOrders = (state.orders || []).filter(o => !["entregue", "cancelado"].includes(o.status)).slice(0, 25);
  const selectOptions = activeOrders.length ? activeOrders.map(o => ({ label: (o.id + " • " + o.product).slice(0, 100), value: o.id, description: (o.customer + " • " + statusLabel(o.status)).slice(0, 100) })) : [{ label: "Nenhuma encomenda cadastrada", value: "none" }];
  return {
    embeds: [{ title: "🏭 CAIPORAH INDUSTRIES  |  BUNKER CONTROL CENTER", description: "Central de operações • gerenciamento de produção e encomendas\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n**SITUAÇÃO DO BUNKER**  " + (active ? "🟢 EM OPERAÇÃO" : prod?.paused && percent < 100 ? "🟡 PAUSADO" : "⚫ PARADO"), color,
      fields: [
        { name: "⚙️ PRODUÇÃO ATUAL", value: productionText, inline: false },
        { name: "📦 FILA DE ENCOMENDAS", value: orderText.slice(0, 1024), inline: false },
        { name: "📊 INDICADORES", value: "🕓 Aguardando: **" + waiting + "**\n🔧 Em produção: **" + working + "**\n✅ Entregues: **" + completed + "**", inline: true },
        { name: "🗂️ HISTÓRICO", value: (state.history || []).slice(-3).reverse().map(h => "• " + esc(h.product) + " — " + esc(h.result)).join("\n").slice(0, 900) || "Sem registros ainda.", inline: true }
      ], footer: { text: PANEL_MARK + " • Atualização automática a cada minuto" }, timestamp: new Date().toISOString()
    }],
    components: [
      { type: 1, components: [
        { type: 2, style: 1, label: "Iniciar produção", custom_id: "bctrl:newprod", emoji: { name: "🏭" } },
        { type: 2, style: 2, label: prod?.paused && percent < 100 ? "Retomar" : "Pausar", custom_id: "bctrl:toggle", disabled: !prod || percent >= 100, emoji: { name: prod?.paused ? "▶️" : "⏸️" } },
        { type: 2, style: 2, label: "Ajustar progresso", custom_id: "bctrl:adjust", disabled: !prod || percent >= 100, emoji: { name: "📊" } }
      ]},
      { type: 1, components: [{ type: 3, custom_id: "bctrl:orderstatus", placeholder: "Gerenciar encomenda", min_values: 1, max_values: 1, disabled: !activeOrders.length, options: selectOptions }] },
      { type: 1, components: [
        { type: 2, style: 3, label: "Nova encomenda", custom_id: "bctrl:order", emoji: { name: "📦" } },
        { type: 2, style: 2, label: "Atualizar painel", custom_id: "bctrl:refresh", emoji: { name: "🔄" } }
      ]}
    ]
  };
}
function input(id, label, placeholder, style = 1, required = true, max = 100) {
  return { type: 18, label, component: { type: 4, custom_id: id, style, min_length: required ? 1 : 0, max_length: max, required, placeholder } };
}
function modal(customId, title, fields) { return { type: 9, data: { custom_id: customId, title, components: fields } }; }
function getField(data, id) {
  for (const row of data.components || []) { const c = row.component || row; if (c.custom_id === id) return String(c.value || "").trim(); }
  return "";
}
async function publishPanel(env, channelId, state, panelMessageId) {
  const payload = panelPayload(state);
  const r = panelMessageId ? await api(env, "/channels/" + channelId + "/messages/" + panelMessageId, { method: "PATCH", body: JSON.stringify(payload) }) : await api(env, "/channels/" + channelId + "/messages", { method: "POST", body: JSON.stringify(payload) });
  if (!r.ok) throw new Error("Não consegui publicar/atualizar o painel visual do Bunker.");
  return (await r.json()).id;
}
export async function configureBunkerControl(env) {
  const channel = await findControlChannel(env, true), loaded = await loadState(env, channel.id);
  const stateId = await saveState(env, channel.id, loaded.state, loaded.stateMessageIds);
  const panel = loaded.list.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK)));
  const panelId = await publishPanel(env, channel.id, loaded.state, panel?.id);
  return { channelId: channel.id, panelId, stateId };
}
export async function handleBunkerControl(interaction, env) {
  const custom = interaction.data?.custom_id || "", command = interaction.data?.name;
  if (interaction.type === 2 && command === "configurar-bunker-control") {
    const actor = interaction.member?.user?.id;
    if (interaction.guild_id !== GUILD || !actor || !(await staffAllowed(env, actor))) return reply({ type: 4, data: { content: "Somente a Staff pode configurar o Bunker Control Center.", flags: 64 } });
    try { const ids = await configureBunkerControl(env); return reply({ type: 4, data: { content: "🏭 **Bunker Control Center configurado!**\nCanal privado: <#" + ids.channelId + ">\nPainel criado/atualizado e dados salvos. 💜", flags: 64 } }); }
    catch (e) { return reply({ type: 4, data: { content: e.message || "Falha ao configurar o painel.", flags: 64 } }); }
  }
  if (!custom.startsWith("bctrl:")) return null;
  const actor = interaction.member?.user?.id || interaction.user?.id;
  if (interaction.guild_id !== GUILD || !(await staffAllowed(env, actor))) return reply({ type: 4, data: { content: "🔒 Esta função é exclusiva da Staff autorizada.", flags: 64 } });
  const channel = await findControlChannel(env, false);
  if (!channel || interaction.channel_id !== channel.id) return reply({ type: 4, data: { content: "Use os controles dentro de #controle-bunker.", flags: 64 } });
  const loaded = await loadState(env, channel.id), state = loaded.state;
  const panel = loaded.list.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK))), panelId = panel?.id;
  if (interaction.type === 3 && custom === "bctrl:newprod") return reply(modal("bctrl:submitprod", "Iniciar produção", [
    input("product", "Nome do produto", "Digite o produto que será fabricado", 1, true, 80),
    input("duration", "Duração total em minutos", "Ex.: 120", 1, true, 8),
    input("quantity", "Quantidade", "Ex.: 50 unidades", 1, false, 40),
    input("notes", "Observações", "Detalhes opcionais", 2, false, 300)
  ]));
  if (interaction.type === 3 && custom === "bctrl:order") return reply(modal("bctrl:submitorder", "Registrar encomenda", [
    input("customer", "Cliente / responsável", "Nick ou identificação", 1, true, 80),
    input("orderproduct", "Produto solicitado", "Nome do produto", 1, true, 80),
    input("orderquantity", "Quantidade", "Ex.: 20 unidades", 1, true, 40),
    input("priority", "Prioridade", "Normal, Alta ou Urgente", 1, true, 20),
    input("deadline", "Prazo (opcional)", "Ex.: Hoje às 22h", 1, false, 60)
  ]));
  if (interaction.type === 3 && custom === "bctrl:adjust") return reply(modal("bctrl:submitadjust", "Ajustar progresso", [input("percent", "Nova porcentagem", "Digite um valor de 0 a 100", 1, true, 3)]));
  if (interaction.type === 3 && custom === "bctrl:toggle") {
    const p = state.production;
    if (!p || currentProgress(p) >= 100) return reply({ type: 4, data: { content: "Não existe produção ativa para pausar ou retomar.", flags: 64 } });
    if (p.paused) { p.paused = false; p.startedAt = Date.now(); }
    else { p.elapsedMs = (p.elapsedMs || 0) + Math.max(0, Date.now() - (p.startedAt || Date.now())); p.startedAt = null; p.paused = true; }
    await saveState(env, channel.id, state, loaded.stateMessageIds);
    return reply({ type: 7, data: panelPayload(state) });
  }
  if (interaction.type === 3 && custom === "bctrl:refresh") return reply({ type: 7, data: panelPayload(state) });
  if (interaction.type === 3 && custom === "bctrl:orderstatus") {
    const order = (state.orders || []).find(o => o.id === interaction.data.values?.[0]);
    if (!order) return reply({ type: 4, data: { content: "Encomenda não encontrada.", flags: 64 } });
    return reply(modal("bctrl:submitorderstatus:" + order.id, "Atualizar " + order.id, [input("status", "Novo status", "aguardando, em_producao, pronto, entregue ou cancelado", 1, true, 20)]));
  }
  if (interaction.type === 5 && custom === "bctrl:submitprod") {
    const duration = Number(getField(interaction.data, "duration"));
    if (!Number.isFinite(duration) || duration < 1 || duration > 10080) return reply({ type: 4, data: { content: "Informe uma duração entre 1 e 10080 minutos.", flags: 64 } });
    if (state.production && currentProgress(state.production) < 100) state.history = [...(state.history || []), { product: state.production.product, result: "Substituída antes da conclusão" }].slice(-20);
    state.production = { product: getField(interaction.data, "product"), durationMs: duration * 60000, quantity: getField(interaction.data, "quantity"), notes: getField(interaction.data, "notes"), elapsedMs: 0, startedAt: Date.now(), paused: false, createdAt: Date.now() };
    await saveState(env, channel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId);
    return reply({ type: 4, data: { content: "🟢 Produção iniciada: **" + esc(state.production.product) + "**. O progresso será calculado automaticamente e atualizado a cada minuto.", flags: 64 } });
  }
  if (interaction.type === 5 && custom === "bctrl:submitorder") {
    if (!state.orders) state.orders = [];
    if (state.orders.length >= 100) return reply({ type: 4, data: { content: "Limite de 100 encomendas no histórico. Arquive pedidos antigos antes de adicionar mais.", flags: 64 } });
    const id = "B" + String(state.nextOrder || 1).padStart(3, "0"); state.nextOrder = (state.nextOrder || 1) + 1;
    state.orders.push({ id, customer: getField(interaction.data, "customer"), product: getField(interaction.data, "orderproduct"), quantity: getField(interaction.data, "orderquantity"), priority: getField(interaction.data, "priority") || "Normal", deadline: getField(interaction.data, "deadline"), status: "aguardando", createdAt: Date.now() });
    await saveState(env, channel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId);
    return reply({ type: 4, data: { content: "📦 Encomenda **" + id + "** registrada com sucesso!", flags: 64 } });
  }
  if (interaction.type === 5 && custom === "bctrl:submitadjust") {
    const value = Number(getField(interaction.data, "percent"));
    if (!Number.isFinite(value) || value < 0 || value > 100 || !state.production) return reply({ type: 4, data: { content: "Porcentagem inválida ou nenhuma produção cadastrada.", flags: 64 } });
    const p = state.production; p.elapsedMs = p.durationMs * value / 100; p.startedAt = p.paused || value === 100 ? null : Date.now();
    if (value === 100) { p.paused = true; state.history = [...(state.history || []), { product: p.product, result: "Concluída" }].slice(-20); }
    await saveState(env, channel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId);
    return reply({ type: 4, data: { content: "📊 Progresso atualizado para **" + pct(value) + "%**.", flags: 64 } });
  }
  if (interaction.type === 5 && custom.startsWith("bctrl:submitorderstatus:")) {
    const id = custom.split(":")[2], status = norm(getField(interaction.data, "status"));
    const allowed = ["aguardando", "emproducao", "pronto", "entregue", "cancelado"];
    if (!allowed.includes(status)) return reply({ type: 4, data: { content: "Status inválido. Use aguardando, em_producao, pronto, entregue ou cancelado.", flags: 64 } });
    const order = (state.orders || []).find(o => o.id === id);
    if (!order) return reply({ type: 4, data: { content: "Encomenda não encontrada.", flags: 64 } });
    order.status = ({ emproducao: "em_producao" })[status] || status; order.updatedAt = Date.now();
    await saveState(env, channel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId);
    return reply({ type: 4, data: { content: "Encomenda **" + id + "** atualizada: **" + statusLabel(order.status) + "**.", flags: 64 } });
  }
  return null;
}
export async function refreshBunkerControl(env) {
  try {
    const channel = await findControlChannel(env, false);
    if (!channel) return { skipped: true };
    const loaded = await loadState(env, channel.id), p = loaded.state.production;
    if (p && !p.paused && currentProgress(p) >= 100) {
      p.elapsedMs = p.durationMs; p.startedAt = null; p.paused = true;
      loaded.state.history = [...(loaded.state.history || []), { product: p.product, result: "Concluída automaticamente" }].slice(-20);
      await saveState(env, channel.id, loaded.state, loaded.stateMessageIds);
    }
    const panel = loaded.list.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK)));
    if (panel) await publishPanel(env, channel.id, loaded.state, panel.id);
    return { updated: !!panel };
  } catch (error) { console.error("Bunker Control Center refresh:", error?.stack || error?.message || String(error)); return { error: error.message || String(error) }; }
}
