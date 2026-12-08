const GUILD = "1579525325849763842";
const API = "https://discord.com/api/v10";

const reply = (data) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
async function api(env, path, options = {}) {
  return fetch(API + path, { ...options, headers: {
    Authorization: "Bot " + env.DISCORD_TOKEN,
    "Content-Type": "application/json",
    ...(options.headers || {})
  }});
}
const norm = s => (s || "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]/g, "");
async function roles(env) {
  const r = await api(env, "/guilds/" + GUILD + "/roles");
  if (!r.ok) throw new Error("Não consegui consultar os cargos.");
  return r.json();
}
async function channels(env) {
  const r = await api(env, "/guilds/" + GUILD + "/channels");
  if (!r.ok) throw new Error("Não consegui consultar os canais.");
  return r.json();
}
function adminRoles(rs) {
  return rs.filter(r => ["adm", "admin", "administrador", "administradores"].includes(norm(r.name)));
}
async function staffCheck(env, userId) {
  const [rs, mr, guildRes] = await Promise.all([
    roles(env),
    api(env, "/guilds/" + GUILD + "/members/" + userId),
    api(env, "/guilds/" + GUILD)
  ]);
  if (!mr.ok || !guildRes.ok) return false;
  const guild = await guildRes.json();
  if (guild.owner_id === userId) return true;
  const member = await mr.json();
  const allowed = adminRoles(rs).map(r => r.id);
  return (member.roles || []).some(id => allowed.includes(id));
}
export async function configureBunker(env) {
  const [list, rs] = await Promise.all([channels(env), roles(env)]);
  const category = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
  if (!category) throw new Error('Não encontrei a categoria existente "Brabos RP". Não criei outra categoria.');
  const panel = list.find(c => c.type === 0 && c.parent_id === category.id &&
    norm(c.name).startsWith("recrutamentobunker"));
  if (!panel) throw new Error('Não encontrei o canal "Recrutamento Bunker" dentro de Brabos RP. Nenhum canal público foi criado.');
  const admins = adminRoles(rs);
  if (!admins.length) throw new Error('Não encontrei nenhum cargo ADM/Admin/Administrador. Crie ou confirme o cargo ADM.');
  let review = list.find(c => c.type === 0 && c.parent_id === category.id && norm(c.name) === "admrecrutamentobunker");
  if (!review) {
    const allow = "84992";
    const overwrites = [
      { id: GUILD, type: 0, deny: "1024" },
      ...admins.map(role => ({ id: role.id, type: 0, allow })),
      ...(env.DISCORD_APP_ID ? [{ id: env.DISCORD_APP_ID, type: 1, allow }] : [])
    ];
    const made = await api(env, "/guilds/" + GUILD + "/channels", {
      method: "POST",
      body: JSON.stringify({
        name: "adm-recrutamento-bunker", type: 0, parent_id: category.id,
        topic: "Privado para ADM: análise das inscrições do BUNKER.",
        permission_overwrites: overwrites
      })
    });
    if (!made.ok) throw new Error("Não consegui criar o canal privado para ADM. Verifique Gerenciar Canais.");
    review = await made.json();
  }
  const recent = await api(env, "/channels/" + panel.id + "/messages?limit=50");
  const messages = recent.ok ? await recent.json() : [];
  const existingPanel = messages.find(m => (m.components || []).some(row => (row.components || []).some(c => c.custom_id === "bunker:apply")));
  const panelPayload = {
    embeds: [{
      title: "🛡️  BUNKER  |  PROCESSO SELETIVO",
      description: "╭━━━━━━━━━━━━━━━━━━╮\\n      **RECRUTAMENTO OFICIAL**\\n╰━━━━━━━━━━━━━━━━━━╯\\n\\nEstá pronto para fazer parte do BUNKER?\\n\\n📋 **COMO FUNCIONA**\\nResponda às 10 perguntas com atenção e sinceridade. A equipe avaliará seu conhecimento de RP e sua postura.\\n\\n🔎 **ETAPAS DA SELEÇÃO**\\n`01` • Preencha sua ficha\\n`02` • Aguarde a análise da Staff\\n`03` • Receba o resultado\\n\\n🏷️ **RESULTADOS POSSÍVEIS**\\n🟢 Aprovado  •  🟡 Lista de espera  •  🔴 Reprovado\\n\\n👇 **Toque no botão abaixo para iniciar sua inscrição.**",
      color: 0x8B5CF6,
      fields: [{ name: "📌 IMPORTANTE", value: "Use os dados do seu personagem e responda todas as perguntas de forma clara." }],
      footer: { text: "CAIPORAH  •  BUNKER RECRUTAMENTO" }
    }],
    components: [{ type: 1, components: [{ type: 2, style: 1, label: "Fazer inscrição no BUNKER", custom_id: "bunker:apply", emoji: { name: "📋" } }] }]
  };
  const panelResult = existingPanel
    ? await api(env, "/channels/" + panel.id + "/messages/" + existingPanel.id, { method: "PATCH", body: JSON.stringify(panelPayload) })
    : await api(env, "/channels/" + panel.id + "/messages", { method: "POST", body: JSON.stringify(panelPayload) });
  if (!panelResult.ok) throw new Error("Não consegui atualizar/publicar o painel no canal Recrutamento Bunker.");
  return { panelChannelId: panel.id, reviewChannelId: review.id };
}
function field(data, id) {
  for (const row of data.components || []) {
    const c = row.component || row;
    if (c.custom_id === id) return (c.value || "").trim();
  }
  return "";
}
function modal(second = false, messageId = "") {
  const q = second ? [
    ["b_meta", "O que é metagaming?", "Explique e dê um exemplo."],
    ["b_power", "O que é powergaming?", "Explique e dê um exemplo."],
    ["b_cenario", "Abordagem e assalto", "Se renderem seu personagem, como você deve agir?"],
    ["b_prisao", "Seu personagem foi preso", "Como você continuaria a interpretação?"],
    ["b_motivo", "Por que devemos aprovar você?", "O que você pode agregar ao BUNKER?"]
  ] : [
    ["b_nick", "Nick do personagem", "Digite o nick exato do personagem."],
    ["b_rg", "RG do personagem", "Digite o RG/ID do personagem no servidor."],
    ["b_exp", "Experiência em RP", "Conte sua experiência em servidores RP."],
    ["b_rdm", "O que é RDM?", "Explique com suas palavras e dê um exemplo."],
    ["b_vdm", "O que é VDM?", "Explique com suas palavras e dê um exemplo."]
  ];
  return { type: 9, data: {
    custom_id: second ? "bunker:second:" + messageId : "bunker:first",
    title: second ? "BUNKER • Perguntas 6 a 10" : "BUNKER • Perguntas 1 a 5",
    components: q.map(([id,label,placeholder], i) => ({
      type: 18, label, component: { type: 4, custom_id: id, style: (second ? i === 0 : i < 2) ? 1 : 2, min_length: 2, max_length: 1000, required: true, placeholder }
    }))
  }};
}
export async function handleBunker(interaction, env) {
  if (interaction.type === 3 && interaction.data.custom_id === "bunker:apply") return reply(modal(false));
  if (interaction.type === 3 && interaction.data.custom_id?.startsWith("bunker:continue:")) {
    const [, , owner, msg] = interaction.data.custom_id.split(":");
    if (interaction.member?.user?.id !== owner) return reply({ type: 4, data: { content: "Esta inscrição pertence a outro candidato.", flags: 64 } });
    return reply(modal(true, msg));
  }
  if (interaction.type === 5 && interaction.data.custom_id === "bunker:first") {
    const user = interaction.member?.user || interaction.user;
    if (interaction.guild_id !== GUILD || !user) return reply({ type: 4, data: { content: "Não foi possível validar sua inscrição.", flags: 64 } });
    const list = await channels(env);
    const review = list.find(c => c.type === 0 && c.parent_id === list.find(x => x.type === 4 && norm(x.name) === "brabosrp")?.id && norm(c.name) === "admrecrutamentobunker");
    if (!review) return reply({ type: 4, data: { content: "O painel ainda não foi configurado. Avise a Staff.", flags: 64 } });
    const questions = [["Nick do personagem","b_nick"],["RG do personagem","b_rg"],["Experiência em RP","b_exp"],["O que é RDM?","b_rdm"],["O que é VDM?","b_vdm"]];
    const r = await api(env, "/channels/" + review.id + "/messages", { method: "POST", body: JSON.stringify({
      embeds: [{ title: "📝 Inscrição BUNKER • Em andamento", description: "Candidato: <@" + user.id + ">\nID: " + user.id + "\n**Parte 1 de 2 recebida.**", color: 0x8B5CF6, fields: questions.map(([n,id]) => ({ name:n, value:field(interaction.data,id).slice(0,1024) })), footer: { text: "BUNKER • RECRUTAMENTO" }, timestamp: new Date().toISOString() }]
    })});
    if (!r.ok) return reply({ type: 4, data: { content: "Não consegui registrar sua inscrição. Avise a equipe.", flags: 64 } });
    const saved = await r.json();
    return reply({ type: 4, data: { flags: 64, content: "Primeira parte salva! Toque abaixo para responder às últimas 5 perguntas. 💜", components: [{ type: 1, components: [{ type: 2, style: 1, label: "Continuar (perguntas 6 a 10)", custom_id: "bunker:continue:" + user.id + ":" + saved.id }] }] } });
  }
  if (interaction.type === 5 && interaction.data.custom_id?.startsWith("bunker:second:")) {
    const user = interaction.member?.user || interaction.user;
    const msgId = interaction.data.custom_id.split(":")[2];
    if (interaction.guild_id !== GUILD || !user || !msgId) return reply({ type: 4, data: { content: "Inscrição inválida.", flags: 64 } });
    const list = await channels(env);
    const review = list.find(c => c.type === 0 && c.parent_id === list.find(x => x.type === 4 && norm(x.name) === "brabosrp")?.id && norm(c.name) === "admrecrutamentobunker");
    if (!review) return reply({ type: 4, data: { content: "Canal de análise não encontrado.", flags: 64 } });
    if (!review) return reply({ type: 4, data: { content: "Canal privado de ADM do BUNKER não encontrado.", flags: 64 } });
    const get = await api(env, "/channels/" + review.id + "/messages/" + msgId);
    if (!get.ok) return reply({ type: 4, data: { content: "Não encontrei a primeira parte. Recomece pelo painel.", flags: 64 } });
    const original = await get.json();
    if (!original.embeds?.[0]?.description?.includes(user.id)) return reply({ type: 4, data: { content: "Esta inscrição pertence a outra conta.", flags: 64 } });
    const questions = [["O que é metagaming?","b_meta"],["O que é powergaming?","b_power"],["Abordagem e assalto","b_cenario"],["Seu personagem foi preso","b_prisao"],["Por que devemos aprovar você?","b_motivo"]];
    const embeds = [...original.embeds];
    embeds[0].description = "Candidato: <@" + user.id + ">\nID: " + user.id + "\n**Formulário completo — 10 perguntas respondidas.**";
    embeds.push({ title: "Respostas • Parte 2/2", color: 0x8B5CF6, fields: questions.map(([n,id]) => ({ name:n, value:field(interaction.data,id).slice(0,1024) })), footer: { text: "BUNKER • RECRUTAMENTO" } });
    const r = await api(env, "/channels/" + review.id + "/messages/" + msgId, { method: "PATCH", body: JSON.stringify({ embeds, components: [{ type: 1, components: [
      { type: 2, style: 3, label: "Aprovar", custom_id: "bunker:approve:" + user.id + ":" + msgId },
      { type: 2, style: 2, label: "Lista de espera", custom_id: "bunker:wait:" + user.id + ":" + msgId },
      { type: 2, style: 4, label: "Reprovar", custom_id: "bunker:reject:" + user.id + ":" + msgId }
    ] }] })});
    if (!r.ok) return reply({ type: 4, data: { content: "Recebi as respostas, mas não consegui concluir o registro. Avise a Staff.", flags: 64 } });
    return reply({ type: 4, data: { content: "Inscrição enviada! A Staff vai avaliar suas 10 respostas. Boa sorte! 🛡️", flags: 64 } });
  }
  if (interaction.type === 3 && interaction.data.custom_id?.startsWith("bunker:approve:") || interaction.type === 3 && interaction.data.custom_id?.startsWith("bunker:wait:") || interaction.type === 3 && interaction.data.custom_id?.startsWith("bunker:reject:")) {
    const [, action, applicant, msgId] = interaction.data.custom_id.split(":");
    const actor = interaction.member?.user?.id;
    if (interaction.guild_id !== GUILD || !(await staffCheck(env, actor))) return reply({ type: 4, data: { content: "Somente a Staff pode analisar inscrições.", flags: 64 } });
    const list = await channels(env);
    const review = list.find(c => c.type === 0 && c.parent_id === list.find(x => x.type === 4 && norm(x.name) === "brabosrp")?.id && norm(c.name) === "admrecrutamentobunker");
    if (!review) return reply({ type: 4, data: { content: "Canal privado de ADM do BUNKER não encontrado.", flags: 64 } });
    if (!review) return reply({ type: 4, data: { content: "Canal privado de ADM do BUNKER não encontrado.", flags: 64 } });
    const mr = await api(env, "/channels/" + review.id + "/messages/" + msgId);
    if (!mr.ok) return reply({ type: 4, data: { content: "Inscrição não encontrada.", flags: 64 } });
    const app = await mr.json();
    if (!(app.components || []).length) return reply({ type: 4, data: { content: "Esta inscrição já foi analisada.", flags: 64 } });
    const status = action === "approve" ? "APROVADO" : action === "wait" ? "LISTA DE ESPERA" : "REPROVADO";
    const embeds = app.embeds.map(e => ({ ...e }));
    const applicantNick = (app.embeds || []).flatMap(e => e.fields || []).find(f => norm(f.name).includes("nickdopersonagem"))?.value || "Não informado";
    if (action === "wait") {
      const brabosCategory = list.find(c => c.type === 4 && norm(c.name) === "brabosrp");
      const waitChannel = brabosCategory && list.find(c => c.type === 0 && c.parent_id === brabosCategory.id && norm(c.name).includes("listadeespera"));
      if (!waitChannel) return reply({ type: 4, data: { content: "Não encontrei o canal existente de Lista de espera. Nenhuma decisão foi aplicada.", flags: 64 } });
      const posted = await api(env, "/channels/" + waitChannel.id + "/messages", { method: "POST", body: JSON.stringify({
        embeds: [{
          title: "⏳ BUNKER • LISTA DE ESPERA",
          description: "**Personagem:** " + applicantNick.slice(0, 200) + "\n**Candidato:** <@" + applicant + ">\\n**ID:** " + applicant + "\n**Inscrição:** [Ver análise](https://discord.com/channels/" + GUILD + "/" + review.id + "/" + msgId + ")",
          color: 0xEAB308,
          footer: { text: "Adicionado por " + (interaction.member?.user?.username || "Staff") },
          timestamp: new Date().toISOString()
        }]
      })});
      if (!posted.ok) return reply({ type: 4, data: { content: "Não consegui publicar o candidato no canal Lista de espera. A inscrição continua sem decisão.", flags: 64 } });
    }
    embeds[0].title = "🛡️ BUNKER • " + status;
    embeds[0].fields = [...(embeds[0].fields || []), { name: "Decisão da Staff", value: status + " por <@" + actor + ">" }];
    const patch = await api(env, "/channels/" + review.id + "/messages/" + msgId, { method: "PATCH", body: JSON.stringify({ embeds, components: [] }) });
    if (!patch.ok) return reply({ type: 4, data: { content: "Não consegui atualizar a inscrição.", flags: 64 } });
    return reply({ type: 4, data: { content: action === "wait" ? "Candidato enviado para o canal **Lista de espera** e inscrição atualizada! 💜" : "Inscrição marcada como **" + status + "**. 💜", flags: 64 } });
  }
  return null;
}
