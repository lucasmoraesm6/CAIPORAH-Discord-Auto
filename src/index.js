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
      title: "Solicitação de entrada",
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
          label: "RG (opcional, se exigido pela equipe)",
          component: {
            type: 4,
            custom_id: "rg",
            style: 1,
            min_length: 1,
            max_length: 30,
            required: false,
            placeholder: "Não informe se não for necessário"
          }
        }
      ]
    }
  };
}

function getField(data, id) {
  for (const row of data.components || []) {
    const component = row.component || row;
    if (component.custom_id === id) return component.value || "";
  }
  return "";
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
  if (!memberRole || !staffRole) throw new Error('Preciso dos cargos "Membro" e "Staff".');

  const categoryName = "Os Brabos";
  const existing = await discord(env, `/guilds/${guildId}/channels`);
  if (!existing.ok) throw new Error("Não consegui consultar os canais.");
  const channels = await existing.json();
  if (channels.some((c) => c.name.toLowerCase() === categoryName.toLowerCase() && c.type === 4)) {
    throw new Error('A categoria "Os Brabos" já existe.');
  }

  const overwrites = [
    { id: guildId, type: 0, deny: "1024" },
    { id: memberRole.id, type: 0, allow: "1024" },
    { id: staffRole.id, type: 0, allow: "1024" }
  ];
  const categoryResponse = await discord(env, `/guilds/${guildId}/channels`, {
    method: "POST",
    body: JSON.stringify({ name: categoryName, type: 4, permission_overwrites: overwrites })
  });
  if (!categoryResponse.ok) throw new Error("Falha ao criar a categoria. Confira se o bot tem Gerenciar Canais.");
  const category = await categoryResponse.json();

  const channelSpecs = [
    { name: "bate-papo", type: 0, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, allow: "68608" },
      { id: staffRole.id, type: 0, allow: "68608" }
    ]},
    { name: "midia-e-clipes", type: 0, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, allow: "68608" },
      { id: staffRole.id, type: 0, allow: "68608" }
    ]},
    { name: "sala-dos-brabos", type: 2, permission_overwrites: [
      { id: guildId, type: 0, deny: "1024" },
      { id: memberRole.id, type: 0, allow: "1049600" },
      { id: staffRole.id, type: 0, allow: "1049600" }
    ]}
  ];
  for (const spec of channelSpecs) {
    const response = await discord(env, `/guilds/${guildId}/channels`, {
      method: "POST",
      body: JSON.stringify({ ...spec, parent_id: category.id })
    });
    if (!response.ok) throw new Error(`Categoria criada, mas falhou ao criar o canal ${spec.name}.`);
  }
  return category.id;
}

async function handleInteraction(interaction, env) {
  if (interaction.type === 1) return json({ type: 1 });


  if (interaction.type === 2 && interaction.data.name === "criar-os-brabos") {
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id;
    if (guildId !== "1579525325849763842" || !actorId || !(await hasSupportRole(env, guildId, actorId))) {
      return json({ type: 4, data: { content: "Somente o dono do servidor ou a Staff pode executar este comando.", flags: 64 } });
    }
    try {
      await createBrabosCategory(env, guildId);
      return json({ type: 4, data: { content: 'Categoria **Os Brabos** criada com os canais **#bate-papo**, **#midia-e-clipes** e **Sala dos Brabos**. Acesso liberado somente para **Membro** e **Staff**. 💜', flags: 64 } });
    } catch (error) {
      return json({ type: 4, data: { content: error.message || "Não consegui criar a categoria.", flags: 64 } });
    }
  }

  if (interaction.type === 2 && interaction.data.name === "solicitar") {
    return json(modalResponse());
  }

  if (interaction.type === 5 && interaction.data.custom_id === "member_request") {
    const nickname = getField(interaction.data, "nickname").trim();
    const rg = getField(interaction.data, "rg").trim();
    const user = interaction.member?.user || interaction.user;
    const guildId = interaction.guild_id;

    if (!nickname || !user || !guildId || guildId !== "1579525325849763842") {
      return json({ type: 4, data: { content: "Não foi possível validar sua solicitação.", flags: 64 } });
    }

    const message = {
      embeds: [{
        title: "Nova solicitação de entrada",
        color: 0x8B5CF6,
        fields: [
          { name: "Membro", value: `<@${user.id}> (${user.id})` },
          { name: "Nick", value: nickname },
          ...(rg ? [{ name: "RG informado", value: rg }] : [])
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

    const sent = await discord(env, `/channels/1579907343867453453/messages`, {
      method: "POST",
      body: JSON.stringify(message)
    });

    if (!sent.ok) {
      return json({ type: 4, data: { content: "Não consegui enviar sua solicitação. Avise a equipe.", flags: 64 } });
    }

    return json({ type: 4, data: { content: "Solicitação enviada! Aguarde a análise da equipe. 💜", flags: 64 } });
  }

  if (interaction.type === 3 && interaction.data.custom_id?.includes(":")) {
    const [action, targetUserId] = interaction.data.custom_id.split(":");
    const guildId = interaction.guild_id;
    const actorId = interaction.member?.user?.id;

    if (!["approve", "reject"].includes(action) || guildId !== "1579525325849763842" || !actorId) {
      return json({ type: 4, data: { content: "Ação inválida.", flags: 64 } });
    }

    if (!(await hasSupportRole(env, guildId, actorId))) {
      return json({ type: 4, data: { content: "Você não tem permissão para revisar solicitações.", flags: 64 } });
    }

    if (action === "approve") {
      const roleResponse = await discord(
        env,
        `/guilds/${guildId}/members/${targetUserId}/roles/${await getRoleIdByName(env, guildId, "Membro")}`,
        { method: "PUT" }
      );
      if (!roleResponse.ok) {
        return json({ type: 4, data: { content: "Falha ao atribuir o cargo. Confira as permissões e a hierarquia do bot.", flags: 64 } });
      }
    }

    const label = action === "approve" ? "Aprovada" : "Rejeitada";
    return json({
      type: 7,
      data: {
        embeds: [{
          title: `Solicitação ${label.toLowerCase()}`,
          description: `Solicitação de <@${targetUserId}> ${action === "approve" ? "aprovada" : "rejeitada"} por <@${actorId}>.`,
          color: action === "approve" ? 0x22C55E : 0xEF4444
        }],
        components: []
      }
    });
  }

  return json({ type: 4, data: { content: "Comando não reconhecido.", flags: 64 } });
}

export default {
  async fetch(request, env) {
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
      return await handleInteraction(JSON.parse(body), env);
    } catch {
      return json({ type: 4, data: { content: "Ocorreu um erro interno. Avise a administração.", flags: 64 } });
    }
  }
};
