import { handleBunker, configureBunker } from "./bunker.js";
import { handleBunkerControl, refreshBunkerControl, repairBunkerPermissions } from "./bunker-control.js";
import { handleConnectionViva } from "./connection-viva.js";
const hexToBytes = (hex) => new Uint8Array((hex.match(/.{1,2}/g) || []).map((b) => parseInt(b, 16)));

async function verifyDiscordRequest(body, signature, timestamp, publicKey) {
  try {
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hexToBytes(signature), new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });

async function discord(env, path, options = {}) {
  return fetch(`https://discord.com/api/v10${path}`, {
    ...options,
    headers: {
      Authorization: `Bot ${env.DISCORD_TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
}

function modalResponse() {
  return {
    type: 9,
    data: {
      custom_id: "member_request",
      title: "Certificação Brabos RP",
      components: [
        {
          type: 18,
          label: "Seu Nick",
          component: {
            type: 4,
            custom_id: "nickname",
            style: 1,
            min_length: 2,
            max_length: 32,
            required: true,
            placeholder: "Digite seu nick"
          }
        },
        {
          type: 18,
          label: "Seu RG",
          component: {
            type: 4,
            custom_id: "rg",
            style: 1,
            min_length: 1,
            max_length: 30,
            required: true,
            placeholder: "Digite seu RG no Brabos RP"
          }
        }
      ]
    }
  };
}

function getField(data, id) {
  const find = (items) => {
    for (const item of items || []) {
      if (!item || typeof item !== "object") continue;
      if (item.custom_id === id) return item.value || "";
      const nested = find(item.components || (item.component ? [item.component] : []));
      if (nested !== undefined) return nested;
    }
    return undefined;
  };
  return find(data.components) || "";
}

async function getRoleIdByName(env, guildId, roleName) {
  const response = await discord(env, `/guilds/${guildId}/roles`);
  if (!response.ok) throw new Error("Não foi possível consultar os cargos do servidor.");
  const roles = await response.json();
  const role = roles.find((item) => item.name.toLowerCase() === roleName.toLowerCase());
  if (!role) throw new Error(`Cargo "${roleName}" não encontrado.`);
  return role.id;
}

async function hasSupportRole(env, guildId, userId) {
  // O proprietário do servidor pode revisar solicitações mesmo sem o cargo Staff.
  const guildResponse = await discord(env, `/guilds/${guildId}`);
  if (!guildResponse.ok) return false;
  const guild = await guildResponse.json();
  if (guild.owner_id === userId) return true;

  const supportRoleId = await getRoleIdByName(env, guildId, "Staff");
  const response = await discord(env, `/guilds/${guildId}/members/${userId}`);
  if (!response.ok) return false;
  const member = await response.json();
  return (member.roles || []).includes(supportRoleId);
}


async function createBrabosCategory(env, guildId) {
  const rolesResponse = await discord(env, `/guilds/${guildId}/roles`);
  if (!rolesResponse.ok) throw new Error("Não consegui consultar os cargos.");
  const roles = await rolesResponse.json();
  const memberRole = roles.find((r) => r.name.toLowerCase() === "membro");
  const staffRole = roles.find((r) => r.name.toLowerCase() === "staff");
  const brabosRole = roles.find((r) => r.name.toLowerCase() === "brabos rp");
  if (!memberRole || !staffRole || !brabosRole) {
    throw new Error('Preciso dos cargos "Membro", "Staff" e "Brabos RP" para configurar o acesso restrito.');
  }

  const categoryName = "Brabos RP";
  const existing = await discord(env, `/guilds/${guildId}/channels`);
  if (!existing.ok) throw new Error("Não consegui consultar os canais.");
  const channels = await existing.json();
  const overwrites = [
    { id: guildId, type: 0, deny: "1024" },
    { id: memberRole.id, type: 0, deny: "1024" },
    { id: staffRole.id, type: 0, allow: "1024" },
    { id: brabosRole.id, type: 0, allow: "1024" }
  ];

  let category = channels.find((c) => c.name.toLowerCase() === categoryName.toLowerCase() && c.type === 4);
  if (category) {
    const updated = await discord(env, `/channels/${category.id}`, {
      method: "PATCH",
      body: JSON.stringify({ permission_overwrites: overwrites })
    });
    if (!updated.ok) throw new Error('Encontrei a categoria "Brabos RP", mas não consegui atualizar suas permissões. Confira Gerenciar Canais.');
    category = await updated.json();
  } else {
    const created = await discord(env, `/guilds/${guildId}/channels`, {
      method: "POST",
      body: JSON.stringify({ name: categoryName, type: 4, permission_overwrites: overwrites })
    });
    if (!created.ok) throw new Error("Falha ao criar a categoria. Confira se o bot tem Gerenciar Canais.");
    category = await created.json();
  }

  const channelSpecs = [
    { name: "bate-papo", type: 0, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, deny: "1024" },
      { id: staffRole.id, type: 0, allow: "68608" },
      { id: brabosRole.id, type: 0, allow: "68608" }
    ]},
    { name: "midia-e-clipes", type: 0, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, deny: "1024" },
      { id: staffRole.id, type: 0, allow: "68608" },
      { id: brabosRole.id, type: 0, allow: "68608" }
    ]},
    { name: "sala-dos-brabos", type: 2, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, deny: "1024" },
      { id: staffRole.id, type: 0, allow: "3146752" },
      { id: brabosRole.id, type: 0, allow: "3146752" }
    ]}
  ];

  for (const spec of channelSpecs) {
    const current = channels.find((c) => c.parent_id === category.id && c.name.toLowerCase() === spec.name);
    const response = current
      ? await discord(env, `/channels/${current.id}`, { method: "PATCH", body: JSON.stringify({ permission_overwrites: spec.permission_overwrites }) })
      : await discord(env, `/guilds/${guildId}/channels`, { method: "POST", body: JSON.stringify({ ...spec, parent_id: category.id }) });
    if (!response.ok) throw new Error(`Não consegui configurar as permissões do canal ${spec.name}. Confira Gerenciar Canais.`);
  }

  // Também protege os demais canais existentes: Membro é bloqueado,
  // enquanto Brabos RP aprovado e Staff mantêm acesso.
  const canonicalNames = new Set(channelSpecs.map((item) => item.name));
  for (const child of channels.filter((c) => c.parent_id === category.id && !canonicalNames.has(c.name.toLowerCase()))) {
    const merged = (child.permission_overwrites || []).map((p) => ({ ...p }));
    const ensureView = (id, type, allow) => {
      let entry = merged.find((p) => p.id === id && p.type === type);
      if (!entry) { entry = { id, type, allow: "0", deny: "0" }; merged.push(entry); }
      entry.allow = (BigInt(entry.allow || "0") | 1024n | BigInt(allow || "0")).toString();
      entry.deny = (BigInt(entry.deny || "0") & ~1024n).toString();
    };
    const everyone = merged.find((p) => p.id === guildId && p.type === 0);
    if (everyone) {
      everyone.deny = (BigInt(everyone.deny || "0") | 1024n).toString();
      everyone.allow = (BigInt(everyone.allow || "0") & ~1024n).toString();
    } else merged.push({ id: guildId, type: 0, allow: "0", deny: "1024" });
    let memberEntry = merged.find((p) => p.id === memberRole.id && p.type === 0);
    if (!memberEntry) { memberEntry = { id: memberRole.id, type: 0, allow: "0", deny: "0" }; merged.push(memberEntry); }
    memberEntry.allow = (BigInt(memberEntry.allow || "0") & ~1024n).toString();
    memberEntry.deny = (BigInt(memberEntry.deny || "0") | 1024n).toString();
    ensureView(staffRole.id, 0, child.type === 2 ? "3146752" : child.type === 0 ? "68608" : "0");
    ensureView(brabosRole.id, 0, child.type === 2 ? "3146752" : child.type === 0 ? "68608" : "0");
    const updated = await discord(env, `/channels/${child.id}`, { method: "PATCH", body: JSON.stringify({ permission_overwrites: merged }) });
    if (!updated.ok) throw new Error(`Não consegui liberar o acesso ao canal existente ${child.name}.`);
  }
  // A categoria Brabos contém também canais operacionais do Bunker; reaplique as exceções privadas.
  await repairBunkerPermissions(env);
  return category.id;
}

async function isFounderOrOwner(env, guildId, userId) {
  const g = await discord(env, `/guilds/${guildId}`);
  if (!g.ok) return false;
  const guild = await g.json();
  if (guild.owner_id === userId) return true;
  const rolesRes = await discord(env, `/guilds/${guildId}/roles`);
  const memberRes = await discord(env, `/guilds/${guildId}/members/${userId}`);
  if (!rolesRes.ok || !memberRes.ok) return false;
  const roles = await rolesRes.json();
  const member = await memberRes.json();
  const founder = roles.find(r => ["fundador", "founder"].includes(r.name.toLowerCase()));
  return !!founder && (member.roles || []).includes(founder.id);
}

async function inFounderCommandsChannel(env, guildId, channelId) {
  const res = await discord(env, `/guilds/${guildId}/channels`);
  if (!res.ok) return false;
  const channels = await res.json();
  const channel = channels.find(c => c.id === channelId);
  if (!channel || channel.name !== "comandos-fundador" || !channel.parent_id) return false;
  const category = channels.find(c => c.id === channel.parent_id && c.type === 4);
  return !!category && category.name.toLowerCase() === "fundador";
}

async function setupFounderArea(env, guildId) {
  const rolesRes = await discord(env, `/guilds/${guildId}/roles`);
  if (!rolesRes.ok) throw new Error("Não consegui consultar os cargos do servidor.");
  const roles = await rolesRes.json();
  const founder = roles.find(r => ["fundador", "founder"].includes(r.name.toLowerCase()));
  if (!founder) throw new Error('Não encontrei o cargo "Fundador" ou "Founder". Crie esse cargo primeiro.');
  const guildRes = await discord(env, `/guilds/${guildId}`);
  if (!guildRes.ok) throw new Error("Não consegui identificar o dono do servidor.");
  const guild = await guildRes.json();
  const botRes = await discord(env, "/users/@me");
  const bot = botRes.ok ? await botRes.json() : null;
  const channelsRes = await discord(env, `/guilds/${guildId}/channels`);
  if (!channelsRes.ok) throw new Error("Não consegui consultar as categorias e canais.");
  const channels = await channelsRes.json();
  const perms = [
    { id: guildId, type: 0, deny: "1024" },
    { id: founder.id, type: 0, allow: "68608" },
    { id: guild.owner_id, type: 1, allow: "68608" },
    ...(bot?.id ? [{ id: bot.id, type: 1, allow: "68608" }] : [])
  ];
  let category = channels.find(ch => ch.type === 4 && ch.name.toLowerCase() === "fundador");
  if (category) {
    const updated = await discord(env, `/channels/${category.id}`, { method: "PATCH", body: JSON.stringify({ permission_overwrites: perms }) });
    if (!updated.ok) throw new Error("Encontrei a categoria Fundador, mas não consegui corrigir suas permissões.");
    category = await updated.json();
  } else {
    const made = await discord(env, `/guilds/${guildId}/channels`, { method: "POST", body: JSON.stringify({ name: "Fundador", type: 4, permission_overwrites: perms }) });
    if (!made.ok) throw new Error("Falha ao criar a categoria privada Fundador.");
    category = await made.json();
  }
  async function ensurePrivateTextChannel(name, topic) {
    let channel = channels.find(ch => ch.type === 0 && ch.name === name && ch.parent_id === category.id);
    if (channel) {
      const updated = await discord(env, `/channels/${channel.id}`, { method: "PATCH", body: JSON.stringify({ permission_overwrites: perms, topic }) });
      if (!updated.ok) throw new Error(`Não consegui corrigir as permissões de #${name}.`);
      channel = await updated.json();
    } else {
      const made = await discord(env, `/guilds/${guildId}/channels`, { method: "POST", body: JSON.stringify({ name, type: 0, parent_id: category.id, topic, permission_overwrites: perms }) });
      if (!made.ok) throw new Error(`Não consegui criar o canal privado #${name}.`);
      channel = await made.json();
    }
    return channel;
  }
  const commandChannel = await ensurePrivateTextChannel("comandos-fundador", "Comandos administrativos exclusivos do Fundador.");
  const logChannel = await ensurePrivateTextChannel("logs-fundador", "Logs privados de auditoria, correções e falhas do CAIPORAH BOT.");
  return { categoryId: category.id, channelId: commandChannel.id, logChannelId: logChannel.id, roleName: founder.name, ownerId: guild.owner_id };
}
async function founderCommand(interaction, env, command) {
  const guildId = interaction.guild_id;
  const userId = interaction.member?.user?.id;
  if (guildId !== "1579525325849763842" || !userId ||
      !(await isFounderOrOwner(env, guildId, userId))) {
    return json({ type: 4, data: { content: "Este comando é exclusivo do cargo Fundador.", flags: 64 } });
  }
  if (!(await inFounderCommandsChannel(env, guildId, interaction.channel_id))) {
    return json({ type: 4, data: { content: "Use este comando dentro de **#comandos-fundador**.", flags: 64 } });
  }

  const channelsRes = await discord(env, `/guilds/${guildId}/channels`);
  const rolesRes = await discord(env, `/guilds/${guildId}/roles`);
  if (!channelsRes.ok || !rolesRes.ok) {
    return json({ type: 4, data: { content: "Não consegui consultar os dados do servidor.", flags: 64 } });
  }
  const channels = await channelsRes.json();
  const roles = await rolesRes.json();

  if (command === "fundador-excluir-categorias") {
    const targets = ["1586855274390618193","1586856859053326508","1586856859992723456","1586856860819005653","1579910181092069406","1579907321549688902"];
    const found = targets.map(id => channels.find(c => c.id === id && c.type === 4)).filter(Boolean);
    const missing = targets.filter(id => !found.some(c => c.id === id));
    const preview = found.map(cat => {
      const children = channels.filter(c => c.parent_id === cat.id);
      return `📁 **${cat.name}** — ${cat.id}\n` + (children.length ? children.map(ch => `  • ${ch.name} (${ch.id})`).join("\n") : "  • Sem canais");
    });
    if (!found.length) return json({ type: 4, data: { content: "Nenhuma das categorias informadas foi encontrada. IDs não encontrados: " + missing.join(", "), flags: 64 } });
    return json({ type: 4, data: { flags: 64, embeds: [{
      title: "⚠️ CONFIRMAR EXCLUSÃO DE CATEGORIAS",
      color: 0xEF4444,
      description: preview.join("\n\n").slice(0, 3900) + (missing.length ? "\n\n**IDs não encontrados:** " + missing.join(", ") : "") + "\n\nAo confirmar, todos os canais dentro dessas categorias também serão excluídos. Esta ação é permanente."
    }], components: [{ type: 1, components: [
      { type: 2, style: 4, label: "Excluir categorias e canais", custom_id: "founder:delete-categories:confirm" },
      { type: 2, style: 2, label: "Cancelar", custom_id: "founder:delete-categories:cancel" }
    ]}] } });
  }

  if (command === "fundador-ajuda") {
    return json({ type: 4, data: { flags: 64, embeds: [{
      title: "CAIPORAH • Central do Fundador",
      color: 0x8B5CF6,
      description: [
        "`/fundador-ajuda` — mostra esta central.",
        "`/fundador-listar` — lista categorias e canais.",
        "`/fundador-cargos` — lista cargos e IDs.",
        "`/fundador-canais` — resumo da estrutura de canais.",
        "`/fundador-auditar` — audita e corrige permissões seguras, enviando relatório privado.",
        "`/fundador-status` — verifica os módulos e a estrutura essencial do CAIPORAH."
      ].join("\n")
    }] } });
  }

  if (command === "fundador-cargos") {
    const lines = roles.map(r => `• **${r.name}** — \`${r.id}\`${r.managed ? " (integração)" : ""}`);
    const chunks = [];
    let part = "";
    for (const line of lines) { if ((part + "\n" + line).length > 3800) { chunks.push(part); part = ""; } part += (part ? "\n" : "") + line; }
    if (part) chunks.push(part);
    return json({ type: 4, data: { flags: 64, embeds: chunks.slice(0, 4).map((description, i) => ({
      title: `Cargos do servidor (${i + 1}/${Math.min(chunks.length, 4)})`, color: 0x8B5CF6, description
    })) } });
  }

  if (command === "fundador-status") {
    const roleNames = ["Fundador", "Staff", "Membro", "Brabos RP"];
    const missingRoles = roleNames.filter(name => !roles.some(r => r.name.toLowerCase() === name.toLowerCase()));
    const channelSpecs = [
      ["Controle do Bunker", c => c.type === 0 && normalizeName(c.name) === "controlebunker"],
      ["Status do Bunker", c => c.type === 0 && normalizeName(c.name) === "statusdobunker"],
      ["Dados internos do Bunker", c => c.type === 0 && normalizeName(c.name) === "bunkerdadosinternos"],
      ["Logs de produção", c => c.type === 0 && normalizeName(c.name) === "logsproducao"],
      ["Revisão de certificação", c => c.type === 0 && /certific/.test(normalizeName(c.name)) && /analise|equipe|staff/.test(normalizeName(c.name))]
    ];
    const missingChannels = channelSpecs.filter(([, test]) => !channels.some(test)).map(([name]) => name);
    const appId = env.DISCORD_APP_ID || "1522474925666074624";
    const commandsRes = await discord(env, `/applications/${appId}/guilds/${guildId}/commands`);
    const commandCount = commandsRes.ok ? (await commandsRes.json()).length : null;
    const fields = [
      { name: "Cargos essenciais", value: missingRoles.length ? "⚠️ Ausentes: " + missingRoles.join(", ") : "✅ Todos encontrados", inline: false },
      { name: "Canais operacionais", value: missingChannels.length ? "⚠️ Ausentes: " + missingChannels.join(", ") : "✅ Todos encontrados", inline: false },
      { name: "Comandos de barra", value: commandCount === null ? "⚠️ Não foi possível consultar os comandos." : "✅ " + commandCount + " comandos registrados", inline: true },
      { name: "Estrutura do servidor", value: roles.length + " cargos • " + channels.filter(c => c.type !== 4).length + " canais • " + channels.filter(c => c.type === 4).length + " categorias", inline: true }
    ];
    return json({ type: 4, data: { flags: 64, embeds: [{
      title: "🩺 CAIPORAH • Diagnóstico rápido",
      description: missingRoles.length || missingChannels.length || commandCount === null
        ? "Foram encontrados pontos que merecem conferência. Use /fundador-auditar para uma análise detalhada."
        : "Estrutura essencial localizada. Use /fundador-auditar para conferir permissões e integridade.",
      color: missingRoles.length || missingChannels.length || commandCount === null ? 0xEAB308 : 0x22C55E,
      fields,
      footer: { text: "CAIPORAH BOT • Diagnóstico somente leitura" },
      timestamp: new Date().toISOString()
    }] } });
  }

  const categories = channels.filter(c => c.type === 4).sort((a,b) => a.position-b.position);
  const lines = [];
  for (const cat of categories) {
    const children = channels.filter(c => c.parent_id === cat.id).sort((a,b) => a.position-b.position);
    lines.push(`📁 **${cat.name}** (${children.length})`);
    for (const ch of children) lines.push(`  ${ch.type === 2 ? "🔊" : ch.type === 5 ? "📢" : "#"} ${ch.name}`);
  }
  const loose = channels.filter(c => !c.parent_id && c.type !== 4);
  if (loose.length) {
    lines.push("**Canais sem categoria**");
    for (const ch of loose) lines.push(`• ${ch.name}`);
  }
  if (command === "fundador-canais") {
    return json({ type: 4, data: { flags: 64, embeds: [{
      title: "Resumo de canais",
      color: 0x8B5CF6,
      description: `Categorias: ${categories.length}\nCanais: ${channels.filter(c => c.type !== 4).length}\nCanais sem categoria: ${loose.length}`
    }] } });
  }
  const description = lines.join("\n");
  const pages = [];
  let page = "";
  for (const line of lines) { if ((page + "\n" + line).length > 3900) { pages.push(page); page = ""; } page += (page ? "\n" : "") + line; }
  if (page) pages.push(page);
  return json({ type: 4, data: { flags: 64, embeds: pages.slice(0, 4).map((description, i) => ({
    title: `Estrutura do servidor (${i + 1}/${Math.min(pages.length, 4)})`, color: 0x8B5CF6, description
  })) } });
}



async function runFounderAudit(env, guildId, actorId) {
  const findings = [];
  const repairs = [];
  const errors = [];
  const [guildRes, rolesRes, channelsRes, botRes] = await Promise.all([
    discord(env, `/guilds/${guildId}`),
    discord(env, `/guilds/${guildId}/roles`),
    discord(env, `/guilds/${guildId}/channels`),
    discord(env, "/users/@me")
  ]);
  if (!guildRes.ok || !rolesRes.ok || !channelsRes.ok) throw new Error("Falha ao consultar servidor, cargos ou canais. Confira as permissões do bot.");
  const guild = await guildRes.json();
  const roles = await rolesRes.json();
  const channels = await channelsRes.json();
  const bot = botRes.ok ? await botRes.json() : null;
  const roleByName = name => roles.find(r => r.name.toLowerCase() === name.toLowerCase());
  const founder = roles.find(r => ["fundador","founder"].includes(r.name.toLowerCase()));
  const staff = roleByName("Staff");
  const member = roleByName("Membro");
  const brabos = roleByName("Brabos RP");
  for (const [label, role] of [["Fundador",founder],["Staff",staff],["Membro",member],["Brabos RP",brabos]]) {
    if (!role) findings.push("Cargo obrigatório ausente: " + label);
  }
  if (bot && botRes.ok) {
    const botMemberRes = await discord(env, `/guilds/${guildId}/members/${bot.id}`);
    if (botMemberRes.ok) {
      const botMember = await botMemberRes.json();
      const botTop = roles.filter(r => (botMember.roles || []).includes(r.id)).sort((a,b) => b.position-a.position)[0];
      if (botTop) {
        for (const role of [brabos,member,staff]) if (role && role.position >= botTop.position) findings.push(`Hierarquia: cargo ${role.name} está no mesmo nível ou acima do cargo mais alto do bot.`);
      }
    } else findings.push("Não consegui conferir a posição do bot na hierarquia.");
  }
  const dangerousRoleBits = [[8n,"Administrador"],[16n,"Gerenciar canais"],[32n,"Gerenciar servidor"],[4n,"Banir membros"],[2n,"Expulsar membros"],[268435456n,"Gerenciar cargos"],[536870912n,"Gerenciar webhooks"]];
  const everyoneRole = roles.find(r => r.id === guildId);
  if (everyoneRole && (BigInt(everyoneRole.permissions || "0") & 8n) !== 0n) findings.push("BRECHA: o cargo @everyone possui a permissão Administrador.");
  for (const role of roles) {
    const risky = dangerousRoleBits.filter(([bit]) => (BigInt(role.permissions || "0") & bit) !== 0n).map(([,label]) => label);
    if (risky.length && ["membro","brabosrp","verificado"].includes(normalizeName(role.name))) findings.push("Permissões elevadas indevidas no cargo " + role.name + ": " + risky.join(", ") + ".");
    if (normalizeName(role.name) === "staff" && risky.length) findings.push("Atenção: o cargo Staff possui permissões administrativas: " + risky.join(", ") + ". Confirme se todas são necessárias.");
  }
  const brabosCategory = channels.find(ch => ch.type === 4 && normalizeName(ch.name) === "brabosrp");
  if (!brabosCategory) findings.push('Categoria "Brabos RP" não encontrada.');
  else {
    const children = channels.filter(ch => ch.parent_id === brabosCategory.id);
    if (!children.length) findings.push('A categoria "Brabos RP" não possui canais.');
    if (member && (brabosCategory.permission_overwrites || []).some(p => p.id === member.id && (BigInt(p.allow || "0") & 1024n) !== 0n)) findings.push("BRECHA: o cargo Membro possui acesso à categoria Brabos RP.");
    for (const [name, role] of [["Brabos RP",brabos],["Staff",staff]]) {
      if (role && !(brabosCategory.permission_overwrites || []).some(p => p.id === role.id && (BigInt(p.allow || "0") & 1024n) !== 0n)) findings.push(`Permissão ausente na categoria Brabos RP para ${name}.`);
    }
    for (const ch of children) {
      if (member && (ch.permission_overwrites || []).some(p => p.id === member.id && (BigInt(p.allow || "0") & 1024n) !== 0n)) findings.push(`BRECHA: o cargo Membro possui acesso ao canal #${ch.name}.`);
      for (const [name, role] of [["Brabos RP",brabos],["Staff",staff]]) {
        const required = ch.type === 2 ? 3146752n : 1024n;
        if (role && !(ch.permission_overwrites || []).some(p => p.id === role.id && (BigInt(p.allow || "0") & required) === required)) findings.push(`Permissões de acesso ${ch.type === 2 ? "e fala" : "visualização"} ausentes em #${ch.name} para ${name}.`);
      }
    }
    try { await createBrabosCategory(env, guildId); repairs.push('Categoria Brabos RP e canais internos protegidos: acesso somente para Brabos RP aprovado e Staff; Membro bloqueado.'); }
    catch (e) { errors.push("Correção Brabos RP: " + (e.message || String(e))); }
  }
  const channelByNorm = name => channels.find(ch => ch.type === 0 && normalizeName(ch.name) === normalizeName(name));
  const checkOverwrite = (channel, role, allowMask, denyMask = 0n) => { const p=(channel?.permission_overwrites||[]).find(x=>x.id===role?.id&&x.type===0);return !!p&&(BigInt(p.allow||"0")&allowMask)===allowMask&&(BigInt(p.deny||"0")&denyMask)===denyMask; };
  const checkDenied = (channel, roleId, mask) => { const p=(channel?.permission_overwrites||[]).find(x=>x.id===roleId);return !!p&&(BigInt(p.deny||"0")&mask)===mask&&(BigInt(p.allow||"0")&mask)===0n; };
  const creatorPublic=channelByNorm("verificacao-de-criadores"),creatorReview=channelByNorm("analise-de-verificacoes");
  if(creatorPublic&&(!checkDenied(creatorPublic,guildId,3072n)||!checkOverwrite(creatorPublic,member,66560n,2048n)||!checkOverwrite(creatorPublic,staff,68608n)))findings.push("Permissões divergentes no canal de verificação de criadores.");
  if(!creatorPublic)findings.push("Canal de verificação de criadores não encontrado.");
  if(creatorReview&&(!checkDenied(creatorReview,guildId,3072n)||!checkDenied(creatorReview,member?.id,1024n)||!checkOverwrite(creatorReview,staff,68608n)))findings.push("Permissões divergentes no canal privado de análise de criadores.");
  if(!creatorReview)findings.push("Canal privado de análise de criadores não encontrado.");
  const bunkerControl=channelByNorm("controlebunker"),bunkerStatus=channelByNorm("statusdobunker"),bunkerState=channelByNorm("bunkerdadosinternos"),bunkerLogs=channelByNorm("logsproducao");
  if(bunkerControl){if(!checkDenied(bunkerControl,guildId,3072n)||(brabos&&checkOverwrite(bunkerControl,brabos,1024n)))findings.push("BRECHA: #controle-bunker deve ser privado para Staff; Brabos RP não deve visualizar.");if(staff&&!checkOverwrite(bunkerControl,staff,68608n))findings.push("Staff sem acesso completo de leitura e interação em #controle-bunker.");}else findings.push("Canal #controle-bunker não encontrado.");
  if(bunkerStatus){if(!checkDenied(bunkerStatus,guildId,3072n)||!checkOverwrite(bunkerStatus,brabos,66560n,2048n)||(staff&&!checkOverwrite(bunkerStatus,staff,68608n)))findings.push("Permissões divergentes em #status-do-bunker: Brabos deve visualizar sem escrever e Staff deve administrar.");}else findings.push("Canal #status-do-bunker não encontrado.");
  for(const [label,channel] of [["#bunker-dados-internos",bunkerState],["#logs-producao",bunkerLogs]]){
    if(!channel){findings.push("Canal "+label+" não encontrado.");continue;}
    if(!checkDenied(channel,guildId,1024n))findings.push("O canal "+label+" não bloqueia a visualização de @everyone.");
    if(member&&(channel.permission_overwrites||[]).some(p=>p.id===member.id&&(BigInt(p.allow||"0")&1024n)!==0n))findings.push("BRECHA: Membro consegue visualizar "+label+".");
    if(brabos&&(channel.permission_overwrites||[]).some(p=>p.id===brabos.id&&(BigInt(p.allow||"0")&1024n)!==0n))findings.push("BRECHA: Brabos RP consegue visualizar "+label+".");
    if(label==="#bunker-dados-internos"&&staff&&(channel.permission_overwrites||[]).some(p=>p.id===staff.id&&(BigInt(p.allow||"0")&1024n)!==0n))findings.push("BRECHA: Staff consegue visualizar o armazenamento técnico interno do Bunker.");
    if(label==="#logs-producao"&&staff&&!checkOverwrite(channel,staff,66560n))findings.push("Staff não possui acesso de leitura aos logs de produção.");
  }
  const expectedCommands = ["solicitar","criar-os-brabos","configurar-fundador","configurar-comunidade","configurar-verificacao-criadores","configurar-bunker","configurar-bunker-control","fundador-ajuda","fundador-listar","fundador-cargos","fundador-canais","fundador-auditar","fundador-status"];
  const appId = env.DISCORD_APP_ID || "1522474925666074624";
  const cmdRes = await discord(env, `/applications/${appId}/guilds/${guildId}/commands`);
  if (cmdRes.ok) {
    const commands = await cmdRes.json();
    const names = new Set(commands.map(cmd => cmd.name));
    for (const name of expectedCommands) if (!names.has(name)) findings.push("Comando não registrado: /" + name);
    for (const cmd of commands) if (!expectedCommands.includes(cmd.name)) findings.push("Comando registrado sem correspondência na lista de auditoria: /" + cmd.name);
  } else findings.push("Não consegui consultar os comandos registrados no Discord (HTTP " + cmdRes.status + ").");
  const knownButtons = ["certification:open","creator:open","bunker:apply","approve:","reject:","creatorapprove:","creatorreject:","bunker:approve:","bunker:wait:","bunker:reject:"];
  findings.push("Verificação estática de botões: " + knownButtons.length + " identificadores principais mapeados no código; o Discord não oferece uma listagem geral de botões já publicados.");
  const review = channels.find(ch => ch.type === 0 && /certific/.test(ch.name.toLowerCase()) && /analise|an[aá]lise|staff|equipe/.test(ch.name.toLowerCase()));
  if (!review) findings.push("Canal de revisão da certificação não identificado automaticamente pelo nome; conferir o destino da função findCertificationReviewChannel.");
  try { await repairBunkerPermissions(env); repairs.push("Permissões do Bunker revisadas: controle exclusivo da Staff, status público somente leitura para Brabos e dados/logs protegidos."); } catch (e) { errors.push("Correção das permissões do Bunker: " + (e.message || String(e))); }
  try { await setupCreatorVerification(env, guildId); repairs.push("Permissões da categoria e dos canais de verificação de criadores corrigidas."); } catch (e) { errors.push("Correção da verificação de criadores: " + (e.message || String(e))); }
  try { await repairCertificationEntryPermissions(env, guildId); repairs.push("Canal de solicitação Brabos restrito a Membro e Staff; @everyone bloqueado."); } catch (e) { errors.push("Correção do acesso à certificação Brabos: " + (e.message || String(e))); }
  const founderArea = await setupFounderArea(env, guildId).catch(e => { errors.push("Área de logs do Fundador: " + (e.message || String(e))); return null; });
  if (founderArea) repairs.push("Área privada Fundador verificada; #comandos-fundador e #logs-fundador configurados.");
  const uniqueFindings = [...new Set(findings)];
  const status = errors.length ? "CONCLUÍDO COM PENDÊNCIAS" : uniqueFindings.length ? "AUDITORIA COM ALERTAS" : "SEM ALERTAS DETECTADOS";
  const report = {
    status, at: new Date().toISOString(), actorId, logChannelId,
    totals: { roles: roles.length, channels: channels.filter(ch => ch.type !== 4).length, categories: channels.filter(ch => ch.type === 4).length, commandsChecked: expectedCommands.length, findings: uniqueFindings.length, repairs: repairs.length, errors: errors.length },
    findings: uniqueFindings, repairs, errors
  };
  const logChannelId = founderArea?.logChannelId;
  if (logChannelId) {
    const chunks = [];
    const lines = [
      `**Status:** ${status}`,
      `**Executado por:** <@${actorId}>`,
      `**Resumo:** ${roles.length} cargos • ${report.totals.categories} categorias • ${report.totals.channels} canais • ${expectedCommands.length} comandos verificados`,
      "",
      "**PROBLEMAS ENCONTRADOS**",
      ...(uniqueFindings.length ? uniqueFindings.map((x,i)=>`${i+1}. ${x}`) : ["Nenhum alerta nas verificações executadas."]),
      "",
      "**CORREÇÕES APLICADAS**",
      ...(repairs.length ? repairs.map(x=>"• "+x) : ["Nenhuma correção automática aplicada."]),
      "",
      "**PENDÊNCIAS / ERROS**",
      ...(errors.length ? errors.map(x=>"• "+x) : ["Nenhuma."]),
      "",
      "Observação: botões já publicados e permissões efetivas herdadas podem exigir conferência visual; a auditoria não apaga canais, cargos, mensagens ou dados."
    ];
    let part = "";
    for (const line of lines) { if ((part + "\n" + line).length > 1850) { chunks.push(part); part = ""; } part += (part ? "\n" : "") + line; }
    if (part) chunks.push(part);
    for (let i=0;i<chunks.length;i++) {
      const sent = await discord(env, `/channels/${logChannelId}/messages`, { method:"POST", body:JSON.stringify({content: (i===0 ? "🛡️ **CAIPORAH • LOG DE AUDITORIA**\n" : "") + chunks[i]}) });
      if (!sent.ok) errors.push("Falha ao enviar relatório para #logs-fundador (HTTP " + sent.status + ").");
    }
  }
  return report;
}

function normalizeName(value) {
  return (value || "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]/g, "");
}

function channelGuide(name) {
  const n = normalizeName(name);
  const entries = [
    ["boasvindas|welcome", "Canal de recepção. Confira as orientações iniciais, leia as regras e siga as etapas para liberar seu acesso."],
    ["regras", "Leia todas as regras antes de participar. Respeite os membros e a equipe para manter a comunidade organizada."],
    ["avisos|anuncios", "Canal oficial de comunicados. Apenas a equipe publica; acompanhe as notificações para não perder informações."],
    ["escolhadecargos", "Escolha os cargos disponíveis para personalizar sua identificação e receber avisos dos assuntos que deseja acompanhar."],
    ["novidades", "Acompanhe atualizações e mudanças do servidor. Evite conversas para manter os anúncios fáceis de encontrar."],
    ["despedidas", "Espaço para acompanhar avisos de saída de membros. Use apenas para mensagens relacionadas às despedidas."],
    ["niveis", "Acompanhe sua evolução e os níveis da comunidade. Participe de forma saudável, sem flood ou mensagens repetitivas."],
    ["chatgeral|geral", "Converse sobre assuntos gerais da comunidade. Mantenha o respeito, evite spam e use canais específicos quando necessário."],
    ["apresentacoes", "Apresente-se: diga como prefere ser chamado, seus jogos favoritos e o que gosta de fazer."],
    ["midias|imagenseimagens", "Compartilhe imagens e fotos relacionadas à comunidade. Publique apenas conteúdo permitido e respeite a privacidade."],
    ["videos|clipes", "Compartilhe vídeos, melhores momentos e clipes. Dê contexto ao link e não publique spam."],
    ["sugestoes", "Envie ideias para melhorar o servidor. Explique sua sugestão com clareza e respeite opiniões diferentes."],
    ["enquetes", "Participe das votações e enquetes. Vote com atenção e não tente manipular os resultados."],
    ["conversagamer", "Converse sobre jogos, partidas, novidades e experiências gamer. Para assuntos específicos, use o canal do jogo."],
    ["divulgacaodejogos", "Divulgue jogos e projetos relacionados à comunidade. Inclua uma descrição e evite repetir a mesma divulgação."],
    ["gtasamp", "Converse sobre GTA San Andreas Multiplayer, servidores, mods e novidades. Respeite as regras de divulgação."],
    ["brabosrpgeral", "Espaço geral da comunidade Brabos RP. Compartilhe novidades e converse sobre o servidor sem divulgar dados privados."],
    ["outrosjogos", "Converse sobre jogos que não possuem canal próprio. Mantenha o assunto relacionado a games."],
    ["abriratendimento|ticketsprivados", "Abra um atendimento para receber ajuda individual. Explique o problema e aguarde a equipe; não marque todos."],
    ["duvidas", "Consulte e envie dúvidas sobre o servidor. Antes de perguntar, confira regras, avisos e instruções fixadas."],
    ["denunciasinternas", "Canal reservado à equipe para registrar denúncias internas. Compartilhe apenas informações necessárias e preserve provas."],
    ["suportedaequipe", "Canal de apoio da equipe. Use para tratar problemas operacionais e orientar atendimentos."],
    ["listadeesperabrabos|listadeespera", "Acompanhe a fila e as atualizações de espera do Brabos RP. Não envie mensagens repetidas para acelerar sua posição."],
    ["comosecertificar", "Leia os requisitos e o passo a passo para se certificar no Brabos RP. Depois, solicite pelo botão no canal de certificação."],
    ["solicitarcertificacao", "Use o botão abaixo para abrir o formulário de certificação. Informe seu Nick e RG corretamente e aguarde a análise da equipe."],
    ["statusdacertificacao", "Acompanhe os avisos e atualizações sobre sua certificação. Se houver pendência, siga a orientação da equipe."],
    ["ajudacertificacao", "Canal de orientação para dúvidas sobre a certificação. Leia as instruções antes de abrir um atendimento."],
    ["chatdaadministracao", "Espaço privado da administração para alinhamentos e decisões. Mantenha as conversas relacionadas à gestão."],
    ["chatdamoderacao", "Espaço privado da moderação para coordenar ações e discutir ocorrências. Registre decisões importantes."],
    ["registrose", "Consulte e registre ações administrativas e ocorrências. Mantenha os registros objetivos e completos."],
    ["divulgacaodelives", "Divulgue suas transmissões ao vivo. Informe plataforma, horário e link; respeite o intervalo entre divulgações."],
    ["divulgacaodevideos", "Compartilhe vídeos publicados nos seus canais. Inclua título ou resumo e evite links repetidos."],
    ["divulgacaodecanais", "Apresente seus canais e projetos de conteúdo. Faça uma descrição curta e respeite as regras de divulgação."],
    ["parcerias", "Espaço para propostas e comunicação de parcerias. Apresente sua comunidade, objetivo e contato."],
    ["muralbrabos", "Mural de comunicados e informações importantes do Brabos RP. Consulte as publicações antes de perguntar."],
    ["chatbrabos", "Conversa exclusiva dos membros Brabos. Mantenha o respeito e não compartilhe informações internas fora do grupo."],
    ["recrutamentobunkercaiporah", "Confira as oportunidades e requisitos de recrutamento do Bunker CAIPORAH. Envie informações verdadeiras."],
    ["formularioderecrutamento", "Preencha o formulário de recrutamento com atenção. Respostas incompletas ou falsas podem impedir a avaliação."],
    ["avisoseoperacoes", "Acompanhe avisos, estratégias e operações do grupo. Leia as orientações antes de participar."],
    ["mercadoenegocios", "Compartilhe ofertas, compras e negociações. Descreva valores e condições com clareza."],
    ["provaseconquistas", "Publique provas, resultados e conquistas. Inclua contexto e evite editar imagens de forma enganosa."],
    ["duvidasbrabos", "Tire dúvidas específicas sobre o grupo Brabos RP. Consulte o mural e os avisos antes de perguntar."],
    ["botlogs", "Canal técnico para registros automáticos dos bots. Não envie mensagens comuns; avise a administração se notar erros."],
    ["growyourserver", "Canal de integração e divulgação automática. Evite mensagens manuais para não misturar conteúdo da comunidade."]
  ];
  for (const [keys, guide] of entries) {
    if (keys.split("|").some(key => n.includes(normalizeName(key)))) return guide;
  }
  return "Use este espaço para o assunto indicado pelo nome do canal. Mantenha o respeito, evite spam e siga as regras gerais do servidor.";
}

async function repairCertificationEntryPermissions(env,guildId) {
  const [rolesRes,channelsRes]=await Promise.all([discord(env,"/guilds/"+guildId+"/roles"),discord(env,"/guilds/"+guildId+"/channels")]);
  if(!rolesRes.ok||!channelsRes.ok)throw new Error("Não consegui consultar cargos e canais da certificação.");
  const roles=await rolesRes.json(),channels=await channelsRes.json();
  const member=roles.find(r=>normalizeName(r.name)==="membro"),staff=roles.find(r=>normalizeName(r.name)==="staff");
  if(!member||!staff)throw new Error('Os cargos "Membro" e "Staff" precisam existir.');
  const category=channels.find(c=>c.type===4&&normalizeName(c.name)==="acessobrabosrp");
  if(!category)throw new Error('Categoria "ACESSO BRABOS RP" não encontrada.');
  const categoryPerms=[{id:guildId,type:0,deny:"1024"},{id:member.id,type:0,allow:"1024"},{id:staff.id,type:0,allow:"1024"}];
  const updated=await discord(env,"/channels/"+category.id,{method:"PATCH",body:JSON.stringify({permission_overwrites:categoryPerms})});
  if(!updated.ok)throw new Error("Não consegui proteger a categoria de entrada Brabos RP.");
  const children=channels.filter(c=>c.type===0&&c.parent_id===category.id);
  if(!children.some(c=>["solicitarcertificacao","pedircertificacao"].includes(normalizeName(c.name))))throw new Error("Canal de solicitação de certificação não encontrado.");
  const channelPerms=[{id:guildId,type:0,deny:"3072"},{id:member.id,type:0,allow:"68608"},{id:staff.id,type:0,allow:"68608"}];
  for(const channel of children){
    const saved=await discord(env,"/channels/"+channel.id,{method:"PATCH",body:JSON.stringify({permission_overwrites:channelPerms})});
    if(!saved.ok)throw new Error("Não consegui proteger o canal #"+channel.name+".");
  }
  return true;
}

async function setupCommunity(env, guildId) {
  let res = await discord(env, "/guilds/" + guildId + "/channels");
  if (!res.ok) throw new Error("Não consegui consultar os canais do servidor.");
  let channels = await res.json();

  // Configura o canal de sistema do Discord para publicar avisos automáticos de entrada.
  const welcomeChannelId = "1579905122777960568";
  const welcomeChannel = channels.find(c => c.id === welcomeChannelId && c.type === 0);
  if (!welcomeChannel) throw new Error("O canal de boas-vindas configurado não foi encontrado neste servidor ou não é um canal de texto.");
  const guildSettingsResponse = await discord(env, "/guilds/" + guildId);
  if (!guildSettingsResponse.ok) throw new Error("Não consegui consultar as configurações do servidor para ativar as boas-vindas.");
  const guildSettings = await guildSettingsResponse.json();
  const systemFlags = (Number(guildSettings.system_channel_flags) || 0) & ~1;
  const welcomeConfigResponse = await discord(env, "/guilds/" + guildId, {
    method: "PATCH",
    body: JSON.stringify({ system_channel_id: welcomeChannelId, system_channel_flags: systemFlags })
  });
  if (!welcomeConfigResponse.ok) {
    const detail = await welcomeConfigResponse.text();
    throw new Error("Não consegui ativar as boas-vindas automáticas. O bot precisa da permissão Gerenciar servidor (Manage Guild). " + detail.slice(0, 180));
  }

  let categories = channels.filter(c => c.type === 4).sort((a,b) => a.position-b.position);
  const cat = name => categories.find(c => normalizeName(c.name) === normalizeName(name));
  // Garante as categorias públicas Comunidade e Games sem reaproveitar/renomear outras categorias.
  for (const categoryName of ["COMUNIDADE", "GAMES"]) {
    if (!cat(categoryName)) {
      const made = await discord(env, "/guilds/" + guildId + "/channels", { method: "POST", body: JSON.stringify({ name: categoryName, type: 4 }) });
      if (!made.ok) throw new Error("Não consegui criar a categoria " + categoryName + ".");
      const created = await made.json();
      channels.push(created);
      categories.push(created);
    }
  }
  const communityCategory = cat("COMUNIDADE");
  const gamesCategory = cat("GAMES");
  const communityNames = ["chatgeral", "apresentacoes", "midias", "videos", "clipes", "sugestoes", "enquetes"];
  const gameNames = ["conversagamer", "divulgacaodejogos", "gtasamp", "outrosjogos"];
  for (const ch of channels.filter(c => c.type === 0)) {
    const n = normalizeName(ch.name);
    const target = communityNames.some(x => n.includes(x)) ? communityCategory : gameNames.some(x => n.includes(x)) ? gamesCategory : null;
    if (target && ch.parent_id !== target.id) {
      const moved = await discord(env, "/channels/" + ch.id, { method: "PATCH", body: JSON.stringify({ parent_id: target.id }) });
      if (!moved.ok) throw new Error("Não consegui organizar o canal #" + ch.name + ".");
    }
  }

  const rolesResponse = await discord(env, "/guilds/" + guildId + "/roles");
  if (!rolesResponse.ok) throw new Error("Não consegui consultar os cargos.");
  let roles = await rolesResponse.json();
  const memberRole = roles.find(r => normalizeName(r.name) === "membro");
  const staffRole = roles.find(r => normalizeName(r.name) === "staff");
  if (!memberRole || !staffRole) throw new Error('Os cargos "Membro" e "Staff" precisam existir.');
  const memberAccess = [{ id: guildId, type: 0, deny: "1024" }, { id: memberRole.id, type: 0, allow: "68608" }, { id: staffRole.id, type: 0, allow: "68608" }];
  for (const categoryName of ["COMUNIDADE", "GAMES"]) {
    const category = cat(categoryName);
    if (!category) continue;
    let p = await discord(env, "/channels/" + category.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: memberAccess }) });
    if (!p.ok) throw new Error("Falha ao liberar " + categoryName + " para Membro.");
    for (const child of channels.filter(c => c.parent_id === category.id)) {
      p = await discord(env, "/channels/" + child.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: memberAccess }) });
      if (!p.ok) throw new Error("Falha ao liberar #" + child.name + ".");
    }
  }
  let brabosRole = roles.find(r => normalizeName(r.name) === "brabosrp");
  if (!brabosRole) {
    const madeRole = await discord(env, "/guilds/" + guildId + "/roles", { method: "POST", body: JSON.stringify({ name: "Brabos RP", color: 0x8B5CF6, permissions: "0" }) });
    if (!madeRole.ok) throw new Error('Não consegui criar o cargo "Brabos RP".');
    brabosRole = await madeRole.json();
  }
  const accessCategory = cat("ACESSO BRABOS RP");
  if (!accessCategory) throw new Error('Não encontrei "ACESSO BRABOS RP".');
  const publicAccess = [{ id: guildId, type: 0, deny: "3072" }, { id: memberRole.id, type: 0, allow: "68608" }, { id: staffRole.id, type: 0, allow: "68608" }];
  let pAccess = await discord(env, "/channels/" + accessCategory.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: publicAccess }) });
  if (!pAccess.ok) throw new Error('Não consegui liberar "ACESSO BRABOS RP" para novos membros.');
  let certificationChannel = channels.find(c => c.type === 0 && c.parent_id === accessCategory.id && ["solicitarcertificacao", "pedircertificacao"].includes(normalizeName(c.name)));
  if (!certificationChannel) {
    const made = await discord(env, "/guilds/" + guildId + "/channels", { method: "POST", body: JSON.stringify({ name: "📝┃pedir-certificacao", type: 0, parent_id: accessCategory.id, permission_overwrites: publicAccess, topic: "Solicite sua certificação para liberar a categoria Brabos RP." }) });
    if (!made.ok) throw new Error('Não consegui criar "Pedir certificação".');
    certificationChannel = await made.json();
    channels.push(certificationChannel);
  } else {
    const p = await discord(env, "/channels/" + certificationChannel.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: publicAccess }) });
    if (!p.ok) throw new Error('Não consegui liberar "Pedir certificação".');
  }
  const certifiedAccessFor = type => [
    { id: guildId, type: 0, deny: "1024" },
    { id: memberRole.id, type: 0, deny: "1024" },
    { id: brabosRole.id, type: 0, allow: type === 2 ? "3146752" : "68608" },
    { id: staffRole.id, type: 0, allow: type === 2 ? "3146752" : "68608" }
  ];
  for (const category of categories.filter(c => ["brabosrp", "osbrabos"].includes(normalizeName(c.name)))) {
    const p = await discord(env, "/channels/" + category.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: certifiedAccessFor(4) }) });
    if (!p.ok) throw new Error("Falha ao proteger a categoria " + category.name + ".");
    for (const child of channels.filter(c => c.parent_id === category.id)) {
      const cp = await discord(env, "/channels/" + child.id, { method: "PATCH", body: JSON.stringify({ permission_overwrites: certifiedAccessFor(child.type) }) });
      if (!cp.ok) throw new Error("Falha ao proteger #" + child.name + ".");
    }
  }
  // A organização geral não pode reabrir o canal privado do Bunker por herança/sobrescrita.
  await repairBunkerPermissions(env);

  const support = cat("SUPORTE");
  if (support) {
    const d = channels.filter(c => c.parent_id === support.id && c.type === 0 && normalizeName(c.name) === "duvidas").sort((a,b) => a.position-b.position);
    if (d.length > 1) await discord(env, "/channels/" + d[1].id, { method: "PATCH", body: JSON.stringify({ name: "duvidas-frequentes" }) });
  }
  const access = cat("ACESSO BRABOS RP");
  if (access) {
    const d = channels.filter(c => c.parent_id === access.id && c.type === 0 && ["solicitarcertificacao", "pedircertificacao"].includes(normalizeName(c.name))).sort((a,b) => a.position-b.position);
    if (d.length > 1) await discord(env, "/channels/" + d[1].id, { method: "PATCH", body: JSON.stringify({ name: "ajuda-certificacao" }) });
  }
  // Não renomear categorias Games: ela deve permanecer disponível como categoria própria.

  res = await discord(env, "/guilds/" + guildId + "/channels");
  channels = await res.json();
  categories = channels.filter(c => c.type === 4);
  const targetCat = name => categories.find(c => normalizeName(c.name) === normalizeName(name));
  for (const ch of channels.filter(c => !c.parent_id && c.type === 0)) {
    const n = normalizeName(ch.name);
    const target = n === "botlogs" ? targetCat("EQUIPE") : n === "welcome" ? targetCat("INÍCIO") : null;
    if (target) await discord(env, "/channels/" + ch.id, { method: "PATCH", body: JSON.stringify({ parent_id: target.id }) });
  }

  res = await discord(env, "/guilds/" + guildId + "/channels");
  channels = await res.json();
  let introCount = 0;
  let panelChannel = null;
  let hasMore = false;
  const batchLimit = 4;
  for (const ch of channels.filter(c => c.type === 0 || c.type === 5)) {
    const guide = channelGuide(ch.name);
    const recent = await discord(env, "/channels/" + ch.id + "/messages?limit=20");
    let exists = false;
    if (recent.ok) {
      const messages = await recent.json();
      exists = messages.some(m => (m.embeds || []).some(e => e.footer && e.footer.text === "CAIPORAH • GUIA DO CANAL"));
    }
    if (!exists) {
      await discord(env, "/channels/" + ch.id, { method: "PATCH", body: JSON.stringify({ topic: guide.slice(0, 1024) }) });
      const sent = await discord(env, "/channels/" + ch.id + "/messages", { method: "POST", body: JSON.stringify({
        embeds: [{ title: "📌 Como usar este canal", description: guide, color: 0x8B5CF6, footer: { text: "CAIPORAH • GUIA DO CANAL" } }]
      }) });
      if (sent.ok) introCount++;
      if (introCount >= batchLimit) { hasMore = true; break; }
    }
    if (["solicitarcertificacao", "pedircertificacao"].includes(normalizeName(ch.name)) && ch.parent_id) {
      const parent = channels.find(c => c.id === ch.parent_id);
      if (parent && normalizeName(parent.name) === "acessobrabosrp") panelChannel = ch;
    }
  }
  if (!panelChannel) panelChannel = channels.find(ch => ["solicitarcertificacao", "pedircertificacao"].includes(normalizeName(ch.name)) && ch.parent_id && channels.some(p => p.id === ch.parent_id && normalizeName(p.name) === "acessobrabosrp")) || null;
  if (!panelChannel) {
    const access = channels.find(p => p.type === 4 && normalizeName(p.name) === "acessobrabosrp");
    if (!access) throw new Error('Não encontrei a categoria "ACESSO BRABOS RP".');
    const made = await discord(env, "/guilds/" + guildId + "/channels", { method: "POST", body: JSON.stringify({ name: "📝┃solicitar-certificação", type: 0, parent_id: access.id }) });
    if (!made.ok) throw new Error('Não consegui criar o canal "Pedir certificação".');
    panelChannel = await made.json();
    channels.push(panelChannel);
  }
  const panelPermissions = await discord(env, "/channels/" + panelChannel.id, { method: "PATCH", body: JSON.stringify({ parent_id: accessCategory.id, permission_overwrites: publicAccess }) });
  if (!panelPermissions.ok) throw new Error('Não consegui liberar o canal "Solicitar certificação" para todos os membros.');
  await repairCertificationEntryPermissions(env, guildId);
  const recent = await discord(env, "/channels/" + panelChannel.id + "/messages?limit=30");
  let hasPanel = false;
  if (recent.ok) {
    const messages = await recent.json();
    hasPanel = messages.some(m => (m.components || []).some(row => (row.components || []).some(c => c.custom_id === "certification:open")));
  }
  if (!hasPanel) {
    const sent = await discord(env, "/channels/" + panelChannel.id + "/messages", { method: "POST", body: JSON.stringify({
      embeds: [{ title: "🏙️ Certificação • Brabos RP", description: "Quer liberar seu acesso ao Brabos RP? Leia primeiro as instruções em #como-se-certificar e clique no botão abaixo.\\n\\nO formulário solicita seu Nick e RG. Envie os dados corretos e aguarde a análise da equipe.", color: 0x8B5CF6, footer: { text: "CAIPORAH • Certificação oficial" } }],
      components: [{ type: 1, components: [{ type: 2, style: 1, label: "Solicitar certificação", custom_id: "certification:open", emoji: { name: "📝" } }] }]
    }) });
    if (!sent.ok) throw new Error("Não consegui publicar o botão de certificação.");
  }
  return { introCount, panelChannelId: panelChannel.id, hasMore, welcomeChannelId };
}

