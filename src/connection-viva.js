const GUILD = "1579525325849763842";
const PREFIX = "cv:";
const ACTIVITIES = [
  ["gta", "🎮 GTA RP"],
  ["minecraft", "⛏️ Minecraft"],
  ["roblox", "🧱 Roblox"],
  ["conversa", "🎙️ Conversar"],
  ["live", "📺 Assistir live"],
  ["geral", "🤝 Conhecer pessoas"]
];
const VIEW = "1024";
const SEND = "68608";
const VOICE = "3146752";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
async function api(env, path, options = {}) {
  return fetch("https://discord.com/api/v10" + path, { ...options, headers: { Authorization: "Bot " + env.DISCORD_TOKEN, "Content-Type": "application/json", ...(options.headers || {}) } });
}
const reply = data => json(data);
const norm = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
async function roles(env, guildId) {
  const r = await api(env, "/guilds/" + guildId + "/roles");
  if (!r.ok) throw new Error("Não consegui consultar os cargos do servidor.");
  return r.json();
}
async function member(env, guildId, userId) {
  const r = await api(env, "/guilds/" + guildId + "/members/" + userId);
  return r.ok ? r.json() : null;
}
async function isStaff(env, guildId, userId, memberData) {
  const g = await api(env, "/guilds/" + guildId);
  if (g.ok && (await g.json()).owner_id === userId) return true;
  const rs = await roles(env, guildId);
  const staff = rs.find(r => ["staff", "fundador", "founder"].includes(norm(r.name)));
  return !!staff && (memberData.roles || []).includes(staff.id);
}
async function getStructure(env, guildId) {
  const [rs, cr] = await Promise.all([roles(env, guildId), api(env, "/guilds/" + guildId + "/channels")]);
  if (!cr.ok) throw new Error("Não consegui consultar os canais.");
  const channels = await cr.json();
  const memberRole = rs.find(r => ["membro", "membros"].includes(norm(r.name)));
  const staffRole = rs.find(r => norm(r.name) === "staff");
  const founderRole = rs.find(r => ["fundador", "founder"].includes(norm(r.name)));
  if (!memberRole) throw new Error('Cargo "Membro" não encontrado. O sistema usará o cargo real concedido após aceitar as regras.');
  if (!staffRole) throw new Error('Cargo "Staff" não encontrado.');
  return { rs, channels, memberRole, staffRole, founderRole };
}
async function createChannel(env, guildId, payload) {
  const r = await api(env, "/guilds/" + guildId + "/channels", { method: "POST", body: JSON.stringify(payload) });
  if (!r.ok) throw new Error("Falha ao criar #" + payload.name + " (HTTP " + r.status + "): " + (await r.text()).slice(0, 240));
  return r.json();
}
async function ensureText(env, guildId, channels, categoryId, name, topic, overwrites, legacyNames = []) {
  let ch = channels.find(c => c.type === 0 && c.parent_id === categoryId && (c.name === name || legacyNames.includes(c.name)));
  if (ch) {
    const r = await api(env, "/channels/" + ch.id, { method: "PATCH", body: JSON.stringify({ name, topic, permission_overwrites: overwrites }) });
    if (!r.ok) throw new Error("Falha ao proteger #" + name + ".");
    return r.json();
  }
  return createChannel(env, guildId, { name, type: 0, parent_id: categoryId, topic, permission_overwrites: overwrites });
}
async function setup(env, guildId) {
  const { channels, memberRole, staffRole, founderRole } = await getStructure(env, guildId);
  const guild = await api(env, "/guilds/" + guildId);
  const gd = guild.ok ? await guild.json() : null;
  const bot = await api(env, "/users/@me");
  const botUser = bot.ok ? await bot.json() : null;
  const base = [
    { id: guildId, type: 0, deny: VIEW },
    { id: memberRole.id, type: 0, allow: VIEW },
    { id: staffRole.id, type: 0, allow: SEND },
    ...(founderRole ? [{ id: founderRole.id, type: 0, allow: SEND }] : []),
    ...(gd?.owner_id ? [{ id: gd.owner_id, type: 1, allow: SEND }] : []),
    ...(botUser?.id ? [{ id: botUser.id, type: 1, allow: "68608" }] : [])
  ];
  let category = channels.find(c => c.type === 4 && ["💜・CONEXÃO VIVA", "◆ CONEXÃO VIVA"].includes(c.name));
  if (category) {
    const r = await api(env, "/channels/" + category.id, { method: "PATCH", body: JSON.stringify({ name: "💜・CONEXÃO VIVA", position: 0, permission_overwrites: base }) });
    if (!r.ok) throw new Error("Não consegui atualizar as permissões da categoria CONEXÃO VIVA.");
    category = await r.json();
  } else category = await createChannel(env, guildId, { name: "💜・CONEXÃO VIVA", type: 4, position: 0, permission_overwrites: base });
  if (category.position !== 0) {
    const top = await api(env, "/channels/" + category.id, { method: "PATCH", body: JSON.stringify({ position: 0 }) });
    if (!top.ok) throw new Error("Não consegui mover CONEXÃO VIVA para o topo do servidor.");
    category = await top.json();
  }
  const panel = await ensureText(env, guildId, channels, category.id, "💜・conexao-viva", "Central de encontros CAIPORAH • acesso exclusivo ao cargo Membro.", base, ["conexao-viva"]);
  const privateOverwrites = [
    { id: guildId, type: 0, deny: VIEW },
    { id: memberRole.id, type: 0, deny: VIEW },
    ...(staffRole ? [{ id: staffRole.id, type: 0, allow: SEND }] : []),
    ...(founderRole ? [{ id: founderRole.id, type: 0, allow: SEND }] : []),
    ...(gd?.owner_id ? [{ id: gd.owner_id, type: 1, allow: SEND }] : []),
    ...(botUser?.id ? [{ id: botUser.id, type: 1, allow: SEND }] : [])
  ];
  const data = await ensureText(env, guildId, channels, category.id, "🔒・conexao-viva-dados", "Armazenamento privado do módulo CONEXÃO VIVA. Não apagar mensagens.", privateOverwrites, ["conexao-viva-dados"]);
  const messages = await api(env, "/channels/" + panel.id + "/messages?limit=50");
  if (!messages.ok) throw new Error("Não consegui verificar o painel existente.");
  const old = (await messages.json()).find(m => (m.embeds || []).some(e => e.footer?.text === "CAIPORAH • CONEXÃO VIVA"));
  const payload = panelPayload();
  if (old) {
    const r = await api(env, "/channels/" + panel.id + "/messages/" + old.id, { method: "PATCH", body: JSON.stringify(payload) });
    if (!r.ok) throw new Error("Não consegui atualizar o painel.");
  } else {
    const r = await api(env, "/channels/" + panel.id + "/messages", { method: "POST", body: JSON.stringify(payload) });
    if (!r.ok) throw new Error("Não consegui publicar o painel.");
  }
  const stateMessages = await api(env, "/channels/" + data.id + "/messages?limit=50");
  if (!stateMessages.ok) throw new Error("Não consegui inicializar o armazenamento.");
  const stateExists = (await stateMessages.json()).some(m => String(m.content || "").startsWith("CAIPORAH_CV_STATE:"));
  if (!stateExists) {
    const r = await api(env, "/channels/" + data.id + "/messages", { method: "POST", body: JSON.stringify({ content: "CAIPORAH_CV_STATE:" + JSON.stringify({ queues: {}, sessions: {} }) }) });
    if (!r.ok) throw new Error("Não consegui inicializar o estado do sistema.");
  }
  return { categoryId: category.id, panelId: panel.id, dataId: data.id };
}
function panelPayload() {
  return {
    embeds: [{
      title: "💜 CAIPORAH • CONEXÃO VIVA",
      description: "Encontre pessoas para jogar, conversar e compartilhar momentos. Escolha uma atividade e entre na fila. Quando houver mais pessoas compatíveis, o bot cria uma sala privada para o grupo.\n\n**Acesso exclusivo para membros verificados da comunidade.**",
      color: 0x8B5CF6,
      fields: [
        { name: "🎮 Como funciona", value: "1. Escolha uma atividade.\n2. Entre na fila.\n3. Quando houver companhia, uma sala temporária será criada." },
        { name: "🛡️ Privacidade", value: "Somente o cargo Membro pode participar. Staff e Fundador administram o sistema." }
      ],
      footer: { text: "CAIPORAH • CONEXÃO VIVA" }
    }],
    components: [
      { type: 1, components: ACTIVITIES.slice(0, 3).map(([id, label]) => ({ type: 2, style: 2, label, custom_id: PREFIX + "join:" + id })) },
      { type: 1, components: ACTIVITIES.slice(3).map(([id, label]) => ({ type: 2, style: 2, label, custom_id: PREFIX + "join:" + id })) },
      { type: 1, components: [{ type: 2, style: 4, label: "Sair de todas as filas", custom_id: PREFIX + "leave" }] }
    ]
  };
}
async function loadState(env, dataChannelId) {
  const r = await api(env, "/channels/" + dataChannelId + "/messages?limit=50");
  if (!r.ok) throw new Error("Não consegui ler o armazenamento privado.");
  const list = await r.json();
  const msg = list.find(m => String(m.content || "").startsWith("CAIPORAH_CV_STATE:"));
  if (!msg) throw new Error("Estado do CONEXÃO VIVA não encontrado. Execute /configurar-conexao-viva.");
  try { return { id: msg.id, state: JSON.parse(msg.content.slice("CAIPORAH_CV_STATE:".length)) }; }
  catch { throw new Error("O armazenamento do CONEXÃO VIVA está corrompido. Avise o Fundador."); }
}
async function saveState(env, dataChannelId, loaded) {
  const r = await api(env, "/channels/" + dataChannelId + "/messages/" + loaded.id, { method: "PATCH", body: JSON.stringify({ content: "CAIPORAH_CV_STATE:" + JSON.stringify(loaded.state) }) });
  if (!r.ok) throw new Error("Não consegui salvar a fila. Tente novamente.");
}
async function findChannels(env, guildId) {
  const r = await api(env, "/guilds/" + guildId + "/channels");
  if (!r.ok) throw new Error("Não consegui consultar a estrutura do CONEXÃO VIVA.");
  const channels = await r.json();
  const cat = channels.find(c => c.type === 4 && ["💜・CONEXÃO VIVA", "◆ CONEXÃO VIVA"].includes(c.name));
  const data = cat && channels.find(c => c.type === 0 && c.parent_id === cat.id && ["🔒・conexao-viva-dados", "conexao-viva-dados"].includes(c.name));
  return { channels, cat, data };
}
async function closeSession(env, guildId, sessionId, actorId, staff) {
  const { cat, data } = await findChannels(env, guildId);
  if (!cat || !data) throw new Error("Categoria ou armazenamento não encontrado.");
  const loaded = await loadState(env, data.id);
  const session = loaded.state.sessions?.[sessionId];
  if (!session) return "Esta sala já foi encerrada.";
  if (!staff && session.ownerId !== actorId && !(session.userIds || []).includes(actorId)) return "Somente participantes ou Staff podem encerrar esta sala.";
  const ids = [session.voiceId, session.textId].filter(Boolean);
  for (const id of ids) {
    const r = await api(env, "/channels/" + id, { method: "DELETE" });
    if (!r.ok && r.status !== 404) console.error("CV: falha ao apagar sala", id, r.status, await r.text());
  }
  delete loaded.state.sessions[sessionId];
  await saveState(env, data.id, loaded);
  return "Sala temporária encerrada. 💜";
}
async function handle(interaction, env) {
  const guildId = interaction.guild_id;
  if (guildId !== GUILD) return null;
  const command = interaction.type === 2 ? interaction.data?.name : "";
  const custom = interaction.data?.custom_id || "";
  if (command === "configurar-conexao-viva") {
    const actorId = interaction.member?.user?.id;
    const actor = interaction.member;
    if (!actorId || !(await isStaff(env, guildId, actorId, actor))) return reply({ type: 4, data: { content: "Somente Staff, Fundador ou dono podem configurar o CONEXÃO VIVA.", flags: 64 } });
    try {
      const result = await setup(env, guildId);
      return reply({ type: 4, data: { content: "💜 **CONEXÃO VIVA configurado!**\n• Painel: <#" + result.panelId + ">\n• Categoria privada: <#" + result.categoryId + ">\n• Acesso: somente cargo **Membro** (o cargo concedido após aceitar as regras).\n• Armazenamento: privado para Staff/Fundador.\n\nAs salas são temporárias e podem ser encerradas pelo botão de controle. O encerramento automático por saída de voz exige um gateway de eventos de voz, que este Worker de interações não possui.", flags: 64 } });
    } catch (e) { return reply({ type: 4, data: { content: e.message || "Falha ao configurar CONEXÃO VIVA.", flags: 64 } }); }
  }
  if (!custom.startsWith(PREFIX)) return null;
  const actorId = interaction.member?.user?.id || interaction.user?.id;
  if (!actorId) return reply({ type: 4, data: { content: "Não consegui identificar sua conta.", flags: 64 } });
  const actor = interaction.member || await member(env, guildId, actorId);
  if (!actor) return reply({ type: 4, data: { content: "Não consegui verificar sua participação no servidor.", flags: 64 } });
  const { rs, channels, memberRole, staffRole, founderRole } = await getStructure(env, guildId);
  const hasMember = (actor.roles || []).includes(memberRole.id);
  const staff = await isStaff(env, guildId, actorId, actor);
  if (custom.startsWith(PREFIX + "close:")) {
    const sessionId = custom.slice((PREFIX + "close:").length);
    try {
      const message = await closeSession(env, guildId, sessionId, actorId, staff);
      return reply({ type: 4, data: { content: message, flags: 64 } });
    } catch (e) { return reply({ type: 4, data: { content: e.message, flags: 64 } }); }
  }
  if (!hasMember) return reply({ type: 4, data: { content: "🔒 Acesso exclusivo para membros verificados. Aceite as regras para receber o cargo **Membro** e liberar o CONEXÃO VIVA.", flags: 64 } });
  const cat = channels.find(c => c.type === 4 && ["💜・CONEXÃO VIVA", "◆ CONEXÃO VIVA"].includes(c.name));
  const data = cat && channels.find(c => c.type === 0 && c.parent_id === cat.id && ["🔒・conexao-viva-dados", "conexao-viva-dados"].includes(c.name));
  if (!cat || !data) return reply({ type: 4, data: { content: "O CONEXÃO VIVA ainda não foi configurado pela Staff.", flags: 64 } });
  const loaded = await loadState(env, data.id);
  if (custom === PREFIX + "leave") {
    for (const key of Object.keys(loaded.state.queues || {})) {
      loaded.state.queues[key] = (loaded.state.queues[key] || []).filter(x => x.userId !== actorId);
      if (!loaded.state.queues[key].length) delete loaded.state.queues[key];
    }
    await saveState(env, data.id, loaded);
    return reply({ type: 4, data: { content: "Você saiu de todas as filas do CONEXÃO VIVA. 💜", flags: 64 } });
  }
  if (custom.startsWith(PREFIX + "join:")) {
    const activityId = custom.slice((PREFIX + "join:").length);
    const activity = ACTIVITIES.find(x => x[0] === activityId);
    if (!activity) return reply({ type: 4, data: { content: "Atividade inválida.", flags: 64 } });
    for (const key of Object.keys(loaded.state.queues || {})) loaded.state.queues[key] = (loaded.state.queues[key] || []).filter(x => x.userId !== actorId);
    if (!loaded.state.queues[activityId]) loaded.state.queues[activityId] = [];
    if (!loaded.state.queues[activityId].some(x => x.userId === actorId)) loaded.state.queues[activityId].push({ userId: actorId, joinedAt: Date.now() });
    const queue = loaded.state.queues[activityId];
    if (queue.length < 2) {
      await saveState(env, data.id, loaded);
      return reply({ type: 4, data: { content: activity[1] + " Você entrou na fila! Há **1 pessoa** procurando companhia. Quando outra pessoa entrar, o bot cria uma sala. Para sair, use o botão do painel.", flags: 64 } });
    }
    const participants = queue.splice(0, Math.min(queue.length, 5));
    if (!queue.length) delete loaded.state.queues[activityId];
    const sessionId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const allowed = [
      { id: guildId, type: 0, deny: VIEW },
      { id: memberRole.id, type: 0, deny: VIEW },
      ...participants.map(p => ({ id: p.userId, type: 1, allow: "3146752" })),
      ...(staffRole ? [{ id: staffRole.id, type: 0, allow: VOICE }] : []),
      ...(founderRole ? [{ id: founderRole.id, type: 0, allow: VOICE }] : [])
    ];
    const room = await createChannel(env, guildId, { name: "🎧・" + activityId + "・" + sessionId.slice(0, 4), type: 2, parent_id: cat.id, user_limit: 5, permission_overwrites: allowed });
    const textOverwrites = [
      { id: guildId, type: 0, deny: VIEW },
      { id: memberRole.id, type: 0, deny: VIEW },
      ...participants.map(p => ({ id: p.userId, type: 1, allow: "68608" })),
      ...(staffRole ? [{ id: staffRole.id, type: 0, allow: SEND }] : []),
      ...(founderRole ? [{ id: founderRole.id, type: 0, allow: SEND }] : [])
    ];
    let textRoom;
    try {
      textRoom = await createChannel(env, guildId, { name: "💬・sala-" + sessionId, type: 0, parent_id: cat.id, topic: "Sala temporária de " + activity[1] + ". Participantes: " + participants.map(p => p.userId).join(", "), permission_overwrites: textOverwrites });
    } catch (e) {
      await api(env, "/channels/" + room.id, { method: "DELETE" });
      throw e;
    }
    loaded.state.sessions[sessionId] = { ownerId: actorId, userIds: participants.map(p => p.userId), voiceId: room.id, textId: textRoom.id, activityId, createdAt: Date.now() };
    await saveState(env, data.id, loaded);
    const msg = await api(env, "/channels/" + textRoom.id + "/messages", { method: "POST", body: JSON.stringify({ content: "💜 **CONEXÃO VIVA • SALA FORMADA**\nAtividade: **" + activity[1] + "**\nParticipantes: " + participants.map(p => "<@" + p.userId + ">").join(", ") + "\nCanal de voz: <#" + room.id + ">\n\nQuando terminarem, um participante pode encerrar a sala abaixo.", components: [{ type: 1, components: [{ type: 2, style: 4, label: "Encerrar sala", custom_id: PREFIX + "close:" + sessionId }] }] }) });
    if (!msg.ok) console.error("CV: falha ao publicar controle de sala", msg.status, await msg.text());
    return reply({ type: 4, data: { content: "🎉 **Grupo encontrado!** Sala de voz: <#" + room.id + "> • Painel da sala: <#" + textRoom.id + ">\n" + participants.map(p => "<@" + p.userId + ">").join(" "), flags: 64 } });
  }
  return null;
}
export { handle as handleConnectionViva };
