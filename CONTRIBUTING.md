# Como registrar, contribuir e publicar

*English summary at the end.*

Este guia diz **onde cada coisa fica registrada** no PySQA Web e **como uma ideia vira deploy**. Vale para pessoas e para agentes (Claude).
Regras de código (como rodar, testar, adicionar uma métrica) estão no [`CLAUDE.md`](CLAUDE.md); o que é cada pasta, no [`PROJECT_MAP.md`](PROJECT_MAP.md).
A `main` guarda só o que faz o app funcionar e a sua documentação: planos, auditorias e notas de trabalho viram issues, não arquivos.

## Em um minuto

1. **Toda tarefa é uma issue.** Bug, número que não bate com a norma, ideia ou métrica nova: abra pelo formulário certo em
   *Issues → New issue*. Ela nasce com `status: triage`.
2. **Toda issue aceita tem uma fase** (um *milestone*) e aparece na página **Roadmap** do app.
3. **Toda mudança no código entra por pull request**, que diz `Closes #n`. O CI roda os testes.
4. **Merge na `main` = deploy.** O Render publica a `main` sozinho, só depois de os testes passarem.
5. **Versão nova = release.** Ao subir a versão, o GitHub cria a tag e a página de release com o texto do `CHANGELOG.md`.

## Onde fica o quê

| O quê | Onde | Quem atualiza |
|---|---|---|
| Uma tarefa (o que, por quê, critério de pronto, decisão) | Issue no GitHub | quem abre; a discussão fica nos comentários |
| A fase de uma tarefa | *Milestone* da issue | triagem |
| O plano público (o que cada módulo faz hoje e as fases) | Página **Roadmap** do app, conteúdo em `frontend/src/pages/Roadmap/roadmap.ts` | o PR que muda uma fase; o estado de cada tarefa vem ao vivo da issue |
| O que está sendo feito agora | PRs abertos e issues com `status: in-progress` (aparecem no topo do Roadmap) | quem começa a tarefa |
| A mudança de código | Pull request | o autor; o Henrique aprova o merge |
| O que mudou em cada versão | `CHANGELOG.md` | cada PR escreve em *Unreleased* |
| O que foi publicado | Tags `vX.Y.Z` e *Releases* no GitHub | automático (`.github/workflows/release.yml`) |
| O site no ar | Render, a partir da `main` | automático |
| Auditorias e planos antigos | fora da `main` desde 12/12/2026 (estão no histórico do git, links nas issues) | cada tarefa que saiu deles é uma issue |

## Rótulos (labels)

Cada issue leva **um tipo**, **uma área** e, depois da triagem, **uma prioridade**. O status só quando se aplica.

| Grupo | Rótulos |
|---|---|
| Tipo | `type: bug`, `type: feature`, `type: improvement`, `type: validation` (conferir números com norma ou ferramenta), `type: docs`, `type: maintenance`, `type: question` |
| Área | `area: post-processing`, `area: batch`, `area: system-analysis`, `area: data-acquisition`, `area: audio-preparation`, `area: documentation`, `area: backend-infra` |
| Prioridade | `priority: P0` (corrigir já), `P1` (próximo ciclo), `P2` (médio prazo), `P3` (ideia) |
| Status | `status: triage` (nova), `status: needs-decision` (precisa de decisão ou dados do Henrique), `status: in-progress` (alguém está fazendo), `status: blocked` (depende de outra) |
| Outros | `dependencies` (Dependabot), `duplicate`, `invalid`, `wontfix`, `good first issue`, `help wanted` |

## Fases (milestones)

