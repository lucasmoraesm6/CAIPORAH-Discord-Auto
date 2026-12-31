const GUILD_ID = "1579525325849763842";
const API = "https://discord.com/api/v10";
const VIEW_CHANNEL = 1024n;
const DANGEROUS = [
  [8n, "Administrador"], [16n, "Gerenciar canais"], [32n, "Gerenciar servidor"],
  [4n, "Banir membros"], [2n, "Expulsar membros"], [268435456n, "Gerenciar cargos"],
  [536870912n, "Gerenciar webhooks"], [1099511627776n, "Moderar membros"]
];
const PANEL_CHANNEL = "painel-do-fundador";

function reply(data) {
  return new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
}
function ephemeral(content, embeds, components) {
  return { type: 4, data: { flags: 64, content, ...(embeds ? { embeds } : {}), ...(components ? { components } : {}) } };
}
async function api(env, path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: { Authorization: "Bot " + env.DISCORD_TOKEN, "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.text();
  let data = null;
  try { data = body ? JSON.parse(body) : null; } catch {}
  if (!response.ok) throw new Error("Discord API HTTP " + response.status + (data?.message ? ": " + data.message : body ? ": " + body.slice(0, 180) : ""));
  return data;
}
async function getContext(interaction, env) {
  const guildId = interaction.guild_id;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  if (guildId !== GUILD_ID || !userId) return { error: "Este painel só funciona no servidor CAIPORAH." };
  const [guild, roles, member, channels, bot] = await Promise.all([
    api(env, "/guilds/" + guildId),
    api(env, "/guilds/" + guildId + "/roles"),
    api(env, "/guilds/" + guildId + "/members/" + userId),
    api(env, "/guilds/" + guildId + "/channels"),
    api(env, "/users/@me")
  ]);
  const founder = roles.find(r => ["fundador", "founder"].includes((r.name || "").toLowerCase()));
  if (guild.owner_id !== userId && (!founder || !(member.roles || []).includes(founder.id))) {
    return { error: "Acesso exclusivo do Fundador e do dono do servidor." };
  }
  const channel = channels.find(c => c.id === interaction.channel_id);
  const parent = channel?.parent_id && channels.find(c => c.id === channel.parent_id);
  const allowed = channel?.name === "comandos-fundador" ||
    (channel?.name === PANEL_CHANNEL && parent?.name?.toLowerCase() === "fundador");
  if (!allowed || (channel.name === "comandos-fundador" && parent?.name?.toLowerCase() !== "fundador")) {
    return { error: "Use /fundador-painel em #comandos-fundador. Depois, acesse a central fixa em #painel-do-fundador." };
  }
  return { guild, roles, member, channels, founder, bot, userId };
}
function field(name, value, inline = false) {
  return { name, value: String(value).slice(0, 1024) || "—", inline };
}
function button(label, custom_id, style = 2, emoji) {
  return { type: 2, style, label, custom_id, ...(emoji ? { emoji: { name: emoji } } : {}) };
}
function panelComponents() {
  return [
    { type: 1, components: [
      button("Visão geral", "fc:home", 1, "🏠"),
      button("Estatísticas", "fc:stats", 2, "📊"),
      button("Segurança", "fc:security", 2, "🛡️"),
      button("Moderação", "fc:moderation", 2, "🤖")
    ] },
    { type: 1, components: [
      button("Sentinela", "fc:sentinel", 3, "🛰️"),
      button("Atualizar", "fc:refresh", 2, "🔄")
    ] }
  ];
}
function homeEmbed(status = "Central pronta para uso. Selecione um módulo nos botões abaixo.") {
  return [{
    title: "💜 CAIPORAH  /  CENTRAL DO FUNDADOR",
    description: [
      "━━━━━━━━━━━━━━━━━━━━━━━━",
      "**CENTRO DE COMANDO DA COMUNIDADE**",
      "Administração, inteligência e proteção em um só lugar.",
      "━━━━━━━━━━━━━━━━━━━━━━━━",
      "",
      "📊 **ESTATÍSTICAS**",
      "Acompanhe a atividade e a estrutura da comunidade.",
      "",
      "🛡️ **SEGURANÇA AUTOMÁTICA**",
      "Encontre permissões perigosas e áreas expostas.",
      "",
      "🤖 **MODERAÇÃO INTELIGENTE**",
      "Configure as proteções nativas do Discord.",
      "",
      "🛰️ **SENTINELA CAIPORAH**",
      "Receba um diagnóstico de saúde e alertas prioritários.",
      "",
      "━━━━━━━━━━━━━━━━━━━━━━━━",
      "🟣 **STATUS:** " + status
    ].join("\n"),
    color: 0x8A2BE2,
    footer: { text: "CAIPORAH • Acesso restrito ao Fundador" },
    timestamp: new Date().toISOString()
  }];
}
async function ensurePanelMessage(env, ctx) {
  let channel = ctx.channels.find(c => c.type === 0 && c.name === PANEL_CHANNEL && c.parent_id === ctx.channels.find(x => x.type === 4 && x.name.toLowerCase() === "fundador")?.id);
  const perms = [
    { id: GUILD_ID, type: 0, deny: "1024" },
    ...(ctx.founder ? [{ id: ctx.founder.id, type: 0, allow: "68608" }] : []),
    { id: ctx.guild.owner_id, type: 1, allow: "68608" },
    { id: ctx.bot.id, type: 1, allow: "68608" }
  ];
  if (!channel) {
    const category = ctx.channels.find(x => x.type === 4 && x.name.toLowerCase() === "fundador");
    if (!category) throw new Error('A categoria privada "Fundador" não existe. Execute /configurar-fundador primeiro.');
    channel = await api(env, "/guilds/" + GUILD_ID + "/channels", {
      method: "POST",
      body: JSON.stringify({
        name: PANEL_CHANNEL, type: 0, parent_id: category.id,
        topic: "Central visual privada do Fundador • use os botões para administrar o CAIPORAH.",
        permission_overwrites: perms
      })
    });
  } else {
    channel = await api(env, "/channels/" + channel.id, {
      method: "PATCH", body: JSON.stringify({ permission_overwrites: perms, topic: "Central visual privada do Fundador • use os botões para administrar o CAIPORAH." })
    });
  }
  const messages = await api(env, "/channels/" + channel.id + "/messages?limit=30");
  const existing = messages.find(m => m.author?.id === ctx.bot.id && (m.embeds || []).some(e => (e.title || "").includes("CENTRAL DO FUNDADOR")));
  const payload = { embeds: homeEmbed(), components: panelComponents() };
  const message = existing
    ? await api(env, "/channels/" + channel.id + "/messages/" + existing.id, { method: "PATCH", body: JSON.stringify(payload) })
    : await api(env, "/channels/" + channel.id + "/messages", { method: "POST", body: JSON.stringify(payload) });
  return { channel, message };
}
async function getStats(env) {
  const [guild, roles, channels] = await Promise.all([
    api(env, "/guilds/" + GUILD_ID + "?with_counts=true"),
    api(env, "/guilds/" + GUILD_ID + "/roles"),
    api(env, "/guilds/" + GUILD_ID + "/channels")
  ]);
  const textChannels = channels.filter(c => c.type === 0);
  const voiceChannels = channels.filter(c => c.type === 2);
  const categories = channels.filter(c => c.type === 4);
  const adminRoles = roles.filter(r => (BigInt(r.permissions || "0") & 8n) !== 0n);
  const sampled = textChannels.filter(c => !/logs|comandos-fundador|painel-do-fundador|dados-internos|analise|bunker/i.test(c.name)).slice(0, 8);
  let recentMessages = 0;
  const activeUsers = new Set();
  const cutoff = Date.now() - 86400000;
  const samples = await Promise.all(sampled.map(async channel => {
    try { return await api(env, "/channels/" + channel.id + "/messages?limit=50"); } catch { return []; }
  }));
  for (const messages of samples) for (const message of messages || []) {
    if (Date.parse(message.timestamp || 0) >= cutoff) {
      recentMessages++;
      if (message.author?.id && !message.author.bot) activeUsers.add(message.author.id);
    }
  }
  return { members: guild.approximate_member_count ?? "indisponível", online: guild.approximate_presence_count ?? "indisponível",
    roles: roles.length, categories: categories.length, text: textChannels.length, voice: voiceChannels.length,
    adminRoles: adminRoles.length, recentMessages, activeUsers: activeUsers.size, sampledChannels: sampled.length };
}
async function securityScan(env) {
  const [guild, roles, channels] = await Promise.all([
    api(env, "/guilds/" + GUILD_ID), api(env, "/guilds/" + GUILD_ID + "/roles"), api(env, "/guilds/" + GUILD_ID + "/channels")
  ]);
  const findings = [];
  const everyone = roles.find(r => r.id === guild.id);
  if (everyone && (BigInt(everyone.permissions || "0") & 8n)) findings.push("CRÍTICO: @everyone possui Administrador.");
  const riskyRoles = [];
  for (const role of roles) {
    const active = DANGEROUS.filter(([bit]) => (BigInt(role.permissions || "0") & bit) !== 0n).map(([, label]) => label);
    if (active.length) riskyRoles.push({ name: role.name, active });
    if (["membro", "brabos rp", "brabosrp", "verificado", "💎 verificado"].includes((role.name || "").toLowerCase()) &&
        active.some(x => ["Administrador", "Gerenciar servidor", "Gerenciar cargos", "Gerenciar canais", "Gerenciar webhooks"].includes(x))) {
      findings.push("CRÍTICO: cargo " + role.name + " tem permissões administrativas: " + active.join(", ") + ".");
    }
  }
  const protectedNames = ["fundador", "brabosrp", "criadores"];
  for (const category of channels.filter(c => c.type === 4 && protectedNames.includes((c.name || "").toLowerCase().replace(/[^a-z]/g, "")))) {
    const overwrite = (category.permission_overwrites || []).find(p => p.id === guild.id && p.type === 0);
    if (!overwrite || (BigInt(overwrite.deny || "0") & VIEW_CHANNEL) === 0n) findings.push("ALTO: a categoria " + category.name + " não bloqueia @everyone.");
  }
  const privateChannels = channels.filter(c => c.type === 0 && /comandos-fundador|painel-do-fundador|logs-fundador|bunkerdadosinternos|analise-de-verificacoes/.test(c.name || ""));
  for (const channel of privateChannels) {
    const overwrite = (channel.permission_overwrites || []).find(p => p.id === guild.id && p.type === 0);
    if (!overwrite || (BigInt(overwrite.deny || "0") & VIEW_CHANNEL) === 0n) findings.push("ALTO: #" + channel.name + " não bloqueia @everyone.");
  }
  let automod = [];
  try { automod = await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules"); } catch {}
  return { findings, riskyRoles, automodRules: automod.length, roles: roles.length, channels: channels.length };
}
async function statsPage(env) {
  const s = await getStats(env);
  return [{
    title: "📊  /  INTELIGÊNCIA DA COMUNIDADE",
    description: "**VISÃO GERAL DO CAIPORAH**\nIndicadores coletados diretamente do Discord. A atividade é uma amostra dos canais acessíveis.",
    color: 0x8A2BE2,
    fields: [
      field("👥 MEMBROS", s.members, true), field("🟢 ONLINE", s.online, true),
      field("💬 MENSAGENS • 24H", s.recentMessages + " (amostra)", true),
      field("🙋 AUTORES ATIVOS", s.activeUsers, true),
      field("📁 CATEGORIAS", s.categories, true), field("📝 CANAIS DE TEXTO", s.text, true),
      field("🔊 CANAIS DE VOZ", s.voice, true), field("🎭 CARGOS", s.roles, true),
      field("⚠️ CARGOS ADMIN", s.adminRoles, true)
    ],
    footer: { text: "CAIPORAH • amostra de " + s.sampledChannels + " canais • últimas 24 horas" },
    timestamp: new Date().toISOString()
  }];
}
async function securityPage(env) {
  const s = await securityScan(env);
  const critical = s.findings.filter(x => x.startsWith("CRÍTICO")).length;
  const high = s.findings.filter(x => x.startsWith("ALTO")).length;
  const score = Math.max(0, 100 - critical * 25 - high * 12);
  return [{
    title: "🛡️  /  ESCUDO DE SEGURANÇA",
    description: "**AUDITORIA DE PERMISSÕES E ACESSOS**\n" + (s.findings.length ? s.findings.slice(0, 10).map(x => "• " + x).join("\n") : "✅ Nenhum alerta evidente nesta verificação."),
    color: score >= 85 ? 0x22C55E : score >= 60 ? 0xEAB308 : 0xEF4444,
    fields: [
      field("ÍNDICE DE SEGURANÇA", score + "/100", true),
      field("🚨 CRÍTICOS", critical, true), field("⚠️ ALERTAS", high, true),
      field("CARGOS SENSÍVEIS", s.riskyRoles.length, true),
      field("REGRAS AUTOMOD", s.automodRules, true),
      field("CARGOS PARA REVISAR", s.riskyRoles.slice(0, 6).map(r => "**" + r.name + "**: " + r.active.join(", ")).join("\n") || "Nenhum", false)
    ],
    footer: { text: "Leitura somente • nenhuma permissão foi alterada" }, timestamp: new Date().toISOString()
  }];
}
async function sentinelPage(env) {
  const [s, stats] = await Promise.all([securityScan(env), getStats(env)]);
  const critical = s.findings.filter(x => x.startsWith("CRÍTICO")).length;
  const high = s.findings.filter(x => x.startsWith("ALTO")).length;
  const score = Math.max(0, Math.min(100, 100 - critical * 25 - high * 12 - Math.max(0, s.riskyRoles.length - 2) * 3));
  const status = score >= 90 ? "ESTÁVEL" : score >= 70 ? "ATENÇÃO" : "RISCO ELEVADO";
  const recommendations = [];
  if (critical) recommendations.push("Revise imediatamente os cargos com permissões críticas.");
  if (high) recommendations.push("Confira os bloqueios de acesso das áreas privadas.");
  if (!s.automodRules) recommendations.push("Ative a proteção automática na aba Moderação.");
  if (!recommendations.length) recommendations.push("Continue monitorando; nenhum risco urgente foi identificado.");
  return [{
    title: "🛰️  /  SENTINELA CAIPORAH",
    description: "**RADAR DA COMUNIDADE  •  " + status + "**\nO Sentinela cruza permissões, cargos, canais privados e proteção automática.",
    color: score >= 90 ? 0x22C55E : score >= 70 ? 0xEAB308 : 0xEF4444,
    fields: [
      field("💜 SAÚDE DO SERVIDOR", score + "/100", true),
      field("🚨 ALERTAS CRÍTICOS", critical, true), field("⚠️ ALERTAS DE ACESSO", high, true),
      field("👥 COMUNIDADE", stats.members + " membros • " + stats.activeUsers + " autores ativos na amostra", false),
      field("🧭 AÇÕES RECOMENDADAS", recommendations.join("\n"), false),
      field("🔎 ACHADOS", s.findings.slice(0, 5).join("\n") || "Nenhum alerta evidente.", false)
    ],
    footer: { text: "SENTINELA • diagnóstico ao vivo; sem histórico acumulado ainda" }, timestamp: new Date().toISOString()
  }];
}
async function ensureAutoMod(env, roles, channels) {
  const existing = await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules");
  const staff = roles.find(r => r.name.toLowerCase() === "staff");
  const founder = roles.find(r => ["fundador", "founder"].includes(r.name.toLowerCase()));
  const exemptRoles = [staff?.id, founder?.id].filter(Boolean);
  const logs = channels.find(c => c.type === 0 && c.name === "logs-fundador");
  const actions = [{ type: 1, metadata: { custom_message: "Sua mensagem foi bloqueada pela proteção automática do CAIPORAH." } }];
  if (logs) actions.push({ type: 2, metadata: { channel_id: logs.id } });
  const definitions = [
    { name: "CAIPORAH • Anti-spam", event_type: 1, trigger_type: 3, trigger_metadata: {}, actions },
    { name: "CAIPORAH • Anti-menção em massa", event_type: 1, trigger_type: 5, trigger_metadata: { mention_total_limit: 5, mention_raid_protection_enabled: true }, actions },
    { name: "CAIPORAH • Filtro de conteúdo nocivo", event_type: 1, trigger_type: 4, trigger_metadata: { presets: [2, 3], allow_list: [] }, actions }
  ];
  const results = [];
  for (const definition of definitions) {
    const found = existing.find(r => r.name === definition.name);
    const conflict = !found && existing.find(r => r.trigger_type === definition.trigger_type);
    if (conflict) { results.push({ ...conflict, _preservedExisting: true }); continue; }
    const payload = { ...definition, enabled: true, exempt_roles: exemptRoles };
    const result = found
      ? await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules/" + found.id, { method: "PATCH", body: JSON.stringify(payload) })
      : await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules", { method: "POST", body: JSON.stringify(payload) });
    results.push(result);
  }
  return results;
}
async function pageFor(env, page, ctx) {
  if (page === "stats") return statsPage(env);
  if (page === "security") return securityPage(env);
  if (page === "sentinel") return sentinelPage(env);
  if (page === "moderation") {
    const rules = await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules");
    return [{
      title: "🤖  /  MODERAÇÃO AUTOMÁTICA",
      description: "**PROTEÇÃO NATIVA DO DISCORD**\nConfigure as barreiras de segurança para reduzir spam, menções em massa e conteúdo nocivo. A ativação é feita somente quando o Fundador clicar no botão abaixo.",
      color: 0x8A2BE2,
      fields: [
        field("REGRAS ENCONTRADAS", rules.length, true),
        field("STATUS", rules.length ? "Há regras configuradas. A ativação atualizará as regras gerenciadas pelo CAIPORAH e preservará regras de terceiros." : "Ainda não há regras AutoMod.", false),
        field("EXCEÇÕES", "Staff e Fundador serão isentos das regras criadas pelo CAIPORAH.", false)
      ],
      footer: { text: "Nenhuma regra será ativada sem sua confirmação pelo botão." }
    }, {
      title: "⚙️  CONTROLE DE PROTEÇÃO",
      description: "Use **Ativar / atualizar proteção** para instalar as regras gerenciadas pelo CAIPORAH. Regras existentes de outros sistemas serão preservadas.",
      color: 0x0B0B0F
    }];
  }
  return homeEmbed();
}
function pageComponents(page) {
  const rows = panelComponents();
  if (page === "moderation") rows.unshift({ type: 1, components: [button("Ativar / atualizar proteção", "fc:moderation-enable", 3, "🛡️")] });
  return rows;
}
export async function handleFounderCenter(interaction, env) {
  const command = interaction.type === 2 ? interaction.data?.name : null;
  const customId = interaction.type === 3 ? interaction.data?.custom_id : "";
  if (command !== "fundador-painel" && !/^fc:(stats|security|moderation|sentinel|home|refresh|moderation-enable)$/.test(customId || "")) return null;
  try {
    const ctx = await getContext(interaction, env);
    if (ctx.error) return reply(ephemeral(ctx.error));
    if (command === "fundador-painel") {
      const { channel, message } = await ensurePanelMessage(env, ctx);
      return reply(ephemeral("✅ **Central visual instalada/atualizada!**\nAcesse <#" + channel.id + "> para usar o painel permanente com botões.", [{
        title: "💜 CAIPORAH • Central do Fundador",
        description: "Painel publicado em <#" + channel.id + ">.",
        color: 0x8A2BE2
      }]));
    }
    const page = customId === "fc:moderation-enable" ? "moderation" : customId.slice(3);
    if (customId === "fc:moderation-enable") {
      const result = await ensureAutoMod(env, ctx.roles, ctx.channels);
      return reply({ type: 4, data: {
        embeds: [{
          title: "✅ PROTEÇÃO AUTOMÁTICA ATUALIZADA",
          description: result.map(r => "• **" + r.name + "** — " + (r._preservedExisting ? "regra existente preservada" : r.enabled ? "ativa" : "configurada")).join("\n"),
          color: 0x22C55E,
          footer: { text: "CAIPORAH • Staff e Fundador isentos" }
        }],
        components: panelComponents()
      }});
    }
    const embeds = await pageFor(env, page, ctx);
    return reply({ type: 4, data: { embeds, components: pageComponents(page) } });
  } catch (error) {
    console.error("CAIPORAH Founder Center:", error?.stack || error?.message || String(error));
    return reply(ephemeral("Não consegui concluir esta ação: " + (error.message || String(error)).slice(0, 700)));
  }
}