async function findCertificationReviewChannel(env, guildId) {
  // Canal definido pelo proprietário para receber TODAS as solicitações de certificação.
  const channelId = "1579905195637481494";
  const response = await discord(env, `/channels/${channelId}`);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Não consegui acessar o canal de certificação <#${channelId}> (HTTP ${response.status}). ${detail.slice(0, 250)}`);
  }
  const channel = await response.json();
  if (channel.guild_id !== guildId || channel.type !== 0) {
    throw new Error(`O canal configurado <#${channelId}> não é um canal de texto deste servidor.`);
  }
  return channel.id;
}

async function findCertificationStatusChannel(env, guildId) {
  const response = await discord(env, `/guilds/${guildId}/channels`);
  if (!response.ok) throw new Error("Não consegui localizar o canal Status da Certificação.");
  const channels = await response.json();
  const channel = channels.find(c => c.type === 0 && normalizeName(c.name) === "statusdacertificacao");
  if (!channel) throw new Error('Canal "#status-da-certificacao" não encontrado.');
  return channel.id;
}

async function publishCertificationStatus(env, guildId, targetUserId, actorId, approved) {
  const channelId = await findCertificationStatusChannel(env, guildId);
  const response = await discord(env, `/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      content: `<@${targetUserId}>`,
      embeds: [{
        title: approved ? "✅ CERTIFICAÇÃO APROVADA • BRABOS RP" : "❌ CERTIFICAÇÃO REPROVADA • BRABOS RP",
        description: approved
          ? `Parabéns! <@${targetUserId}>, sua certificação no **Brabos RP** foi **aprovada**. O cargo **Brabos RP** foi liberado e você já pode acessar a categoria correspondente. 💜`
          : `<@${targetUserId}>, sua solicitação de certificação no **Brabos RP** foi **reprovada** pela equipe. Para mais informações, procure a Staff.`,
        color: approved ? 0x22C55E : 0xEF4444,
        fields: [{ name: "Analisado por", value: `<@${actorId}>` }],
        footer: { text: "CAIPORAH • STATUS DA CERTIFICAÇÃO" },
        timestamp: new Date().toISOString()
      }]
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Não consegui publicar o resultado em #status-da-certificacao (HTTP ${response.status}): ${detail.slice(0, 180)}`);
  }
}

