import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import { BradleyTerryDemo, HeadphoneCheckDemo, SessionDemo, TriadDemo } from './juryDemos'
import AccountNote from '../../components/account/AccountNote'

export default function JuryDoc() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Teste de júri</h1>
        <P>
          Um teste de júri pergunta a pessoas o que elas percebem: qual de dois sons incomoda mais, que nota dariam a um som, como o descreveriam. O PySQA monta
          o teste com os estímulos que você já preparou, aplica-o a um avaliador de cada vez no computador do laboratório e entrega a análise pronta.
        </P>
        <Callout kind="info" title="Tudo fica no navegador">
          O teste, os sons e as respostas não vão para o servidor. Ficam guardados neste navegador, neste computador, até você exportá-los. Por isso o teste é
          aplicado no laboratório, num computador só, e não pela internet.
        </Callout>
        <AccountNote body="gate.doc.jury" />
      </header>

      <Section id="visao-geral" title="Visão geral">
        <P>A página <K>Teste de júri</K>, no menu abaixo da Preparação de áudios, tem três abas:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Montar:</strong> estímulos, método e pergunta, ordem, sessão (treino, pausas, termo de consentimento, perguntas ao participante) e reprodução.</li>
          <li><strong>Aplicar:</strong> o código do avaliador e o botão <K>Iniciar</K>, que abre o teste em tela cheia, sem o menu do app.</li>
          <li><strong>Resultados:</strong> a escala de cada som, a consistência de cada avaliador, a concordância do grupo e a exportação em XLSX e CSV.</li>
        </ol>
        <P>
          No alto da página ficam os testes salvos neste navegador, <K>Novo teste</K>, <K>Abrir .pysqa-teste</K> e <K>Salvar .pysqa-teste</K>. O arquivo
          .pysqa-teste leva o roteiro e os próprios sons: aberto em outro computador, aplica exatamente o mesmo teste. As respostas não vão no arquivo.
        </P>
      </Section>

      <Section id="montar" title="Montar o teste">
        <P>
          <strong>Estímulos.</strong> Escolha arquivos da lista do Pós-processamento (inclusive o que a Preparação de áudios gerou) ou WAV/FLAC do computador.
          Os sons tocam <strong>como estão</strong>, sem normalização: o nível de cada arquivo é o que o avaliador ouve. A tabela mostra a duração, o RMS em dBFS e,
          com a calibração da reprodução, o nível na orelha. A página avisa quando as durações ou os níveis diferem muito, quando um som chega a 0 dBFS, quando as
          taxas de amostragem (lidas do cabeçalho do arquivo, não da reprodução, que o navegador reamostra) não são iguais e quando o som mais forte passa de
          85 dB(A) na orelha; acima de 100 dB(A) a página pede uma confirmação antes de cada sessão. O avaliador vê só <K>Som 1</K>, <K>Som 2</K>..., nunca o nome do arquivo.
        </P>
        <P>
          <strong>Ordem.</strong> A ordem dos ensaios é sorteada para cada avaliador, com uma semente que vai para a exportação (a mesma semente refaz a mesma
          ordem). Nas comparações pareadas, o som que toca primeiro (A) é sorteado; com <K>Cada par nas duas ordens</K>, cada par aparece como A-B e como B-A. Nas
          escalas, cada som aparece uma, duas ou três vezes. Quando dá para evitar, o mesmo par ou o mesmo som nunca aparece duas vezes seguidas.
        </P>
        <P>
          <strong>Reprodução.</strong> Informe o nível na orelha de um seno a 0 dBFS no seu equipamento: é o mesmo número da etapa <K>Nível</K> da Preparação de
          áudios. Com ele, o nível de cada som na orelha é
        </P>
        <Eq n={1} where={<>onde L<sub>FS</sub> é o nível do seno a 0 dBFS (dB SPL) e RMS<sub>dBFS</sub> é o RMS do canal mais forte do som, em dB re fundo de escala (um seno a 0 dBFS tem RMS de −3,01 dBFS).</>}>
          L<sub>orelha</sub> = L<sub>FS</sub> + RMS<sub>dBFS</sub> + 3,01 dB
        </Eq>
        <P>Sem esse número o teste roda do mesmo jeito, mas o nível na orelha fica de fora dos resultados. Ajuste o volume do computador uma vez, na calibração, e não mexa mais.</P>
        <P>
          O campo <K>Fone</K> sugere os fones que a Preparação de áudios conhece (a biblioteca de medições e os arquivos que você carregou), e um botão copia o fone
          escolhido lá. Também dá para digitar outro modelo. O nome vai para os metadados da exportação.
        </P>
        <P>
          <strong>Um teste com respostas fica travado.</strong> Mudar um estímulo ou a pergunta depois que alguém respondeu misturaria resultados diferentes. Para
          mudar algo, use <K>Copiar para editar</K>: a cópia é um teste novo, sem respostas.
        </P>
      </Section>

      <Section id="metodos" title="Os três métodos">
        <Table
          head={['Método', 'O avaliador', 'Resultado', 'Quando usar']}
          widths={['20%', '28%', '30%', '22%']}
          rows={[
            ['Comparação pareada', 'ouve dois sons (A e B) e escolhe um: "Qual é mais incômodo?"', 'escala de Bradley–Terry, ζ de cada avaliador, u do grupo', 'até uns 10 sons (n sons = n(n−1)/2 pares)'],
            ['Escala de incômodo', 'ouve um som e dá uma nota de 0 a 10', 'média, desvio e intervalo de 95 % por som; W do grupo', 'muitos sons, teste rápido'],
            ['Diferencial semântico', 'ouve um som e marca, em pares de adjetivos opostos, um ponto de 1 a 7', 'perfil médio de cada som em cada par; W por par', 'entender por que um som incomoda'],
          ]}
        />
        <P>
          A pergunta padrão é de incômodo, coerente com o SIL e com os modelos de incômodo do Lote; a pareada oferece também preferência e agradabilidade. A
          escala de 0 a 10 é inspirada na escala numérica da ISO/TS 15666 <Cite ids={['iso15666']} /> (feita para levantamentos de incômodo de longo prazo, não para estímulos de laboratório), com os extremos editáveis ("nada" e "extremamente"). O diferencial
          semântico <Cite ids={['osgood1957']} /> vem com cinco pares (silencioso–ruidoso, suave–áspero, grave–agudo, constante–flutuante, agradável–desagradável),
          que você pode trocar.
        </P>
      </Section>

      <Section id="aplicar" title="Aplicar">
        <P>Na aba Aplicar, digite o código do avaliador (P01, P02... é sugerido) e clique em <K>Iniciar</K>. O avaliador passa por:</P>
        <Figure n={1} title="O caminho do avaliador, passo a passo. Anime ou clique numa etapa."
          source={<>PySQA.</>}
          note="Os passos opcionais só aparecem se o pesquisador os ligar.">
          <SessionDemo />
        </Figure>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Termo de consentimento</strong>, com o texto que você escreveu. Só continua quem concorda.</li>
          <li><strong>Perguntas opcionais:</strong> faixa de idade e problema auditivo conhecido, se o teste pedir. Nada de nome ou contato.</li>
          <li>
            <strong>Som de referência:</strong> um tom de 1 kHz tão forte, em dB(A), quanto o som mais forte do teste (nunca acima de −3 dBFS). É o máximo que o teste
            pede ao ouvido, então é a hora de avisar se incomoda. Com a calibração, a tela diz ao pesquisador o nível desse tom na orelha.
          </li>
          <li>
            <strong>Checagem do fone</strong> <Cite ids={['woods2017']} />: seis rodadas de três tons de 200 Hz (com o pico do som de referência), um 6 dB mais fraco e outro com os canais em
            oposição de fase. No fone, o mais fraco é o mais fraco; em caixas de som, o de fase invertida se cancela no ar e parece o mais fraco. Cinco acertos
            passam. Todas as tentativas são registradas (uma repetição não apaga a reprovação: Resultados mostra, por exemplo, <K>0/6 → 5/6</K>) e, se não
            passar, a tela pede para chamar o pesquisador; não exclui ninguém.
          </li>
          <li>
            <strong>Ouvir todos os sons</strong> (opção do passo 4, ligada nos testes novos): o avaliador ouve cada som uma vez, em ordem sorteada, com a pergunta
            na tela e sem responder. Assim conhece a faixa inteira antes da primeira resposta. Os números que aparecem são a posição no sorteio, não o som.
          </li>
          <li><strong>Treino:</strong> os ensaios de treino (de 0 a 5) não contam. Os sons do treino são sorteados sem repetir enquanto houver sons novos.</li>
          <li>
            <strong>Ensaios.</strong> Na pareada, a resposta só libera depois que A e B tocaram até o fim (as teclas A e B também tocam). Nas escalas, o som toca
            sozinho e pode ser repetido. O tempo de resposta é contado a partir do momento em que a resposta fica liberada. Há uma pausa a cada N ensaios, se você pedir.
          </li>
          <li><strong>Fim:</strong> "Obrigado". As respostas são salvas a cada ensaio; um teste interrompido aparece como incompleto e pode ser continuado.
            Se o navegador recusar a gravação (armazenamento cheio ou bloqueado), um aviso aparece na própria tela do avaliador com o botão
            <K>Baixar respostas</K>; ao fechar com a gravação ainda falhando, as respostas são baixadas automaticamente num <K>.pysqa-respostas</K>.
            Embaixo do agradecimento, em letra menor, uma linha para o pesquisador confirma que as respostas foram salvas e oferece <K>Próximo avaliador</K>
            (volta para Aplicar com o código seguinte) e <K>Ver resultados</K>; ao fechar, um aviso confirma a sessão salva e quantos ensaios ela tem.
            Com um <K>Código do pesquisador</K> definido na montagem (passo 4), toda saída da tela do avaliador (<K>Parar</K>, <K>Fechar</K>,
            <K>Próximo avaliador</K>, <K>Ver resultados</K>) pede esse código, para que o avaliador não abra os resultados por engano. Ele evita enganos,
            não é proteção: fica no teste e no arquivo <K>.pysqa-teste</K> sem cifra.</li>
        </ol>
        <Figure n={2} title="Por que a checagem do fone funciona. Troque a saída e veja qual tom parece o mais fraco."
          source={<>Adaptado de <Cite ids={['woods2017']} />.</>}
          note="Alturas das barras: nível percebido, esquemático.">
          <HeadphoneCheckDemo />
        </Figure>
      </Section>

      <Section id="resultados" title="Resultados e estatística">
        <h3 className="text-base font-semibold text-fg">Comparação pareada</h3>
        <P>
          O modelo de Bradley–Terry <Cite ids={['bradley1952']} /> dá a cada som i uma força p<sub>i</sub> tal que a probabilidade de i ser escolhido contra j é
        </P>
        <Eq n={2} where={<>com Σ p<sub>i</sub> = 1. As forças são estimadas por máxima verossimilhança com todas as escolhas dos avaliadores na análise, pelo algoritmo MM de Hunter <Cite ids={['hunter2004']} />.</>}>
          P(i &gt; j) = p<sub>i</sub> / (p<sub>i</sub> + p<sub>j</sub>)
        </Eq>
        <Figure n={3} title="O modelo de Bradley–Terry: as forças de dois sons viram uma probabilidade de escolha."
          source={<>PySQA (Equação 2 nesta página); modelo de <Cite ids={['bradley1952']} />.</>}
          note="Só a razão entre as forças importa: 6 contra 3 dá o mesmo que 2 contra 1.">
          <BradleyTerryDemo />
        </Figure>
        <P>
          O intervalo de 95 % de cada p<sub>i</sub> vem de 1000 reamostras dos avaliadores, com reposição (bootstrap percentil <Cite ids={['efron1993']} />); ele
          precisa de pelo menos 3 avaliadores e mede a variação entre pessoas, não só entre escolhas. Com poucos avaliadores o bootstrap percentil é
          estreito demais: em simulação, o intervalo "95 %" cobre o valor verdadeiro em cerca de 70–80 % das vezes com 3 avaliadores e 80–86 % com 5.
          Com 10 avaliadores ainda cobre só 85–89 %; com 20 a 30, 92–93 %. Abaixo de 20 avaliadores a coluna aparece como <K>IC ≈95 % (indicativo)</K>, com
          um aviso. Quando todos os avaliadores escolhem igual num par, as reamostras não variam: esses sons ficam sem intervalo (—), com um aviso, em vez de
          um intervalo de largura zero.
        </P>
        <P>
          Quando um som vence (ou perde) todas as comparações em que entrou, a estimativa de máxima verossimilhança não existe <Cite ids={['hunter2004']} />: o
          p<sub>i</sub> iria para 1 (ou 0) conforme as iterações. A página detecta isso (o grafo das vitórias não é fortemente conexo), avisa e soma meia
          vitória a cada lado de cada par comparado antes de estimar; a estimativa e o bootstrap usam o mesmo estimador, e todos os sons ficam com p<sub>i</sub> &gt; 0
          (também no Lote). Grupos de sons nunca comparados entre si (sessões incompletas) também são avisados.
        </P>
        <P>
          A <strong>consistência de cada avaliador</strong> é o coeficiente ζ de Kendall <Cite ids={['kendall1940']} />, calculado na primeira apresentação de cada par.
          Uma tríade circular é uma escolha do tipo A &gt; B, B &gt; C e C &gt; A. Com a<sub>i</sub> o número de vezes que o som i foi escolhido e n sons:
        </P>
        <Eq n={3} where={<>c<sub>máx</sub> = (n³ − n)/24 para n ímpar e (n³ − 4n)/24 para n par. ζ = 1: nenhuma tríade circular; ζ = 0: o máximo possível.</>}>
          c = n(n − 1)(2n − 1)/12 − ½ Σ a<sub>i</sub>² ,&nbsp;&nbsp; ζ = 1 − c / c<sub>máx</sub>
        </Eq>
        <Figure n={4} title="A tríade circular. Troque as escolhas e veja quando elas se contradizem."
          source={<>Segundo <Cite ids={['kendall1940']} />.</>}
          note="Com mais sons, ζ compara o número de tríades circulares com o máximo possível.">
          <TriadDemo />
        </Figure>
        <P>
          ζ sozinho não separa quem escolhe ao acaso de quem é consistente quando há poucos sons: um avaliador que escolhe ao acaso não faz nenhuma
          tríade circular em 75 % das vezes com 3 sons, 38 % com 4 e 12 % com 5. Por isso a tabela mostra também <K>p (acaso)</K>, a probabilidade de quem escolhe
          ao acaso ter tão poucas tríades circulares (teste de Kendall e Babington Smith <Cite ids={['kendall1940']} />; distribuição por simulação de 20 000
          avaliadores aleatórios, conferida com a enumeração exata até 7 sons). A partir de 6 sons, um avaliador com p acima de 0,10 também é sinalizado;
          com menos de 6 sons a página avisa que a consistência não pode ser verificada.
          Avaliadores com ζ abaixo de 0,5 (ou p acima de 0,10) são <strong>sinalizados</strong>, não excluídos: você decide. <K>Tirar os sinalizados</K> refaz a análise sem eles, e cada
          avaliador tem a sua caixa <K>Na análise</K>. Com <K>Cada par nas duas ordens</K>, a tabela mostra também a parcela de pares respondidos igual nas duas vezes,
          e a coluna <K>Escolhas do primeiro som (A)</K> mostra se alguém tende a escolher sempre o mesmo lado (0,5 = sem tendência),
          com um teste binomial exato contra 0,5: abaixo de p = 0,05 o valor aparece ao lado. A linha embaixo da escala faz o mesmo com todas as escolhas do grupo.
        </P>
        <P>A <strong>concordância do grupo</strong> é o u de Kendall <Cite ids={['kendall1940']} /> sobre a primeira apresentação de cada par, com m avaliadores e a<sub>ij</sub> o número de avaliadores que preferiram i a j:</P>
        <Eq n={4} where={<>u = 1: todos escolheram igual; o mínimo é −1/(m − 1) para m par e −1/m para m ímpar.</>}>
          u = 2 Σ<sub>i≠j</sub> C(a<sub>ij</sub>, 2) / [ C(m, 2) · C(n, 2) ] − 1
        </Eq>
        <P>
          O <strong>p de u</strong> é a probabilidade de uma concordância igual ou maior se todos escolhessem ao acaso (teste de Kendall e Babington Smith
          <Cite ids={['kendall1940']} />). Ele é exato, pela distribuição de Σ C(a<sub>ij</sub>, 2); com muitos avaliadores e muitos sons usa a aproximação por χ². Um p pequeno
          diz que o grupo não escolheu ao acaso, não que concorda muito: isso é o próprio u.
        </P>

        <h3 className="text-base font-semibold text-fg mt-2">Escala e diferencial semântico</h3>
        <P>
          Para cada som, primeiro a média de cada avaliador (sobre as repetições), depois a média, o desvio e o intervalo de 95 % de Student entre avaliadores.
          A concordância é o W de Kendall <Cite ids={['kendall1939']} />, com a correção de empates, sobre os avaliadores que avaliaram todos os sons:
        </P>
        <Eq n={5} where={<>R<sub>i</sub> é a soma dos postos do som i, S = Σ (R<sub>i</sub> − R̄)², e T<sub>j</sub> = Σ (t³ − t) sobre os grupos de t notas empatadas do avaliador j. W vai de 0 (nenhuma concordância) a 1.</>}>
          W = 12 S / [ m²(n³ − n) − m Σ T<sub>j</sub> ]
        </Eq>
        <P>
          O <strong>teste de Friedman</strong> <Cite ids={['friedman1937']} /> usa o mesmo W: χ² = m (n − 1) W, com n − 1 graus de liberdade e m avaliadores que deram nota a todos os sons. Um p
          abaixo de 0,05 diz que os sons receberam notas diferentes; ele não diz quais pares diferem. Com poucos avaliadores a aproximação é conservadora.
          O intervalo de Student não conhece os limites da escala; quando passa deles, é cortado no fim da escala e marcado com *.
        </P>
        <P>Com repetições, cada avaliador tem a diferença média entre as notas dadas ao mesmo som. As fórmulas são conferidas contra o scipy em <K>dev-tests/test_jury.js</K>.</P>
        <P>
          Para relacionar as notas com as métricas, leve-as ao <K>Lote</K>: o painel <K>Júri e regressão</K> lê este teste, casa cada som com o seu arquivo, ajusta a regressão
          das notas sobre as métricas escolhidas e salva a equação como modelo próprio (veja Pós-processamento, seção “Júri e regressão”).
        </P>
      </Section>

      <Section id="dados" title="Dados, ética e arquivos">
        <UL>
          <li>O avaliador é identificado só pelo código. O termo de consentimento e as perguntas são textos seus; o PySQA não pede mais nada.</li>
          <li>Um teste com pessoas pede a aprovação do comitê de ética da sua instituição (no Brasil, o CEP), e a guarda dos dados segue a LGPD. Isso é responsabilidade do pesquisador.</li>
          <li>
            As respostas ficam no navegador deste computador (IndexedDB); a página pede ao navegador armazenamento persistente e avisa quando ele não foi
            concedido. Limpar os dados do navegador as apaga: ao fim de cada sessão use <K>Salvar respostas</K> (arquivo <K>.pysqa-respostas</K>), que
            <K>Abrir respostas</K> lê de novo aqui ou em outro computador com o mesmo teste, juntando as sessões. O arquivo só é aceito por um teste igual:
            mesmos sons na mesma ordem, mesma pergunta, mesmos extremos da escala, mesmos adjetivos e o mesmo desenho (cada par nas duas ordens, número de
            apresentações); uma cópia editada com os sons reordenados é recusada, mesmo que tenha o mesmo identificador. O botão aparece também num teste
            ainda sem respostas, que é o caso de outro computador. Aberto numa cópia do teste, o arquivo dá às sessões identificadores próprios: o teste
            original fica com as suas. Se o mesmo código de avaliador aparecer em duas sessões (dois computadores que começaram em P01), a página avisa e
            as exportações trazem a coluna <K>Sessão</K>, que separa as pessoas.
          </li>
          <li>As exclusões de avaliadores (caixa <K>Na análise</K>) ficam guardadas com as respostas e valem nos Resultados, nas exportações e no Lote.</li>
          <li>
            <strong>XLSX</strong> (feito no navegador): abas Resultados, Matriz de escolhas (pareada), Avaliadores, Respostas (uma linha por resposta, com o tempo) e
            Metadata (versão do PySQA, data, método, pergunta, sons com níveis, calibração, fone, semente de cada avaliador, termo). <strong>CSV</strong>: as
            respostas, com os metadados em linhas iniciadas por <K>#</K>. As duas exportações levam todas as sessões, inclusive as incompletas, com a situação de cada uma.
          </li>
        </UL>
      </Section>

      <Section id="limites" title="Limites desta versão">
        <UL>
          <li>Só no laboratório: um computador, um avaliador por vez. Coleta pela internet pediria servidor com banco de dados, contas e política de dados.</li>
          <li>Sem multiestímulo (tipo MUSHRA), métodos adaptativos, análise de componentes principais ou ANOVA de medidas repetidas.</li>
          <li>O nível na orelha depende de o volume do computador ficar como na calibração; o PySQA não consegue ler o volume do sistema.</li>
          <li>Um arquivo <K>.pysqa-teste</K> é conferido campo a campo ao abrir; um teste corrompido no navegador é nomeado e não impede abrir os outros.</li>
        </UL>
      </Section>

      <Section id="referencias" title="Referências">
        <Bibliography />
      </Section>
    </article>
  )
}
