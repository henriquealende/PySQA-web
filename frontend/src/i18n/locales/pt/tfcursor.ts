// Cursores tempo-frequência do espectrograma (issue #55): components/plot/TfCursorBar.tsx.
export default {
  'tfc.title': 'Cursores',
  'tfc.place': 'Próximo clique no espectrograma coloca o cursor {n}',
  'tfc.empty': 'clique no gráfico',
  'tfc.outside': 'fora deste arquivo',
  'tfc.hint': 'Clique no espectrograma para marcar um ponto; o segundo clique marca o cursor 2.',
  'tfc.oct': 'oit.',
  'tfc.clear': 'Remover os cursores',
  'tfc.file': 'Arquivo',
  'tfc.tip': 'Cada clique marca um cursor, alternando entre 1 e 2 (os botões escolhem qual vem a seguir). O cursor lê a célula do espectrograma: instante e frequência do centro da célula e o nível dela, na unidade do gráfico. Δ é o cursor 2 menos o cursor 1 (tempo, frequência, intervalo em oitavas e nível). Com arquivos comparados, os cursores ficam no mesmo instante e frequência ao trocar de arquivo, e a tabela mostra o nível de cada arquivo nesses pontos (cada um com o seu trecho e calibração).',
}