function creatorModalResponse(){return {type:9,data:{custom_id:"creator_verification_request",title:"Verificação CAIPORAH",components:[{type:1,components:[{type:4,custom_id:"creator_name",label:"Nome artístico",style:1,min_length:2,max_length:50,required:true}]},{type:1,components:[{type:4,custom_id:"creator_platform",label:"Plataforma",style:1,min_length:2,max_length:40,required:true}]},{type:1,components:[{type:4,custom_id:"creator_link",label:"Link do canal (https://)",style:1,min_length:8,max_length:100,required:true}]},{type:1,components:[{type:4,custom_id:"creator_content",label:"Tipo de conteúdo",style:2,min_length:3,max_length:90,required:true}]},{type:1,components:[{type:4,custom_id:"creator_reason",label:"Por que merece o selo?",style:2,min_length:10,max_length:300,required:true}]}]}}}
async function setupCreatorVerification(env,guildId){
  const rr=await discord(env,"/guilds/"+guildId+"/roles"),cr=await discord(env,"/guilds/"+guildId+"/channels"),meRes=await discord(env,"/users/@me");
  if(!rr.ok||!cr.ok)throw new Error("Não consegui consultar cargos e canais.");
  const roles=await rr.json(),channels=await cr.json(),staff=roles.find(r=>normalizeName(r.name)==="staff"),member=roles.find(r=>normalizeName(r.name)==="membro");
  if(!staff||!member)throw new Error('Os cargos "Staff" e "Membro" precisam existir para configurar a verificação de criadores.');
  const me=meRes.ok?await meRes.json():null,botId=me?.id;
  let cat=channels.find(c=>c.type===4&&normalizeName(c.name)==="criadores");
  const categoryOverwrites=[{id:guildId,type:0,deny:"1024"},{id:member.id,type:0,allow:"1024"},{id:staff.id,type:0,allow:"1024"},...(botId?[{id:botId,type:1,allow:"1024"}]:[])];
  if(!cat){const x=await discord(env,"/guilds/"+guildId+"/channels",{method:"POST",body:JSON.stringify({name:"◆ CRIADORES",type:4,permission_overwrites:categoryOverwrites})});if(!x.ok)throw new Error("Falha ao criar a categoria de criadores.");cat=await x.json()}
  else {const x=await discord(env,"/channels/"+cat.id,{method:"PATCH",body:JSON.stringify({permission_overwrites:categoryOverwrites})});if(!x.ok)throw new Error("Não consegui proteger a categoria de criadores.");}
  const publicPerms=[{id:guildId,type:0,deny:"3072"},{id:member.id,type:0,allow:"66560",deny:"2048"},{id:staff.id,type:0,allow:"68608"},...(botId?[{id:botId,type:1,allow:"84992"}]:[])];
  const reviewPerms=[{id:guildId,type:0,deny:"3072"},{id:member.id,type:0,deny:"1024"},{id:staff.id,type:0,allow:"68608"},...(botId?[{id:botId,type:1,allow:"84992"}]:[])];
  const specs=[{name:"💎┃verificacao-de-criadores",topic:"Solicite seu selo oficial de criador verificado.",permission_overwrites:publicPerms},{name:"🛡️┃analise-de-verificacoes",topic:"Área privada da equipe para analisar solicitações.",permission_overwrites:reviewPerms}];
  const ids={categoryId:cat.id};
  for(const spec of specs){let ch=channels.find(c=>c.type===0&&normalizeName(c.name)===normalizeName(spec.name));const payload={...spec,type:0,parent_id:cat.id};const x=ch?await discord(env,"/channels/"+ch.id,{method:"PATCH",body:JSON.stringify(payload)}):await discord(env,"/guilds/"+guildId+"/channels",{method:"POST",body:JSON.stringify(payload)});if(!x.ok)throw new Error("Falha ao configurar permissões de "+spec.name+".");ch=await x.json();if(spec.name.startsWith("💎"))ids.publicChannelId=ch.id;else ids.reviewChannelId=ch.id;}
  const panel={embeds:[{title:"💎 CAIPORAH • VERIFICAÇÃO DE CRIADORES",description:"━━━━━━━━━━━━━━━━━━━━\n**SEU CONTEÚDO. SUA MARCA. SEU RECONHECIMENTO.**\nSolicite seu selo oficial na CAIPORAH Social.\n\n✨ **QUEM PODE SOLICITAR?**\nYouTubers, streamers e criadores de conteúdo gamer.\n\n🛡️ **COMO FUNCIONA?**\n1. Toque no botão abaixo.\n2. Preencha seus dados e envie o link do canal.\n3. A equipe analisará seu perfil.\n4. Se aprovado, o selo 💎 aparecerá no perfil e nas publicações.\n\n🔒 O selo é gratuito e concedido somente após análise da equipe.\n━━━━━━━━━━━━━━━━━━━━",color:0x8B5CF6,footer:{text:"CAIPORAH SOCIAL • IDENTIDADE OFICIAL • CAIPORAH_SOCIAL_VERIFICATION_PANEL"}}],components:[{type:1,components:[{type:2,style:1,label:"SOLICITAR SELO VERIFICADO",custom_id:"creator:open",emoji:{name:"💜"}}]}]};
  const hist=await discord(env,"/channels/"+ids.publicChannelId+"/messages?limit=50");if(!hist.ok)throw new Error("Não consegui consultar o painel.");const msgs=await hist.json(),old=msgs.find(m=>m.author?.bot&&(m.embeds||[]).some(e=>(e.footer?.text||"").includes("CAIPORAH_SOCIAL_VERIFICATION_PANEL")));const sent=old?await discord(env,"/channels/"+ids.publicChannelId+"/messages/"+old.id,{method:"PATCH",body:JSON.stringify(panel)}):await discord(env,"/channels/"+ids.publicChannelId+"/messages",{method:"POST",body:JSON.stringify(panel)});if(!sent.ok)throw new Error("Não consegui publicar o painel.");return ids;
}
async function ensureCreatorVerificationConfigured(env){
 const r=await discord(env,"/guilds/1579525325849763842/channels");if(!r.ok)throw new Error("Não consegui consultar os canais para configurar a verificação.");
 const channels=await r.json(),pub=channels.find(c=>c.type===0&&c.name==="💎┃verificacao-de-criadores"),review=channels.find(c=>c.type===0&&c.name==="🛡️┃analise-de-verificacoes");
 let panel=false;if(pub){const h=await discord(env,"/channels/"+pub.id+"/messages?limit=50");if(h.ok){const ms=await h.json();panel=ms.some(m=>m.author?.bot&&(m.embeds||[]).some(e=>(e.footer?.text||"").includes("CAIPORAH_SOCIAL_VERIFICATION_PANEL")))}}
 if(!pub||!review||!panel)return setupCreatorVerification(env,"1579525325849763842");
 return {alreadyConfigured:true,publicChannelId:pub.id,reviewChannelId:review.id};
}
async function creatorReviewChannel(env,guildId){const r=await discord(env,"/guilds/"+guildId+"/channels");if(!r.ok)throw new Error("Não consegui localizar o canal de análise.");const a=await r.json(),c=a.find(x=>x.type===0&&x.name==="🛡️┃analise-de-verificacoes");if(!c)throw new Error("Execute /configurar-verificacao-criadores primeiro.");return c}
async function ensureVerifiedRole(env,guildId){const r=await discord(env,"/guilds/"+guildId+"/roles");if(!r.ok)throw new Error("Não consegui consultar os cargos.");const a=await r.json();let role=a.find(x=>x.name==="💎 Verificado");if(!role){const n=await discord(env,"/guilds/"+guildId+"/roles",{method:"POST",body:JSON.stringify({name:"💎 Verificado",color:0x8B5CF6,permissions:"0"})});if(!n.ok)throw new Error("Não consegui criar o cargo 💎 Verificado.");role=await n.json()}return role.id}
async function syncCreatorVerification(env,id,verified){
 if(!env.CAIPORAH_VERIFICATION_SECRET)throw new Error("Chave segura de integração ausente.");
 const path="/api/internal/verification";
 const publicUrl="https://caiporah-social-api.caiporah.workers.dev"+path;
 const init={method:"POST",headers:{"Content-Type":"application/json","X-CAIPORAH-VERIFICATION-SECRET":env.CAIPORAH_VERIFICATION_SECRET},body:JSON.stringify({discord_id:id,is_verified:!!verified})};
 let r;
 let bindingError="";
 if(env.CAIPORAH_SOCIAL){
  try{
   r=await env.CAIPORAH_SOCIAL.fetch(new Request("https://caiporah-social-api"+path,init));
   if(r.status===404){
    bindingError=(await r.clone().text()).slice(0,180);
    r=await fetch(publicUrl,init);
   }
  }catch(error){
   bindingError=String(error?.message||error).slice(0,180);
   r=await fetch(publicUrl,init);
  }
 }else{
  r=await fetch(publicUrl,init);
 }
 const body=await r.text();
 let data=null;try{data=body?JSON.parse(body):null}catch{}
 if(!r.ok)throw new Error("Falha ao sincronizar o selo com CAIPORAH Social (HTTP "+r.status+"): "+body.slice(0,180)+(bindingError?" | Service Binding retornou: "+bindingError:""));
 if(data?.ok!==true)throw new Error("CAIPORAH Social respondeu sem confirmar a atualização do selo.");
 return data;
}
async function submitCreatorVerification(interaction,env){
 const user=interaction.member?.user||interaction.user;if(interaction.guild_id!=="1579525325849763842"||!user)return json({type:4,data:{content:"Esta solicitação só pode ser enviada no servidor CAIPORAH.",flags:64}});
 const name=getField(interaction.data,"creator_name").trim(),platform=getField(interaction.data,"creator_platform").trim(),link=getField(interaction.data,"creator_link").trim(),content=getField(interaction.data,"creator_content").trim(),reason=getField(interaction.data,"creator_reason").trim();
 if(!name||!platform||!link.startsWith("https://")||!content||!reason)return json({type:4,data:{content:"Confira os campos e envie um link válido começando com https://.",flags:64}});
 let review;try{review=await creatorReviewChannel(env,interaction.guild_id)}catch(e){return json({type:4,data:{content:e.message,flags:64}})}
 const payload={embeds:[{title:"💠 NOVA SOLICITAÇÃO • SELO VERIFICADO",description:"Uma nova solicitação chegou para análise da equipe CAIPORAH.",color:0x8B5CF6,fields:[{name:"👤 Criador",value:"<@"+user.id+"> • ID "+user.id},{name:"🎮 Nome artístico",value:name.slice(0,100),inline:true},{name:"📡 Plataforma",value:platform.slice(0,100),inline:true},{name:"🔗 Canal / Perfil",value:link.slice(0,300)},{name:"🎬 Conteúdo",value:content.slice(0,300)},{name:"💜 Apresentação",value:reason.slice(0,900)}],footer:{text:"CAIPORAH SOCIAL • PAINEL PRIVADO DE ANÁLISE"},timestamp:new Date().toISOString()}],components:[{type:1,components:[{type:2,style:3,label:"APROVAR E VERIFICAR",custom_id:"creatorapprove:"+user.id,emoji:{name:"💎"}},{type:2,style:4,label:"REPROVAR",custom_id:"creatorreject:"+user.id,emoji:{name:"✖️"}}]}]};
 const sent=await discord(env,"/channels/"+review.id+"/messages",{method:"POST",body:JSON.stringify(payload)});if(!sent.ok)return json({type:4,data:{content:"Não consegui encaminhar sua solicitação à equipe. Tente novamente mais tarde.",flags:64}});
 return json({type:4,data:{content:"Sua solicitação foi enviada para análise! Acompanhe as novidades no CAIPORAH Social. 💜",flags:64}});
}
async function reviewCreatorVerification(interaction,env,action,targetId){
 const guildId=interaction.guild_id,actorId=interaction.member?.user?.id;if(guildId!=="1579525325849763842"||!actorId||targetId.length<17||targetId.length>20)return json({type:4,data:{content:"Solicitação inválida.",flags:64}});
 let review;try{review=await creatorReviewChannel(env,guildId)}catch(e){return json({type:4,data:{content:e.message,flags:64}})}
 if(interaction.channel_id!==review.id)return json({type:4,data:{content:"Use esta ação no painel privado de análise.",flags:64}});
 if(!(await hasSupportRole(env,guildId,actorId)))return json({type:4,data:{content:"Somente a Staff ou o dono pode analisar solicitações.",flags:64}});
 if(action==="approve"){let roleId;try{roleId=await ensureVerifiedRole(env,guildId)}catch(e){return json({type:4,data:{content:e.message,flags:64}})}const add=await discord(env,"/guilds/"+guildId+"/members/"+targetId+"/roles/"+roleId,{method:"PUT"});if(!add.ok)return json({type:4,data:{content:"Falha ao atribuir o cargo 💎 Verificado. Confira a hierarquia do bot.",flags:64}});try{await syncCreatorVerification(env,targetId,true)}catch(e){await discord(env,"/guilds/"+guildId+"/members/"+targetId+"/roles/"+roleId,{method:"DELETE"});return json({type:4,data:{content:e.message+" O cargo foi revertido para manter a sincronização.",flags:64}})}}else{try{await syncCreatorVerification(env,targetId,false)}catch(e){return json({type:4,data:{content:e.message,flags:64}})}}
 const ok=action==="approve";return json({type:7,data:{embeds:[{title:ok?"💎 CRIADOR VERIFICADO":"✖️ SOLICITAÇÃO REPROVADA",description:ok?"<@"+targetId+"> foi aprovado. O cargo 💎 Verificado foi atribuído e o selo foi ativado no CAIPORAH Social.\n\nAnalisado por <@"+actorId+">.":"A solicitação de <@"+targetId+"> foi reprovada pela equipe.\n\nAnalisado por <@"+actorId+">.",color:ok?0x8B5CF6:0x6B7280,footer:{text:"CAIPORAH SOCIAL • VERIFICAÇÃO DE CRIADORES"}}],components:[]}});
}

