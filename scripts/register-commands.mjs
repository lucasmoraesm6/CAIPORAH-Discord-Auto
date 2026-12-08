const token = process.env.DISCORD_TOKEN;
const appId = process.env.DISCORD_APP_ID;
const guildId = process.env.GUILD_ID;

if (!token || !appId || !guildId) {
  console.error("Defina DISCORD_TOKEN, DISCORD_APP_ID e GUILD_ID no ambiente.");
  process.exit(1);
}

const commands = [{
  name: "solicitar",
  description: "Preencher solicitação para entrar na comunidade CAIPORAH"
}, {
  name: "criar-os-brabos",
  description: "Criar a categoria Os Brabos com canais privados para membros"
}];

const response = await fetch(
  `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`,
  {
    method: "PUT",
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(commands)
  }
);

if (!response.ok) {
  console.error("Falha ao registrar comandos:", response.status, await response.text());
  process.exit(1);
}

console.log("Comando /solicitar registrado com sucesso.");
