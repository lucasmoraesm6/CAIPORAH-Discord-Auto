const GUILD_ID = "1579525325849763842";
const API = "https://discord.com/api/v10";
const FLAGS = { VIEW_CHANNEL: 1024n };
const DANGEROUS = [
  [8n, "Administrador"], [16n, "Gerenciar canais"], [32n, "Gerenciar servidor"],
  [4n, "Banir membros"], [2n, "Expulsar membros"], [268435456n, "Gerenciar cargos"],
  [536870912n, "Gerenciar webhooks"], [1099511627776n, "Moderar membros"]
];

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
async function authorize(interaction, env) {
  const guildId = interaction.guild_id;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  if (guildId !== GUILD_ID || !userId) return { ok: false, message: "Este módulo só funciona no servidor CAIPORAH." };
  const [guild, roles, member, channels] = await Promise.all([
    api(env, "/guilds/" + guildId),
    api(env, "/guilds/" + guildId + "/roles"),
    api(env, "/guilds/" + guildId + "/members/" + userId),
    api(env, "/guilds/" + guildId + "/channels")
  ]);
  const founderRole = roles.find(r => ["fundador", "founder"].includes((r.name || "").toLowerCase()));
  const isOwner = guild.owner_id === userId;
  const isFounder = !!founderRole && (member.roles || []).includes(founderRole.id);
  if (!isOwner && !isFounder) return { ok: false, message: "Acesso exclusivo do Fundador e do dono do servidor." };
  const channel = channels.find(c => c.id === interaction.channel_id);
  const parent = channel?.parent_id && channels.find(c => c.id === channel.parent_id);
  if (!channel || channel.name !== "comandos-fundador" || parent?.name?.toLowerCase() !== "fundador") {
    return { ok: false, message: "Use este painel dentro de #comandos-fundador, na categoria Fundador." };
  }
  return { ok: true, guild, roles, member, channels, userId };
}
function field(name, value, inline = false) {
  return { name, value: String(value).slice(0, 1024) || "—", inline };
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
  const activeChannels = textChannels.filter(c => !/logs|comandos-fundador|dados-internos|analise|bunker/i.test(c.name)).slice(0, 8);
  let recentMessages = 0;
  const activeUsers = new Set();
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const samples = await Promise.all(activeChannels.map(async channel => {
    try { return await api(env, "/channels/" + channel.id + "/messages?limit=50"); } catch { return []; }
  }));
  for (const messages of samples) for (const message of messages || []) {
    if (Date.parse(message.timestamp || 0) >= cutoff) {
      recentMessages++;
      if (message.author?.id && !message.author.bot) activeUsers.add(message.author.id);
    }
  }
  return {
    members: guild.approximate_member_count ?? "indisponível",
    online: guild.approximate_presence_count ?? "indisponível",
    roles: roles.length, categories: categories.length, text: textChannels.length, voice: voiceChannels.length,
    adminRoles: adminRoles.length, recentMessages, activeUsers: activeUsers.size, sampledChannels: activeChannels.length
  };
}
async function securityScan(env) {
  const [guild, roles, channels] = await Promise.all([
    api(env, "/guilds/" + GUILD_ID),
    api(env, "/guilds/" + GUILD_ID + "/roles"),
    api(env, "/guilds/" + GUILD_ID + "/channels")
  ]);
  const findings = [];
  const everyone = roles.find(r => r.id === guild.id);
  if (everyone && (BigInt(everyone.permissions || "0") & 8n)) findings.push("CRÍTICO: @everyone possui Administrador.");
  const protectedNames = ["fundador", "brabosrp", "criadores"];
  for (const category of channels.filter(c => c.type === 4 && protectedNames.includes((c.name || "").toLowerCase().replace(/[^a-z]/g, "")))) {
    const overwrite = (category.permission_overwrites || []).find(p => p.id === guild.id && p.type === 0);
    if (!overwrite || (BigInt(overwrite.deny || "0") & FLAGS.VIEW_CHANNEL) === 0n) {
      findings.push("ALTO: a categoria " + category.name + " não bloqueia explicitamente a visualização para @everyone.");
    }
  }
  const riskyRoles = [];
  for (const role of roles) {
    const permissions = BigInt(role.permissions || "0");
    const active = DANGEROUS.filter(([bit]) => (permissions & bit) !== 0n).map(([, label]) => label);
    if (active.length) riskyRoles.push({ name: role.name, active });
    if (["membro", "brabos rp", "brabosrp", "verificado", "💎 verificado"].includes((role.name || "").toLowerCase()) &&
        active.some(x => ["Administrador", "Gerenciar servidor", "Gerenciar cargos", "Gerenciar canais", "Gerenciar webhooks"].includes(x))) {
      findings.push("CRÍTICO: cargo " + role.name + " tem permissões administrativas: " + active.join(", ") + ".");
    }
  }
  if (riskyRoles.length) findings.push(riskyRoles.length + " cargo(s) possuem permissões sensíveis; confira a lista antes de alterar qualquer coisa.");
  const privateChannels = channels.filter(c => c.type === 0 && /comandos-fundador|logs-fundador|bunkerdadosinternos|analise-de-verificacoes/.test(c.name || ""));
  for (const channel of privateChannels) {
    const everyoneOverwrite = (channel.permission_overwrites || []).find(p => p.id === guild.id && p.type === 0);
    if (!everyoneOverwrite || (BigInt(everyoneOverwrite.deny || "0") & FLAGS.VIEW_CHANNEL) === 0n) {
      findings.push("ALTO: #" + channel.name + " não possui bloqueio explícito de visualização para @everyone.");
    }
  }
  let automod = [];
  try { automod = await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules"); } catch {}
  return { findings, riskyRoles, automodRules: automod.length, roles: roles.length, channels: channels.length };
}
async function renderStats(env) {
  const s = await getStats(env);
  return ephemeral("", [{
    title: "📊 CAIPORAH • Estatísticas avançadas",
    color: 0x8B5CF6,
    fields: [
      field("👥 Membros aproximados", s.members, true), field("🟢 Online", s.online, true),
      field("💬 Mensagens nas últimas 24h", s.recentMessages + " (amostra de " + s.sampledChannels + " canais)", true),
      field("🙋 Autores ativos na amostra", s.activeUsers, true),
      field("📁 Categorias", s.categories, true), field("📝 Canais de texto", s.text, true),
      field("🔊 Canais de voz", s.voice, true), field("🎭 Cargos", s.roles, true),
      field("⚠️ Cargos com Administrador", s.adminRoles, true)
    ],
    footer: { text: "CAIPORAH • atividade estimada pela amostra de canais acessíveis" },
    timestamp: new Date().toISOString()
  }]);
}
async function renderSecurity(env) {
  const s = await securityScan(env);
  const score = Math.max(0, 100 - s.findings.reduce((n, x) => n + (x.startsWith("CRÍTICO") ? 25 : x.startsWith("ALTO") ? 12 : 5), 0));
  const description = s.findings.length ? s.findings.slice(0, 12).map(x => "• " + x).join("\n") : "Nenhum alerta evidente encontrado nesta verificação.";
  return ephemeral("", [{
    title: "🛡️ CAIPORAH • Auditoria de segurança",
    color: score >= 85 ? 0x22C55E : score >= 60 ? 0xEAB308 : 0xEF4444,
    description,
    fields: [
      field("Índice de segurança", score + "/100", true),
      field("Cargos sensíveis", s.riskyRoles.length, true),
      field("Regras AutoMod ativas", s.automodRules, true),
      field("Itens verificados", s.roles + " cargos • " + s.channels + " canais", true),
      field("Cargos que merecem revisão", s.riskyRoles.slice(0, 8).map(r => "**" + r.name + "**: " + r.active.join(", ")).join("\n") || "Nenhum", false)
    ],
    footer: { text: "SENTINELA • leitura somente; nenhuma permissão foi alterada" },
    timestamp: new Date().toISOString()
  }]);
}
async function renderSentinel(env) {
  const [s, stats] = await Promise.all([securityScan(env), getStats(env)]);
  const critical = s.findings.filter(x => x.startsWith("CRÍTICO")).length;
  const high = s.findings.filter(x => x.startsWith("ALTO")).length;
  const score = Math.max(0, Math.min(100, 100 - critical * 25 - high * 12 - Math.max(0, s.riskyRoles.length - 2) * 3));
  const status = score >= 90 ? "ESTÁVEL" : score >= 70 ? "ATENÇÃO" : "RISCO ELEVADO";
  const recommendations = [];
  if (critical) recommendations.push("Revise imediatamente os cargos com permissões críticas.");
  if (high) recommendations.push("Confira os bloqueios de acesso das categorias e canais privados.");
  if (!s.automodRules) recommendations.push("Ative a proteção automática com /fundador-moderacao.");
  if (!recommendations.length) recommendations.push("Continue monitorando; nenhuma ação urgente foi identificada.");
  return ephemeral("", [{
    title: "🛰️ CAIPORAH SENTINELA • Radar da Comunidade",
    color: score >= 90 ? 0x22C55E : score >= 70 ? 0xEAB308 : 0xEF4444,
    description: "**" + status + "**\nO radar cruzou permissões, cargos, canais privados e proteção AutoMod.",
    fields: [
      field("💜 Índice de saúde", score + "/100", true),
      field("🚨 Alertas críticos", critical, true),
      field("⚠️ Alertas de acesso", high, true),
      field("👥 Comunidade", stats.members + " membros • " + stats.activeUsers + " autores ativos na amostra", false),
      field("🧭 Próximas ações", recommendations.join("\n"), false),
      field("🔎 Achados", s.findings.slice(0, 6).map(x => "• " + x).join("\n") || "Nenhum alerta evidente.", false)
    ],
    footer: { text: "CAIPORAH SENTINELA • leitura ao vivo, sem alterar cargos ou canais" },
    timestamp: new Date().toISOString()
  }]);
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
    if (conflict) {
      results.push({ ...conflict, _preservedExisting: true });
      continue;
    }
    const payload = { ...definition, enabled: true, exempt_roles: exemptRoles };
    const result = found
      ? await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules/" + found.id, { method: "PATCH", body: JSON.stringify(payload) })
      : await api(env, "/guilds/" + GUILD_ID + "/auto-moderation/rules", { method: "POST", body: JSON.stringify(payload) });
    results.push(result);
  }
  return results;
}
function panel() {
  return ephemeral("", [{
    title: "💜 CAIPORAH • PAINEL CENTRAL DO FUNDADOR",
    color: 0x8B5CF6,
    description: "Central de controle da comunidade. Escolha um módulo abaixo.",
    fields: [
      field("📊 Estatísticas", "Crescimento aproximado, atividade recente e estrutura.", false),
      field("🛡️ Segurança", "Auditoria de cargos, permissões e áreas privadas.", false),
      field("🤖 Moderação", "Ativar e manter regras nativas de AutoMod do Discord.", false),
      field("🛰️ Sentinela", "Índice de saúde e recomendações prioritárias.", false)
    ],
    footer: { text: "Acesso restrito ao Fundador • CAIPORAH" }
  }], [{ type: 1, components: [
    { type: 2, style: 1, label: "Estatísticas", custom_id: "fc:stats", emoji: { name: "📊" } },
    { type: 2, style: 1, label: "Segurança", custom_id: "fc:security", emoji: { name: "🛡️" } },
    { type: 2, style: 1, label: "Ativar moderação", custom_id: "fc:moderation", emoji: { name: "🤖" } },
    { type: 2, style: 2, label: "Sentinela", custom_id: "fc:sentinel", emoji: { name: "🛰️" } },
    { type: 2, style: 2, label: "Atualizar painel", custom_id: "fc:home", emoji: { name: "🔄" } }
  ] }]);
}
export async function handleFounderCenter(interaction, env) {
  const command = interaction.type === 2 ? interaction.data?.name : null;
  const customId = interaction.type === 3 ? interaction.data?.custom_id : "";
  const commands = ["fundador-painel", "fundador-estatisticas", "fundador-seguranca", "fundador-moderacao", "fundador-sentinela"];
  if (!commands.includes(command) && !/^fc:(stats|security|moderation|sentinel|home)$/.test(customId || "")) return null;
  try {
    const auth = await authorize(interaction, env);
    if (!auth.ok) return reply(ephemeral(auth.message));
    if (command === "fundador-painel" || customId === "fc:home") return reply(panel());
    if (command === "fundador-estatisticas" || customId === "fc:stats") return reply(await renderStats(env));
    if (command === "fundador-seguranca" || customId === "fc:security") return reply(await renderSecurity(env));
    if (command === "fundador-sentinela" || customId === "fc:sentinel") return reply(await renderSentinel(env));
    if (command === "fundador-moderacao" || customId === "fc:moderation") {
      const result = await ensureAutoMod(env, auth.roles, auth.channels);
      return reply(ephemeral("🤖 **Proteção automática configurada!**\n\n" +
        result.map(r => "• " + r.name + " — " + (r._preservedExisting ? "regra existente preservada" : r.enabled ? "ativa" : "criada")).join("\n") +
        "\n\nO Discord agora bloqueia spam, excesso de menções e conteúdo nocivo. Staff e Fundador estão isentos. Confira as regras em Configurações do Servidor → Moderação → AutoMod."));
    }
  } catch (error) {
    console.error("CAIPORAH Founder Center:", error?.stack || error?.message || String(error));
    return reply(ephemeral("Não consegui concluir esta ação: " + (error.message || String(error)).slice(0, 700)));
  }
  return null;
}