async function handleInteraction(interaction, env) {
  // Responder os componentes de verificação de criadores imediatamente,
  // antes de qualquer rotina de outros módulos que possa atrasar a interação.
  if (interaction.type === 3 && interaction.data?.custom_id === "creator:open") {
    return json(creatorModalResponse());
  }
  if (interaction.type === 5 && interaction.data?.custom_id === "creator_verification_request") {
    return await submitCreatorVerification(interaction, env);
  }
  if (interaction.type === 3 && (interaction.data?.custom_id || "").startsWith("creatorapprove:")) {
    return await reviewCreatorVerification(interaction, env, "approve", interaction.data.custom_id.split(":")[1]);
  }
  if (interaction.type === 3 && (interaction.data?.custom_id || "").startsWith("creatorreject:")) {
    return await reviewCreatorVerification(interaction, env, "reject", interaction.data.custom_id.split(":")[1]);
  }

  const connectionVivaResponse = await handleConnectionViva(interaction, env);
  if (connectionVivaResponse) return connectionVivaResponse;
  const bunkerControlResponse = await handleBunkerControl(interaction, env);
  if (bunkerControlResponse) return bunkerControlResponse;
  const bunkerResponse = await handleBunker(interaction, env);
  if (bunkerResponse) return bunkerResponse;
  if (interaction.type === 1) return json({ type: 1 });




  if (interaction.type === 2 && interaction.data.name === "configurar-comunidade") {
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id;
    const guildRes = await discord(env, "/guilds/" + guildId);
    const guild = guildRes.ok ? await guildRes.json() : null;
    if (guildId !== "1579525325849763842" || !guild || guild.owner_id !== actorId) {
      return json({ type: 4, data: { content: "Somente o dono do servidor pode organizar os canais e publicar o painel.", flags: 64 } });
    }
    try {
      const result = await setupCommunity(env, guildId);
      return json({ type: 4, data: { content: "Organização concluída! 💜\\n• " + result.introCount + " introduções publicadas.\\n• Boas-vindas automáticas ativadas em <#" + result.welcomeChannelId + ">.\\n• Tópicos dos canais atualizados.\\n• Painel de certificação publicado em <#" + result.panelChannelId + ">.\\n• Duplicações renomeadas e canais soltos organizados, sem apagar conteúdo.", flags: 64 } });
    } catch (error) {
      return json({ type: 4, data: { content: error.message || "Não consegui concluir a organização.", flags: 64 } });
    }
  }

  if (interaction.type === 2 && interaction.data.name === "configurar-verificacao-criadores") {
    const guildId=interaction.guild_id,actorId=interaction.member?.user?.id;
    const g=await discord(env,"/guilds/"+guildId),guild=g.ok?await g.json():null;
    if(guildId!=="1579525325849763842"||!guild||guild.owner_id!==actorId)return json({type:4,data:{content:"Somente o dono do servidor pode configurar o painel de verificação.",flags:64}});
    try{const ids=await setupCreatorVerification(env,guildId);return json({type:4,data:{flags:64,content:"Painel de criadores configurado! 💜\n• Categoria: **◆ CRIADORES**\n• Canal público: <#"+ids.publicChannelId+">\n• Análise privada: <#"+ids.reviewChannelId+">\n• Painel publicado ou atualizado sem duplicações."}})}catch(e){return json({type:4,data:{content:e.message||"Falha ao configurar o painel.",flags:64}})}
  }

  if (interaction.type === 2 && interaction.data.name === "configurar-fundador") {
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id;
    const guildRes = await discord(env, `/guilds/${guildId}`);
    const guild = guildRes.ok ? await guildRes.json() : null;
    if (guildId !== "1579525325849763842" || !guild || guild.owner_id !== actorId) {
      return json({ type: 4, data: { content: "Somente o dono do servidor pode configurar a área Fundador.", flags: 64 } });
    }
    try {
      const result = await setupFounderArea(env, guildId);
      return json({ type: 4, data: { flags: 64, content: `Área criada/verificada! Categoria **Fundador**, canal privado <#${result.channelId}> e acesso para o cargo **${result.roleName}**. Use os comandos dentro desse canal. 💜` } });
    } catch (error) {
      return json({ type: 4, data: { content: error.message || "Não consegui configurar a área Fundador.", flags: 64 } });
    }
  }

  if (interaction.type === 2 && ["fundador-ajuda", "fundador-listar", "fundador-cargos", "fundador-canais", "fundador-auditar", "fundador-status"].includes(interaction.data.name)) {
    try {
        if (interaction.data.name === "fundador-auditar") {
          const guildId = interaction.guild_id;
          const userId = interaction.member?.user?.id;
          if (guildId !== "1579525325849763842" || !userId || !(await isFounderOrOwner(env, guildId, userId))) {
            return json({ type: 4, data: { content: "Este comando é exclusivo do Fundador.", flags: 64 } });
          }
          if (!(await inFounderCommandsChannel(env, guildId, interaction.channel_id))) {
            return json({ type: 4, data: { content: "Use /fundador-auditar dentro de #comandos-fundador.", flags: 64 } });
          }
          const report = await runFounderAudit(env, guildId, userId);
          return json({ type: 4, data: { flags: 64, embeds: [{
            title: "🛡️ Auditoria do CAIPORAH concluída",
            color: report.errors.length ? 0xEF4444 : report.findings.length ? 0xEAB308 : 0x22C55E,
            description: `**Status:** ${report.status}\n**Cargos:** ${report.totals.roles} • **Categorias:** ${report.totals.categories} • **Canais:** ${report.totals.channels}\n**Alertas:** ${report.totals.findings} • **Correções:** ${report.totals.repairs} • **Erros:** ${report.totals.errors}\n\nRelatório detalhado enviado para <#${(await setupFounderArea(env, guildId)).logChannelId}>.`
          }] } });
        }
        return await founderCommand(interaction, env, interaction.data.name);
      }
    catch (error) { return json({ type: 4, data: { content: error.message || "Erro ao executar comando.", flags: 64 } }); }
  }

  if (interaction.type === 2 && interaction.data.name === "criar-os-brabos") {
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id;
    if (guildId !== "1579525325849763842" || !actorId || !(await hasSupportRole(env, guildId, actorId))) {
      return json({ type: 4, data: { content: "Somente o dono do servidor ou a Staff pode executar este comando.", flags: 64 } });
    }
    try {
      await createBrabosCategory(env, guildId);
      return json({ type: 4, data: { content: 'Categoria **Brabos RP** protegida! O acesso agora é exclusivo dos cargos **Brabos RP** (aprovados) e **Staff**. O cargo **Membro** não tem acesso. 💜', flags: 64 } });
    } catch (error) {
      return json({ type: 4, data: { content: error.message || "Não consegui criar a categoria.", flags: 64 } });
    }
  }

  if (interaction.type === 2 && interaction.data.name === "solicitar") {
    return json(modalResponse());
  }

  if (interaction.type === 3 && (interaction.data?.custom_id || "").startsWith("founder:delete-categories:")) {
    return json({ type: 4, data: { content: "🛡️ A exclusão automática de categorias foi desativada para proteger a estrutura e os dados do servidor.", flags: 64 } });
  }

  if (interaction.type === 3 && interaction.data.custom_id === "certification:open") {
    return json(modalResponse());
  }

  if (interaction.type === 5 && interaction.data.custom_id === "member_request") {
    const nickname = getField(interaction.data, "nickname").trim();
    const rg = getField(interaction.data, "rg").trim();
    const user = interaction.member?.user || interaction.user;
    const guildId = interaction.guild_id;

    if (!nickname || !rg || !user || !guildId || guildId !== "1579525325849763842") {
      return json({ type: 4, data: { content: "Não foi possível validar sua solicitação.", flags: 64 } });
    }

    const message = {
      embeds: [{
        title: "Nova solicitação de certificação • Brabos RP",
        color: 0x8B5CF6,
        fields: [
          { name: "Membro", value: `<@${user.id}> (${user.id})` },
          { name: "Nick", value: nickname },
          { name: "RG", value: rg }
        ],
        footer: { text: "CAIPORAH BOT • revisão da equipe" },
        timestamp: new Date().toISOString()
      }],
      components: [{
        type: 1,
        components: [
          { type: 2, style: 3, label: "Aprovar", custom_id: `approve:${user.id}` },
          { type: 2, style: 4, label: "Rejeitar", custom_id: `reject:${user.id}` }
        ]
      }]
    };

    let reviewChannelId;
    try {
      reviewChannelId = await findCertificationReviewChannel(env, guildId);
    } catch (error) {
      return json({ type: 4, data: { content: error.message || "Não consegui localizar o canal da equipe.", flags: 64 } });
    }

    const sent = await discord(env, `/channels/${reviewChannelId}/messages`, {
      method: "POST",
      body: JSON.stringify(message)
    });

    if (!sent.ok) {
      const detail = await sent.text();
      console.error("Falha ao enviar solicitação de certificação", sent.status, detail);
      return json({ type: 4, data: {
        content: `Não consegui avisar a equipe (HTTP ${sent.status}). Confira se o bot tem acesso e permissão para enviar mensagens em <#${reviewChannelId}>.`,
        flags: 64
      } });
    }

    return json({ type: 4, data: { content: "Solicitação enviada! Aguarde a análise da equipe. 💜", flags: 64 } });
  }

  // Só concede Membro quando o botão clicado no canal de regras tem rótulo explícito de aceite.
  if (interaction.type === 3 && interaction.guild_id === "1579525325849763842" && interaction.channel_id) {
    const clicked = (interaction.message?.components || [])
      .flatMap(row => row.components || [])
      .find(component => component.custom_id === interaction.data?.custom_id);
    const label = normalizeName(clicked?.label || "");
    const isRulesAcceptance = !!clicked && ["aceitar", "concordo", "entendi", "lieregras"].some(word => label.includes(word));
    if (isRulesAcceptance) {
      const channelRes = await discord(env, "/channels/" + interaction.channel_id);
      if (channelRes.ok) {
        const channel = await channelRes.json();
        if (channel.guild_id === interaction.guild_id && normalizeName(channel.name).includes("regras")) {
          const userId = interaction.member?.user?.id || interaction.user?.id;
          if (!userId) return json({ type: 4, data: { content: "Não consegui identificar sua conta. Tente novamente.", flags: 64 } });
          let memberRoleId;
          try { memberRoleId = await getRoleIdByName(env, interaction.guild_id, "Membro"); }
          catch (error) { return json({ type: 4, data: { content: error.message || 'Cargo "Membro" não encontrado.', flags: 64 } }); }
          const assigned = await discord(env, "/guilds/" + interaction.guild_id + "/members/" + userId + "/roles/" + memberRoleId, { method: "PUT" });
          if (!assigned.ok) {
            const detail = await assigned.text();
            console.error("Falha ao atribuir cargo Membro após aceite das regras", assigned.status, detail);
            return json({ type: 4, data: { content: "Não consegui liberar seu acesso. A equipe precisa conferir Gerenciar Cargos e a hierarquia do bot.", flags: 64 } });
          }
          return json({ type: 4, data: { content: "✅ Regras aceitas! O cargo **Membro** foi atribuído. A certificação Brabos RP continua dependendo de aprovação da Staff. 💜", flags: 64 } });
        }
      }
    }
  }

  return json({ type: 4, data: { content: "Comando não reconhecido.", flags: 64 } });
}


