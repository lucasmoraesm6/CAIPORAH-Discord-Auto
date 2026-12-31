const GUILD = "1579525325849763842";
const API = "https://discord.com/api/v10";
const MARK = "CAIPORAH_BUNKER_CONTROL_STATE:";
const PANEL_MARK = "CAIPORAH • BUNKER CONTROL CENTER";
const PUBLIC_MARK = "CAIPORAH • STATUS DO BUNKER";
const reply = data => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
async function api(env, path, options = {}) {
  return fetch(API + path, { ...options, headers: { Authorization: "Bot " + env.DISCORD_TOKEN, "Content-Type": "application/json", ...(options.headers || {}) } });
}
const norm = s => (s || "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]/g, "");
const esc = s => String(s || "").replace(/([_*~|])/g, "\\$1").slice(0, 900);
const pct = p => Math.max(0, Math.min(100, Math.round(Number(p) || 0)));
function progressBar(value) { const n = Math.round(pct(value) / 5); return "▰".repeat(n) + "▱".repeat(20 - n); }
async function syncBunkerChannelPermissions(env, channelId, mode = "control") {
  const [rolesRes, meRes] = await Promise.all([api(env, "/guilds/" + GUILD + "/roles"), api(env, "/users/@me")]);
  if (!rolesRes.ok) throw new Error("Não consegui consultar os cargos para proteger os canais do Bunker.");
  const roles = await rolesRes.json(), staff = roles.filter(r => ["staff","adm","admin","administrador","administradores","fundador","founder"].includes(norm(r.name)));
  const brabos = roles.find(r => norm(r.name) === "brabosrp");
  if (!staff.length) throw new Error("Não encontrei os cargos Staff/Fundador para proteger os canais do Bunker.");
  if (mode === "public" && !brabos) throw new Error('Não encontrei o cargo "Brabos RP" para liberar o status aos membros aprovados.');
  const me = meRes.ok ? await meRes.json() : null, botId = me?.id || env.DISCORD_APP_ID;
  const overwrites = [{ id: GUILD, type: 0, deny: mode === "state" ? "1024" : "3072" }];
  if (mode === "public") overwrites.push({ id: brabos.id, type: 0, allow: "66560", deny: "2048" });
  if (mode !== "state") for (const role of staff) overwrites.push({ id: role.id, type: 0, allow: mode === "logs" ? "66560" : "68608" });
  if (botId) overwrites.push({ id: botId, type: 1, allow: "84992" });
  const updated = await api(env, "/channels/" + channelId, { method: "PATCH", body: JSON.stringify({ permission_overwrites: overwrites }) });
  if (!updated.ok) throw new Error("Não consegui aplicar as permissões do canal do Bunker (Discord HTTP " + updated.status + "). " + (await updated.text()).slice(0,500));
  return true;
}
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
  const allowed = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores", "fundador", "founder"].includes(norm(r.name))).map(r => r.id);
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
  const staff = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores", "fundador", "founder"].includes(norm(r.name)));
  if (!staff.length) throw new Error("Não encontrei os cargos Staff/ADM para proteger o painel.");
  const meRes = await api(env, "/users/@me");
  const me = meRes.ok ? await meRes.json() : null;
  const botId = me?.id || env.DISCORD_APP_ID;
  const overwrites = [{ id: GUILD, type: 0, deny: "1024" }, ...staff.map(r => ({ id: r.id, type: 0, allow: "68608" })), ...(botId ? [{ id: botId, type: 1, allow: "84992" }] : [])];
  const made = await api(env, "/guilds/" + GUILD + "/channels", { method: "POST", body: JSON.stringify({ name: "🏭・controle-bunker", type: 0, parent_id: category.id, topic: "Central privada da Staff • produção, progresso e encomendas do Bunker.", permission_overwrites: overwrites }) });
  if (!made.ok) throw new Error("Não consegui criar #controle-bunker. Confira a permissão Gerenciar Canais do bot.");
  return made.json();
}
async function findPublicStatusChannel(env, create = false) {
  const list = await getChannels(env);
  let channel = list.find(c => c.type === 0 && norm(c.name) === "statusdobunker");
  if (channel || !create) return channel;
  const category = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
  if (!category) throw new Error('Não encontrei a categoria existente "Brabos RP".');
  const rolesRes = await api(env, "/guilds/" + GUILD + "/roles");
  if (!rolesRes.ok) throw new Error("Não consegui consultar os cargos do Bunker.");
  const roles = await rolesRes.json();
  const brabos = roles.find(r => norm(r.name) === "brabosrp");
  const staff = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores", "fundador", "founder"].includes(norm(r.name)));
  if (!brabos) throw new Error('Não encontrei o cargo "Brabos RP" para liberar o status aos membros.');
  const meRes = await api(env, "/users/@me");
  const me = meRes.ok ? await meRes.json() : null;
  const botId = me?.id || env.DISCORD_APP_ID;
  const overwrites = [
    { id: GUILD, type: 0, deny: "1024" },
    { id: brabos.id, type: 0, allow: "66560" },
    ...staff.map(r => ({ id: r.id, type: 0, allow: "68608" })),
    ...(botId ? [{ id: botId, type: 1, allow: "84992" }] : [])
  ];
  const made = await api(env, "/guilds/" + GUILD + "/channels", { method: "POST", body: JSON.stringify({
    name: "📊・status-do-bunker", type: 0, parent_id: category.id,
    topic: "Painel público e atualizado automaticamente • visível aos membros aprovados do Bunker.",
    permission_overwrites: overwrites
  }) });
  if (!made.ok) throw new Error("Não consegui criar #status-do-bunker. Confira Gerenciar Canais.");
  return made.json();
}
async function findStateChannel(env, create = false) {
  const list = await getChannels(env);
  let channel = list.find(c => c.type === 0 && norm(c.name) === "bunkerdadosinternos");
  if (channel || !create) return channel;
  const category = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
  if (!category) throw new Error('Não encontrei a categoria existente "Brabos RP" para criar o armazenamento interno.');
  const meRes = await api(env, "/users/@me");
  const me = meRes.ok ? await meRes.json() : null;
  const botId = me?.id || env.DISCORD_APP_ID;
  if (!botId) throw new Error("Não consegui identificar o bot para proteger o armazenamento interno.");
  const made = await api(env, "/guilds/" + GUILD + "/channels", { method: "POST", body: JSON.stringify({
    name: "🔒・bunker-dados-internos", type: 0, parent_id: category.id,
    topic: "Armazenamento técnico privado do Bunker Control Center. Não publicar mensagens manualmente.",
    permission_overwrites: [{ id: GUILD, type: 0, deny: "1024" }, { id: botId, type: 1, allow: "84992" }]
  }) });
  if (!made.ok) throw new Error("Não consegui criar o canal privado de armazenamento do Bunker. Confira a permissão Gerenciar Canais do bot.");
  return made.json();
}
async function findLogChannel(env, create = false) {
  const list = await getChannels(env);
  let channel = list.find(c => c.type === 0 && norm(c.name) === "logsproducao");
  if (channel || !create) return channel;
  const category = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
  if (!category) throw new Error('Não encontrei a categoria "Brabos RP" para criar os logs.');
  const rolesRes = await api(env, "/guilds/" + GUILD + "/roles");
  if (!rolesRes.ok) throw new Error("Não consegui consultar os cargos para proteger os logs.");
  const roles = await rolesRes.json();
  const staff = roles.filter(r => ["staff", "adm", "admin", "administrador", "administradores", "fundador", "founder"].includes(norm(r.name)));
  if (!staff.length) throw new Error("Não encontrei os cargos Staff/ADM para proteger os logs.");
  const meRes = await api(env, "/users/@me");
  const me = meRes.ok ? await meRes.json() : null;
  const botId = me?.id || env.DISCORD_APP_ID;
  const overwrites = [{ id: GUILD, type: 0, deny: "1024" }, ...staff.map(r => ({ id: r.id, type: 0, allow: "66560" })), ...(botId ? [{ id: botId, type: 1, allow: "84992" }] : [])];
  const made = await api(env, "/guilds/" + GUILD + "/channels", { method: "POST", body: JSON.stringify({
    name: "📋・logs-producao", type: 0, parent_id: category.id,
    topic: "Registro permanente e organizado das atividades do Bunker: produções, pausas, conclusões e encomendas.",
    permission_overwrites: overwrites
  }) });
  if (!made.ok) throw new Error("Não consegui criar #logs-producao. Confira a permissão Gerenciar Canais do bot.");
  return made.json();
}
async function writeBunkerLog(env, logChannelId, { event, sector, product, quantity, duration, actor, details, result }) {
  if (!logChannelId) return false;
  const now = Date.now();
  const embed = {
    title: event,
    color: event.includes("CONCLU") || event.includes("ENTREG") ? 0x22C55E : event.includes("PAUS") ? 0xF59E0B : 0x8B5CF6,
    fields: [
      ...(sector ? [{ name: "🏭 Setor", value: String(sector).slice(0, 1024), inline: true }] : []),
      ...(product ? [{ name: "📦 Produto", value: String(product).slice(0, 1024), inline: true }] : []),
      ...(quantity ? [{ name: "🔢 Quantidade", value: String(quantity).slice(0, 1024), inline: true }] : []),
      ...(duration ? [{ name: "⏱️ Duração", value: String(duration).slice(0, 1024), inline: true }] : []),
      ...(actor ? [{ name: "👤 Responsável", value: "<@" + actor + ">", inline: true }] : []),
      ...(details ? [{ name: "📝 Detalhes", value: String(details).slice(0, 1024), inline: false }] : []),
      ...(result ? [{ name: "📌 Resultado", value: String(result).slice(0, 1024), inline: false }] : []),
      { name: "📅 Data e horário", value: formatStartedAt(now), inline: false }
    ],
    footer: { text: "CAIPORAH INDUSTRIES • BUNKER AUDIT LOG" },
    timestamp: new Date(now).toISOString()
  };
  const r = await api(env, "/channels/" + logChannelId + "/messages", { method: "POST", body: JSON.stringify({ embeds: [embed] }) });
  if (!r.ok) console.error("Bunker log write failed:", await r.text());
  return r.ok;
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
      return { state: migrateState(JSON.parse(raw)), stateMessageIds: stored.slice().sort((a, b) => { const ai = parseInt(a.content.slice(MARK.length), 10) || 0; const bi = parseInt(b.content.slice(MARK.length), 10) || 0; return ai - bi; }).map(m => m.id), list };
    } catch {}
  }
  return { state: migrateState({ productions: {}, orders: [], history: [], nextOrder: 1 }), stateMessageIds: [], list };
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
const CATALOG = {
  estufa: { label: "ESTUFA", emoji: "🌱", products: ["Cogumelo Gourmet", "Morango Hidropônico", "Erva", "Orquídea", "Café Especial", "Muda Rara"] },
  insumos: { label: "GALPÃO • INSUMOS DAS FACÇÕES", emoji: "🏭", products: ["Chapa de Aço", "Latão", "Kit de Gatilho", "Pólvora", "Cano Usinado", "Disco de Corte", "Eletrônicos", "Gás do Maçarico"] },
  contrabando: { label: "GALPÃO • CONTRABANDO", emoji: "📦", products: ["Cigarro de Contrabando", "Muamba Eletrônica", "Réplicas de Grife", "Whisky Batizado", "Celulares e Relógios"] }
};
const STOCK_ITEMS = [
  { key: "erva", label: "Erva", group: "estufa" },
  { key: "chapa_aco", label: "Chapa de Aço", group: "insumos1" },
  { key: "latao", label: "Latão", group: "insumos1" },
  { key: "kit_gatilho", label: "Kit de Gatilho", group: "insumos1" },
  { key: "polvora", label: "Pólvora", group: "insumos1" },
  { key: "cano_usinado", label: "Cano Usinado", group: "insumos2" },
  { key: "disco_corte", label: "Disco de Corte", group: "insumos2" },
  { key: "eletronicos", label: "Eletrônicos", group: "insumos2" },
  { key: "gas_macarico", label: "Gás do Maçarico", group: "insumos2" },
  { key: "escopeta", label: "Escopeta", group: "armas1" },
  { key: "glock_19", label: "Glock 19", group: "armas1" },
  { key: "ak", label: "AK", group: "armas1" },
  { key: "g3", label: "G3", group: "armas2" },
  { key: "mp5", label: "MP5", group: "armas2" }
];
function migrateState(state) {
  state.orders ||= []; state.history ||= []; state.nextOrder ||= 1; state.productions ||= {};
  state.vaultBalance ??= 0; state.stockQuantity ??= 0; state.stockNotes ??= "";
  if (!state.stockItems) {
    state.stockLegacyQuantity = Number(state.stockQuantity || 0);
    state.stockItems = {};
  }
  for (const key of STOCK_ITEMS.map(item => item.key)) state.stockItems[key] ??= 0;
  if (state.production && !state.productions.insumos) state.productions.insumos = state.production;
  delete state.production;
  for (const key of Object.keys(CATALOG)) if (!(key in state.productions)) state.productions[key] = null;
  return state;
}
function formatStartedAt(timestamp) {
  if (!timestamp) return "Não registrado";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(timestamp)) + " (Brasília)";
}
function productionCard(key, prod, now) {
  const meta = CATALOG[key], percent = currentProgress(prod, now);
  const active = !!prod && !prod.paused && percent < 100;
  if (!prod) return { name: meta.emoji + " " + meta.label, value: "⚫ **PARADO**\nNenhuma mercadoria selecionada. Use o seletor abaixo para iniciar.", inline: false };
  return { name: meta.emoji + " " + meta.label, value: "**Mercadoria:** " + esc(prod.product) + "\n**Status:** " + (active ? "🟢 ATIVO" : percent >= 100 ? "✅ CONCLUÍDO" : "🟡 PAUSADO") + "\n**Quantidade:** " + esc(prod.quantity || "Não informada") + "\n**Iniciada em:** " + formatStartedAt(prod.createdAt || prod.startedAt) + "\n**Progresso:** **" + percent + "%**\n" + progressBar(percent) + "\n**Tempo restante:** " + (percent >= 100 ? "Finalizado" : remaining(prod, now)), inline: false };
}
function galpaoProduction(productions) {
  return ["insumos", "contrabando"].map(key => productions[key] ? { key, prod: productions[key] } : null).filter(Boolean)
    .sort((a, b) => Number(b.prod.createdAt || b.prod.startedAt || 0) - Number(a.prod.createdAt || a.prod.startedAt || 0))[0] || null;
}
function statusLabel(status) { return ({ aguardando: "🕓 Aguardando", em_producao: "🔧 Em produção", pronto: "📬 Pronto", entregue: "✅ Entregue", cancelado: "❌ Cancelado" })[status] || status; }
function panelPayload(state) {
  migrateState(state);
  const now = Date.now(), productions = state.productions;
  const galpao = galpaoProduction(productions);
  const active = Object.values(productions).some(p => p && !p.paused && currentProgress(p, now) < 100);
  const pending = state.orders.filter(o => !["entregue", "cancelado"].includes(o.status)).slice(0, 8);
  const orderText = pending.length ? pending.map(o => "**" + o.id + " • " + esc(o.product) + "**\nSetor: " + esc(o.sector || "Não informado") + " • Cliente: " + esc(o.customer) + " • Qtd: " + esc(o.quantity) + "\nStatus: " + statusLabel(o.status) + " • Prioridade: " + esc(o.priority) + (o.deadline ? " • Prazo: " + esc(o.deadline) : "")).join("\n\n") : "Nenhuma encomenda pendente.";
  const waiting = state.orders.filter(o => o.status === "aguardando").length;
  const working = state.orders.filter(o => o.status === "em_producao").length;
  const completed = state.orders.filter(o => o.status === "entregue").length;
  const activeOrders = state.orders.filter(o => !["entregue", "cancelado"].includes(o.status)).slice(0, 25);
  const selectOptions = activeOrders.length ? activeOrders.map(o => ({ label: (o.id + " • " + o.product).slice(0, 100), value: o.id, description: (o.customer + " • " + statusLabel(o.status)).slice(0, 100) })) : [{ label: "Nenhuma encomenda cadastrada", value: "none" }];
  const productRows = [{ type: 1, components: [{ type: 3, custom_id: "bctrl:product", placeholder: "Escolher mercadoria • Estufa ou Galpão", min_values: 1, max_values: 1, options: Object.entries(CATALOG).flatMap(([key, meta]) => meta.products.map((p, i) => ({ label: p, value: key + ":" + i, description: (key === "estufa" ? "ESTUFA" : "GALPÃO • " + (key === "insumos" ? "INSUMOS DAS FACÇÕES" : "CONTRABANDO")) + " • iniciar produção" }))) }] }];
  const controls = { type: 1, components: [
    { type: 2, style: productions.estufa?.paused ? 3 : 2, label: (productions.estufa?.paused ? "Retomar " : "Pausar ") + "Estufa", custom_id: "bctrl:toggle:estufa", disabled: !productions.estufa || currentProgress(productions.estufa, now) >= 100 },
    { type: 2, style: galpao?.prod.paused ? 3 : 2, label: (galpao?.prod.paused ? "Retomar " : "Pausar ") + "Galpão", custom_id: "bctrl:toggle:" + (galpao?.key || "insumos"), disabled: !galpao || currentProgress(galpao.prod, now) >= 100 },
    { type: 2, style: 1, label: "Nova encomenda", custom_id: "bctrl:order", emoji: { name: "📦" } },
    { type: 2, style: 2, label: "Ajustar progresso", custom_id: "bctrl:adjust", emoji: { name: "📊" } }
  ]};
  const financeControls = { type: 1, components: [
    { type: 2, style: 1, label: "Atualizar cofre", custom_id: "bctrl:finance", emoji: { name: "💰" } },
    { type: 2, style: 2, label: "Estoque • Erva", custom_id: "bctrl:stock:estufa", emoji: { name: "🌱" } },
    { type: 2, style: 2, label: "Insumos • Parte 1", custom_id: "bctrl:stock:insumos1", emoji: { name: "🏭" } },
    { type: 2, style: 2, label: "Insumos • Parte 2", custom_id: "bctrl:stock:insumos2", emoji: { name: "🔩" } }
  ]};
  const weaponsControls = { type: 1, components: [
    { type: 2, style: 2, label: "Armas • Parte 1", custom_id: "bctrl:stock:armas1", emoji: { name: "🎯" } },
    { type: 2, style: 2, label: "Armas • Parte 2", custom_id: "bctrl:stock:armas2", emoji: { name: "🔫" } }
  ]};
  return {
    embeds: [{ title: "🏭 CAIPORAH INDUSTRIES  |  BUNKER CONTROL CENTER", description: "Central de operações • produção setorizada e encomendas\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n**SITUAÇÃO GERAL DO BUNKER**  " + (active ? "🟢 EM OPERAÇÃO" : "⚫ PARADO"), color: active ? 0x8B5CF6 : 0x6B7280,
      fields: [
        productionCard("estufa", productions.estufa, now),
        galpao ? productionCard(galpao.key, galpao.prod, now) : { name: "🏭 GALPÃO", value: "⚫ **DISPONÍVEL**\nEscolha apenas um tipo de produção: Insumos das Facções ou Contrabando.", inline: false },
        { name: "📦 ESTOQUE DISCRIMINADO", value: stockSummary(state), inline: false },
        { name: "📦 FILA DE ENCOMENDAS", value: orderText.slice(0, 1024), inline: false },
        { name: "📊 INDICADORES", value: "🕓 Aguardando: **" + waiting + "**\n🔧 Em produção: **" + working + "**\n✅ Entregues: **" + completed + "**", inline: true },
        { name: "🗂️ HISTÓRICO", value: state.history.slice(-3).reverse().map(h => "• " + esc(h.product) + " — " + esc(h.result)).join("\n").slice(0, 900) || "Sem registros ainda.", inline: true }
      ], footer: { text: PANEL_MARK + " • Atualização automática a cada minuto" }, timestamp: new Date().toISOString()
    }],
    components: [...productRows, controls, financeControls, weaponsControls, { type: 1, components: [{ type: 3, custom_id: "bctrl:orderstatus", placeholder: "Gerenciar encomenda", min_values: 1, max_values: 1, disabled: !activeOrders.length, options: selectOptions }] }]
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
// Estoque operacional: Erva e insumos das facções. Mercadorias de contrabando continuam fora do estoque e são destinadas à venda.
function stockSummary(state) {
  migrateState(state);
  const lines = STOCK_ITEMS.map(item => "• **" + item.label + ":** " + Number(state.stockItems[item.key] || 0));
  const total = STOCK_ITEMS.reduce((sum, item) => sum + Number(state.stockItems[item.key] || 0), 0);
  lines.push("**Total discriminado: " + total + "**");
  return lines.join("\n").slice(0, 1024);
}
function publicStatusPayload(state) {
  migrateState(state);
  const now = Date.now(), productions = state.productions;
  const active = Object.values(productions).some(p => p && !p.paused && currentProgress(p, now) < 100);
  const galpao = galpaoProduction(productions);
  const sectorFields = [
    productionCard("estufa", productions.estufa, now),
    galpao ? productionCard(galpao.key, galpao.prod, now) : { name: "🏭 GALPÃO", value: "⚫ **DISPONÍVEL**\nNenhuma produção em andamento. A Staff pode escolher Insumos das Facções ou Contrabando.", inline: false }
  ];
  const money = Number(state.vaultBalance || 0);
  const moneyText = Number.isFinite(money) ? "R$ " + new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(money) : "Não informado";
  const pending = state.orders.filter(o => !["entregue", "cancelado"].includes(o.status)).length;
  const completed = state.orders.filter(o => o.status === "entregue").length;
  return { embeds: [{
    title: "📊 CAIPORAH INDUSTRIES  •  STATUS DO BUNKER",
    description: "━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n**SITUAÇÃO GERAL**  " + (active ? "🟢 OPERAÇÃO EM ANDAMENTO" : "⚫ SEM PRODUÇÃO ATIVA") +
      "\nAcompanhamento público das operações da Estufa e do Galpão.",
    color: active ? 0x8B5CF6 : 0x52525B,
    fields: [
      ...sectorFields,
      { name: "💰 COFRE DO BUNKER", value: "**" + moneyText + "**", inline: true },
      { name: "📦 ESTOQUE REGISTRADO", value: stockSummary(state), inline: false },
      { name: "📋 ENCOMENDAS", value: "Pendentes: **" + pending + "**\nEntregues: **" + completed + "**", inline: true },
      ...(state.stockNotes ? [{ name: "📝 OBSERVAÇÕES", value: esc(state.stockNotes), inline: false }] : [])
    ],
    footer: { text: PUBLIC_MARK + " • Sincronização automática a cada minuto" },
    timestamp: new Date().toISOString()
  }] };
}
async function publishPublicStatus(env, state, knownChannelId) {
  const channel = knownChannelId ? { id: knownChannelId } : await findPublicStatusChannel(env, false);
  if (!channel?.id) return false;
  const recent = await messages(env, channel.id);
  const panel = recent.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PUBLIC_MARK)));
  const payload = publicStatusPayload(state);
  const r = panel
    ? await api(env, "/channels/" + channel.id + "/messages/" + panel.id, { method: "PATCH", body: JSON.stringify(payload) })
    : await api(env, "/channels/" + channel.id + "/messages", { method: "POST", body: JSON.stringify(payload) });
  if (!r.ok) throw new Error("Não consegui atualizar o painel público #status-do-bunker.");
  return true;
}
async function publishPanel(env, channelId, state, panelMessageId) {
  const payload = panelPayload(state);
  const r = panelMessageId ? await api(env, "/channels/" + channelId + "/messages/" + panelMessageId, { method: "PATCH", body: JSON.stringify(payload) }) : await api(env, "/channels/" + channelId + "/messages", { method: "POST", body: JSON.stringify(payload) });
  if (!r.ok) {
    const detail = await r.text();
    console.error("Bunker panel publish failed:", r.status, detail);
    throw new Error("Não consegui publicar/atualizar o painel visual do Bunker (Discord HTTP " + r.status + "). " + detail.slice(0, 700));
  }
  return (await r.json()).id;
}
async function syncBunkerViews(env, channelId, state, panelMessageId) {
  const failures = [];
  try { await publishPanel(env, channelId, state, panelMessageId); }
  catch (error) { failures.push("painel privado: " + (error.message || String(error))); }
  try { await publishPublicStatus(env, state); }
  catch (error) { failures.push("status público: " + (error.message || String(error))); }
  if (failures.length) console.error("Bunker state saved, view sync pending:", failures.join(" | "));
  return failures;
}
async function styleAndReorderChannels(env, channel, stateChannel) {
  const list = await getChannels(env);
  const control = list.find(c => c.id === channel.id);
  const state = list.find(c => c.id === stateChannel.id);
  if (!control || !state) throw new Error("Não consegui localizar os canais do Bunker para organizar.");
  const siblings = list.filter(c => c.parent_id === control.parent_id && c.type === 0 && c.id !== control.id);
  const firstPosition = siblings.length ? Math.min(...siblings.map(c => c.position)) : control.position;
  const controlUpdate = await api(env, "/channels/" + control.id, {
    method: "PATCH",
    body: JSON.stringify({ name: "🏭・controle-bunker", position: Math.max(0, firstPosition) })
  });
  if (!controlUpdate.ok) throw new Error("Não consegui renomear e mover o canal de controle.");
  if (state.name !== "🔒・bunker-dados-internos") {
    const stateUpdate = await api(env, "/channels/" + state.id, {
      method: "PATCH", body: JSON.stringify({ name: "🔒・bunker-dados-internos" })
    });
    if (!stateUpdate.ok) throw new Error("Não consegui adicionar o emoji ao canal interno.");
  }
}
export async function repairBunkerPermissions(env) {
  const list=await getChannels(env),find=name=>list.find(c=>c.type===0&&norm(c.name)===norm(name));
  const control=find("controlebunker"),status=find("statusdobunker"),state=find("bunkerdadosinternos"),logs=find("logsproducao");
  if(control)await syncBunkerChannelPermissions(env,control.id,"control");
  if(status)await syncBunkerChannelPermissions(env,status.id,"public");
  if(logs)await syncBunkerChannelPermissions(env,logs.id,"logs");
  if(state)await syncBunkerChannelPermissions(env,state.id,"state");
  return {control:!!control,status:!!status,state:!!state,logs:!!logs};
}
export async function configureBunkerControl(env) {
  const channel = await findControlChannel(env, true);
  const stateChannel = await findStateChannel(env, true);
  const publicChannel = await findPublicStatusChannel(env, true);
  const logChannel = await findLogChannel(env, true);
  await styleAndReorderChannels(env, channel, stateChannel);
  await syncBunkerChannelPermissions(env, channel.id, "control");
  await syncBunkerChannelPermissions(env, publicChannel.id, "public");
  await syncBunkerChannelPermissions(env, logChannel.id, "logs");
  await syncBunkerChannelPermissions(env, stateChannel.id, "state");
  const ordered = await getChannels(env);
  const currentControl = ordered.find(c => c.id === channel.id);
  if (currentControl) {
    const positioned = await api(env, "/channels/" + publicChannel.id, {
      method: "PATCH", body: JSON.stringify({ position: currentControl.position + 1 })
    });
    if (!positioned.ok) throw new Error("Não consegui posicionar #status-do-bunker abaixo do controle.");
  }
  const oldLoaded = await loadState(env, channel.id);
  const storedLoaded = await loadState(env, stateChannel.id);
  const loaded = storedLoaded.stateMessageIds.length ? storedLoaded : oldLoaded;
  const stateId = await saveState(env, stateChannel.id, loaded.state, storedLoaded.stateMessageIds);
  for (const oldId of oldLoaded.stateMessageIds) await api(env, "/channels/" + channel.id + "/messages/" + oldId, { method: "DELETE" });
  const panel = oldLoaded.list.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK)));
  const panelId = await publishPanel(env, channel.id, loaded.state, panel?.id);
  await publishPublicStatus(env, loaded.state, publicChannel.id);
  return { channelId: channel.id, panelId, stateId, stateChannelId: stateChannel.id, logChannelId: logChannel.id, publicStatusChannelId: publicChannel.id };
}
export async function handleBunkerControl(interaction, env) {
  const custom = interaction.data?.custom_id || "", command = interaction.data?.name;
  if (interaction.type === 2 && command === "configurar-bunker-control") {
    const actor = interaction.member?.user?.id;
    if (interaction.guild_id !== GUILD || !actor || !(await staffAllowed(env, actor))) return reply({ type: 4, data: { content: "Somente a Staff pode configurar o Bunker Control Center.", flags: 64 } });
    try { const ids = await configureBunkerControl(env); return reply({ type: 4, data: { content: "🏭 **Bunker Control Center configurado!**\nCanal privado: <#" + ids.channelId + ">\nStatus público: <#" + ids.publicStatusChannelId + ">\nLogs permanentes: <#" + ids.logChannelId + ">\nPainéis sincronizados e dados salvos. 💜", flags: 64 } }); }
    catch (e) { return reply({ type: 4, data: { content: e.message || "Falha ao configurar o painel.", flags: 64 } }); }
  }
  if (!custom.startsWith("bctrl:")) return null;
  const actor = interaction.member?.user?.id || interaction.user?.id;
  if (interaction.guild_id !== GUILD || !(await staffAllowed(env, actor))) return reply({ type: 4, data: { content: "🔒 Esta função é exclusiva da Staff autorizada.", flags: 64 } });
  const channel = await findControlChannel(env, false);
  if (!channel || interaction.channel_id !== channel.id) return reply({ type: 4, data: { content: "Use os controles dentro de #controle-bunker.", flags: 64 } });
  if (interaction.type === 3 && custom.startsWith("bctrl:stock:")) {
    const requestedGroup = custom.split(":")[2];
    // Compatibilidade com o botão antigo "Estoque • Insumos" ainda presente em painéis já publicados.
    const group = requestedGroup === "insumos" ? "insumos1" : requestedGroup;
    const items = STOCK_ITEMS.filter(item => item.group === group);
    if (!items.length) return reply({ type: 4, data: { content: "Grupo de estoque inválido.", flags: 64 } });
    return reply(modal("bctrl:submitstock:" + group, group === "estufa" ? "Estoque • Estufa" : group.startsWith("armas") ? "Estoque • Armas" : "Estoque • Insumos", items.map(item =>
      input("stock_" + item.key, item.label + " • quantidade", "Digite a quantidade atual", 1, true, 12)
    )));
  }
  const stateChannel = await findStateChannel(env, false);
  if (!stateChannel) return reply({ type: 4, data: { content: "Armazenamento interno do Bunker não configurado. Execute /configurar-bunker-control.", flags: 64 } });
  const logChannel = await findLogChannel(env, false);
  const loaded = await loadState(env, stateChannel.id), state = loaded.state;
  const panelLoaded = await loadState(env, channel.id);
  const panel = panelLoaded.list.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK))), panelId = panel?.id;
  if (interaction.type === 3 && (custom === "bctrl:product" || custom.startsWith("bctrl:product:"))) {
    const selected = interaction.data.values?.[0] || "";
    const [sector, rawIndex] = custom === "bctrl:product" ? selected.split(":") : [custom.split(":")[2], selected];
    const index = Number(rawIndex), product = CATALOG[sector]?.products[index];
    if (!product) return reply({ type: 4, data: { content: "Mercadoria inválida para este setor.", flags: 64 } });
    return reply(modal("bctrl:submitprod:" + sector + ":" + index, "Iniciar • " + product.slice(0, 35), [
    input("hours", "Duração • horas", "Ex.: 2 (zero se não precisar)", 1, false, 3),
    input("minutes", "Duração • minutos", "Ex.: 30 (de 0 a 59)", 1, false, 2),
    input("quantity", "Quantidade", "Ex.: 50 unidades", 1, false, 40),
    input("notes", "Observações", "Detalhes opcionais", 2, false, 300)
  ]));
  }
  if (interaction.type === 3 && custom === "bctrl:order") return reply(modal("bctrl:submitorder", "Registrar encomenda", [
    input("customer", "Cliente / responsável", "Nick ou identificação", 1, true, 80),
    input("sector", "Setor", "Estufa, Insumos das Facções ou Contrabando", 1, true, 40),
    input("orderproduct", "Produto solicitado", "Nome exato da mercadoria", 1, true, 80),
    input("orderquantity", "Quantidade", "Ex.: 20 unidades", 1, true, 40),
    input("priority", "Prioridade", "Normal, Alta ou Urgente", 1, true, 20)
  ]));
  if (interaction.type === 3 && custom === "bctrl:adjust") return reply(modal("bctrl:submitadjust", "Ajustar progresso", [input("sector", "Setor", "estufa, insumos ou contrabando", 1, true, 20), input("percent", "Nova porcentagem", "Digite um valor de 0 a 100", 1, true, 3)]));
  if (interaction.type === 3 && custom === "bctrl:finance") return reply(modal("bctrl:submitfinance", "Atualizar saldo do cofre", [
    input("vault", "Saldo atual do cofre (R$)", "Ex.: 1500000", 1, true, 18),
    input("stocknotes", "Observações do bunker", "Opcional", 2, false, 300)
  ]));
  if (interaction.type === 3 && custom.startsWith("bctrl:toggle:")) {
    const sector = custom.split(":")[2], p = state.productions[sector];
    if (!p || currentProgress(p) >= 100) return reply({ type: 4, data: { content: "Não existe produção ativa para pausar ou retomar.", flags: 64 } });
    if (p.paused) { p.paused = false; p.startedAt = Date.now(); }
    else { p.elapsedMs = (p.elapsedMs || 0) + Math.max(0, Date.now() - (p.startedAt || Date.now())); p.startedAt = null; p.paused = true; }
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds);
    await publishPublicStatus(env, state);
    await writeBunkerLog(env, logChannel?.id, { event: p.paused ? "⏸️ PRODUÇÃO PAUSADA" : "▶️ PRODUÇÃO RETOMADA", sector: CATALOG[sector].label, product: p.product, quantity: p.quantity, actor, details: "Ação registrada pelo painel de controle." });
    return reply({ type: 7, data: panelPayload(state) });
  }
  if (interaction.type === 3 && custom === "bctrl:refresh") { await publishPublicStatus(env, state); return reply({ type: 7, data: panelPayload(state) }); }
  if (interaction.type === 3 && custom === "bctrl:orderstatus") {
    const order = (state.orders || []).find(o => o.id === interaction.data.values?.[0]);
    if (!order) return reply({ type: 4, data: { content: "Encomenda não encontrada.", flags: 64 } });
    return reply(modal("bctrl:submitorderstatus:" + order.id, "Atualizar " + order.id, [input("status", "Novo status", "aguardando, em_producao, pronto, entregue ou cancelado", 1, true, 20)]));
  }
  if (interaction.type === 5 && custom.startsWith("bctrl:submitprod:")) {
    const [, , sector, productIndex] = custom.split(":"), product = CATALOG[sector]?.products[Number(productIndex)];
    if (!product) return reply({ type: 4, data: { content: "Mercadoria inválida. Selecione novamente no painel.", flags: 64 } });
    const hoursRaw = getField(interaction.data, "hours") || "0", minutesRaw = getField(interaction.data, "minutes") || "0";
    const hours = Number(hoursRaw), minutes = Number(minutesRaw), duration = hours * 60 + minutes;
    if (!/^\d+$/.test(hoursRaw) || !/^\d+$/.test(minutesRaw) || !Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 168 || minutes < 0 || minutes > 59 || duration < 1 || duration > 10080)
      return reply({ type: 4, data: { content: "Informe horas entre 0 e 168 e minutos entre 0 e 59. A duração total deve ser de pelo menos 1 minuto e no máximo 7 dias.", flags: 64 } });
    if (sector === "insumos" || sector === "contrabando") {
      const otherSector = sector === "insumos" ? "contrabando" : "insumos";
      const other = state.productions[otherSector];
      if (other && currentProgress(other) < 100) return reply({ type: 4, data: { content: "🏭 O Galpão já está ocupado com **" + esc(other.product) + "** (" + (other.paused ? "pausado" : "em produção") + "). Conclua essa produção antes de iniciar Insumos ou Contrabando.", flags: 64 } });
      const same = state.productions[sector];
      if (same && currentProgress(same) < 100) return reply({ type: 4, data: { content: "🏭 O Galpão já possui uma produção **" + esc(same.product) + "** em andamento. Conclua-a antes de iniciar outra.", flags: 64 } });
      if (other) state.history = [...(state.history || []), { product: other.product, result: "Produção anterior do Galpão concluída" }].slice(-20);
      state.productions[otherSector] = null;
    } else if (state.productions[sector] && currentProgress(state.productions[sector]) < 100) {
      return reply({ type: 4, data: { content: "A Estufa já possui uma produção em andamento. Conclua-a antes de iniciar outra.", flags: 64 } });
    }
    state.productions[sector] = { sector, product, durationMs: duration * 60000, durationHours: hours, durationMinutes: minutes, quantity: getField(interaction.data, "quantity"), notes: getField(interaction.data, "notes"), elapsedMs: 0, startedAt: Date.now(), paused: false, createdAt: Date.now() };
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId); await publishPublicStatus(env, state);
    await writeBunkerLog(env, logChannel?.id, { event: "🟢 PRODUÇÃO INICIADA", sector: CATALOG[sector].label, product, quantity: state.productions[sector].quantity, duration: hours + "h " + minutes + "min", actor, details: getField(interaction.data, "notes") || "Sem observações." });
    return reply({ type: 4, data: { content: "🟢 Produção iniciada: **" + esc(state.productions[sector].product) + "**. Duração: **" + hours + "h " + minutes + "min**. Início: **" + formatStartedAt(state.productions[sector].createdAt) + "**. O progresso será calculado automaticamente.", flags: 64 } });
  }
  if (interaction.type === 5 && custom === "bctrl:submitorder") {
    if (!state.orders) state.orders = [];
    if (state.orders.length >= 100) return reply({ type: 4, data: { content: "Limite de 100 encomendas no histórico. Arquive pedidos antigos antes de adicionar mais.", flags: 64 } });
    const id = "B" + String(state.nextOrder || 1).padStart(3, "0"); state.nextOrder = (state.nextOrder || 1) + 1;
    state.orders.push({ id, customer: getField(interaction.data, "customer"), sector: getField(interaction.data, "sector"), product: getField(interaction.data, "orderproduct"), quantity: getField(interaction.data, "orderquantity"), priority: getField(interaction.data, "priority") || "Normal", deadline: getField(interaction.data, "deadline"), status: "aguardando", createdAt: Date.now() });
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId); await publishPublicStatus(env, state);
    await writeBunkerLog(env, logChannel?.id, { event: "📦 ENCOMENDA REGISTRADA", sector: getField(interaction.data, "sector"), product: getField(interaction.data, "orderproduct"), quantity: getField(interaction.data, "orderquantity"), actor, details: "Pedido " + id + " • Cliente: " + getField(interaction.data, "customer") + " • Prioridade: " + getField(interaction.data, "priority") });
    return reply({ type: 4, data: { content: "📦 Encomenda **" + id + "** registrada com sucesso!", flags: 64 } });
  }
  if (interaction.type === 5 && custom === "bctrl:submitfinance") {
    const parseAmount = raw => {
      const normalized = String(raw || "").trim().replace(/[^0-9,.-]/g, "").replace(/\.(?=.*\.)/g, "").replace(",", ".");
      return normalized ? Number(normalized) : NaN;
    };
    const vault = parseAmount(getField(interaction.data, "vault"));
    if (!Number.isFinite(vault) || vault < 0)
      return reply({ type: 4, data: { content: "Informe um saldo válido e não negativo para o cofre.", flags: 64 } });
    state.vaultBalance = vault;
    state.stockNotes = getField(interaction.data, "stocknotes").slice(0, 300);
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds);
    const syncFailures = await syncBunkerViews(env, channel.id, state, panelId);
    // A gravação é a operação principal. Uma falha visual não deve informar falsamente que o saldo não foi salvo.
    if (logChannel?.id) writeBunkerLog(env, logChannel.id, { event: "💰 SALDO DO COFRE ATUALIZADO", actor, details: "Cofre: R$ " + vault + ". " + (state.stockNotes || "") }).catch(error => console.error("Falha ao registrar atualização do cofre:", error));
    return reply({ type: 4, data: { content: "💜 Saldo do cofre salvo." + (syncFailures.length ? " A atualização visual ficou pendente e será tentada novamente automaticamente." : " Painéis sincronizados."), flags: 64 } });
  }
  if (interaction.type === 5 && custom.startsWith("bctrl:submitstock:")) {
    const requestedGroup = custom.split(":")[2];
    // Compatibilidade com o botão antigo "Estoque • Insumos" ainda presente em painéis já publicados.
    const group = requestedGroup === "insumos" ? "insumos1" : requestedGroup;
    const items = STOCK_ITEMS.filter(item => item.group === group);
    if (!items.length) return reply({ type: 4, data: { content: "Grupo de estoque inválido.", flags: 64 } });
    const values = [];
    for (const item of items) {
      const raw = getField(interaction.data, "stock_" + item.key);
      const amount = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(amount) || amount < 0)
        return reply({ type: 4, data: { content: "Informe quantidades inteiras e não negativas para todos os itens.", flags: 64 } });
      state.stockItems[item.key] = amount;
      values.push(item.label + ": " + amount);
    }
    state.stockQuantity = STOCK_ITEMS.reduce((sum, item) => sum + Number(state.stockItems[item.key] || 0), 0);
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds);
    const syncFailures = await syncBunkerViews(env, channel.id, state, panelId);
    if (logChannel?.id) writeBunkerLog(env, logChannel.id, { event: "📦 ESTOQUE ATUALIZADO", actor, details: values.join(" • ") }).catch(error => console.error("Falha ao registrar atualização do estoque:", error));
    return reply({ type: 4, data: { content: "📦 Estoque salvo: " + values.join(" • ") + "." + (syncFailures.length ? " A atualização visual ficou pendente e será tentada novamente automaticamente." : " Painéis sincronizados."), flags: 64 } });
  }
  if (interaction.type === 5 && custom === "bctrl:submitadjust") {
    const value = Number(getField(interaction.data, "percent"));
    const sector = norm(getField(interaction.data, "sector"));
    if (!["estufa", "insumos", "contrabando"].includes(sector) || !Number.isFinite(value) || value < 0 || value > 100 || !state.productions[sector]) return reply({ type: 4, data: { content: "Setor ou porcentagem inválida, ou não existe produção cadastrada nesse setor.", flags: 64 } });
    const p = state.productions[sector]; p.elapsedMs = p.durationMs * value / 100; p.startedAt = p.paused || value === 100 ? null : Date.now();
    if (value === 100) { p.paused = true; state.history = [...(state.history || []), { product: p.product, result: "Concluída" }].slice(-20); }
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId); await publishPublicStatus(env, state);
    await writeBunkerLog(env, logChannel?.id, { event: value === 100 ? "✅ PRODUÇÃO CONCLUÍDA MANUALMENTE" : "📊 PROGRESSO AJUSTADO", sector: CATALOG[sector].label, product: p.product, quantity: p.quantity, actor, details: "Progresso definido para " + pct(value) + "%." });
    return reply({ type: 4, data: { content: "📊 Progresso de **" + CATALOG[sector].label + "** atualizado para **" + pct(value) + "%**.", flags: 64 } });
  }
  if (interaction.type === 5 && custom.startsWith("bctrl:submitorderstatus:")) {
    const id = custom.split(":")[2], status = norm(getField(interaction.data, "status"));
    const allowed = ["aguardando", "emproducao", "pronto", "entregue", "cancelado"];
    if (!allowed.includes(status)) return reply({ type: 4, data: { content: "Status inválido. Use aguardando, em_producao, pronto, entregue ou cancelado.", flags: 64 } });
    const order = (state.orders || []).find(o => o.id === id);
    if (!order) return reply({ type: 4, data: { content: "Encomenda não encontrada.", flags: 64 } });
    order.status = ({ emproducao: "em_producao" })[status] || status; order.updatedAt = Date.now();
    await saveState(env, stateChannel.id, state, loaded.stateMessageIds); await publishPanel(env, channel.id, state, panelId); await publishPublicStatus(env, state);
    await writeBunkerLog(env, logChannel?.id, { event: "📦 STATUS DA ENCOMENDA ATUALIZADO", sector: order.sector, product: order.product, quantity: order.quantity, actor, details: "Pedido " + id + " • Cliente: " + order.customer, result: statusLabel(order.status) });
    return reply({ type: 4, data: { content: "Encomenda **" + id + "** atualizada: **" + statusLabel(order.status) + "**.", flags: 64 } });
  }
  return null;
}
export async function refreshBunkerControl(env) {
  try {
    const channel = await findControlChannel(env, false);
    if (!channel) return { skipped: true };
    const stateChannel = await findStateChannel(env, false);
    if (!stateChannel) return { skipped: true, reason: "Armazenamento interno ainda não configurado." };
    const logChannel = await findLogChannel(env, false);
    const loaded = await loadState(env, stateChannel.id), productions = loaded.state.productions || {};
    let changed = false;
    for (const p of Object.values(productions)) if (p && !p.paused && currentProgress(p) >= 100) {
      p.elapsedMs = p.durationMs; p.startedAt = null; p.paused = true; changed = true;
      loaded.state.history = [...(loaded.state.history || []), { product: p.product, result: "Concluída automaticamente" }].slice(-20);
      await writeBunkerLog(env, logChannel?.id, { event: "✅ PRODUÇÃO CONCLUÍDA", sector: CATALOG[p.sector]?.label || p.sector, product: p.product, quantity: p.quantity, duration: (p.durationHours || 0) + "h " + (p.durationMinutes || 0) + "min", details: "Produção finalizada automaticamente pelo cronômetro.", result: "Concluída" });
    }
    if (changed) await saveState(env, stateChannel.id, loaded.state, loaded.stateMessageIds);
    const panelMessages = await messages(env, channel.id);
    const panel = panelMessages.find(m => (m.embeds || []).some(e => e.footer?.text?.includes(PANEL_MARK)));
    if (panel) await publishPanel(env, channel.id, loaded.state, panel.id);
    const publicUpdated = await publishPublicStatus(env, loaded.state);
    return { updated: !!panel, publicUpdated };
  } catch (error) { console.error("Bunker Control Center refresh:", error?.stack || error?.message || String(error)); return { error: error.message || String(error) }; }
}