As fases seguem a [auditoria de dezembro de 2026](https://github.com/henriquealende/PySQA-web/blob/ba0887e/AUDITORIA_2026-12.md#7-decisões-12122026-e-mapa-de-desenvolvimento). Concluídas: 0, 1, 2 e 2D + 3A
(versões 0.2.0 a 0.4.0). Abertas:

| Milestone | O que é |
|---|---|
| Fase 3B · Métricas de pesquisa | a próxima: binaural, audibilidade tonal, Aures, annoyance |
| Fase 3C · Teste de júri | começa por um rascunho revisado com o Henrique |
| IPM · Alinhamento com a tese | depende do código original, dos áudios e das respostas do autor |
| Preparação de áudios · Fases 6–7 | o que falta do plano do módulo |
| Contínuo · Validação e manutenção | sem data, entre as fases |
| Fase 4 · Depois da vitrine | quando o site deixar de ser só vitrine |

## Roadmap

A página **Roadmap** do app (menu lateral, acima de Documentação) é a vista pública do plano. O conteúdo está em
`frontend/src/pages/Roadmap/roadmap.ts`: cada item aponta para a sua issue, e a página lê do GitHub, ao vivo, se ela está aberta,
fechada, em andamento ou aguardando decisão. Quando uma fase termina, o PR que a fecha passa a fase para `done` com a versão e o número do
PR; uma fase nova entra com o seu milestone. `dev-tests/test_roadmap.js` confere o arquivo.

## O ciclo de uma tarefa

```
issue (status: triage) → triagem: tipo, área, prioridade, milestone
  → alguém começa: status: in-progress, branch próprio
  → pull request "Closes #n" + CHANGELOG (Unreleased) → CI verde
  → Henrique aprova o merge → Render faz o deploy → a issue fecha sozinha
  → (ao subir a versão) tag + release automáticos
```

## Regras para agentes (Claude) e para quem trabalha em paralelo

- **Antes de começar**, veja *Em andamento agora* no Roadmap (ou PRs abertos e issues `status: in-progress`). Se a tarefa já está lá, não comece outra vez.
- **Ao começar**, ponha `status: in-progress` na issue e comente o nome do branch. Ao terminar (PR aberto), o PR passa a representar o andamento; ao desistir, tire o rótulo.
- **Um branch por tarefa** (`claude/<assunto>` para agentes, `<nome>/<assunto>` para pessoas), saído da `main` atualizada.
- **Nada vai direto para a `main`.** Sempre PR, com o modelo preenchido; quem decide o merge é o Henrique.
- **Uma decisão que só o Henrique pode tomar** vira comentário na issue e o rótulo `status: needs-decision`; não se decide por ele.
- Tarefa nova descoberta no caminho vira issue nova (não se amplia o PR).

## Commits e branches

Mensagens no estilo já usado: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:` + o que muda, em inglês (o código e os comentários são em inglês;
a interface e a documentação, em PT e EN).

## Versões e releases

- Versionamento semântico, ainda em 0.x: **0.Y.0** para uma fase ou funcionalidade nova, **0.Y.Z** para correções.
- Uma versão nova sobe junto em `backend/version.py`, `frontend/package.json` e `package-lock.json` (`dev-tests/test_provenance.py` confere),
  com a seção `## [X.Y.Z] - data` no `CHANGELOG.md` (o CI falha sem ela) e a fase movida para `done` no Roadmap (`test_roadmap.js` confere).
- Quando o CI passa na `main` com uma versão sem tag, `.github/workflows/release.yml` cria a tag `vX.Y.Z` e a release com as notas do CHANGELOG.
  Para registrar uma versão antiga: *Actions → Release → Run workflow*, com a versão e o commit (0.2.0 = `7df3954`, 0.3.0 = `11855d5`).
- Resultado numérico que muda entre versões vai em *Results that change*: quem usa o PySQA em artigo precisa saber.

## Deploy (Render)

- **A `main` é o site no ar.** `render.yaml` publica cada commit da `main` **depois que os testes do GitHub passam** (`autoDeployTrigger: checksPass`).
- **Desfazer um deploy ruim:** no painel do Render, *Events → Rollback* para o deploy anterior (imediato); depois, um PR que reverte o merge.
- **Segredos** (SMTP, token e webhook do relatório de bugs) só no painel do Render, nunca no repositório.
- O disco do Render é efêmero: cada deploy apaga as sessões; o navegador recoloca os arquivos sozinho.

## Dependências

O Dependabot abre **um PR por mês** com as atualizações pequenas do frontend e das GitHub Actions. Versões maiores (Vite, Plotly) são feitas à mão
(issue #39). As bibliotecas Python que decidem os números ficam travadas e só mudam de propósito (ver `CLAUDE.md`).

---

## English summary

- **Every task is a GitHub issue** (use the forms: bug, result that differs from a reference, feature, new metric). Accepted issues get labels
  (type, area, priority, status) and a milestone (the phase), and appear on the app's **Roadmap** page, which reads their live state from GitHub.
- **Every change goes through a pull request** that says `Closes #n`, fills the template and adds a line to `CHANGELOG.md` under *Unreleased*.
  Before starting, check *Being worked on now* on the Roadmap; label the issue `status: in-progress` when you start.
- **Merging into `main` deploys** to Render, once the GitHub checks pass. Roll back from the Render dashboard.
- **A new version** (`backend/version.py`, `frontend/package.json`, a CHANGELOG section) is tagged and released automatically after CI passes on `main`.