async function finishDeferredInteraction(interaction, env) {
  const url = "https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original";
  try {
    const response = await handleInteraction(interaction, env);
    const body = response ? await response.json() : { data: { content: "A interação não foi reconhecida pelo CAIPORAH BOT." } };
    const payload = body?.data || { content: "Não consegui concluir esta operação." };
    const updated = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!updated.ok) console.error("Falha ao concluir interação adiada:", updated.status, await updated.text());
  } catch (error) {
    console.error("Falha em interação adiada:", error?.stack || error?.message || String(error));
    const updated = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: "Ocorreu uma falha ao concluir a operação. A equipe pode consultar os logs do Worker." }) }).catch(() => null);
    if (updated && !updated.ok) console.error("Falha ao enviar erro da interação adiada:", updated.status);
  }
}

async function processCertificationButton(interaction, env) {
  const [action, targetUserId] = (interaction.data.custom_id || "").split(":");
  const guildId = interaction.guild_id;
  const actorId = interaction.member?.user?.id;
  const appId = interaction.application_id;
  const token = interaction.token;
  const editOriginal = async (payload) => fetch("https://discord.com/api/v10/webhooks/" + appId + "/" + token + "/messages/@original", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  });
  const ephemeral = async (content) => fetch("https://discord.com/api/v10/webhooks/" + appId + "/" + token, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content, flags: 64 })
  });
  try {
    if (!["approve", "reject"].includes(action) || guildId !== "1579525325849763842" || !actorId || !/^\\d{17,20}$/.test(targetUserId || "")) {
      await ephemeral("Ação de certificação inválida.");
      return;
    }
    if (!(await hasSupportRole(env, guildId, actorId))) {
      await ephemeral("Você não tem permissão para revisar solicitações.");
      return;
    }
    if (action === "approve") {
      await createBrabosCategory(env, guildId);
      const brabosRoleId = await getRoleIdByName(env, guildId, "Brabos RP");
      const roleResponse = await discord(env, "/guilds/" + guildId + "/members/" + targetUserId + "/roles/" + brabosRoleId, { method: "PUT" });
      if (!roleResponse.ok) {
        const detail = await roleResponse.text();
        throw new Error("Não consegui atribuir o cargo Brabos RP (HTTP " + roleResponse.status + "): " + detail.slice(0, 220));
      }
      const verifyResponse = await discord(env, "/guilds/" + guildId + "/members/" + targetUserId);
      if (!verifyResponse.ok || !((await verifyResponse.json()).roles || []).includes(brabosRoleId)) {
        throw new Error("O cargo Brabos RP não apareceu no perfil do membro. Confira a hierarquia do bot.");
      }
    }
    await publishCertificationStatus(env, guildId, targetUserId, actorId, action === "approve");
    const approved = action === "approve";
    await editOriginal({
      embeds: [{
        title: approved ? "Solicitação aprovada" : "Solicitação rejeitada",
        description: "Solicitação de <@" + targetUserId + "> " + (approved ? "aprovada" : "rejeitada") + " por <@" + actorId + ">.",
        color: approved ? 0x22C55E : 0xEF4444
      }],
      components: []
    });
  } catch (error) {
    console.error("Falha ao processar botão de certificação", error?.stack || error?.message || String(error));
    await ephemeral("Não consegui concluir a revisão: " + (error.message || String(error)));
  }
}

