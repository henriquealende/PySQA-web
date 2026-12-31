import AccountNote from '../../components/account/AccountNote'
import { Link } from 'react-router'
import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import {
  BodeCoherenceChart, EstimatorsChart, HalfPowerDemo, ImpactWindowsDemo, ModesCheckTable, ModesFoundChart, NyquistModeChart, ResolutionDemo,
} from './saDemos'
import { ModeShapeDemo, StabilizationDemo } from './mdofDemos'

export default function SystemAnalysisDoc() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Análise de sistemas</h1>
        <P>
          A Análise de sistemas responde à pergunta: <em>“se eu empurro este sistema, como ele responde?”</em> A partir de uma medição de entrada (uma força, um
          sinal de excitação) e de uma ou mais respostas (aceleração, pressão sonora), ela calcula a <strong>função de resposta em frequência</strong> (FRF), mostra
          os diagramas de Bode, mede a qualidade da medição pela coerência e encontra os <strong>modos</strong> do sistema, com suas frequências naturais e seu amortecimento.
        </P>
        <Callout kind="tip" title="Como ler esta página">
          Cada recurso tem o que ele é, como o PySQA calcula e o que observar. Os gráficos usam um sistema simulado de três modos com valores conhecidos (87,3; 213,6 e 390,2 Hz),
          de modo que você pode ver quanto o PySQA acerta. As referências estão em ABNT ao final.
        </Callout>
      </header>

      <Section id="visao-geral" title="Visão geral">
        <P>O caminho típico:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Carregar</strong> os registros (UFF, WAV ou CSV).</li>
          <li><strong>Indicar</strong> qual canal é a <em>entrada</em> (a excitação) e quais são as <em>saídas</em> (as respostas).</li>
          <li><strong>Escolher</strong> o estimador, o tipo de média (contínuo ou impacto) e o comprimento do bloco. O cálculo roda sozinho a cada mudança.</li>
          <li><strong>Examinar</strong> o Bode, a coerência, as partes real e imaginária, o Nyquist e os modos.</li>
          <li><strong>Exportar</strong> a FRF e a tabela de modos em CSV.</li>
        </ol>
      </Section>

      <Section id="mapa" title="Mapa de recursos">
        <Table
          head={['Recurso', 'O que faz', 'Opções']}
          widths={['22%', '50%', '28%']}
          rows={[
            ['Arquivos', 'Lê registros no tempo e FRFs já prontas', 'UFF (dataset 58), WAV, CSV'],
            ['Canais', 'Define as entradas (forças) e as saídas; várias entradas usam H1 de múltiplas entradas', 'Marcação na tabela de canais'],
            ['Estimador', 'Como a FRF é calculada', 'H1, H2, Hv'],
            ['Média', 'Como as médias são formadas', 'Aleatório / contínuo (Welch); Impacto (martelo)'],
            ['Comprimento do bloco', 'Tamanho de cada bloco da FFT', '512 a 65 536 amostras'],
            ['Sobreposição / Janela', 'Sobreposição e janela dos blocos', '0 a 75 %; Hann, Hamming, Blackman, flat-top, retangular'],
            ['Impacto', 'Detecção dos golpes e janelas', 'Nível de disparo, Pré-disparo, Janela de força, Janela exponencial'],
            ['Grandeza da resposta', 'Converte aceleração, velocidade e deslocamento', 'Acelerância, mobilidade, receptância'],
            ['Faixa de frequência', 'Faixa mostrada e analisada', 'De… até…; desenrolar a fase'],
            ['Vistas', 'Formas de ver a FRF', 'Bode, Real / Imag, Nyquist, Modos'],
            ['Modos', 'Detecção de modos e amortecimento', 'Proeminência, espaçamento, método'],
            ['Modal (MDOF)', 'Ajusta todos os modos de uma vez (pLSCF), com formas modais, MPC e MAC', 'Ordem máxima, faixa, banda e ordem automáticas'],
            ['Medições de exemplo', 'Três ensaios simulados com modos conhecidos e um conjunto de FRFs', 'CSV ou UFF'],
            ['Exportar', 'Salva os resultados', 'FRF CSV; Modos CSV; UFF (datasets 58 e 55)'],
          ]}
        />
      </Section>

      <Section id="conceitos" title="Conceitos básicos">
        <P>
          Imagine bater numa viga com um martelo (a <strong>entrada</strong>) e medir com um acelerômetro como ela se mexe (a <strong>saída</strong>). A FRF é a razão,
          frequência por frequência, entre o que sai e o que entra:
        </P>
        <Eq n={1} where={<>X(f): espectro da entrada; Y(f): espectro da saída. H é um número complexo em cada frequência: o módulo diz <em>quanto</em> o sistema amplifica, e a fase, <em>quanto atrasa</em>.</>}>
          H(f) = Y(f) / X(f)
        </Eq>
        <P>
          Onde o sistema tem uma <strong>ressonância</strong> (um modo), o módulo da FRF tem um pico: ali, uma força pequena produz uma resposta grande, e a fase muda de sentido
          em cerca de 180°. Quanto mais estreito o pico, menor o amortecimento.
        </P>
        <P>
          Conforme o que você mede na saída, a FRF recebe um nome <Cite ids={['ewins2000']} />:
        </P>
        <Table
          head={['Saída medida', 'FRF', 'Relação com a receptância']}
          widths={['30%', '30%', '40%']}
          rows={[
            ['Deslocamento / força', 'Receptância (flexibilidade)', 'H'],
            ['Velocidade / força', 'Mobilidade', 'jω · H'],
            ['Aceleração / força', 'Acelerância (inertância)', '(jω)² · H = −ω² · H'],
          ]}
        />
        <P>
          O PySQA converte entre as três: você diz o que o seu sensor mede (<K>O canal de resposta mede</K>) e como quer ver a FRF (<K>Mostrar a FRF como</K>). O cálculo de
          amortecimento é sempre feito na forma de receptância, e por isso a primeira escolha deve refletir o seu sensor.
        </P>
      </Section>

      <Section id="dados" title="Carregando as medições">
        <UL>
          <li><strong>UFF</strong> (<em>Universal File Format</em>, dataset 58): o formato da maioria dos sistemas de aquisição de vibração. O PySQA lê registros no tempo (tipo 1) e FRFs (tipo 4), com a biblioteca pyuff <Cite ids={['pyuff']} />, em ASCII ou binário (58b). Espectros, PSD e coerência do mesmo arquivo ficam de fora, e o aviso diz quais. A leitura é testada com arquivos reais de teste do pyuff (entre eles um B&amp;K LAN-XI de 4 canais a 65 536 Hz).</li>
          <li><strong>WAV:</strong> cada canal do arquivo vira um registro. Um WAV estéreo com a força em um canal e a resposta no outro serve.</li>
          <li><strong>CSV:</strong> uma tabela com uma coluna de tempo seguida dos canais (a taxa vem do tempo, mesmo escrito com poucas casas decimais; as amostras ficam como estão no arquivo. Só um tempo de fato irregular é interpolado). Sem coluna de tempo, digite a taxa em <K>Taxa de amostragem do CSV (Hz)</K>.</li>
        </UL>
        <P>
          Depois de carregar, a tabela <K>Canais</K> lista cada registro. Marque o círculo laranja em <strong>Entrada</strong> para a entrada (um canal) e as caixas em <strong>Saída</strong> para as
          respostas (quantas quiser: todas serão calculadas contra a mesma entrada). Com exatamente dois registros, o PySQA já marca o primeiro como entrada e o segundo como saída.
          FRFs que já vêm prontas num arquivo UFF aparecem em <K>FRFs medidas nos arquivos</K> e são desenhadas como estão, sem precisar de entrada.
        </P>
        <Callout kind="info" title="Sem medição? Use os exemplos">
          <K>Experimentar com medições de exemplo</K>, na página vazia, abre três ensaios simulados de uma barra de três massas (shaker, shaker com célula de carga
          ruidosa e martelo de impacto), cujos modos exatos estão em <Link to="/docs/exemplos#medicoes" className="text-teal underline">Exemplos</Link>. Lá cada ensaio
          também pode ser baixado em UFF (dataset 58, com o nó e a unidade de cada canal), e há um quarto exemplo, <em>FRFs exportadas (UFF)</em>: as FRFs do ensaio
          com shaker já calculadas, como um software de medição as exporta, que abre direto na vista Modal (MDOF). A trilha
          {' '}<Link to="/docs/trilhas#trilha-frf" className="text-teal underline">Primeira FRF e modos</Link> percorre a página passo a passo com eles.
        </Callout>
        <P>
          <strong>Registros em volts.</strong> Se os registros estão em volts (ou são WAV, com um fundo de escala em volts), abra <K>Calibração dos canais</K> e informe a sensibilidade de cada sensor: força em mV/N na entrada; na saída, aceleração em mV/(m/s²) ou mV/g, ou pressão em mV/Pa quando a grandeza da resposta não está declarada. Cada amostra é multiplicada por fundo de escala × 1000 / sensibilidade antes do cálculo, e o sensor pode vir da <Link to="/docs/pos-processamento#cal-sensores" className="text-teal underline">lista salva na conta</Link>. Registros que já estão em unidades físicas não são calibrados de novo: nem os que declaram a unidade (UFF), nem os canais cujo nome termina em uma unidade entre parênteses ou colchetes, como <K>Força (N)</K> ou <K>Acel. 1 (m/s²)</K>.
        </P>
        <Callout kind="info" title="Os registros e o servidor">
          Os registros ficam guardados na memória do servidor durante a sessão (podem ser descartados depois de cerca de 30 minutos sem uso), e o navegador guarda os arquivos originais. Se o servidor reiniciar, o PySQA reenvia
          sozinho e refaz o cálculo. Todos os registros de uma análise precisam ter a mesma taxa de amostragem.
        </Callout>
      </Section>

      <Section id="estimar" title="Estimando a FRF">
        <Section id="e-welch" title="Médias para sinais contínuos (Welch)" level={3}>
          <P>
            Para excitações que duram (ruído aleatório de um excitador, uma varredura), o registro é dividido em <strong>blocos</strong> que se sobrepõem; cada bloco recebe uma janela
            e passa pela FFT, e os espectros são <strong>médios</strong> entre os blocos. Essa é a ideia do método de Welch <Cite ids={['welch1967']} />: a média reduz o ruído da estimativa,
            e a sobreposição aproveita bem os dados.
          </P>
          <UL>
            <li><strong>Comprimento do bloco:</strong> o tamanho do bloco define a resolução em frequência (Δf = fs / N). Blocos longos separam melhor modos próximos, mas dão menos médias, e o bloco deve ser mais longo que a resposta do sistema.</li>
            <li><strong>Sobreposição:</strong> 50 % por padrão. Com janela de Hann, 50 a 75 % aproveita bem os dados.</li>
            <li><strong>Janela:</strong> Hann por padrão <Cite ids={['harris1978']} />. A flat-top mede melhor a altura dos picos, a retangular só serve para sinais que cabem exatamente no bloco.</li>
          </UL>
          <Figure n={1} title="Resolução, duração do bloco e número de médias. Ajuste a taxa, o bloco e a duração da gravação." source="PySQA (simulação nesta página)."
            note="Comprimento de bloco e duração da gravação são um compromisso: para ter muitas médias com blocos longos, é preciso gravar por mais tempo.">
            <ResolutionDemo />
          </Figure>
        </Section>

        <Section id="e-estimadores" title="Estimadores H1, H2 e Hv" level={3}>
          <P>
            Medições reais têm ruído. Dependendo de onde ele está, uma forma de calcular a FRF é melhor que a outra <Cite ids={['brandt2011', 'bendat2010']} />. Com os espectros médios da
            entrada (S<sub>xx</sub>), da saída (S<sub>yy</sub>) e cruzado (S<sub>xy</sub>):
          </P>
          <Eq n={2} where={<>S<sub>xy</sub> = E[X*·Y]: o espectro cruzado médio entre entrada e saída; S<sub>xx</sub> e S<sub>yy</sub>, os autoespectros.</>}>
            <span>H1 = S<sub>xy</sub> / S<sub>xx</sub></span><br />
            <span>H2 = S<sub>yy</sub> / S<sub>yx</sub></span>
          </Eq>
          <UL>
            <li><strong>H1:</strong> é a melhor escolha quando o ruído está na <em>saída</em>. Se a entrada tem ruído, H1 <em>subestima</em> a FRF, principalmente nos picos.</li>
            <li><strong>H2:</strong> melhor quando o ruído está na <em>entrada</em>. Com ruído na saída, <em>superestima</em> (o ruído soma ao autoespectro da saída).</li>
            <li><strong>Hv:</strong> usa o método dos mínimos quadrados totais, que supõe ruído nos dois lados. Como a entrada e a saída têm unidades diferentes, o PySQA primeiro as põe na mesma escala (pela razão das potências médias). Ela fica entre H1 e H2.</li>
          </UL>
          <Figure n={2} title="Os três estimadores quando a força tem muito ruído (70 % do seu desvio-padrão), no pico de 213,6 Hz."
            source="PySQA (cálculo próprio, sistema simulado de três modos, 240 s de ruído aleatório)."
            note="A linha tracejada é a FRF verdadeira. H1 fica quase 4 dB abaixo dela, porque o ruído na entrada infla o denominador; H2 e Hv ficam muito perto da curva verdadeira.">
            <EstimatorsChart />
          </Figure>
          <Callout kind="tip">Uma boa rotina é calcular H1 e H2 e compará-los. Se forem quase iguais, o ruído é pequeno; se forem muito diferentes, desconfie da medição.
            Como H2 = H1/γ², onde a coerência fica abaixo de 0,5 o H2 está mais de 3 dB acima do H1: com H2, quando isso acontece em mais de 20 % da faixa, o PySQA avisa e diz onde a coerência é boa. Com H1 a coerência baixa também gera aviso: se o ruído está na força, H1 sai baixo nos picos; se está na resposta, sai certo em média, mas espalhado.</Callout>
        </Section>

        <Section id="e-coerencia" title="Coerência: o medidor de confiança" level={3}>
          <P>
            A coerência mede, frequência por frequência, a parte da resposta que pode ser explicada pela entrada <Cite ids={['bendat2010']} />. Varia de 0 a 1:
          </P>
          <Eq n={3}>γ²(f) = |S<sub>xy</sub>|² / ( S<sub>xx</sub> · S<sub>yy</sub> )</Eq>
          <UL>
            <li><strong>Perto de 1:</strong> a saída vem da entrada que você mediu; a FRF é confiável.</li>
            <li><strong>Abaixo de 0,8:</strong> há ruído, não linearidade, outras fontes de excitação ou vazamento espectral. Desconfie daquela faixa.</li>
            <li><strong>Quedas esperadas:</strong> nas <em>antirressonâncias</em> (os vales) a resposta é pequena e o ruído pesa mais, e a coerência cai de modo natural.</li>
          </UL>
          <Callout kind="warn">A coerência só pode ser calculada com <strong>duas ou mais médias</strong>. Com uma única, o PySQA avisa e não a mostra.</Callout>
          <Figure n={3} title="FRF (acelerância), fase e coerência de um sistema de três modos, medido com ruído aleatório."
            source="PySQA (cálculo próprio, estimador H1, 119 médias, 240 s de gravação)."
            note="O resultado coincide com a curva verdadeira (tracejada) nos picos; a coerência fica perto de 1, com quedas nos vales entre os modos.">
            <BodeCoherenceChart />
          </Figure>
        </Section>
      </Section>

      <Section id="impacto" title="Ensaio com martelo de impacto">
        <P>
          Num ensaio de impacto, a excitação é um golpe curto. O PySQA procura os golpes, extrai um bloco ao redor de cada um, calcula o espectro de cada bloco e tira a média,
          como na norma de mobilidade por impacto <Cite ids={['iso76265', 'ewins2000']} />.
        </P>
        <UL>
          <li><strong>Nível de disparo (padrão 20 % do pico):</strong> um golpe é o primeiro instante em que a força chega a essa fração do maior valor. Os golpes com defeito ficam fora da média, e o aviso conta quantos: <em>batida dupla</em> (o martelo quicou: um segundo pulso, acima de 10 % do golpe, nos primeiros 50 ms) e <em>bloco com outro impacto</em> (o golpe seguinte cai dentro do bloco: espace os golpes ou use um bloco menor). Se todos tiverem defeito, a média usa todos e o aviso diz que o amortecimento não vale. Um segundo pulso que termina dentro da <K>Janela de força</K>, sem nada depois dele, faz parte da excitação que a janela guarda: o golpe é usado, e uma nota lembra de conferir a coerência (o rebote deixa vales no espectro da força).</li>
          <li><strong>Resposta que ainda vibra:</strong> se, antes do disparo, a resposta ainda tem mais de 3 % do seu pico (em RMS), ela vem do golpe anterior, e a FRF e sobretudo o amortecimento saem errados. O aviso pede para esperar a vibração acabar entre os golpes.</li>
          <li><strong>Espectro da força:</strong> o martelo só excita bem até onde o espectro da força não caiu muito. Quando ele cai 20 dB (em relação às primeiras linhas) antes do fim da faixa analisada, o PySQA avisa com as frequências de −10 e −20 dB: limite a faixa a cerca da primeira ou use uma ponta mais dura.</li>
          <li><strong>Saturação:</strong> um canal que fica parado no seu valor máximo por 5 amostras ou mais parece saturado (clipping), e o PySQA avisa: as FRFs desse canal não valem. Reduza o ganho ou o golpe.</li>
          <li><strong>Pré-disparo (padrão 5 % do bloco):</strong> parte do bloco que vem antes do golpe, para o início do sinal não ser cortado e para estimar o nível de repouso (que é subtraído).</li>
          <li><strong>Janela de força (padrão 8 ms):</strong> a força vale zero depois desse tempo, o que elimina o ruído de fundo do martelo depois do golpe. Uma ponta macia dá um pulso mais longo:
            se o pulso (até cair abaixo de 5 % do pico) passa do fim da janela, a força é cortada e as FRFs saem erradas, e o PySQA avisa com a janela que cabe.</li>
          <li><strong>Janela exponencial (padrão 1 %):</strong> uma janela exponencial na resposta que a faz chegar a essa porcentagem no fim do bloco, para que ela termine em zero e não seja cortada.</li>
        </UL>
        <Figure n={4} title="As duas janelas do ensaio de impacto. Mude a janela de força e o fim da exponencial e veja o amortecimento que ela acrescenta."
          source="PySQA (simulação nesta página; modo de 100 Hz com ζ = 2 %)." note="A exponencial é uma ferramenta útil, mas “engana” o amortecimento: o PySQA conhece a taxa que usou e a subtrai da estimativa.">
          <ImpactWindowsDemo />
        </Figure>
        <Callout kind="warn" title="Se nenhum golpe for encontrado">
          O PySQA avisa e sugere baixar o <K>Nível de disparo</K>, conferir o canal de excitação ou trocar para <K>Aleatório / contínuo</K>. Um registro com um único golpe tem uma só média,
          e a coerência não pode ser calculada: junte vários golpes.
        </Callout>
      </Section>

      <Section id="vistas" title="Vistas dos resultados">
        <UL>
          <li><strong>Bode:</strong> o módulo da FRF em dB, a fase em graus e, abaixo, a coerência, com eixo de frequência logarítmico ou linear. Cada resposta tem sua cor. <K>Desenrolar a fase</K> desenrola a fase (sem saltos de 360°).</li>
          <li><strong>Real / Imag:</strong> as partes real e imaginária. Bons para ver a forma de cada ressonância: a parte imaginária tem seu máximo no pico.</li>
          <li><strong>Nyquist:</strong> a parte imaginária contra a real. Cada modo desenha um círculo (figura abaixo); modos bem separados são círculos separados.</li>
          <li><strong>Modos:</strong> o indicador de modos com os picos marcados e a tabela de resultados.</li>
          <li><strong>Modal (MDOF):</strong> o diagrama de estabilização, a escolha dos polos, as formas modais, o MAC e a FRF sintetizada (veja <Link to="/docs/system-analysis#mdof" className="text-teal underline">Análise modal MDOF</Link>).</li>
        </UL>
        <Figure n={5} title="Diagrama de Nyquist da receptância de um modo (100 Hz, ζ = 3 %). O círculo é percorrido no sentido horário, da direita para a esquerda, conforme a frequência sobe."
          source="PySQA (simulação nesta página)." note="Ao passar pela ressonância, o ponto atravessa o ponto mais baixo do círculo, onde a parte imaginária é máxima em módulo.">
          <NyquistModeChart />
        </Figure>
        <P>
          <K>Faixa de frequência</K> restringe a faixa mostrada e a analisada (a frequência zero nunca é mostrada). A faixa útil é limitada, no alto, pela frequência de Nyquist, e em baixo,
          pela resolução do bloco.
        </P>
      </Section>

      <Section id="modos" title="Detecção de modos e amortecimento">
        <Section id="m-deteccao" title="Achando os picos" level={3}>
          <P>
            Com várias respostas, qual curva usar para achar os picos? O PySQA combina todas no <strong>indicador de modos</strong> (MIF):
          </P>
          <Eq n={4} where={<>H<sub>i</sub>(f): a FRF da resposta i. Com uma só resposta, a MIF é o próprio módulo da FRF.</>}>
            MIF(f) = √( Σ<sub>i</sub> |H<sub>i</sub>(f)|² )
          </Eq>
          <P>
            Um modo aparece como um pico na MIF mesmo se estiver pouco visível em uma das respostas (por exemplo, perto de um nó da forma modal daquela resposta).
            O PySQA procura picos na curva em dB:
          </P>
          <UL>
            <li><strong>Proeminência do pico (padrão 6 dB):</strong> o quanto o pico precisa se destacar do vale ao redor. Aumente para ignorar ruído; baixe para ver modos fracos. Um pico que provavelmente não é modo fica cinza, com “?” no número e o motivo ao passar o mouse: amortecimento no limite do ajuste (o pico não tem forma de ressonância), coerência abaixo de 0,5 ou nível mais de 40 dB abaixo do pico mais forte; o erro do ajuste acima de 20 % é citado junto de um desses motivos. Ele continua na tabela e no CSV (coluna <em>Dúvida</em>): confira antes de usar.</li>
            <li><strong>Espaçamento mín.:</strong> distância mínima entre dois picos (padrão: três linhas da FFT). Um pico é procurado na soma das FRFs e também em cada FRF perto de um pico da soma: dois modos próximos que a soma junta num pico só aparecem separados.</li>
            <li>No máximo 12 modos, os mais proeminentes; com o martelo, os picos acima de onde a força caiu 20 dB ficam por último e são marcados como duvidosos. A frequência de cada pico é refinada por interpolação parabólica entre as linhas vizinhas. Dois picos que o ajuste leva ao mesmo polo (a menos de meia banda de meia potência) são um modo só: fica o mais forte, e se o outro pico estava longe, o aviso diz que há um modo próximo que a escolha de picos não separa.</li>
          </UL>
          <Figure n={6} title="Indicador de modos do sistema simulado, com os três modos detectados." source="PySQA (cálculo próprio).">
            <ModesFoundChart />
          </Figure>
        </Section>

        <Section id="m-amortecimento" title="Medindo o amortecimento" level={3}>
          <P>
            O <strong>amortecimento</strong> diz com que rapidez a vibração se extingue. É dado pela razão de amortecimento ζ (um número sem unidade, em %) ou, de modo equivalente,
            pelo fator de qualidade Q = 1 / (2ζ): quanto mais agudo o pico, maior o Q. O PySQA dá duas estimativas <Cite ids={['ewins2000']} />:
          </P>
          <P><strong>1. Método da meia-potência (−3 dB).</strong> Mede-se a largura do pico na altura de 70,7 % do máximo (−3 dB):</P>
          <Eq n={5} where={<>f<sub>1</sub> e f<sub>2</sub>: as frequências, antes e depois do pico, em que o módulo cai a 1/√2 do máximo; f<sub>n</sub>: a frequência do pico.</>}>
            ζ ≈ ( f<sub>2</sub> − f<sub>1</sub> ) / ( 2 · f<sub>n</sub> )
          </Eq>
          <Figure n={7} title="O método da meia-potência. Aumente o amortecimento e veja a largura do pico crescer."
            source="PySQA (simulação nesta página)." note="A aproximação é ótima para amortecimentos pequenos (em geral, até alguns por cento) e vai se afastando quando o amortecimento cresce.">
            <HalfPowerDemo />
          </Figure>
          <P>
            <strong>2. Ajuste de um modo.</strong> Em volta do pico, o PySQA ajusta à FRF medida a curva teórica de um sistema de um grau de liberdade,
            com a frequência natural e o amortecimento como incógnitas (compartilhados por todas as respostas) e um termo constante que representa a influência dos modos vizinhos.
            Esse ajuste usa os pontos da curva inteira, e não só dois, e por isso é mais robusto ao ruído e funciona também quando os modos estão próximos.
            O valor <K>Amortecimento ζ (%)</K> mostrado na tabela é o do ajuste quando ele converge, e o da meia-potência nos demais casos.
          </P>
          <Callout kind="info" title="Correção da janela exponencial">
            No ensaio de impacto, a janela exponencial acrescenta amortecimento artificial. O PySQA subtrai esse acréscimo (k / ω<sub>n</sub>) dos valores mostrados.
          </Callout>
          <Callout kind="warn" title="Quando desconfiar do amortecimento">
            O PySQA acrescenta um aviso ao modo quando: o pico tem poucas linhas (menos de 3 dentro da largura de −3 dB: use um bloco maior), há outro modo tão
            perto que a largura não pode ser medida, ou a coerência no pico é menor que 0,8.
          </Callout>
        </Section>

        <Section id="m-verificacao" title="Conferindo com o sistema simulado" level={3}>
          <P>
            Para saber se o PySQA acerta, gerou-se uma medição de um sistema simulado cujos modos são conhecidos, com ruído de medição, e comparou-se o resultado
            com o valor verdadeiro. A tabela traz as frequências e os amortecimentos verdadeiros e os estimados, tanto com ruído aleatório quanto com nove golpes de martelo (com a correção da janela exponencial).
          </P>
          <ModesCheckTable />
          <p className="text-[12px] text-muted max-w-[72ch]">
            Fonte: PySQA (cálculo próprio). Medição de 240 s de ruído aleatório (bloco de 8 192 amostras a 2 048 Hz, resolução de 0,25 Hz) e de 40 s com nove golpes. As diferenças nas frequências ficam abaixo de 0,02 Hz,
            e as de amortecimento do ajuste, em no máximo 3,5 % do valor verdadeiro (no pior modo).
          </p>
          <Callout kind="tip">
            Os valores verdadeiros não são conhecidos numa medição real. Como conferência, repita a medição, compare H1 e H2 e observe se o ζ do ajuste e o da meia-potência concordam: quando discordam muito, algo
            (ruído, modos próximos, resolução) está atrapalhando.
          </Callout>
        </Section>
      </Section>

      <Section id="mdof" title="Análise modal com vários graus de liberdade (MDOF)">
          <AccountNote />
        <P>
          A detecção de picos trata cada modo sozinho. Quando há modos próximos, várias respostas e várias referências, o caminho é ajustar <strong>um modelo de
          todos os modos ao mesmo tempo</strong> a todas as FRFs. A vista <K>Modal (MDOF)</K> faz isso em três passos: o diagrama de estabilização acha os polos,
          você escolhe os polos físicos e o PySQA calcula as formas modais.
        </P>
        <Section id="mdof-entradas" title="Uma ou várias entradas" level={3}>
          <P>
            Marque como <K>Entrada</K> todos os canais de força. Com uma entrada, cada FRF é estimada como antes. Com duas ou mais (por exemplo, dois excitadores com
            ruídos independentes), o PySQA usa o estimador H1 de múltiplas entradas <Cite ids={['bendat2010']} />, que separa a contribuição de cada força em cada resposta:
          </P>
          <Eq n={6} where={<>G<sub>xx</sub>(f): matriz de espectros cruzados entre as entradas; g<sub>xy</sub>(f): espectros cruzados entre as entradas e a resposta y; H<sub>y</sub>(f): as FRFs da resposta y, uma por entrada.</>}>
            H<sub>y</sub>(f) = G<sub>xx</sub>(f)<sup>−1</sup> · g<sub>xy</sub>(f)
          </Eq>
          <P>
            A coerência mostrada passa a ser a <strong>coerência múltipla</strong> de cada resposta (a fração da resposta explicada por todas as forças juntas).
            Se as forças forem parecidas entre si, a matriz G<sub>xx</sub> fica mal condicionada e o PySQA avisa: use sinais independentes em cada excitador.
            Com várias entradas o estimador é sempre o H1, e a média de impactos não se aplica. Arquivos UFF com FRFs já medidas trazem o ponto e a referência de cada curva,
            e montam a mesma matriz sem nada a marcar. Com uma resposta fixa e o martelo andando (<em>martelo itinerante</em>, uma resposta × N pontos de impacto), o PySQA usa a
            reciprocidade (H<sub>pq</sub> = H<sub>qp</sub>): os pontos de impacto viram os pontos da forma modal e a resposta fixa a única referência, sem o limite de 8 referências.
            O martelo itinerante gravado como registros no tempo (um arquivo por ponto, cada um com a sua força e o acelerômetro fixo) funciona do mesmo jeito: marque a força de
            cada arquivo, e cada resposta é calculada com a força do seu próprio arquivo. Com vários acelerômetros fixos (os mesmos canais em todos os arquivos, média de impactos), cada
            arquivo vira um ponto da forma e cada acelerômetro uma referência: uma matriz de N pontos × M referências, ajustada como um ensaio com várias referências.
            Com registros UFF que trazem nós, o export UFF põe cada FRF e cada forma no nó do ponto de impacto (o da força do arquivo), com o acelerômetro como referência. Uma força combinada com respostas de outro arquivo só vale se os arquivos foram gravados juntos, e o PySQA avisa.
            Os valores do UFF são passados para o SI (g → m/s², mm → m, lbf → N; o aviso diz o que foi convertido), e uma FRF cuja grandeza (dataset 58: deslocamento,
            velocidade ou aceleração) não é o <K>Tipo de resposta</K> escolhido é convertida para ele, com aviso.
          </P>
        </Section>
        <Section id="mdof-estabilizacao" title="Diagrama de estabilização" level={3}>
          <P>
            O PySQA ajusta às FRFs o modelo de matriz-fração polinomial do método pLSCF (<em>poly-reference least-squares complex frequency-domain</em>, a base do PolyMAX)
            <Cite ids={['guillaume2003', 'peeters2004']} />, para cada ordem do modelo, de 1 até a <K>Ordem máx.</K> (padrão 32). Cada ordem fornece polos λ, dos quais saem a
            frequência natural e o amortecimento:
          </P>
          <Eq n={7} where={<>λ: polo (rad/s), com parte real negativa; f<sub>n</sub>: frequência natural (Hz); ζ: razão de amortecimento.</>}>
            f<sub>n</sub> = |λ| / 2π, &nbsp; ζ = −Re(λ) / |λ|
          </Eq>
          <P>
            Um modo físico reaparece no mesmo lugar em todas as ordens e forma uma coluna no diagrama; polos que mudam de lugar de uma ordem para a outra são numéricos (ruído, vazamento).
            Cada polo recebe um símbolo conforme a ordem anterior: <strong>○ novo</strong>; <strong>△ frequência estável</strong> (muda menos de 1 %); <strong>□ frequência e amortecimento estáveis</strong> (menos de 5 %);
            <strong> ◇ frequência e forma estáveis</strong> (MAC do vetor de participação acima de 0,98); <strong>+ estável</strong> (as três coisas). Com uma só referência, frequência e
            amortecimento estáveis já valem como estável. A curva clara ao fundo é a soma das FRFs; com várias referências é o <strong>CMIF</strong> (os valores singulares
            da matriz de FRFs em cada linha, o maior em linha cheia), e o botão da legenda troca entre os dois. Dois modos na mesma frequência fazem um pico só na soma, mas um pico
            em duas curvas do CMIF: quando um valor singular abaixo do primeiro faz um pico claro (12 dB de proeminência, a até 25 dB do primeiro ali) onde a sugestão tem menos
            polos, um aviso diz a frequência.
          </P>
        <Figure n={8} title="Diagrama de estabilização de um sistema de três massas. Anime a ordem do modelo: os modos físicos formam colunas; o resto se espalha."
          source={<>PySQA (pLSCF calculado pelo próprio código, sobre FRFs simuladas com 3 % de ruído); método de <Cite ids={['peeters2004']} />.</>}
          note="Uma referência, três respostas. As linhas pontilhadas são as frequências exatas; a curva âmbar é a soma das FRFs.">
          <StabilizationDemo />
        </Figure>
          <P>
            O PySQA já sugere um polo por coluna: a coluna é seguida de ordem em ordem (frequência, amortecimento e, com várias referências, o vetor de participação) e precisa ser estável
            em pelo menos 4 ordens e numa boa parte das ordens acima de onde começou. Depois, cada candidato é ajustado junto com os já aceitos: entra só se o seu termo explica
            de 20 % a 150 % das FRFs perto da sua frequência (um polo que explica pouco é numérico; um que passa muito da FRF se cancela com um vizinho) e não é um segundo
            polo dentro da banda de meia potência de um modo já aceito (com participação e forma parecidas, MAC acima de 0,9, ou com a mesma forma, MAC acima de 0,95: com uma
            só referência, só a forma separa dois modos próximos, e as duas colunas de dois modos a 0,5 % entram). Esse ajuste pondera as linhas para que cada oitava conte igual e as linhas de coerência baixa contem pouco
            (numa banda larga, os modos altos não somem atrás dos baixos). Um polo que explica menos de 20 % ainda entra, marcado como <strong>fraco</strong>, quando fica estável em
            8 ordens ou mais e explica quase tudo o que os outros modos deixam perto dele: é um modo fraco ao lado de um forte, com frequência e forma confiáveis e amortecimento menos preciso.
            Quando um pico claro da soma das FRFs fica sem polo sugerido (o mais comum: a ordem é baixa e os polos ainda mudam de lugar), o aviso nomeia os picos e diz o que fazer:
            subir a <K>Ordem máx.</K> ou estreitar a faixa; quando o pico ocupa só uma ou duas linhas, a causa é a resolução e o aviso pede um bloco maior.
            O aviso de <strong>resolução grossa</strong> diz quantas vezes maior deve ser o bloco. A tabela mostra essa <K>Contrib.</K> e, ao passar o mouse na ordem, em quantas ordens o polo foi estável.
            Clique num polo para escolhê-lo ou tirá-lo; clicar em outro polo do mesmo modo (a menos de 0,1 % em frequência) troca a escolha, e <K>Shift</K> + clique soma o polo
            como um modo a mais, para dois modos muito próximos.
            Limite a <K>Faixa de frequência</K> à região dos modos: abaixo e acima dela o modelo gasta ordens com o que não interessa.
          </P>
          <P>
            Com <K>Banda e ordem auto.</K> (ligado por padrão), o PySQA faz isso sozinho. Os picos do indicador (a soma das FRFs como mobilidade, ponderada pela coerência: 6 dB de
            proeminência a até 40 dB do mais alto, ou 10 dB em qualquer nível onde a coerência passa de 0,5) dizem onde estão os modos. A faixa termina 2 vezes acima do último pico
            quando ia além de 2,5 vezes (1,5 vez quando a FRF tem mais linhas do que o diagrama usa), e a ordem sobe, se preciso, para 4 por modo e referência + 8 + 12 por década
            ocupada, até 80. Modos muito amortecidos quase não fazem pico: uma elevação de 1 dB onde a coerência passa de 0,8 também conta como pico para o fim da faixa. Com o
            martelo, a faixa não passa de onde o espectro da força caiu 20 dB. Um fim de faixa digitado é mantido (só a ordem sobe), e quando a faixa é cortada com resposta
            relevante acima, um aviso diz onde e por quê. A mesma faixa vale no diagrama, no ajuste e na exportação; um selo mostra a faixa e a ordem usadas. Desligue para usar
            exatamente a faixa e a ordem escolhidas.
            Com a resposta convertida em receptância, as primeiras linhas a partir de 0 Hz são ruído dividido por ω² e ficam fora da análise modal: as linhas com coerência
            abaixo de 0,5, de 2 a 8. Se um pico das FRFs fica nessas linhas, um aviso diz a frequência e quanto maior deve ser o bloco.
          </P>
          <P>
            O polo sugerido de cada coluna é o do <strong>último trecho longo em que ela fica parada</strong> (de ordem a ordem, menos de 0,1 % em frequência e 10 % em amortecimento):
            em ordens baixas um polo pode representar dois modos próximos, e em ordens altas um modo pode se dividir e vagar; o trecho estável mais alto é o que convergiu.
            A triagem dos candidatos usa as linhas perto deles e para depois de 20 s, dizendo quantas colunas ficaram sem teste. O diagrama usa até 4000 linhas: com mais, ele toma
            1 linha a cada n, e um modo cuja banda de meia potência é menor que esse passo é citado num aviso (o ajuste das formas usa todas as linhas). O diagrama, o ajuste e a
            exportação UFF usam a mesma vaga de cálculo das métricas: um pedido espera o anterior terminar.
          </P>
        </Section>
        <Section id="mdof-formas" title="Formas modais, MPC e MAC" level={3}>
          <P>
            Com os polos escolhidos, o PySQA ajusta os <strong>resíduos</strong> de cada modo por mínimos quadrados no domínio da frequência (LSFD), com dois termos residuais
            (massa e rigidez dos modos fora da faixa) <Cite ids={['peeters2004']} />. O ajuste é feito sobre a receptância, quando a grandeza da resposta é conhecida, com os mesmos pesos
            por oitava e por coerência da sugestão; o erro de cada FRF também é ponderado. Os resíduos são livres por padrão, também para modos próximos. Com várias referências, dois polos praticamente no mesmo lugar
            (a menos de 5 % da meia largura de banda, ζ·f<sub>n</sub>: <strong>modos repetidos</strong>, comuns em peças simétricas) são separados pelos seus vetores de participação,
            como no PolyMAX, porque ali os resíduos livres são mal condicionados; o mesmo vale para polos a menos de 30 % de ζ·f<sub>n</sub> quando o ajuste livre falha (os dois
            termos se cancelam ou saem com a mesma forma). As formas de modos repetidos saem como uma base real do plano dos dois modos (qualquer combinação deles é igualmente válida). Dois polos escolhidos para o mesmo modo (a menos de uma banda de meia potência, com formas parecidas, MAC acima de 0,9, e um deles explicando pouco,
            ou formas iguais, MAC acima de 0,95; para um polo que explica menos de 5 %, basta MAC acima de 0,7) recebem um aviso para retirar um.
            De cada resíduo saem a forma modal e o fator de participação de cada referência:
          </P>
          <Eq n={8} where={<>H<sub>pq</sub>(ω): FRF do ponto p com a referência q; ψ<sub>p</sub>: forma modal no ponto p; L<sub>q</sub>: participação da referência q; LR, UR: termos residuais; * : conjugado complexo.</>}>
            H<sub>pq</sub>(ω) = Σ<sub>r</sub> [ ψ<sub>pr</sub> L<sub>qr</sub> / (jω − λ<sub>r</sub>) + ψ*<sub>pr</sub> L*<sub>qr</sub> / (jω − λ*<sub>r</sub>) ] + UR<sub>pq</sub> − LR<sub>pq</sub>/ω²
          </Eq>
          <UL>
            <li><strong>Formas modais:</strong> a parte real de cada forma, escalada para que o maior componente seja 1. Sem geometria, cada barra é um ponto de medição.</li>
            <li><strong>MPC</strong> (colinearidade de fase) <Cite ids={['pappa1993']} />: 1 para um modo real (todos os pontos em fase ou em oposição); valores baixos indicam modo complexo ou mal estimado.</li>
            <li><strong>MAC</strong> <Cite ids={['allemang2003']} /> entre os modos escolhidos: 1 na diagonal e perto de 0 fora dela. Valores acima de 0,9 fora da diagonal indicam o mesmo modo escolhido duas vezes ou pontos de medição de menos.</li>
            <li><strong>FRF medida × sintetizada:</strong> a FRF refeita com o modelo, para cada par resposta–referência. A diferença em % é medida perto dos modos (até 3 bandas de meia potência), onde a coerência passa de 0,5: ela fala do modelo. A diferença na faixa toda, que inclui o ruído das antirressonâncias e das primeiras linhas, aparece ao passar o mouse. Onde as curvas se separam, falta um modo.</li>
          </UL>
          <P>
            Avisos por modo: um pico claro do indicador sem polo no ajuste (os modos de cada lado são avisados de que a forma pode levar parte dele); formas complexas (MPC abaixo
            de 0,8) de dois modos dentro das bandas de meia potência um do outro (as formas podem estar misturadas); e MPC abaixo de 0,5 num modo pouco amortecido (pode ser um
            modo misturado com outro que falta, ou um polo numérico). Um modo fraco só é aceito na sugestão com MPC de 0,5 ou mais.
          </P>
          <Callout kind="info" title="Ensaio de impacto">
            Os polos e os amortecimentos mostrados já descontam a janela exponencial (λ + k); o ajuste das formas usa as FRFs como foram medidas, com os polos janelados.
          </Callout>
          <P>
            Conferência: com um sistema simulado de três massas e duas referências (receptância exata com 1 % de ruído), as frequências ficam a menos de 0,01 % das verdadeiras,
            o amortecimento a menos de 0,5 % e o MAC com as formas exatas acima de 0,9999 (Documentação &gt; Validação, grupo “Análise modal (pLSCF)”). O mesmo acontece com dois modos a 2 % um do outro.
          </P>
        <Figure n={9} title="As três formas modais da cadeia de massas, em câmera lenta."
          source={<>PySQA (cálculo nesta página).</>}
          note="Massas 1,2 kg, 0,9 kg e 0,6 kg; formas exatas do sistema simulado, com o maior componente igual a 1. Sinais opostos vibram em oposição de fase.">
          <ModeShapeDemo />
        </Figure>
        </Section>
      </Section>

      <Section id="exportacao" title="Exportação">
        <UL>
          <li><strong>FRF CSV:</strong> uma linha por frequência, com, para cada resposta, módulo (dB), fase (°), parte real, parte imaginária e coerência.</li>
          <li><strong>Modos (CSV)</strong> da vista Modal (MDOF): frequência, amortecimento, MPC e, para cada ponto, módulo e fase da forma modal.</li>
          <li><strong>UFF</strong> da vista Modal (MDOF): arquivo universal com cada FRF da matriz (dataset 58, em texto) e as formas modais complexas dos modos escolhidos (dataset 55), para outros programas de análise modal. A exportação reaproveita o último ajuste. Pontos sem nó UFF (registros WAV e CSV) são numerados 1, 2, … na direção +Z; referências sem nó, 1001, 1002, …</li>
          <li><strong>Modos CSV:</strong> uma linha por modo: frequência, amortecimento (%) total, pela meia-potência e pelo ajuste, Q, largura de −3 dB, coerência no pico e nível.</li>
        </UL>
      </Section>

      <Section id="limites" title="Limites e boas práticas">
        <UL>
          <li><strong>Sistema linear e estacionário.</strong> A FRF só descreve bem sistemas que respondem em proporção à força e não mudam durante a medição. Coerência baixa em toda a faixa sugere não linearidade.</li>
          <li><strong>Resolução versus médias.</strong> O bloco precisa ser mais longo que o tempo de extinção da resposta, e o registro deve ter muitos blocos. Veja a Figura 1.</li>
          <li><strong>Vazamento.</strong> Se a resposta não se extingue no bloco, use janela exponencial (impacto) ou mais sobreposição e janela de Hann (contínuo).</li>
          <li><strong>Golpes limpos.</strong> Evite golpes duplos; confira a janela de força. Um golpe duro excita mais altas frequências, um macio, menos.</li>
          <li><strong>Sensores.</strong> A sensibilidade só é aplicada se você a informar em <K>Calibração dos canais</K>; sem ela, a FRF fica nas unidades do arquivo.</li>
          <li><strong>Modos próximos.</strong> Se dois picos se fundem, a meia-potência falha; confie no ajuste, aumente a resolução ou use a vista Modal (MDOF), de preferência com duas referências.</li>
          <li><strong>Resolução e amortecimento.</strong> A banda de meia potência de um modo tem 2·ζ·f<sub>n</sub> de largura. Com menos de 4 linhas espectrais nela (2 com a janela exponencial do impacto), o vazamento alarga o pico, o amortecimento sai alto em qualquer método e a forma modal perde precisão; o PySQA avisa no modo e diz o Δf e o bloco necessários. Um modo vizinho que se sobrepõe ao pico também é avisado na escolha de picos: use a vista Modal (MDOF).</li>
          <li><strong>Análise MDOF.</strong> Até 64 respostas, 8 referências e ordem 80; acima de 4 000 linhas espectrais o diagrama usa linhas espaçadas por igual (o ajuste das formas usa todas).</li>
          <li><strong>Limites do servidor.</strong> O servidor guarda uma quantidade limitada de registros por sessão e informa se não couber.</li>
        </UL>
      </Section>

      <Section id="referencias" title="Referências">
        <Bibliography />
      </Section>
    </article>
  )
}
