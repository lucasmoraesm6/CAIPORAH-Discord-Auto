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

## Comandos principais

- `/solicitar`: abre a solicitação de certificação Brabos RP.
- `/criar-os-brabos`: repara e protege as permissões da categoria Brabos RP.
- `/configurar-comunidade`: organiza a comunidade e verifica o painel de certificação.
- `/configurar-verificacao-criadores`: configura o fluxo de selo de criador.
- `/configurar-bunker`: configura o recrutamento do BUNKER.
- `/configurar-bunker-control`: configura produção, estoque, cofre, encomendas e status.
- `/fundador-ajuda`, `/fundador-listar`, `/fundador-cargos`, `/fundador-canais`: ferramentas administrativas.
- `/fundador-status`: diagnóstico rápido de cargos, canais e comandos essenciais.
- `/fundador-auditar`: auditoria detalhada e correções seguras.

Os comandos administrativos do Fundador devem ser usados em `#comandos-fundador`. A exclusão automática de categorias foi desativada para evitar remoções acidentais.

## Validação

Execute `npm test` para verificar a sintaxe dos módulos antes da publicação.

## Privacidade

O campo RG é opcional. Se decidir exigi-lo, restrinja o canal de revisão somente à equipe responsável, não publique dados pessoais em canais públicos e apague solicitações antigas. O bot não grava dados em banco de dados nem registra o conteúdo do formulário nos logs.

## Desenvolvimento

```bash
npm install
npm run register
npm run dev
```

O token nunca deve ser colocado no código, no repositório ou enviado pelo chat.
