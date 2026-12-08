# CAIPORAH BOT

Base inicial do bot CAIPORAH para automação de solicitações e aprovação de membros.

## Arquitetura

Este projeto usa **Discord Interactions + Cloudflare Workers**. Assim, não precisa manter um processo Gateway ligado 24 horas nem depender de GitHub Actions como hospedagem permanente.

## Configuração necessária

1. Crie um Worker no Cloudflare e publique este projeto com Wrangler.
2. Configure os secrets do Worker:
   - `DISCORD_TOKEN`: token do bot (não compartilhe).
   - `DISCORD_PUBLIC_KEY`: chave pública da aplicação no Discord Developer Portal.
3. Configure as variáveis:
   - `GUILD_ID`: ID do servidor.
   - `SUPPORT_ROLE_ID`: cargo autorizado a aprovar/rejeitar.
   - `MEMBER_ROLE_ID`: cargo atribuído após aprovação.
   - `REVIEW_CHANNEL_ID`: canal privado da equipe para revisar solicitações.
4. Registre o comando de barra com `npm run register`.
5. Configure no Discord Developer Portal → General Information → Interactions Endpoint URL.

## Endpoint publicado

`https://caiporah-discord-auto.caiporah.workers.dev`

## Comandos

- `/solicitar`: abre o formulário de entrada. A equipe recebe botões para aprovar ou rejeitar; ao aprovar, o bot atribui o cargo configurado.

## Privacidade

O campo RG é opcional. Se decidir exigi-lo, restrinja o canal de revisão somente à equipe responsável, não publique dados pessoais em canais públicos e apague solicitações antigas. O bot não grava dados em banco de dados nem registra o conteúdo do formulário nos logs.

## Desenvolvimento

```bash
npm install
npm run register
npm run dev
```

O token nunca deve ser colocado no código, no repositório ou enviado pelo chat.