async function publishCaiporahYouTubeUploads(env) {
  const channelId = "1579905150850703462";
  const guildId = "1579525325849763842";
  if (!env.DISCORD_TOKEN) throw new Error("DISCORD_TOKEN ausente.");

  const channelPage = await fetch("https://www.youtube.com/@caiporah");
  if (!channelPage.ok) throw new Error("Não consegui consultar o canal do YouTube.");
  const channelHtml = await channelPage.text();
  const channelMatch = channelHtml.match(/"(?:externalId|channelId)"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/);
  if (!channelMatch) throw new Error("Não consegui identificar o ID do canal @caiporah.");
  const youtubeChannelId = channelMatch[1];

  const videos = new Map();
  const videosPage = await fetch("https://www.youtube.com/@caiporah/videos", {
    headers: { "User-Agent": "Mozilla/5.0 CAIPORAH-Discord-Auto/1.0" }
  });
  if (videosPage.ok) {
    const html = await videosPage.text();
    const renderer = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"[\s\S]{0,2500}?"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])*)"/g;
    for (const match of html.matchAll(renderer)) {
      let title = match[2];
      try { title = JSON.parse('"' + title + '"'); } catch {}
      if (title) videos.set(match[1], { videoId: match[1], title, url: "https://www.youtube.com/watch?v=" + match[1] });
      if (videos.size >= 30) break;
    }
  }

  const feedResponse = await fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + youtubeChannelId, {
    headers: { "User-Agent": "CAIPORAH-Discord-Auto/1.0" }
  });
  if (feedResponse.ok) {
    const xml = await feedResponse.text();
    for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
      const entry = match[1];
      const get = tag => {
        const found = entry.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + ">"));
        return found ? found[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim() : "";
      };
      const videoId = get("yt:videoId");
      const title = get("title");
      if (videoId && title) videos.set(videoId, { videoId, title, url: "https://www.youtube.com/watch?v=" + videoId });
    }
  }

  const entries = [...videos.values()].slice(0, 15).reverse();
  if (!entries.length) throw new Error("Não consegui localizar vídeos públicos no canal do YouTube.");
  const historyResponse = await discord(env, "/channels/" + channelId + "/messages?limit=100");
  if (!historyResponse.ok) throw new Error("Não consegui consultar o histórico do canal do Discord: HTTP " + historyResponse.status);
  const history = await historyResponse.json();
  const known = new Set(history.flatMap(message => {
    const messageText = [message.content, ...(message.embeds || []).map(embed => embed.url || "")].join(" ");
    return [...messageText.matchAll(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g)].map(match => match[1]);
  }));

  let posted = 0;
  for (const video of entries) {
    if (known.has(video.videoId)) continue;
    const response = await discord(env, "/channels/" + channelId + "/messages", {
      method: "POST",
      body: JSON.stringify({
        content: "@everyone 💜 **NOVO VÍDEO NO CAIPORAH!**\nJá saiu vídeo novo no canal! Assista, deixe o like e fortaleça a comunidade. 🔥\n" + video.url,
        embeds: [{
          title: video.title.slice(0, 256),
          url: video.url,
          color: 0x8B5CF6,
          image: { url: "https://i.ytimg.com/vi/" + video.videoId + "/hqdefault.jpg" },
          footer: { text: "CAIPORAH • YouTube" }
        }],
        allowed_mentions: { parse: ["everyone"] }
      })
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error("Discord recusou a publicação (" + response.status + "): " + detail.slice(0, 300));
    }
    known.add(video.videoId);
    posted++;
    if (posted >= 6) break;
  }
  return { posted, found: entries.length, channel: youtubeChannelId, guild: guildId };
}

