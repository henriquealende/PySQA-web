<!-- Título: o que muda, em uma frase. Comece com feat:, fix:, docs:, test:, chore: ou refactor:. -->

## O que muda
<!-- Para quem usa o app: o que fica diferente, por módulo. -->

Fecha / Closes #

## Números que mudam
<!-- Algum resultado (métrica, vista, export) muda em relação à versão no ar? Quais, quanto e por quê. Escreva "nenhum" se for o caso. -->

## Verificação
- [ ] `bash dev-tests/run_all.sh` passa (o CI roda)
- [ ] `npm run typecheck` com 0 erros e `npm run build` ok (o CI roda)
- [ ] Testado no navegador (diga o que foi visto; capturas de tela se a interface mudou)
- [ ] `frontend/src/pages/Docs/validation.json` regenerado, se uma métrica, um filtro ou uma biblioteca mudou

## Documentação e registro
- [ ] Interface e Documentação em PT **e** EN
- [ ] `README.md` (tabela de métricas e checklist) e `PROJECT_MAP.md`, se a estrutura mudou
- [ ] Roadmap (`frontend/src/pages/Roadmap/roadmap.ts`), se uma fase ou tarefa mudou
- [ ] `CHANGELOG.md` (seção *Unreleased*, ou a da nova versão)
- [ ] Versão nova? `backend/version.py`, `frontend/package.json` e `package-lock.json` juntos

## Para o Henrique decidir
<!-- O que precisa da sua aprovação antes ou depois do merge. Lembre: merge na main = deploy no Render. -->
