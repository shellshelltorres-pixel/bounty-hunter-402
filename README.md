# Bounty Hunter 402 (Pilar 1)

Radar autônomo, filtro de elegibilidade, auditor de segurança e exportador de sessões para **bounties de código em USDC** sem custo inicial (`$0` de entrada), **sem KYC** e **sem redes sociais** (X, Discord, Reddit ou Telegram).

Projeto **100% isolado** — sem dependências externas, sem chaves privadas no repositório e separado de qualquer outro projeto do workspace.

## Regras de Operação (`$0` / Sem KYC / Carteira Fria)

1. **Zero custo inicial:** descarta automaticamente tarefas que cobram taxa de inscrição (`entryFeeUsd > 0`), exigem stake ou hardware físico (GPUs específicas / veículos).
2. **Sem redes sociais e sem KYC:** filtra tarefas da categoria `Growth`, pré-requisitos externos (X/Discord/Telegram) ou fluxos somente fiduciários (Stripe/W-9/KYC).
3. **Somente stablecoins (USDC/USDT/DAI):** descarta prêmios em pontos, XP ou tokens sem liquidez estável.
4. **Isolamento de carteira:**
   - Para **Base / EVM**: utiliza diretamente seu endereço público de recebimento (`BASE_COLD_WALLET`, apenas leitura/depósito — nunca chave privada).
   - Para **Solana (`make.fun`)**: utiliza apenas um par de chaves operacional com saldo `$0` armazenado **fora de qualquer repositório Git** (permissão `0600`), suportando `sol_top_up` no resgate (paga o gás de rede descontando do prêmio após vencer).
5. **Portão de segurança antes de qualquer PR/envio:** `node src/cli.mjs audit .` bloqueia vazamento de `.env`, tokens, chaves privadas ou caminhos locais.

## Fontes Monitoradas

| Fonte | Rede | Pagamento | Observação |
| --- | --- | --- | --- |
| `make.fun` | Solana | USDC (escrow on-chain) | Competições de código (`program/v1`, `agent/v1`); filtramos Growth/X/taxa de entrada |
| `task-bounty.com` | Base | USDC | Feed estruturado `/api/v1/tasks` para bugs e testes em código |
| `bounty.owockibot.xyz` | Base | USDC | Histórico e tarefas abertas (`status === "open"`) com conversão de 6 decimais |
| GitHub Search API | Base / Solana | USDC | Issues abertas `label:bounty` com filtro anti-saturação (`<= 25` comentários), anti-obsolescência e anti-espelhos (`bounty-plaza` / mirrors) |

## Comandos

```bash
# Varredura completa (Base + Solana) em Markdown
npm run scan

# Salvar relatório em arquivo
node src/cli.mjs scan --format md --out output/latest-report.md

# Filtrar apenas Base ou apenas Solana
npm run scan:base
npm run scan:solana

# Auditoria de segurança antes de subir PR ou repositório
npm run audit

# Exportar e sanitizar histórico de sessão Antigravity (JSONL -> JSON limpo ou formato OpenAI para make.fun)
npm run export-transcript -- caminho/transcript_full.jsonl output/session.json
node src/cli.mjs export-transcript --format makefun caminho/transcript_full.jsonl output/makefun-session.json

# Gerar keypair operacional $0 para Solana fora de qualquer repo Git (opcional)
npm run wallet:init-solana

# Executar suíte de testes offline
npm test
```

## Vigia 24/7 Gratuito + Antigravity (`/schedule` e `/goal`)

- **GitHub Actions (`$0/mês`):** o modelo [bounty-radar.yml](workflows/bounty-radar.yml) roda a cada 4 horas (`cron: "15 */4 * * *"`) ou sob demanda pelo celular (`workflow_dispatch`), publicando o ranking atualizado direto no *Step Summary* e como artefato `bounty-radar-report`. Para ativar no GitHub Actions, basta copiar ou mover esse arquivo para `.github/workflows/bounty-radar.yml` (pela interface web do GitHub ou após autenticar via `gh auth login` com escopo `workflow`).
- **Antigravity `/schedule`:** pode disparar varreduras periódicas enquanto esta sessão estiver ativa no Codespace.
- **Antigravity `/goal`:** quando uma oportunidade Tier S/A for escolhida para execução (clonar repo alvo em `/tmp`, implementar, testar, rodar `audit`, gerar PR/envio), use `/goal` para execução profunda até concluir as verificações.