export default {
  async scheduled(controller, env, ctx) {
    if (controller.cron === "*/1 * * * *") { ctx.waitUntil(refreshBunkerControl(env)); return; }
    console.log("CAIPORAH YouTube: execução agendada iniciada", new Date().toISOString());
    ctx.waitUntil((async () => {
      try {
        try {
          const verification = await ensureCreatorVerificationConfigured(env);
          console.log("CAIPORAH Social: painel de verificação", JSON.stringify(verification));
        } catch (verificationError) {
          console.error("CAIPORAH Social: falha ao configurar painel", verificationError?.stack || verificationError?.message || String(verificationError));
        }
        const result = await publishCaiporahYouTubeUploads(env);
        console.log("CAIPORAH YouTube: execução concluída", JSON.stringify(result));
      } catch (error) {
        console.error("CAIPORAH YouTube: falha na execução", error?.stack || error?.message || String(error));
      }
    })());
  },
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return new Response("CAIPORAH BOT online", { status: 200 });
    }

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const body = await request.text();

    if (!signature || !timestamp || !env.DISCORD_PUBLIC_KEY) {
      return new Response("Missing Discord signature", { status: 401 });
    }

    const valid = await verifyDiscordRequest(body, signature, timestamp, env.DISCORD_PUBLIC_KEY);
    if (!valid) return new Response("Invalid request signature", { status: 401 });

    try {
      const interaction = JSON.parse(body);
      if (interaction.type === 2 && interaction.data?.name === "fundador-auditar") {
        const accepted = json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil((async () => {
          let payload;
          try {
            const guildId = interaction.guild_id;
            const userId = interaction.member?.user?.id;
            if (guildId !== "1579525325849763842" || !userId || !(await isFounderOrOwner(env, guildId, userId))) {
              payload = { content: "Este comando é exclusivo do Fundador." };
            } else if (!(await inFounderCommandsChannel(env, guildId, interaction.channel_id))) {
              payload = { content: "Use /fundador-auditar dentro de #comandos-fundador." };
            } else {
              const report = await runFounderAudit(env, guildId, userId);
              payload = { embeds: [{
                title: "🛡️ Auditoria do CAIPORAH concluída",
                color: report.errors.length ? 0xEF4444 : report.findings.length ? 0xEAB308 : 0x22C55E,
                description: "**Status:** " + report.status + "\\n**Cargos:** " + report.totals.roles + " • **Categorias:** " + report.totals.categories + " • **Canais:** " + report.totals.channels + "\\n**Alertas:** " + report.totals.findings + " • **Correções:** " + report.totals.repairs + " • **Erros:** " + report.totals.errors + "\\n\\nRelatório detalhado enviado para <#" + (report.logChannelId || "canal de logs") + ">."
              }] };
            }
          } catch (error) {
            payload = { content: "A auditoria falhou: " + (error.message || String(error)) };
          }
          await fetch("https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original", {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
          });
        })());
        return accepted;
      }
      if (interaction.type === 2 && interaction.data?.name === "configurar-bunker") {
        const accepted = json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil((async () => {
          let message;
          try {
            const guildId = interaction.guild_id;
            const actorId = interaction.member?.user?.id;
            if (guildId !== "1579525325849763842" || !(await isFounderOrOwner(env, guildId, actorId))) {
              message = "Somente o Fundador ou dono pode configurar o recrutamento do BUNKER.";
            } else {
              const ids = await configureBunker(env);
              message = "Painel do BUNKER configurado no canal existente! 💜\\n• Painel: <#" + ids.panelChannelId + ">.\\n• Inscrições privadas para ADM: <#" + ids.reviewChannelId + ">.\\n• Nenhuma categoria pública foi criada.";
            }
          } catch (error) {
            message = error.message || "Não consegui configurar o BUNKER.";
          }
          await fetch("https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original", {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: message })
          });
        })());
        return accepted;
      }
      if (interaction.type === 2 && interaction.data?.name === "configurar-comunidade") {
        const accepted = json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil((async () => {
          let message;
          try {
            const guildId = interaction.guild_id;
            const actorId = interaction.member?.user?.id;
            const guildRes = await discord(env, "/guilds/" + guildId);
            const guild = guildRes.ok ? await guildRes.json() : null;
            if (guildId !== "1579525325849763842" || !guild || guild.owner_id !== actorId) {
              message = "Somente o dono do servidor pode organizar os canais e publicar o painel.";
            } else {
              const result = await setupCommunity(env, guildId);
              message = (result.hasMore ? "Lote concluído! 💜\\n• " : "Organização concluída! 💜\\n• ") + result.introCount + " introduções publicadas nesta etapa.\\n• Boas-vindas automáticas ativadas em <#" + result.welcomeChannelId + ">.\\n• Painel de certificação verificado em <#" + result.panelChannelId + ">.\\n• Nenhum conteúdo foi apagado." + (result.hasMore ? "\\nExecute /configurar-comunidade novamente para continuar com os próximos canais." : "\\nTodos os canais foram processados.");
            }
          } catch (error) {
            message = error.message || "Não consegui concluir a organização.";
          }
          await fetch("https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: message })
          });
        })());
        return accepted;
      }
      if (interaction.type === 3 && /^(approve|reject):/.test(interaction.data?.custom_id || "")) {
        const accepted = json({ type: 6 });
        ctx.waitUntil(processCertificationButton(interaction, env));
        return accepted;
      }
      if (interaction.type === 5 && interaction.data?.custom_id === "creator_verification_request") {
        // Confirma o envio do modal dentro do prazo do Discord e conclui o
        // encaminhamento da solicitação em segundo plano.
        const accepted = json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil((async () => {
          let payload;
          try {
            const result = await submitCreatorVerification(interaction, env);
            const resultBody = await result.json();
            payload = resultBody?.data || { content: "Não consegui concluir sua solicitação. Tente novamente." };
          } catch (error) {
            console.error("CAIPORAH Social: falha ao enviar verificação de criador", error?.stack || error?.message || String(error));
            payload = { content: "Ocorreu um erro ao encaminhar sua solicitação. A equipe foi notificada; tente novamente mais tarde." };
          }
          await fetch("https://discord.com/api/v10/webhooks/" + interaction.application_id + "/" + interaction.token + "/messages/@original", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
        })());
        return accepted;
      }
      const modalSubmission = interaction.type === 5 && interaction.data?.custom_id !== "creator_verification_request";
      const slowCommand = interaction.type === 2 && ["configurar-bunker-control", "configurar-conexao-viva", "configurar-verificacao-criadores", "configurar-fundador", "criar-os-brabos", "configurar-comunidade", "configurar-bunker", "fundador-auditar"].includes(interaction.data?.name);
      if (modalSubmission || slowCommand) {
        ctx.waitUntil(finishDeferredInteraction(interaction, env));
        return json({ type: 5, data: { flags: 64 } });
      }
      return await handleInteraction(interaction, env);
    } catch (error) {
      console.error("CAIPORAH interaction failed:", error?.stack || error?.message || String(error));
      return json({ type: 4, data: { content: "Ocorreu um erro interno. Avise a administração.", flags: 64 } });
    }
  }
};
