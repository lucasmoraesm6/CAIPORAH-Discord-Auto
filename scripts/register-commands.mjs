const token = process.env.DISCORD_TOKEN;
const appId = process.env.DISCORD_APP_ID;
const guildId = process.env.GUILD_ID;

if (!token || !appId || !guildId) {
  console.error("Defina DISCORD_TOKEN, DISCORD_APP_ID e GUILD_ID no ambiente.");
  process.exit(1);
}

const commands = [
  { name: "solicitar", description: "Preencher solicitação para entrar na comunidade CAIPORAH" },
  { name: "criar-os-brabos", description: "Reparar e proteger o acesso à categoria Brabos RP" },
  { name: "configurar-fundador", description: "Criar a categoria e o canal privado do Fundador" },
  { name: "configurar-comunidade", description: "Organizar canais, publicar introduções e painel de certificação" },
  { name: "configurar-verificacao-criadores", description: "Criar painel visual e canais de verificação de criadores" },
  { name: "configurar-bunker", description: "Criar painel e sistema de recrutamento do BUNKER" },
  { name: "configurar-bunker-control", description: "Configurar a central de produção e encomendas do BUNKER" },
  { name: "configurar-conexao-viva", description: "Instalar ou reparar o sistema de encontros e salas temporárias CAIPORAH" },
  { name: "fundador-ajuda", description: "Ver os comandos disponíveis na central do Fundador" },
  { name: "fundador-listar", description: "Listar todas as categorias e canais do servidor" },
  { name: "fundador-cargos", description: "Listar os cargos do servidor e seus IDs" },
  { name: "fundador-canais", description: "Ver um resumo da estrutura de canais" },
  { name: "fundador-auditar", description: "Auditar e corrigir problemas do servidor e enviar log privado ao Fundador" },
  { name: "fundador-status", description: "Verificar rapidamente os módulos e a estrutura essencial do CAIPORAH" },
  { name: "fundador-painel", description: "Instalar ou atualizar o painel visual permanente do Fundador" },
];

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

console.log("Comandos CAIPORAH registrados com sucesso.");
