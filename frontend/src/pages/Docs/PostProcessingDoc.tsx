import AccountNote from '../../components/account/AccountNote'
import AccountItemsNote from '../../components/account/AccountItemsNote'
import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import {
  BarkDemo, EnvelopeChart, FilterDemo, FluctuationChart, LoudnessChart, OctaveChart, RoughnessChart, SharpnessChart,
  SpectrogramChart, SpectrumChart, TonalityChart, WeightingDemo, WindowDemo,
} from './demos'
import { IpmDurationDemo, IpmEventDemo } from './ipmDemos'
import { FlowDiagram, OrdersDemo, RampDemo, RobustReferenceDemo } from './ppDemos'

export default function PostProcessingDoc() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Pós-processamento</h1>
        <P>
          O Pós-processamento é a página onde você abre gravações em WAV e as examina: forma de onda, espectro, espectrograma,
          bandas de 1/3 de oitava, envelope e as métricas de qualidade sonora (loudness, sharpness, roughness, fluctuation
          strength, tonalidade e impulsividade). Aqui você também filtra, aplica janelas e ponderações, e compara vários arquivos
          de uma só vez.
        </P>
        <Callout kind="tip" title="Como ler esta página">
          Cada recurso tem três partes: <strong>o que é</strong> (em linguagem simples), <strong>como o PySQA calcula</strong> e
          <strong> o que observar ao interpretar</strong>. Os gráficos interativos foram calculados com o próprio PySQA, e as
          referências estão no formato ABNT ao final.
        </Callout>
      </header>

      {/* ── 1 ── */}
      <Section id="visao-geral" title="Visão geral">
        <P>O fluxo típico de trabalho tem cinco passos:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Importar:</strong> arraste arquivos WAV ou FLAC para a área de importação ou clique para escolher. É possível enviar vários de uma vez.</li>
          <li><strong>Escolher a vista</strong> (aba <K>Visualizar</K>): Tempo e frequência (forma de onda + espectro), Espectrograma, 1/3 de oitava, Envelope ou Ordens (RPM). Para uma métrica psicoacústica, abra a aba <K>Métricas</K>: ela lista todas por grupo, com uma linha sobre o que cada uma diz.</li>
          <li><strong>Processar (opcional):</strong> a aba <K>Processar</K> (ou o botão na linha do arquivo) abre filtros, janelas, ponderações e ajuste de loudness. O resultado vira um <em>novo arquivo</em>; o original nunca é alterado.</li>
          <li><strong>Comparar e analisar em lote:</strong> sobreponha até oito arquivos (<K>Comparar com</K>, com o modo Δ) ou use <K>Lote</K> para calcular várias métricas em vários arquivos.</li>
          <li><strong>Exportar:</strong> WAV, planilha (XLSX), tabela (CSV) ou relatório (HTML / PDF).</li>
        </ol>
        <P>Enquanto um arquivo é enviado ou processado (ou um projeto, uma configuração, um relatório ou uma exportação é preparado), a página escurece e desfoca e o cubo do PySQA acende as faces em sequência, com o que está sendo feito e os segundos passados. O cálculo de uma métrica ou de um gráfico mostra o mesmo cubo só no seu painel, com o progresso e o botão <K>Cancelar</K>: o resto da página continua livre. O cubo do cabeçalho também se anima enquanto houver alguma espera.</P>
        <Callout kind="info" title="Um canal para as métricas, até dois nos gráficos">
          Em arquivos com mais de um canal, a forma de onda, o espectro, o 1/3 de oitava e o envelope mostram <strong>dois canais</strong> (nos gráficos de tempo, o primeiro em verde e o segundo em violeta; nos de frequência, em laranja e azul), e o espectrograma tem uma chave entre os canais mostrados. As <strong>métricas</strong> são calculadas em <strong>um canal</strong>: calcular todos multiplicaria o tempo de processamento. Qual canal, e quais mostrar, você escolhe em <K>Canais</K> (veja <em>Formatos de arquivo e canais</em>).
        </Callout>
      </Section>

      {/* ── 1b ── */}
      <Section id="formatos" title="Formatos de arquivo e canais">
        <P>
          O servidor lê, com uma única biblioteca (libsndfile, pelo <em>soundfile</em>), arquivos <strong>WAV</strong> (inteiro de 8, 16, 24 ou 32 bits; ponto flutuante de 32 ou 64 bits; cabeçalho estendido; A-law e μ-law),
          <strong> FLAC</strong> (16 ou 24 bits) e <strong>AIFF</strong>. Todos viram o mesmo sinal interno: números de ponto flutuante com o fundo de escala em 1,0 (inteiro dividido por 2<sup>bits−1</sup>), guardados na memória em 32 bits (exato para arquivos de até 24 bits) e calculados em 64 bits,
          de modo que um FLAC dá resultados idênticos, número por número, aos do WAV com as mesmas amostras.
        </P>
        <UL>
          <li><strong>FLAC</strong> é compactação sem perdas: o arquivo original é guardado como veio e tocado como veio (todos os navegadores atuais tocam FLAC).</li>
          <li><strong>AIFF</strong> é aceito, mas é regravado como WAV de ponto flutuante de 32 bits (o Chrome e o Firefox não tocam AIFF). Nenhuma amostra se perde.</li>
          <li><strong>Arquivos que nenhuma análise lê são recusados no envio</strong>, com o motivo: mais curtos que 50 ms, ou com amostras inválidas (NaN ou infinito) num WAV de ponto flutuante.</li>
          <li><strong>MP3, Ogg Vorbis e Opus não são aceitos</strong>: são formatos com perdas, e uma medição de qualidade sonora sobre eles mediria o codec. O conteúdo é conferido, não só o nome: um MP3 renomeado para <K>.wav</K> também é recusado.</li>
          <li>Os limites de duração e de memória são conferidos pelo cabeçalho, antes de decodificar, para qualquer formato. A cópia guardada no navegador (para restaurar a sessão depois de um reinício do servidor) é o arquivo original e é reenviada tal qual.</li>
        </UL>
        <Section id="canais" title="Vários canais e escolha do canal" level={3}>
          <P>
            Um arquivo pode ter quantos canais quiser (uma gravação binaural, uma medição de 16 microfones). A lista mostra a contagem de canais e, quando o arquivo tem mais de um, a seção <K>Canais</K> do painel lateral
            oferece duas escolhas por arquivo: os <strong>canais mostrados nos gráficos</strong> (um ou dois; por padrão os dois primeiros) e o <strong>canal das métricas</strong> (por padrão o primeiro). Os canais são numerados de 1; um arquivo estéreo é L e R.
          </P>
          <UL>
            <li>As métricas usam um canal só, então o tempo e a memória não crescem com o número de canais. Para analisar o ouvido direito de uma gravação binaural, escolha R em <K>Métricas usam</K>. O cartão de resultado e a exportação dizem qual canal foi usado.</li>
            <li>Cada arquivo guarda a sua escolha, também na comparação (cada arquivo comparado tem a sua linha) e no Lote (o canal aparece ao lado do nome e vira uma coluna da planilha). A escolha entra no arquivo de configuração e na cópia do navegador.</li>
            <li>O player toca os canais mostrados. Um arquivo com mais de dois canais é tocado como um WAV de ponto flutuante com os dois canais escolhidos, porque os navegadores tocam dois canais com segurança, não dezesseis.</li>
            <li>Filtros, janelas, ponderações e ajuste de loudness continuam valendo para <strong>todos</strong> os canais, cada um por si; o ajuste de loudness calcula um único ganho, pelo canal mais alto, e o aplica a todos.</li>
            <li>A memória conta todos os canais (32 bits por amostra): um arquivo de 16 canais pesa 16 vezes o de um canal, e o servidor recusa, antes de decodificar, o que não cabe.</li>
          </UL>
        </Section>
      </Section>

      {/* ── atalhos ── */}
      <Section id="atalhos" title="Atalhos de teclado">
        <P>
          O Pós-processamento tem atalhos para o que se repete o dia todo. Aperte <K>?</K> (ou <em>Atalhos de teclado</em>, no menu do alto à direita) para ver a lista na tela; <K>Esc</K> fecha. Eles não funcionam enquanto você
          digita numa caixa ou lista, nem com uma janela aberta, e não usam combinações com Ctrl, Alt ou Cmd, que ficam com o navegador, exceto desfazer e refazer (<K>Ctrl</K> <K>Z</K>, <K>Ctrl</K> <K>Shift</K> <K>Z</K>).
        </P>
        <Table
          head={['Tecla', 'O que faz']}
          widths={['150px']}
          rows={[
            [<K>Espaço</K>, 'Toca / pausa o arquivo ouvido (com um botão em foco, o Espaço aperta o botão).'],
            [<><K>←</K> <K>→</K></>, 'Arquivo anterior / seguinte da lista. Nas pontas, nada muda.'],
            [<K>V</K>, 'Próxima vista: Tempo e frequência, Espectrograma, 1/3 de oitava, Envelope, Ordens e de volta. Com uma métrica aberta, vai ao Espectrograma.'],
            [<K>M</K>, 'Abre a aba Métricas, com a última métrica usada ou a lista para escolher.'],
            [<K>C</K>, 'Liga / desliga o modo Δ vs A. Precisa de pelo menos um arquivo comparado.'],
            [<K>Esc</K>, 'Limpa o trecho do arquivo selecionado e os marcadores dos gráficos. Dentro de uma caixa, desiste do valor; num menu, fecha.'],
            [<K>?</K>, 'Mostra a lista de atalhos.'],
            [<><K>Ctrl</K> <K>Z</K></>, 'Desfaz a última etapa de processamento (Cmd+Z no Mac). Numa caixa de texto, desfaz a digitação, como sempre.'],
            [<><K>Ctrl</K> <K>Shift</K> <K>Z</K></>, 'Refaz a etapa desfeita (também Ctrl+Y).'],
            [<><K>A</K> <K>B</K> <K>1</K>…<K>8</K></>, 'Ouvir o arquivo A, B ... (1 é A, 2 é B ...), com arquivos comparados. Já existiam; continuam valendo.'],
            [<K>Enter</K>, 'Nas caixas de início e fim do trecho: aplica o valor.'],
            [<><K>↑</K> <K>↓</K></>, 'No menu do botão direito de um gráfico: percorre as opções.'],
          ]}
        />
      </Section>

      {/* ── 2 ── */}
      <Section id="mapa" title="Mapa de recursos">
        <P>A tabela resume tudo o que a página oferece. Os nomes em inglês são os mesmos que aparecem nos botões.</P>
        <Table
          head={['Recurso', 'O que faz', 'Parâmetros principais']}
          widths={['22%', '48%', '30%']}
          rows={[
            ['Forma de onda', 'Forma de onda no tempo, com pico do arquivo e aviso de saturação', 'Seleção de trecho; calibração'],
            ['Espectro', 'Espectro de frequência do trecho (média de blocos, método de Welch)', 'Bloco, sobreposição, janela; escala Espectro ou DEP; eixo logarítmico'],
            ['Espectrograma', 'Como o espectro muda no tempo', 'NFFT, sobreposição, janela, mapa de cores, escala, fmáx., faixa dinâmica'],
            ['1/3 de oitava', 'Nível por banda de 1/3 de oitava (31 bandas)', 'Ponderação Z (nenhuma) ou A'],
            ['Envelope', 'Contorno de amplitude do sinal e seu espectro', 'Suavização (ms), filtro passa-baixa (Hz)'],
            ['Ordens (RPM)', 'RPM de um tacômetro ou do próprio som; mapas RPM × ordem e RPM × frequência; cortes de ordem; Vold-Kalman (nível e arquivo só com/sem as ordens); métrica × RPM; métrica de cada ordem', 'Origem da RPM, pulsos/rotação, ordens, banda e polos Vold-Kalman, resolução de ordem, passo de RPM'],
            ['Comparar com', 'Sobrepõe até 8 arquivos ao selecionado (A), com cores fixas, modo Δ e escuta A/B/1–8', 'Os arquivos de análise carregados'],
            ['Filtragem', 'Passa-baixa, passa-alta, passa-banda, rejeita-banda, equalizador de 1/3 de oitava, entalhe harmônico', 'Frequências de corte, ordem, Q, ganhos'],
            ['Janelamento', 'Multiplica um trecho por uma janela (Retangular, Hanning, Hamming, Blackman, Bartlett, Kaiser)', 'Início, fim, tipo'],
            ['Rampas', 'Suaviza o começo e o fim do trecho (fade), sem mexer no meio', 'Entrada e saída (ms), início, fim'],
            ['Ponderação', 'Ponderação em frequência A ou C', 'Curva'],
            ['Ajuste de loudness', 'Ajusta o nível de um arquivo para igualar a loudness de outro', 'Arquivo de referência'],
            ['Métricas', 'Loudness (ISO 532-1 e ECMA-418-2), sharpness, roughness (D&W e ECMA), fluctuation strength, tonalidade (ECMA-418-2 e Aures), audibilidade tonal ISO/TS 20065, TNR/PR, IPM, SII, níveis LAF/LAS (IEC 61672-1), espectro de modulação, loudness e roughness binaurais', 'Campo livre ou difuso'],
            ['Calibração do microfone', 'Converte o sinal digital em pascais (dB SPL); vale para um arquivo ou todos; pode ser medida numa gravação de calibrador', 'Sensibilidade em mV/Pa, fundo de escala (V), nível do calibrador'],
            ['Cartão de resultado', 'Valor principal, norma, valores secundários, calibração, campo e trecho; com Comparar com, uma linha por arquivo e a diferença em relação ao A', 'Método (loudness ISO 532-1)'],
            ['Lote', 'Página própria: várias métricas em vários arquivos, modelos de incômodo (SIL e ZWK), limites, gráficos (barras, dispersão, correlação) e ranking', 'Arquivos, métricas, trechos'],
            ['Exportar', 'WAV, XLSX, CSV e relatório (HTML / PDF)', 'Tabela escolhida; autor, organização e logotipo do relatório'],
          ]}
        />
      </Section>

      {/* ── 3 ── */}
      <Section id="niveis" title="Níveis, unidades e calibração">
        <P>
          Um arquivo WAV guarda números entre −1 e +1, não pressões sonoras. Sem uma calibração, o PySQA só consegue falar em
          <strong> dBFS</strong> (decibéis em relação ao fundo de escala). Com a sensibilidade do microfone, os números viram
          pascais e os níveis passam a ser <strong>dB SPL</strong>, em relação a 20 µPa <Cite ids={['iso1683']} />.
        </P>
        <Eq n={1} where={<>onde p<sub>rms</sub> é a pressão sonora eficaz (RMS), em pascais, e p<sub>0</sub> = 20 µPa.</>}>
          L = 20 · log₁₀( p<sub>rms</sub> / p<sub>0</sub> )
        </Eq>
        <P>
          Na barra lateral, na seção <K>Calibração do microfone</K> (fechada até você abri-la; ela mostra o valor aplicado mesmo fechada), informe a sensibilidade em mV/Pa e, se souber, a tensão de fundo de escala da sua cadeia de gravação (<K>Fundo de escala (V)</K>, 1 V por padrão). O PySQA calcula
          a pressão que corresponde ao fundo de escala:
        </P>
        <Eq n={2} where={<>Exemplo, com 1 V no fundo de escala: um microfone de 50 mV/Pa dá 1000/50 = 20 Pa no fundo de escala; um tom de amplitude máxima vale então cerca de 117 dB SPL (RMS).</>}>
          p<sub>FS</sub> [Pa] = V<sub>FS</sub> [V] · 1000 / sensibilidade [mV/Pa]
        </Eq>
        <Callout kind="warn" title="Sem calibração, as métricas não têm valor absoluto">
          As métricas psicoacústicas dependem do nível real do som. Quando o arquivo não está calibrado, o PySQA assume que o fundo de
          escala vale 1 Pa (um tom de amplitude máxima seria ≈ 91 dB SPL). Os números servem para <em>comparar</em> arquivos gravados
          do mesmo jeito, mas não são valores absolutos. Para calibrar, use um calibrador acústico <Cite ids={['iec60942']} /> na
          página Aquisição de dados e leve a gravação já calibrada ao Pós-processamento, ou calibre aqui mesmo (veja abaixo): digitando a sensibilidade ou medindo-a numa gravação do calibrador.
        </Callout>
        <P>
          Para que isso não passe despercebido, o PySQA marca os resultados de arquivos sem calibração: o cartão de resultado de cada métrica
          ganha o selo <em>Não calibrado: fundo de escala = 1 Pa</em> (um tom de amplitude máxima tem 1 Pa de pico, ≈ 91 dB SPL), e a lista de arquivos mostra em cada um o selo <em>cal X mV/Pa</em> ou <em>sem cal.</em> (âmbar).
          No Lote, esses arquivos levam um asterisco âmbar na lista e na tabela, e a planilha XLSX traz uma coluna <em>Calibração</em>
          (a sensibilidade em mV/Pa, ou <em>Não calibrado</em>) e uma nota. Não compare esses números com um limite de especificação.
          Sem calibração, a frase “em palavras” do cartão não diz se o valor é alto ou baixo, e o modo Δ não subtrai um arquivo calibrado de um
          não calibrado (as escalas não se comparam). O cartão também avisa quando o próprio sinal põe o número em dúvida: componente
          <strong> DC</strong> (aplique um passa-alta de 10 Hz), <strong>saturação</strong> (amostras presas no fundo de escala) ou um arquivo
          <strong> já ponderado</strong> em A ou C, que a métrica ponderaria de novo.
        </P>
        <Section id="cal-opcoes" title="Como calibrar: digitar, aplicar a todos, usar um calibrador" level={3}>
          <P>A seção <K>Calibração do microfone</K> da barra lateral oferece três caminhos. Em todos, a calibração fica guardada por arquivo e, se o servidor esquecer a sessão (reinício, inatividade), o navegador devolve o arquivo já calibrado, com a mesma sensibilidade e o mesmo fundo de escala.</P>
          <UL>
            <li><strong>Digitar.</strong> Informe a sensibilidade em mV/Pa e, se não for 1 V, o <K>Fundo de escala (V)</K>: a tensão que uma amostra de valor ±1,0 representa na sua cadeia de gravação (a faixa de entrada da interface). Com um só arquivo, <K>Definir</K> o calibra. Com vários, o botão principal é <K>Todos os arquivos</K> e <K>Só este arquivo</K> calibra só o selecionado; depois disso uma linha lembra quantos ficaram sem calibração e oferece <K>Aplicar os mesmos valores a eles</K>. No Lote (Batch), um aviso aparece quando os arquivos escolhidos misturam calibrados e não calibrados (os valores destes saem em escala digital e não se comparam).</li>
            <li><strong>Todos os arquivos.</strong> O botão <K>Todos os arquivos</K> dá o mesmo valor a todos os arquivos da lista (o caso comum: várias gravações feitas com o mesmo microfone e o mesmo ganho). A opção <K>Usar também nos arquivos adicionados depois</K> estende o valor aos arquivos que você enviar nesta sessão; ela vale só até recarregar a página. Um arquivo processado herda sempre a calibração do original.</li>
            <li><strong>Gravações do calibrador ficam à parte.</strong> Um WAV enviado pelo botão de envio de <K>Medir a partir de uma gravação do calibrador</K> não é um arquivo de análise: ele não aparece na lista de arquivos, no Lote, em <K>Comparar com</K>, em <K>Todos os arquivos</K> nem nas exportações, e vai para uma linha própria, <K>Gravações do calibrador</K>, com o botão de remover. Se você escolher como calibrador um arquivo que já era de análise, nada muda nele. A marca de calibrador fica guardada na cópia do navegador, então sobrevive a um reinício do servidor e a recarregar a página.</li>
            <li><strong>A partir de um calibrador.</strong> Grave o calibrador acústico <Cite ids={['iec60942']} /> (94 dB ou 114 dB SPL, em geral a 1 kHz; outros níveis e frequências, como um pistofone a 250 Hz, também servem) com o mesmo microfone, ganho de entrada e interface das suas medições, e envie o WAV (ou use um arquivo já carregado). Em <K>Medir a partir de uma gravação do calibrador</K> escolha o arquivo, o nível e a frequência e clique em <K>Medir a sensibilidade</K>. O servidor filtra o sinal numa banda de 1/3 de oitava em torno do tom (zumbido e ruído fora da banda não contam), acha o trecho mais estável de até 3 s (deixa de fora o começo, em que o calibrador é encaixado, e o fim, em que é retirado) e calcula (se o tom não estiver na frequência informada, por exemplo um pistofone de 250 Hz medido como 1 kHz, a medida é recusada e a mensagem diz em que frequência está o tom mais forte):</li>
          </UL>
          <P>
            sensibilidade [mV/Pa] = V<sub>rms</sub> · 1000 / p<sub>rms</sub>, com V<sub>rms</sub> = RMS das amostras do tom × V<sub>FS</sub> e p<sub>rms</sub> = 20 µPa · 10<sup>L/20</sup>.
          </P>
          <P>
            Exemplo: o calibrador de 94 dB SPL dá p<sub>rms</sub> ≈ 1,002 Pa. Se o tom gravado tem RMS de 0,05 (−26 dBFS) e o fundo de escala é 1 V, V<sub>rms</sub> = 50 mV e a sensibilidade é ≈ 50 mV/Pa.
            O fundo de escala entra como fator: a mesma gravação lida com 2 V é a de um microfone com o dobro da sensibilidade. O resultado é exatamente o inverso da regra do Eq. 2, então um arquivo calibrado com ele mostra o nível do calibrador (94 dB, 114 dB) ao ser medido.
            Em tons sintéticos, com ruído e com entrada gradual, o valor recuperado fica a menos de 0,05 dB do valor verdadeiro (<code>dev-tests/test_calibrator.py</code>).
          </P>
          <P>
            O resultado vem com a frequência em que o tom foi achado, o seu nível em dBFS, o trecho usado e avisos (saturação, tom impuro ou instável, frequência longe da informada). Depois, <K>Aplicar ao arquivo selecionado</K> ou <K>Aplicar a todos</K>.
            A página Aquisição de dados tem um assistente que mede o calibrador ao vivo, no navegador; aqui a medida é feita no servidor, sobre um arquivo já carregado.
          </P>
        </Section>
        <Section id="cal-sensores" title="Sensores salvos na conta" level={3}>
          <P>
            Com uma conta gratuita, você cadastra uma vez os seus microfones, acelerômetros e martelos (nome, fabricante, modelo, número de série, sensibilidade, fundo de escala, data da calibração e validade em meses) e os escolhe numa lista na calibração do Pós-processamento, no Lote, na Aquisição de dados e na Análise de sistemas. O botão ao lado da lista abre o cadastro, que também está em <K>Minha conta</K>. Sem conta, digitar continua como sempre.
          </P>
          <UL>
            <li><strong>Mesmo cálculo.</strong> Escolher um sensor só preenche os campos: o resultado é idêntico, bit a bit, ao de digitar o mesmo número.</li>
            <li><strong>Unidades.</strong> Microfone em mV/Pa, acelerômetro em mV/(m/s²) (mV/g é aceito e convertido com g = 9,80665 m/s²), martelo em mV/N. Um canal de pressão só lista microfones.</li>
            <li><strong>Cópia no arquivo.</strong> O arquivo calibrado guarda uma cópia do sensor. Editar ou excluir o sensor depois não o muda; digitar outra sensibilidade descarta a cópia. Nome, número de série e data da calibração saem nos metadados das exportações, no relatório e no arquivo de projeto, que abre sem conta.</li>
            <li><strong>Validade.</strong> Calibração vencida, ou que vence em até 30 dias, gera um aviso. Nada é bloqueado.</li>
            <li><strong>Depois do calibrador.</strong> Com um sensor escolhido, a medição oferece atualizar a sensibilidade e a data dele. O valor medido ao vivo na Aquisição de dados inclui o ganho do navegador e da interface naquele momento.</li>
            <li><strong>CSV.</strong> A lista pode ser exportada e importada em CSV.</li>
          </UL>
          <P>O arquivo de configuração (<code>.json</code>) guarda a calibração, mas não o sensor; o projeto (<code>.pysqa</code>) guarda os dois.</P>
        </Section>
        <P>
          Em dBFS, todas as vistas usam a mesma referência: 0 dBFS é um tom senoidal de amplitude máxima. Assim um tom lê o mesmo número no
          <strong> espectro</strong>, nas <strong>bandas de 1/3 de oitava</strong>, no espectrograma e no mapa de ordens (o valor eficaz em relação
          ao fundo de escala mais 3,01 dB). Em dB SPL, todas usam o valor eficaz em relação a 20 µPa.
        </P>
      </Section>

      {/* ── 4 ── */}
      <Section id="trecho" title="Seleção de trecho">
        <P>
          Muitas vezes só uma parte da gravação interessa: um ruído de partida, um evento, um trecho estável. Na vista Tempo e frequência,
          arraste sobre a forma de onda (ou digite os limites na barra <K>Trecho</K>) para escolher o trecho. Todas as vistas, as
          métricas e o lote passam a usar apenas esse trecho, e os eixos de tempo continuam mostrando o tempo original do arquivo.
        </P>
        <Callout kind="tip">Calcular só o trecho de interesse também reduz muito o tempo e a memória, principalmente nas métricas ECMA-418-2.</Callout>
      </Section>

      {/* ── 5 ── */}
      <Section id="visualizacoes" title="Visualizações">
        <Section id="v-onda" title="Forma de onda" level={3}>
          <P>
            Mostra a amplitude ao longo do tempo (em fundo de escala, ou em pascais se o arquivo estiver calibrado). Para arquivos
            longos, o PySQA desenha no máximo 8 000 pontos, mas guarda o <em>máximo e o mínimo</em> de cada trecho, de modo que picos
            curtos e saturação nunca desaparecem do desenho. O pico do arquivo inteiro aparece abaixo do gráfico.
          </P>
          <P>
            Acima do gráfico, a tabela <strong>Estatísticas do sinal</strong> traz <strong>média</strong>, <strong>desvio</strong>,
            <strong> mínimo</strong> e <strong>máximo</strong> das amostras do trecho escolhido, como o espectro ao lado, ou do arquivo inteiro sem trecho (em fundo de escala, ou em pascais se calibrado); o título da tabela diz qual.
            Com a calibração informada, aparecem também os níveis em dB re 20 µPa: <strong>LZeq</strong> e <strong>LAeq</strong> (nível equivalente
            sem ponderação e com ponderação A), <strong>LZmax</strong> e <strong>LAmax</strong> (maior nível com resposta <em>Fast</em>, 125 ms) e
            <strong> Lpeak</strong> (maior valor instantâneo de pressão, sem ponderação). Um arquivo estéreo tem uma linha por canal, e o arquivo
            de cada arquivo de <K>Comparar com</K>, outra.
          </P>
        </Section>

        <Section id="v-espectro" title="Espectro" level={3}>
          <P>
            O espectro mostra <em>quanta energia há em cada frequência</em>. O PySQA divide o trecho em blocos de <em>N</em> amostras
            com sobreposição, aplica uma janela a cada bloco, calcula a transformada rápida de Fourier (FFT) e <strong>promedia a potência</strong>
            dos blocos (método de Welch <Cite ids={['welch1967']} />). A resolução em frequência é Δf = fs / N, e a média de <em>K</em> blocos
            reduz a dispersão do ruído de banda larga em cerca de 1/√K, de modo que o resultado deixa de depender da duração do trecho.
            O padrão é N = 8192 a 48 kHz (Δf = 5,86 Hz), 50 % de sobreposição e janela de Hanning; um arquivo mais curto que um bloco usa uma única FFT.
            O título do cartão do espectro resume esses parâmetros em etiquetas; <em>Ajustar</em> abre a faixa de controles, onde você escolhe o <strong>bloco</strong> (ou <em>Arquivo inteiro</em>, uma única FFT com a máxima resolução), a
            <strong>sobreposição</strong>, a <strong>janela</strong> (Hanning, Hamming, Blackman, flat top, retangular) e a <strong>escala</strong>;
            a legenda abaixo dela informa Δf, o número de médias e a largura de banda equivalente de ruído (ENBW) realmente usados
            <Cite ids={['harris1978']} />.
          </P>
          <P>
            <strong>Escalas.</strong> Com <em>X</em><sub>k</sub> a FFT do bloco, <em>w</em> a janela, <em>S</em><sub>w</sub> = Σ<em>w</em> e
            <em> S</em><sub>2</sub> = Σ<em>w</em>²: na escala <strong>Espectro</strong>, cada linha vale 2·⟨|<em>X</em><sub>k</sub>|²⟩ / <em>S</em><sub>w</sub>² (mean square
            de um tom que cai na linha; o nível é 10·log<sub>10</sub> disso sobre (20 µPa)², em <strong>dB SPL</strong>, ou em dBFS de pico se o arquivo não está calibrado: um tom
            de 94 dB SPL aparece com 94 dB). Na escala <strong>DEP</strong> (densidade espectral de potência), cada linha vale 2·⟨|<em>X</em><sub>k</sub>|²⟩ / (fs·<em>S</em><sub>2</sub>), em
            Pa²/Hz, e o nível é dado em <strong>dB re (20 µPa)²/Hz</strong> (ou <strong>dBFS/Hz</strong>, em relação a 1 FS²/Hz). A integral da DEP em frequência é o valor
            quadrático médio do sinal (Parseval), e a DEP de um ruído branco não muda com N; já o nível por linha de um ruído sobe 10·log<sub>10</sub>(N) com o bloco.
            As duas escalas se relacionam por <em>S</em> = DEP · ENBW, com ENBW = fs·<em>S</em><sub>2</sub> / <em>S</em><sub>w</sub>² (1,5 linha para Hanning)
            <Cite ids={['bendat2010']} />. Use <em>Espectro</em> para ler tons e <em>DEP</em> para comparar ruídos de banda larga medidos com resoluções diferentes.
            Um espectro com muitas linhas (por exemplo uma FFT do arquivo inteiro) é desenhado com cerca de 2400 pontos: na DEP cada ponto é a
            <strong> média de potência</strong> das suas linhas, e no Espectro é a <strong>maior</strong> delas, para que um tom mantenha o nível. A exportação
            traz até 262 144 linhas na resolução completa, e os metadados dizem se houve redução e de que tipo.
          </P>
          <Figure n={1} title="Espectro de dois tons (1 kHz a 94 dB e 3 kHz a 74 dB) em ruído fraco. Os picos leem os níveis verdadeiros."
            note="Sinal sintético de 4 s, calibrado, uma FFT do trecho inteiro. Para um tom entre duas linhas da FFT, a janela de Hanning pode subestimar o pico em até cerca de 1,4 dB (a janela flat top, em menos de 0,1 dB).">
            <SpectrumChart />
          </Figure>
          <P>
            Para desenhar rápido, o espectro é reduzido a 2 400 pontos em eixo logarítmico: cada ponto guarda o <em>pico</em> da sua
            faixa (nenhum tom desaparece). Em arquivos estéreo há uma curva por canal, esquerdo e direito. O desenho segue a ideia da análise espectral por
            janelas descrita por Harris <Cite ids={['harris1978']} />.
          </P>
          <P>
            <strong>Eixos.</strong> Na faixa acima do espectro, <K>Frequência</K> aceita o início e o fim do eixo em Hz (por exemplo, 20 e 10000) e há botões prontos
            (20 Hz–20 kHz, 20 Hz–10 kHz, 100 Hz–5 kHz); <K>Nível</K> faz o mesmo no eixo vertical. <K>Auto</K> volta ao ajuste automático. Arrastar o gráfico para ampliar também atualiza esses campos, e o
            intervalo escolhido é mantido ao trocar de arquivo ou ao marcar pontos.
          </P>
          <P>
            <strong>Cursores com o botão direito.</strong> Clique com o botão direito sobre o gráfico para abrir um menu no ponto indicado:
            <K>Marcar este ponto</K> (a frequência e o nível da curva mais próxima), <K>Marcar o pico mais próximo</K> (o maior valor da curva em 1/3 de oitava ao redor do clique, útil para ler um tom sem acertar a linha da FFT),
            <K>Harmônicos a partir daqui</K> ou <K>a partir do pico mais próximo</K> (desenha f₀, 2×, 3× … até o fim do eixo, no máximo 40 linhas, cada uma rotulada nas dez primeiras), <K>Eixo: começar aqui</K> e <K>terminar aqui</K>,
            e <K>Limpar marcas e harmônicos</K>. O menu se move com as setas e fecha com Esc. A fundamental também pode ser digitada em <K>f₀</K>. Um clique simples com o botão esquerdo
            deixou de marcar pontos, para que um clique sem querer não suje o gráfico; o valor sob o ponteiro continua aparecendo ao passar o mouse.
          </P>
        </Section>

        <Section id="v-espectrograma" title="Espectrograma" level={3}>
          <P>
            O espectrograma divide o sinal em blocos curtos e calcula o espectro de cada um; o resultado é uma imagem em que o eixo
            horizontal é o tempo, o vertical é a frequência e a cor é o nível. É a ferramenta certa para sons que mudam: acelerações,
            apitos, impactos. O método é a transformada de Fourier de tempo curto <Cite ids={['allen1977']} />.
          </P>
          <Figure n={2} title="Espectrograma de um sinal de varredura (chirp) de 200 Hz a 3,8 kHz: a frequência sobe com o tempo."
            note="NFFT 256, 50 % de sobreposição, janela de Hanning, fs = 8 kHz.">
            <SpectrogramChart />
          </Figure>
          <Table
            head={['Parâmetro', 'Padrão', 'Efeito']}
            widths={['24%', '16%', '60%']}
            rows={[
              ['NFFT', '2048', 'Tamanho do bloco. Maior = frequências mais finas, tempo mais borrado (Δf = fs / NFFT).'],
              ['Overlap', '75 %', 'Quanto um bloco repete do anterior. Mais sobreposição = imagem mais suave, cálculo mais lento.'],
              ['Window', 'Hanning', 'Forma da janela de cada bloco (veja “Janelamento” abaixo).'],
              ['Colormap / Freq. scale', 'magma / log', 'Aparência e eixo de frequência (logarítmico ou linear).'],
              ['Max frequency', '20 kHz', 'Corta o eixo vertical (limitado à frequência de Nyquist).'],
              ['Dynamic range', '90 dB', 'Faixa de dB abaixo do máximo que recebe cor; o que está abaixo vira o piso.'],
            ]}
          />
          <Callout kind="info">
            Há um compromisso inevitável: blocos longos resolvem bem a frequência e mal o tempo; blocos curtos fazem o contrário. A
            cor é o nível do valor eficaz de cada linha, na mesma escala do espectro: <strong>dB SPL</strong> se o arquivo está calibrado (um tom de 1 Pa eficaz aparece com 94 dB,
            qualquer que seja a NFFT ou a janela), ou <strong>dBFS</strong> se não está (0 dBFS é um tom de amplitude máxima); o título da barra de cores diz qual. Com mais de 400 colunas de tempo, o PySQA
            agrupa as colunas e mostra, para cada frequência, o <em>maior</em> valor do grupo, de modo que um estalo de poucos milissegundos não desaparece da imagem
            (antes, uma coluna a cada <em>k</em> era descartada).
          </Callout>
          <P>
            <strong>Cursores.</strong> Um clique no espectrograma marca o cursor 1; o seguinte, o cursor 2 (os cliques alternam; os botões da barra
            <em> Cursores</em>, abaixo do gráfico, escolhem qual vem a seguir, e o × os remove). Cada cursor lê a célula sob ele: o instante e a frequência do
            centro da célula e o nível, na unidade da barra de cores. A barra mostra também <strong>Δ = cursor 2 − cursor 1</strong>: tempo, frequência, intervalo em
            oitavas (log₂ f₂/f₁) e nível. Com arquivos comparados, os cursores ficam no mesmo instante e frequência ao trocar o arquivo mostrado, e uma tabela dá o nível
            de cada arquivo nesses pontos, cada um com o seu trecho e a sua calibração (“—” quando o ponto fica fora do trecho do arquivo). Com o eixo de tempo
            reduzido (mais de 400 colunas), o nível lido é o máximo do grupo de colunas.
          </P>
        </Section>

        <Section id="v-oitava" title="Bandas de 1/3 de oitava" level={3}>
          <P>
            O ouvido não distingue frequências isoladas tão bem quanto faixas largas; por isso, em acústica é comum resumir o espectro
            em bandas cuja largura é 1/3 de oitava. O PySQA usa as 31 frequências centrais preferenciais, de 20 Hz a 20 kHz
            <Cite ids={['iso266']} /> como rótulos; os cálculos usam as frequências exatas da IEC 61260-1 <Cite ids={['iec61260']} />, de base 10:
            G = 10<sup>3/10</sup>, f<sub>m</sub> = 1000·G<sup>k/3</sup> Hz (k = −17 … +13) e limites f<sub>c</sub>·G<sup>∓1/6</sup> (por exemplo, a banda
            de 1 kHz vai de 891 a 1122 Hz). Cada banda é um filtro passa-banda de Butterworth de 6ª ordem, aplicado <em>só para a frente</em> (como num
            analisador em tempo real; a fase zero dos filtros em dois sentidos elevaria a resposta ao quadrado e daria −6 dB na borda da banda). Para
            que as bandas graves fiquem estáveis e exatas a 48 kHz, o sinal é decimado por fatores de 2 até que a taxa de amostragem da banda fique entre 12 e 24 vezes
            a sua frequência central (as bandas mais altas são calculadas após interpolação, para que a distorção da transformação bilinear perto de Nyquist não
            tire a resposta dos limites). O nível é o valor eficaz (RMS) do sinal filtrado; o início do filtro é aquecido com uma extensão suave do
            próprio sinal, que é descartada. Bandas acima de 98 % da frequência de Nyquist são omitidas.
          </P>
          <P>
            <strong>Conformidade.</strong> O teste <code>dev-tests/test_octave_iec.py</code> mede, com tons puros, a atenuação relativa de cada banda nas frequências
            da Tabela 1 da IEC 61260-1 (classe 1) a 44,1, 48 e 96 kHz: todas ficam dentro dos limites. Ruído branco: a soma das bandas difere do nível de
            banda larga em menos de 0,1 dB. Um tom na borda de duas bandas aparece em cada uma com cerca de −3,4 dB, e a soma de energia das duas dá o nível verdadeiro
            com erro de 0,4 dB. A versão anterior (Butterworth de 4ª ordem em dois sentidos, bordas de base 2) perdia 0,45 dB no ruído branco e 1,9 dB num tom na borda.
          </P>
          <P>
            <strong>Início e fim do arquivo.</strong> Uma gravação começa e termina de repente, e um filtro "toca" nessas bordas. Antes de filtrar, cada ponta
            é prolongada por predição linear (Burg, ordem 32): um tom continua como ele mesmo e o ruído se apaga suavemente. O mesmo vale para a ponderação A/C.
            Sem isso, um tom de 1 kHz a 94 dB chegava a ler 41–65 dB(A) nas bandas de 20 a 63 Hz, conforme a fase da primeira amostra; agora fica abaixo de 24 dB.
          </P>
          <Figure n={3} title="Níveis em 1/3 de oitava de um ruído branco e de um ruído rosa, ambos com 70 dB SPL no total."
            note="O ruído branco tem a mesma energia por hertz, então sobe 3 dB por oitava nas bandas; o rosa tem a mesma energia por oitava e fica plano.">
            <OctaveChart />
          </Figure>
          <Callout kind="warn" title="Não é um instrumento certificado">
            Os filtros foram projetados e verificados contra os limites da classe 1 da IEC 61260-1 <Cite ids={['iec61260']} />, mas o PySQA não passou
            por os ensaios de avaliação de modelo da IEC 61260-2, e a qualidade do resultado depende também da cadeia de medição (microfone,
            calibração). Para conformidade formal, use um analisador certificado.
          </Callout>
          <P>
            Em <K>⚙</K> você escolhe a ponderação: <strong>Z</strong> (nenhuma) ou <strong>A</strong> (aplicada antes da divisão em bandas,
            veja “Ponderação em frequência”).
          </P>
        </Section>

        <Section id="v-envelope" title="Envelope" level={3}>
          <P>
            O envelope é o contorno da amplitude: a “capa” do sinal. Ele revela modulações, isto é, variações lentas de volume, que são
            a base de métricas como roughness e fluctuation strength. O PySQA o obtém pelo sinal analítico (transformada de Hilbert): a
            envoltória é o módulo desse sinal complexo <Cite ids={['marple1999']} />. Num arquivo calibrado o envelope está em pascais e o seu
            espectro em dB SPL (o RMS de cada componente de modulação); sem calibração, em fundo de escala e dBFS.
          </P>
          <Figure n={4} title="Tom de 400 Hz modulado em amplitude a 16 Hz (profundidade de 80 %) e seu envelope."
            note="O envelope sobe e desce 16 vezes por segundo, como a modulação.">
            <EnvelopeChart />
          </Figure>
          <UL>
            <li><strong>Smoothing (ms):</strong> média móvel opcional, para alisar o contorno (0 = desligada).</li>
            <li><strong>LPF (Hz):</strong> filtro passa-baixa opcional de 4ª ordem sobre o envelope, aplicado nos dois sentidos.</li>
            <li>O <strong>espectro do envelope</strong> mostra em que frequências o volume oscila (as frequências de modulação).</li>
          </UL>
        </Section>

        <Section id="v-ordens" title="Análise de ordens (RPM)" level={3}>
          <AccountNote />
          <P>
            Em máquinas rotativas (motores, compressores, ventiladores, engrenagens) boa parte do som acompanha a rotação. Uma{' '}
            <strong>ordem</strong> é um múltiplo da frequência de rotação do eixo: a ordem <em>k</em> a <em>n</em> rpm está em{' '}
            <em>k</em>·<em>n</em>/60 Hz (a ordem 2 de um motor a 3000 rpm está em 100 Hz). A vista <K>Ordens</K> mostra sete gráficos (no celular, escolhidos numa lista).
          </P>
          <UL>
            <li><strong>RPM × ordem:</strong> o sinal é reamostrado em passos constantes de ângulo do eixo (o ângulo é a integral da curva de RPM), cortado em blocos de 1/Δordem rotações com 50 % de sobreposição e janela Hann. Cada ordem fica numa linha reta, mesmo numa aceleração rápida, sem o espalhamento de um espectro comum <Cite ids={['fyfe1997']} />. Antes da reamostragem um passa-baixa retira o que dobraria sobre as ordens na menor rotação; onde isso cortou uma ordem alta em alta rotação, a célula fica vazia.</li>
            <li><strong>RPM × frequência:</strong> o espectro (Hann, NFFT) de cada quadro, colocado na RPM média do quadro; quadros do mesmo passo de RPM são promediados em potência. As ordens cortadas aparecem como retas pontilhadas. O passo de RPM automático é o de cerca de 80 passos na faixa, mas nunca mais fino que a variação de RPM entre dois blocos de ordem seguidos (percentil 90), arredondado para 1, 2, 5, 10, 20, 25, 50, 100&hellip; rpm: numa aceleração rápida todo passo recebe pelo menos um bloco, e os cortes de ordem não ficam com buracos.</li>
            <li><strong>Cortes de ordem:</strong> o nível RMS de cada ordem escolhida em função da RPM (potência da linha da ordem e das duas vizinhas, dividida pela largura de banda de ruído da janela: exato para uma ordem sobre uma linha, −0,1 dB a meia linha), com o nível global tracejado. Ordens a menos de três linhas uma da outra (3 × Δordem) vazam uma no corte da outra; o resumo avisa, e uma resolução mais fina resolve. A resolução padrão é 0,125 ordem (blocos de 8 rotações), e uma ordem a cortar precisa cair numa linha (um múltiplo da resolução). Um corte acima da ordem máxima das configurações sobe a ordem máxima só nessa análise, e o resumo avisa (<em>Ordem máxima: 20 → 24</em>).</li>
            <li><strong>Vold-Kalman:</strong> o nível de cada ordem a cortar pelo filtro de Vold-Kalman <Cite ids={['vold1993', 'tuma2005']} />, em função da RPM ou do tempo. O sinal é multiplicado por e<sup>−jθ</sup>, com θ = 2π·ordem·(rotações do eixo), o que leva a ordem para perto de 0 Hz; a envoltória complexa <em>z</em> é a que minimiza o erro em relação a esse sinal mais <em>r</em>² vezes a energia da sua diferença de 1ª ou 2ª ordem (1 ou 2 polos), um sistema de bandas resolvido de uma vez (filtro de fase zero). O nível RMS da ordem é √2·|<em>z</em>|. O peso <em>r</em> sai da largura de banda B escolhida, a faixa de −3 dB em torno da ordem: <em>r</em>² = (√2 − 1)/(2 − 2·cos(π·B/fs))<sup>p</sup>. Para bandas estreitas o sinal demodulado é antes decimado para cerca de 40·B amostras por segundo. Diferente dos cortes, não há blocos de rotações: o nível acompanha variações rápidas de amplitude, limitado só pela banda. Banda estreita separa melhor ordens próximas, tons fixos e ruído; larga acompanha melhor variações rápidas. Por padrão as ordens são <strong>extraídas em conjunto</strong>: todas dividem a mesma equação de dados (o sinal ≈ soma das ordens), e o mínimo conjunto é alcançado por iterações de Gauss-Seidel em blocos, cada ordem resolvida pelo filtro de uma ordem sobre o sinal menos as estimativas atuais das outras, até que nenhuma mude mais que 0,5 % do RMS do sinal (no máximo 12 iterações; o resumo mostra quantas foram). Assim, onde duas ordens passam a menos de B uma da outra, cada uma fica com a sua parte em vez de as duas se somarem. Com <K>Uma a uma</K> (engrenagem) cada ordem é extraída sozinha, mais rápido, e ordens próximas se somam. Um tom fixo que não é ordem (uma ressonância) não entra na equação: onde uma ordem passa por ele a menos de B, ele soma no nível dessa ordem. O primeiro e o último 1/B segundo (e o trecho antes do primeiro pulso do tacômetro) ficam fora das médias por passo de RPM e aparecem sombreados no eixo do tempo. Os botões <K>Só as ordens</K> e <K>Sem as ordens</K> criam um arquivo novo, do arquivo inteiro, com a soma das ordens extraídas ou com o sinal menos elas, em todos os canais menos o do tacômetro (mantido, para que o arquivo novo possa ser analisado de novo); ouça-o, compare com o original ou calcule métricas nele.</li>
            <li><strong>Métrica × RPM:</strong> uma métrica (loudness, sharpness, flutuação rápida, nível LAF&hellip;), escolhida no seletor acima do gráfico, em função da RPM. A curva da métrica no tempo é calculada como na vista da métrica (mesmo canal, trecho e calibração; o tipo de campo e a precisão ficam ao lado do seletor); cada ponto recebe a RPM do seu instante (interpolada na curva de RPM) e os pontos de um mesmo passo de RPM são agrupados: a linha cheia é a média do passo (média de energia para níveis em dB, como o LAF) e a pontilhada o máximo. O passo de RPM é o da análise de ordens, então os gráficos se alinham. Só vale para métricas com curva no tempo; as de valor único (TNR, PR, SII, IPM&hellip;) mostram um aviso. Numa aceleração lenta cada passo junta mais pontos; numa rápida, a média de um passo vem de poucos instantes, e o número de pontos aparece ao passar o mouse.</li>
            <li><strong>Métrica das ordens:</strong> quanto de uma métrica vem de cada ordem. O botão <K>Separar as ordens</K> divide o arquivo inteiro, por uma extração Vold-Kalman com as ordens, a banda e os polos do gráfico Vold-Kalman, em um arquivo por ordem e um com o resto (o arquivo sem as ordens); as partes somam exatamente o arquivo e entram na lista de arquivos, para ouvir, comparar ou usar no Lote. A métrica escolhida acima do gráfico é calculada no arquivo inteiro e em cada parte (mesmo canal, trecho, calibração e tipo de campo): em <K>Valor global</K>, lado a lado em barras; em <K>× RPM</K>, a curva de cada parte agrupada por passo de RPM, como em Métrica × RPM. Os valores ficam na linha abaixo do gráfico. Métricas psicoacústicas não se somam: a loudness das partes não dá a do arquivo inteiro, e uma ordem sozinha pode soar diferente de quando mascarada pelas outras. As partes são refeitas, com os mesmos dados, quando a sessão é restaurada; mudar as ordens, a banda, os polos ou a fonte da RPM pede uma nova separação. O botão <K>Remover as partes</K> apaga da lista os arquivos das partes (o arquivo original fica).</li>
            <li><strong>RPM × tempo:</strong> a curva de RPM usada, para conferir.</li>
          </UL>
          <P>A RPM pode vir de duas fontes, escolhidas na engrenagem:</P>
          <UL>
            <li><strong>Tacômetro:</strong> um canal do próprio arquivo com pulsos (sensor óptico, magnético, encoder). As bordas de subida são detectadas com histerese (dois níveis, a meio caminho entre os estados baixo e alto do sinal), o instante de cada uma é interpolado entre amostras, e a RPM = 60/(Δt · pulsos por rotação) sai uma vez por rotação. Um pulso perdido ou extra (intervalo que foge mais de 20 % da mediana dos vizinhos) é ignorado e contado no resumo.</li>
            <li><strong>Pelo som:</strong> sem tacômetro, a RPM é a crista de uma ordem que você indica (por exemplo a ordem 2 de um motor de 4 cilindros a 4 tempos) dentro de uma faixa de RPM. A crista é seguida quadro a quadro pelo caminho de maior nível com penalidade para saltos, como nos métodos sem tacômetro baseados no espectrograma <Cite ids={['peeters2019']} />. A ordem escolhida deve ser a mais forte da faixa: se outra ordem for mais forte, a RPM sai multiplicada pela razão entre elas. O aviso <em>Crista fraca</em> aparece quando a crista mal se destaca do ruído, <em>Saltos na RPM</em> quando a RPM se afasta da tendência mais de 10 % entre dois quadros (a crista trocou de ordem) e <em>RPM no limite da faixa</em> quando ela fica presa num extremo da faixa (ordem errada ou faixa que não contém a rotação), e <em>Linha forte em 1/2 da crista</em> quando há uma linha quase tão forte quanto a crista na metade (ou num terço) da frequência dela (a ordem indicada pode ser um múltiplo da real, e a RPM sairia 2 ou 3 vezes alta); confira sempre o gráfico RPM × tempo. Ao lado desses avisos há o botão <K>Ajustar a RPM</K>, que abre as configurações. Se outro canal do arquivo for um trem de pulsos (um tacômetro), o resumo oferece <K>Usar tacômetro (canal X)</K>: com ele a RPM sai exata. Cada quadro dura algumas décimas de segundo, então numa mudança muito brusca de rotação (milhares de rpm por segundo) a crista erra nas quinas: nesses casos prefira o tacômetro.</li>
          </UL>
          <P>
            Os níveis estão em dB SPL com o arquivo calibrado (dBFS sem calibração), como no espectrograma. A análise usa o canal das
            métricas e um arquivo por vez (o A). A exportação traz os cortes, o mapa de ordens, a curva de RPM os níveis Vold-Kalman por passo de RPM e a métrica × RPM da métrica escolhida no gráfico (média, máximo e número de pontos por passo). A validação com uma
            aceleração sintética de RPM conhecida está em <em>Documentação &gt; Validação</em>. A validação do filtro de Vold-Kalman
            (banda de −3 dB, nível de uma ordem estável e de uma aceleração) também está lá.
          </P>
        <Figure n={5} title="Uma aceleração em hertz e em ordens. Anime e compare: em frequência os picos andam; em ordens ficam parados e é a ressonância fixa que anda."
          source={<>PySQA (esquema nesta página); rastreamento de ordens segundo <Cite ids={['fyfe1997']} />.</>}
          note="Sinal esquemático: ordens 1, 2 e 4 e uma ressonância estrutural em 180 Hz, que amplifica a ordem que passa por ela.">
          <OrdersDemo />
        </Figure>
        </Section>

        <Section id="v-comparar" title="Comparar vários arquivos" level={3}>
          <P>
            Em <K>Comparar com</K>, na barra lateral, marque os arquivos a sobrepor ao selecionado. O arquivo selecionado é a <strong>referência (A)</strong>; os marcados são B, C, D&hellip;
            na ordem em que foram marcados. No máximo <strong>8 arquivos ao mesmo tempo</strong>, A incluído; <K>Limpar</K> desmarca todos. Cada arquivo usa o <strong>seu próprio trecho</strong> e a <strong>sua própria calibração</strong>;
            se um estiver calibrado e outro não, as vistas avisam que os níveis estão em unidades diferentes (dB SPL e dBFS).
          </P>
          <P>
            <strong>Cores.</strong> Cada arquivo tem uma cor fixa, a mesma em todas as vistas e na lista. Com um só arquivo valem as cores de sempre (verde-azulado no tempo, laranja na frequência, âmbar no envelope);
            com vários, cada arquivo usa a sua. A paleta tem 8 cores, escolhidas para o fundo escuro e para as deficiências comuns de visão de cores (protanopia, deuteranopia, tritanopia): as quatro últimas
            também são tracejadas, de modo que duas cores parecidas continuam distinguíveis pela linha. A legenda fica <strong>acima</strong> do gráfico, não sobre ele, numa linha que rola de lado no celular; um clique em um arquivo da legenda oculta ou mostra as suas curvas.
          </P>
          <UL>
            <li><strong>Forma de onda:</strong> os arquivos são sobrepostos com transparência, o mais alto desenhado primeiro para que os mais baixos continuem visíveis. Empilhar um gráfico por arquivo não deixaria lugar para o espectro, e o objetivo é ver os níveis na mesma escala. Um canal direito aparece pontilhado.</li>
            <li><strong>Espectro, 1/3 de oitava, envelope:</strong> uma curva por arquivo. Na vista de 1/3 de oitava, com vários arquivos as barras agrupadas dão lugar a linhas com marcadores, que continuam legíveis com oito arquivos.</li>
            <li><strong>Métricas:</strong> as curvas no tempo e as curvas específicas (por banda) de todos os arquivos. Os cálculos são pedidos ao servidor dois de cada vez, na ordem A, B, C&hellip;: o servidor calcula um por vez e enfileira os outros, e cada arquivo mostra a sua vez e o seu progresso.</li>
            <li><strong>Espectrograma:</strong> continua mostrando um arquivo por vez, com um seletor de arquivo no alto.</li>
          </UL>
          <P>
            <strong>Modo Δ.</strong> O botão <K>Δ vs A</K> aparece no espectro, no 1/3 de oitava e nas métricas e desenha, para cada arquivo comparado, <strong>o arquivo menos A</strong>, com o rótulo do eixo <em>Δ (X − A)</em> e a linha em zero, que é o A.
            O que é subtraído em cada caso:
          </P>
          <UL>
            <li><strong>Espectro:</strong> a diferença de nível em dB, ponto a ponto, no eixo de frequência do A; o outro espectro é interpolado linearmente nele (e fica sem valor onde o seu eixo não chega).</li>
            <li><strong>1/3 de oitava:</strong> a diferença em dB, banda a banda, com as bandas casadas pela frequência central.</li>
            <li><strong>Métricas, curva no tempo:</strong> a diferença absoluta dos valores, depois de reamostrar a curva do outro arquivo no eixo de tempo do A (interpolação linear; fora da duração do outro arquivo a linha tem uma lacuna).</li>
            <li><strong>Métricas, curva específica:</strong> a diferença absoluta no eixo comum do A (por exemplo, a loudness específica no eixo Bark). Não existe para as listas de tons (TNR e PR), que não têm um eixo comum.</li>
          </UL>
          <P>
            <strong>Escuta A/B e teclas 1&ndash;8.</strong> Com arquivos em <K>Comparar com</K>, o player ganha um botão por arquivo (<K>A</K>, <K>B</K>, <K>C</K>&hellip;). As teclas <K>A</K> e <K>B</K> escolhem o A e o B, e <K>1</K> a <K>8</K> escolhem o primeiro até o oitavo arquivo
            (<K>1</K> é o A, <K>2</K> o B&hellip;). A troca acontece <strong>no mesmo ponto da reprodução</strong>, sem parar, e continua tocando se já estava tocando: é a forma mais direta de ouvir
            a diferença entre o original e o processado. Todos ficam carregados juntos, então a troca é quase imediata. Se o arquivo escolhido for mais curto, a troca cai no fim dele. As teclas
            são ignoradas enquanto você digita em um campo. Ouça sempre no mesmo volume; o PySQA não iguala a loudness dos arquivos, e um som mais alto tende a parecer melhor.
          </P>
        </Section>

        <Section id="v-cartao" title="Cartão de resultado" level={3}>
          <P>
            Ao escolher uma métrica, o topo da tela mostra um cartão com o resultado: o valor principal em destaque, com a unidade; o nome da métrica e a <strong>norma</strong> que ela implementa
            (o mesmo texto que vai nos metadados das exportações); os <strong>valores secundários</strong> (nas métricas com curva no tempo: média, N5, N10, N50 e máximo, com a letra da métrica; na loudness ISO 532-1:
            N5, N estacionária e Nmax, com o seletor <K>Método</K> que escolhe qual deles fica em destaque); e <strong>aquilo de que o número depende</strong>: a calibração
            (<em>calibrado, X mV/Pa</em>, com o fundo de escala se não for 1 V, ou o selo âmbar <em>Não calibrado: fundo de escala = 1 Pa</em>), o tipo de campo (nas métricas em que ele vale) e o trecho analisado.
          </P>
          <P>
            Com <K>Comparar com</K>, o cartão compara os arquivos. Com <strong>um</strong> arquivo comparado, é uma tabela com o A (o selecionado), o B, a diferença <strong>Δ = B − A</strong> e a diferença relativa <strong>Δ % = (B − A) / |A|</strong>, relativa ao A (o arquivo de referência), para o valor principal e para cada valor secundário.
            Com <strong>mais</strong> de um, é uma tabela com uma linha por arquivo (o A primeiro), o valor principal e os secundários em colunas, e <strong>Δ = X − A</strong> e <strong>Δ % = (X − A) / |A|</strong>, relativas ao A, para o valor principal. Um valor em dB não tem Δ %: a porcentagem dependeria da referência do nível. A convenção é a mesma em todos os casos, inclusive no modo Δ dos gráficos: o A (o arquivo selecionado) é a referência, a diferença é sempre <strong>X − A</strong> e a porcentagem é relativa ao A; um valor positivo significa que o arquivo comparado é maior que o A.
            O cartão pode ser <strong>dobrado em uma linha</strong> (valores e diferença) tocando no seu título ou na seta; no celular ele começa dobrado, para não empurrar o gráfico para baixo, e a escolha fica guardada.
            O botão <K>Copiar</K> leva os valores, como texto separado por tabulação, para uma planilha (inclui a calibração, o tipo de campo e o trecho).
          </P>
          <P>
            A linha <strong>Em palavras</strong> lê o valor principal (do A, quando há comparação). Ela tem duas partes. A <strong>comparação com o som que define a unidade</strong> é exata: a loudness como o nível de um tom de 1 kHz igualmente forte (phon; a ISO 532-1 e a ECMA-418-2 têm escalas de sone diferentes, e cada uma usa a sua: 60 phon são 4 sone na primeira e cerca de 2,8 na segunda), a agudeza, a flutuação rápida, a flutuação lenta e a tonalidade como fração do som de referência (1 acum, 1 asper, 1 vacil, 1 t.u.) e o nível A contra 85 dB(A), o limite de 8 h de exposição ocupacional.
            A <strong>faixa</strong> (baixa, moderada, alta, fora do comum) é um guia de leitura, não um limite de norma. No TNR e no PR, ela conta os tons proeminentes pelo critério da ECMA-74; na audibilidade tonal, diz se o ΔL fica acima do limiar. O “i” ao lado mostra o que a métrica mede e como ler, tirado do <a className="text-teal hover:underline" href="/docs/glossario">Glossário</a>, com um link para ouvir a escala nos <a className="text-teal hover:underline" href="/docs/exemplos">Sons de exemplo</a>.
            A IPM ainda não tem faixa.
          </P>
        </Section>

        <Section id="v-estatisticas" title="Estatísticas no tempo" level={3}>
          <P>
            Quando a métrica varia no tempo (loudness, roughness, tonality), uma tabela abaixo do valor global resume a curva: <strong>média</strong>,
            <strong> desvio</strong>, <strong>mínimo</strong>, <strong>máximo</strong> (com o instante em que ocorre) e os valores excedidos em 5, 10, 50, 90 e 95 % do tempo.
            Com <K>Comparar com</K>, cada arquivo comparado ganha uma linha na mesma tabela. O botão <K>Copiar</K> leva a tabela para uma planilha.
          </P>
          <UL>
            <li><strong>N5</strong> é o valor que a métrica ultrapassa em 5 % do tempo, isto é, o percentil 95 da curva. <strong>N95</strong> é o valor excedido em 95 % do tempo (percentil 5). A regra é a mesma para todas as métricas. A letra segue a métrica: N na loudness (o N5 da ISO 532-1), S na sharpness, R na roughness e P (percentil) nas demais; R5 de uma roughness é apenas o valor excedido em 5 % do tempo.</li>
            <li>Todos os pontos da curva pesam igual, porque os passos de tempo da métrica são uniformes. Pontos não numéricos ficam de fora.</li>
            <li>As estatísticas seguem o trecho escolhido e a calibração. A tabela só aparece nas métricas que têm curva no tempo; sharpness DIN e IPM não têm.</li>
            <li>No começo da curva há um transitório dos filtros, que entra no mínimo e na média. Para medir só a parte estável, escolha um trecho que comece depois dele.</li>
          </UL>
        </Section>
      </Section>

      {/* ── 6 ── */}
      <Section id="processamento" title="Processamento">
        <P>
          A aba <K>Processar</K> age sobre o arquivo selecionado; o botão na linha de cada arquivo da lista seleciona o arquivo e abre a aba. As ferramentas são Filtro, Equalizador, Ponderação, Recorte, Rampas, Janela, Ajuste de loudness e Ordens (que leva à vista Ordens). Todas geram um <strong>novo arquivo</strong> (em ponto flutuante de 32 bits, para
          não saturar) e preservam o original.
        </P>
        <P>
          <strong>Prévia antes e depois.</strong> Ao lado dos ajustes, o gráfico mostra o arquivo como está e como vai ficar: o espectro com o ganho do filtro, do
          equalizador ou da ponderação, ou a forma de onda com o recorte, as rampas ou a janela. Ela é calculada no navegador com as mesmas fórmulas do servidor e acompanha
          cada mudança, sem criar arquivo. Depois de <K>Aplicar</K>, o arquivo novo fica selecionado, para receber a próxima ferramenta, e <K>Comparar com o
          original</K> sobrepõe os dois. Na lista de arquivos, cada arquivo processado mostra a sequência do que foi aplicado.
        </P>
        <P>
          <strong>Gráficos no celular:</strong> arrastar o dedo sobre um gráfico rola a página, e um toque mostra os valores do ponto. O botão <K>Ativar zoom e seleção</K>, abaixo do gráfico, passa os gestos para ele (ampliar, escolher um trecho na forma de onda) e mostra as suas ferramentas; <K>Concluir</K> devolve a rolagem.
        </P>
        <P>
          <strong>No celular</strong>, o botão com o nome do arquivo A, no topo da página, abre a lista de arquivos: um toque troca o arquivo, <K>Comparar</K> o
          sobrepõe ao A, e <K>Calibração e mais</K> abre o painel lateral.
        </P>
        <P>
          <strong>Desfazer e refazer.</strong> Os botões de seta na barra de cima (e <K>Ctrl</K> <K>Z</K> / <K>Ctrl</K> <K>Shift</K> <K>Z</K>) desfazem e refazem as
          etapas de processamento: filtros, recorte, rampas, janela, ponderação, ajuste de sonoridade e os filtros e separações de ordens. Desfazer remove o arquivo criado pela etapa e
          volta ao arquivo de origem; refazer pede o mesmo arquivo ao servidor de novo, com o mesmo identificador, então ele sai idêntico e volta com a calibração e os
          canais que tinha. O botão de relógio mostra o histórico (até 30 etapas). Ele vale para a aba aberta e some ao recarregar a página; remover um arquivo à mão
          tira as etapas que dependem dele.
        </P>

        <Section id="p-filtros" title="Filtros" level={3}>
          <UL>
            <li><strong>Low-pass / High-pass:</strong> deixam passar o que está abaixo / acima da frequência de corte.</li>
            <li><strong>Band-pass / Band-reject:</strong> deixam passar / eliminam uma faixa entre duas frequências.</li>
            <li><strong>1/3-Octave EQ:</strong> 31 controles de −24 a +24 dB, um por banda. Aplicado diretamente no espectro: cada linha da FFT é multiplicada pelo ganho da banda a que pertence.</li>
            <li><strong>Harmonic Notch:</strong> uma série de filtros muito estreitos (entalhes) na frequência fundamental e em todos os seus harmônicos abaixo da frequência de Nyquist. O fator Q (padrão 30) controla a estreiteza: <em>largura = f / Q</em>, medida a −3 dB. Útil para remover o ruído de rede de 50/60 Hz e seus harmônicos. Aceita até 500 harmônicos (fundamental de pelo menos 48 Hz a 48 kHz); para o que estiver abaixo, use um passa-alta.</li>
          </UL>
          <P>
            Os filtros de corte são do tipo <strong>Butterworth</strong> <Cite ids={['butterworth1930']} />, de ordem 4 por padrão, a resposta mais plana
            possível na banda de passagem. Há também a variante Linkwitz-Riley.
          </P>
          <P>
            <strong>Ouvir o filtro antes de aplicar.</strong> Na ferramenta Filtro, o painel <K>Ouvir com o filtro</K> toca o arquivo em repetição e acompanha os valores à medida que você os muda
            (frequência de corte, método, fundamental e Q), sem gerar arquivo nenhum. <K>Com filtro</K> e <K>Sem filtro</K> alternam a escuta. O servidor devolve ao navegador os próprios coeficientes do filtro,
            e o navegador os aplica, o que dá o <strong>mesmo nível em cada frequência</strong> do arquivo final (conferido nos filtros de corte, nos de faixa e no notch). A diferença é a <strong>fase</strong>:
            o arquivo final usa fase zero e a prévia, não. Por isso, é um recurso para <em>escolher</em> o ajuste; confira o resultado no arquivo aplicado. O equalizador de 1/3 de oitava não tem prévia ao vivo, e um notch
            com harmônicos demais (fundamental muito baixa) também não.
          </P>
          <Callout kind="info" title="Filtros de fase zero">
            O PySQA aplica a resposta em amplitude do filtro sem mexer na fase: o filtro não atrasa nem deforma a forma de onda no tempo. A
            amplitude é a que o nome promete: um Butterworth de ordem N tem −3 dB na frequência de corte e cai 6·N dB por oitava; um
            Linkwitz-Riley de ordem N (dois Butterworth de ordem N/2 em cascata) tem −6 dB no corte. Até a versão 0.6 o filtro era rodado para
            frente e para trás <Cite ids={['gustafsson1996']} />, o que elevava a resposta ao quadrado (−6 dB no corte do Butterworth, −12 dB no
            do Linkwitz-Riley e o dobro da inclinação); agora a mesma fase zero é obtida no domínio da frequência, com a amplitude exata. Mova o controle:
          </Callout>
          <Figure n={6} title="Resposta de um filtro passa-baixa de 1 kHz: Butterworth e Linkwitz-Riley da mesma ordem."
            source="curvas teóricas do filtro analógico equivalente; o filtro digital do PySQA é muito próximo longe da frequência de Nyquist.">
            <FilterDemo />
          </Figure>
        </Section>

        <Section id="p-janelas" title="Janelamento" level={3}>
          <P>
            Uma <strong>janela</strong> é uma curva de pesos entre 0 e 1 que multiplica o trecho de sinal. Ao recortar um pedaço de som, as bordas
            “batem” de repente e criam artefatos no espectro (o chamado vazamento espectral). Janelas que chegam suavemente a zero nas bordas
            reduzem esse efeito <Cite ids={['harris1978']} />. A escolha é sempre um compromisso entre três coisas:
          </P>
          <UL>
            <li><strong>Lóbulo principal estreito</strong>: separa melhor duas frequências próximas.</li>
            <li><strong>Lóbulos laterais baixos</strong>: um tom forte não “contamina” o resto do espectro.</li>
            <li><strong>Ganho coerente alto</strong>: o sinal perde menos energia ao ser janelado.</li>
          </UL>
          <Figure n={7} title="As seis janelas do PySQA (à esquerda, no tempo) e suas respostas em frequência (à direita)."
            source="PySQA (cálculo próprio; janelas de 64 pontos, as mesmas fórmulas do módulo de janelamento)."
            note="O Kaiser usa β = 14, o valor padrão do PySQA. O Retangular não suaviza as bordas, por isso tem o lóbulo mais estreito e o vazamento mais alto.">
            <WindowDemo />
          </Figure>
          <Table
            head={['Janela', 'Quando usar']}
            widths={['22%', '78%']}
            rows={[
              ['Retangular', 'Sinais que já cabem exatamente no trecho (ou transientes que não podem ser suavizados).'],
              ['Hanning', 'Uso geral; é a janela do espectro e do espectrograma. Bom equilíbrio entre resolução e vazamento.'],
              ['Hamming', 'Parecida com a Hanning, com o primeiro lóbulo lateral mais baixo, mas que decai devagar.'],
              ['Blackman', 'Quando há tons fortes e fracos próximos e o vazamento precisa ser baixo.'],
              ['Bartlett', 'Janela triangular; simples, com vazamento moderado.'],
              ['Kaiser (β = 14)', 'Vazamento extremamente baixo (cerca de −106 dB), ao custo de um lóbulo principal bem largo (±4,7 linhas).'],
            ]}
          />
          <P>
            Em <K>Processar</K> &gt; <K>Janela</K> você escolhe o início e o fim do trecho no gráfico; o PySQA mostra o sinal janelado e a curva da janela antes
            de criar o novo arquivo.
          </P>
        </Section>

        <Section id="p-rampas" title="Rampas (fade)" level={3}>
          <P>
            Um som que começa ou termina fora do zero estala no fone. A ferramenta <K>Rampas</K> sobe o ganho de 0 a 1 no início do trecho e desce de 1 a 0 no fim,
            com meio ciclo de cosseno, w(t) = ½ [1 − cos(π t / T)], e não muda nada no meio. O padrão é 10 ms de cada lado; 0 desliga um dos lados. As duas rampas
            somadas precisam caber no trecho. Todos os canais recebem o mesmo ganho.
          </P>
          <P>
            Use nos estímulos do <K>Teste de júri</K>, que avisa quando um som começa ou termina de repente. Para comparar métricas, aplique as mesmas rampas a todos os
            arquivos: elas tiram um pouco de energia das pontas, o que pesa mais em sons curtos.
          </P>
        <Figure n={8} title="Por que um corte seco estala. Com rampa de 0 ms o tom começa e termina na crista; aumente a rampa e veja o espectro se limpar."
          source={<>PySQA (cálculo nesta página, mesma rampa de cosseno do servidor); sobre janelas, ver <Cite ids={['harris1978']} />.</>}
          note="Tom de 1 kHz de 40 ms. A rampa de entrada e a de saída têm a mesma duração.">
          <RampDemo />
        </Figure>
        </Section>

        <Section id="p-ponderacao" title="Ponderação em frequência (A e C)" level={3}>
          <P>
            O ouvido humano é pouco sensível a graves e a agudos extremos. As ponderações <strong>A</strong> e <strong>C</strong> da norma de
            medidores de nível sonoro <Cite ids={['iec61672']} /> imitam essa sensibilidade: a curva A atenua bastante os graves e é a
            usada em limites de ruído (dB(A)); a curva C é mais plana e costuma servir para sons de alto nível.
          </P>
          <Figure n={9} title="Curvas de ponderação A e C (resposta em magnitude) e os valores tabelados na norma."
            note="Ambas valem 0 dB em 1 kHz. Os círculos e losangos são os valores nominais da IEC 61672-1; as curvas passam por eles.">
            <WeightingDemo />
          </Figure>
          <P>
            O PySQA aplica a ponderação <strong>uma única vez</strong>, no domínio da frequência, com a resposta analítica exata da norma e fase
            zero. Verificamos a ponderação contra a tabela da norma em 44,1, 48 e 96 kHz, com diferença máxima de 0,1 dB.
          </P>
          <Callout kind="tip" title="Não pondere antes de calcular métricas psicoacústicas">
            Loudness, sharpness, roughness e as demais métricas já incluem, dentro do modelo, a resposta do ouvido. Aplicar A antes delas
            conta o mesmo efeito duas vezes.
          </Callout>
        </Section>

        <Section id="p-loudness" title="Ajuste de loudness" level={3}>
          <P>
            Para comparar o <em>timbre</em> de dois sons sem que a diferença de volume atrapalhe, a aba <K>Ajuste de loudness</K> ajusta o nível
            de um arquivo até que sua loudness (ISO 532-1, método estacionário, campo livre) seja igual à de um arquivo de referência
            <Cite ids={['iso532']} />. Como a loudness não é proporcional à amplitude (ela cresce com a amplitude elevada a cerca de 0,6),
            o PySQA parte dessa lei de potência e corrige o ganho em passos sucessivos, medindo a loudness de verdade, até acertar dentro
            de 0,5 %. Cada arquivo é lido com a sua própria calibração (em pascais), então a referência e o arquivo ajustado podem ter sido gravados
            com microfones ou ganhos diferentes. O resultado é um arquivo mono, e o ganho aplicado fica no histórico de processamento da exportação.
          </P>
        </Section>
      </Section>

      {/* ── 7 ── */}
      <Section id="metricas" title="Métricas psicoacústicas">
        <P>
          A psicoacústica mede <em>sensações</em>, e não apenas pressões. Cada métrica abaixo modela uma sensação, tem uma unidade própria e
          um ponto de referência bem definido (o som que vale “1 unidade”). Os gráficos desta seção foram calculados pelo PySQA com sons sintéticos:
          o círculo âmbar marca o ponto de referência, e a curva passa por ele. Esse é o primeiro teste de sanidade de qualquer implementação.
        </P>
        <P>
          Os cálculos usam a biblioteca de código aberto MoSQITo <Cite ids={['mosqito', 'eomys', 'sanmillan2021']} />, que traz as métricas da ISO 532-1, da
          DIN 45692, de Daniel e Weber e também as da ECMA-418-2 (modelo de Sottek). Para a família ECMA-418-2 o PySQA usa de preferência o Sottek Hearing
          Model de Lotinga <Cite ids={['lotinga']} />, e recorre à MoSQITo quando ele não está disponível. NumPy e SciPy fazem o restante <Cite ids={['harris2020', 'virtanen2020']} />. Diversas métricas mostram
          também uma <strong>distribuição por banda crítica</strong>. A escala é a escala Bark:
        </P>
        <Figure n={10} title="Escala Bark e largura da banda crítica em função da frequência."
          source="PySQA (cálculo próprio), com as expressões de Traunmüller (1990) e de Zwicker e Terhardt (1980)."
          note="Abaixo de 500 Hz a banda crítica tem cerca de 100 Hz; acima, ela cresce em proporção à frequência. 24 bandas cobrem toda a audição.">
          <BarkDemo />
        </Figure>
        <P>
          O Bark é a unidade da escala de bandas críticas <Cite ids={['zwicker1961', 'traunmuller1990', 'zwicker1980']} />: faixas de frequência
          dentro das quais o ouvido soma a energia. Os modelos de loudness, sharpness, roughness e fluctuation strength trabalham
          banda a banda e depois combinam o resultado.
        </P>

        <Section id="m-loudness-iso" title="Loudness – ISO 532-1 (Zwicker)" level={3}>
          <P>
            <strong>O que é:</strong> a sensação de “volume”. Unidade: <strong>sone</strong>. 1 sone é a loudness de um tom de 1 kHz a 40 dB SPL;
            dobrar a loudness (2 sone) corresponde a aproximadamente +10 dB.
          </P>
          <Figure n={11} title="Loudness (ISO 532-1) de um tom de 1 kHz em função do nível."
            note="O eixo vertical é logarítmico: a reta mostra que a loudness dobra a cada 10 dB (ponto de 1 sone em 40 dB).">
            <LoudnessChart />
          </Figure>
          <P>
            <strong>Como o PySQA calcula:</strong> pelo método de Zwicker da ISO 532-1 <Cite ids={['iso532', 'fastl2007']} />: o sinal é decomposto em
            bandas, o nível de cada uma é convertido em excitação e daí em <em>loudness específica</em> (sone por Bark, em 240 passos de 0,1 Bark);
            a integral dessa curva é a loudness global. O PySQA mostra os <strong>dois</strong> resultados da norma: a
            loudness <strong>N estacionária</strong> (o método estacionário aplicado a todo o trecho, como se o som fosse constante) e a curva <em>N(t)</em>
            do método variante no tempo (com o sinal convertido para 48 kHz), da qual saem <strong>N5</strong> (o valor excedido em 5 % do tempo) e <strong>Nmax</strong>.
          </P>
          <P>
            <strong>Qual número usar.</strong> A ISO 532-1 <Cite ids={['iso532']} /> recomenda o <strong>N5</strong> como número único de um som que varia no tempo
            (aceleração, porta batendo, ruído intermitente); o N estacionário só descreve bem sons constantes e, num som que fica em silêncio parte do tempo,
            subestima o que se ouve nos trechos fortes. O seletor <K>Método</K> ao lado do valor escolhe o número de destaque: <em>variável no tempo (N5)</em> (padrão)
            ou <em>estacionário</em>; os outros dois continuam na linha ao lado. O método escolhido é salvo na configuração de análise. Para um som constante, N e N5 coincidem
            (uma diferença maior que 5 % indica que o som varia).
          </P>
          <P>
            <strong>Silêncio nas pontas.</strong> Como no Anexo B da ISO 532-1, o N5, o Nmax e as demais estatísticas não contam o silêncio digital
            (amostras 100 dB abaixo do pico) do início e do fim do arquivo: um arquivo com 100 ms de silêncio antes e 500 ms depois tem o mesmo N5 que o som sozinho.
            A curva no tempo continua inteira. Um ruído de fundo não é silêncio, e um som de menos de 1 s (um clique, um pulso) mantém o arquivo inteiro,
            como fazem as planilhas da norma para os pulsos de tom.
          </P>
          <P><strong>Interpretação:</strong> para sons com forte variação temporal, use o N5 e a curva no tempo e, se
            necessário, selecione o trecho de interesse.</P>
        </Section>

        <Section id="m-loudness-ecma" title="Loudness – ECMA-418-2 (Sottek)" level={3}>
          <P>
            Calcula a mesma sensação com o Modelo Auditivo de Sottek <Cite ids={['ecma418', 'sottek2016']} />, normalizado na ECMA-418-2. O resultado
            é dado em sone<sub>HMS</sub> e a escala de frequência é a <strong>Bark<sub>HMS</sub></strong>. O valor global é a média em potência no tempo. O PySQA
            usa de preferência a implementação de Lotinga <Cite ids={['lotinga']} /> (ECMA-418-2:2025); se ela não estiver disponível, recorre à implementação da
            MoSQITo <Cite ids={['eomys']} />, que também traz o modelo.
          </P>
          <P>
            A loudness sai dos mesmos componentes tonal e de ruído da tonalidade, que o PySQA calcula com uma versão reorganizada do código de Lotinga{' '}
            <Cite ids={['lotinga']} />: mesmo resultado (valor global idêntico até 1e-11), com cerca de um quinto da memória e metade do tempo. Num computador
            comum leva cerca de 1,3 s por segundo de áudio. No site hospedado, que tem uma só CPU, leva cerca de 2,2 s por segundo e o servidor aceita trechos de
            até uns 22 s; veja a tabela em “Limites e boas práticas”.
          </P>
          <Callout kind="info">
            Os valores ISO 532-1 e ECMA-418-2 <em>não são intercambiáveis</em>: são modelos diferentes. Compare sempre dentro do mesmo método.
          </Callout>
        </Section>

        <Section id="m-sharpness" title="Sharpness – DIN 45692" level={3}>
          <P>
            <strong>O que é:</strong> o quanto o som é “agudo” ou “estridente”, ligado ao peso das altas frequências. Unidade: <strong>acum</strong>.
            1 acum é a sharpness de um ruído de uma banda crítica centrado em 1 kHz a 60 dB.
          </P>
          <Figure n={12} title="Sharpness (DIN 45692) de um ruído de 1 banda crítica de largura, a 60 dB, em função da frequência central."
            note="A curva sobe devagar até cerca de 15 Bark e dispara nas bandas mais altas, onde a ponderação cresce exponencialmente.">
            <SharpnessChart />
          </Figure>
          <Eq n={3} where={<>N′(z) é a loudness específica (ISO 532-1); z, a banda em Bark; g(z), a ponderação (vale 1 até 15,8 Bark e cresce exponencialmente acima); N, a loudness total. A constante de 0,11 é a normalização que faz o ruído de referência valer 1 acum.</>}>
            S = 0,11 · ∫ N′(z) · g(z) · z dz / N
          </Eq>
          <P>
            <strong>Como o PySQA calcula:</strong> o valor global vem da MoSQITo, seguindo a DIN 45692 <Cite ids={['din45692', 'bismarck1974']} />, a partir da loudness
            específica ISO 532-1 no campo escolhido (livre ou difuso). A curva por Bark mostrada é a contribuição de cada banda para a soma.
          </P>
        </Section>

        <Section id="m-sharpness-variants" title="Sharpness – Aures, von Bismarck e Fastl" level={3}>
          <P>
            <strong>O que são:</strong> a mesma grandeza da sharpness DIN 45692 (unidade <strong>acum</strong>, mesma loudness específica da ISO 532-1), com outra
            ponderação g(z) das bandas altas. A ponderação de <strong>Aures</strong> depende também da loudness total (quanto mais alto o som, mais pesam as bandas altas); as de
            <strong> von Bismarck</strong> <Cite ids={['bismarck1974']} /> e <strong>Fastl</strong> <Cite ids={['fastl2007']} /> não dependem, como a DIN. As quatro são ancoradas em
            1 acum para o mesmo ruído de referência (nas verificações do PySQA: 1,00 para DIN e Bismarck, 0,99 para Fastl e 0,94 para Aures), mas para sons comuns dão
            <strong> números diferentes</strong>, às vezes por dezenas de por cento. Use a que sua referência ou seu teste de audição usou e compare só dentro dela.
          </P>
          <P>
            <strong>Como o PySQA calcula:</strong> com a MoSQITo, a partir da loudness específica no campo escolhido (livre ou difuso), exatamente como na DIN. A curva por Bark é a
            contribuição de cada banda; a área sob ela é o valor global. Estão no grupo <K>Agudeza</K> da aba Métricas e no lote.
          </P>
        </Section>

        <Section id="m-roughness" title="Roughness – Daniel e Weber e ECMA-418-2" level={3}>
          <P>
            <strong>O que é:</strong> a <strong>flutuação rápida</strong>, a sensação de um som que vibra ou trepida quando modulado rapidamente (entre uns 20 e 300 Hz): motores, rolamentos,
            vozes roucas. Unidade: <strong>asper</strong>. 1 asper é a roughness de um tom de 1 kHz a 60 dB com 100 % de modulação em amplitude a 70 Hz.
          </P>
          <Figure n={13} title="Roughness (Daniel e Weber) de um tom de 1 kHz a 60 dB com 100 % de modulação, em função da frequência de modulação."
            note="O máximo está perto de 70 Hz (1 asper), onde o ouvido é mais sensível a essa flutuação rápida.">
            <RoughnessChart />
          </Figure>
          <UL>
            <li>
              <strong>Daniel e Weber</strong> <Cite ids={['daniel1997']} />: modelo clássico, com 47 bandas de 0,5 Bark e análise da profundidade de
              modulação em cada uma. O valor global usado é o <strong>percentil 90</strong> da roughness no tempo (valor excedido em 10 % do tempo),
              que não se deixa diluir por pausas. A curva por banda é a média dos instantes acima da mediana.
            </li>
            <li>
              <strong>ECMA-418-2</strong> <Cite ids={['ecma418', 'eomys']} />: modelo baseado no mesmo Modelo Auditivo de Sottek, disponível na MoSQITo e no pacote de Lotinga; o
              global é o percentil 90 da curva no tempo (asper<sub>HMS</sub>).
            </li>
          </UL>
          <P>
            As duas são lentas. No site hospedado a de Daniel e Weber leva cerca de 2,4 s por segundo de áudio e a ECMA-418-2 cerca de 2,1 s, e o servidor aceita
            trechos de até uns 30 s e 10 s, respectivamente. Selecionar o trecho de interesse resolve (veja “Limites e boas práticas”).
          </P>
        </Section>

        <Section id="m-fluctuation" title="Fluctuation strength – ECMA-418-2" level={3}>
          <P>
            <strong>O que é:</strong> a sensação de “batimento” lento do volume (até uns 20 Hz), como uma sirene ou um motor em marcha irregular.
            Unidade: <strong>vacil</strong>. 1 vacil é a de um tom de 1 kHz a 60 dB com 100 % de modulação a 4 Hz; o máximo ocorre perto de 4 Hz
            <Cite ids={['fastl2007']} />. O PySQA usa a versão normalizada, a da cláusula 9 da ECMA-418-2 (edição de 2025), sobre o mesmo modelo auditivo
            de Sottek da loudness, da roughness e da tonalidade <Cite ids={['ecma418']} />.
          </P>
          <Figure n={14} title="Fluctuation strength (ECMA-418-2) de um tom de 1 kHz a 60 dB com 100 % de modulação, em função da frequência de modulação."
            note="A curva tem o máximo em 4 Hz, como previsto pela literatura, e cai nos dois lados.">
            <FluctuationChart />
          </Figure>
          <P>
            O sinal passa pelo ouvido externo e médio, é dividido em 53 bandas auditivas (0,5 a 26,5 Bark HMS) e, em cada uma, o espectro do envelope
            é ajustado por mínimos quadrados com pares de linhas espectrais; a modulação mais proeminente (e seus harmônicos) dá a fluctuation strength
            específica, a cada 20 ms. O valor único é o <strong>percentil 90</strong> da curva no tempo, sem os primeiros 0,7 s, e a análise exige
            <strong> pelo menos 1 s de sinal</strong> (um arquivo ou trecho mais curto dá uma mensagem em vez de um valor). Em arquivos de 1 a 2 s o valor
            tende a ficar abaixo do verdadeiro, porque o início descartado pesa muito: prefira 4 s ou mais. É preciso um arquivo <strong>calibrado</strong> (em pascals)
            para o valor absoluto, e o <K>Tipo de campo</K> vale para ela.
          </P>
          <Callout kind="info" title="Origem do código e validação">
            É uma versão em NumPy do pacote <em>ecma418-torch</em> (A. A. Grathwohl, licença MIT), que reproduz o código de referência da norma.
            Contra os arquivos de teste desse pacote, a diferença relativa é de no máximo 2 × 10<sup>-4</sup>, e o tom de calibração dá 0,994 vacil.
            Por padrão, PySQA usa os parâmetros do código de referência dos autores da norma, que diferem do texto impresso por décimos de por cento.
            No servidor do site pede cerca de 10 MB de memória por segundo de áudio e leva aproximadamente 2 s por segundo de áudio (no site cabem cerca de 30 s): bem mais lenta que o modelo próprio que a precedeu.
          </Callout>
          <Callout kind="warn" title="Por que o modelo próprio foi removido (versão 0.3.0)">
            Até a versão 0.2 o PySQA tinha também um modelo próprio, inspirado em Fastl e Zwicker. Uma avaliação contra a ECMA-418-2 mostrou que ele só concorda
            com a norma perto do ponto em que foi calibrado (tom de 1 kHz, 60 dB, modulação de 100 %, 1 a 8 Hz). Fora dele: era <strong>independente do nível</strong>
            (0,991 vacil de 40 a 80 dB, enquanto a ECMA vai de 0,61 a 1,63, como Fastl e Zwicker descrevem); dava valores <strong>4 a 30 vezes maiores</strong> em ruído, FM e cliques
            (ruído branco com AM: 10,9 contra 1,28; trem de cliques: 11,0 contra 0,86); e dava de 0,5 a 2,1 vacil para ruído estacionário, que deveria dar cerca de zero.
            Em 36 casos a correlação com a ECMA foi de apenas 0,41 (Pearson) e 0,68 (Spearman). Por isso a ECMA-418-2 é agora a única fluctuation strength do PySQA,
            inclusive no incômodo de Zwicker e Fastl do Lote. Os resultados antigos mudam; configurações salvas e modelos do usuário que citavam a métrica
            antiga passam a usar a ECMA-418-2 ao serem carregados.
          </Callout>
        </Section>

        <Section id="m-tonality" title="Tonalidade – ECMA-418-2" level={3}>
          <P>
            <strong>O que é:</strong> quanto o som contém componentes tonais audíveis (um zumbido, um apito) em meio ao ruído. Unidade:
            <strong> tu<sub>HMS</sub></strong>; 1 tu corresponde, aproximadamente, a um tom de 1 kHz a 40 dB SPL.
          </P>
          <Figure n={15} title="Tonalidade (ECMA-418-2) de um tom puro de 1 kHz e de um ruído de banda larga, em função do nível."
            note="O tom tem tonalidade alta e crescente com o nível; o ruído fica perto de zero.">
            <TonalityChart />
          </Figure>
          <P>
            <strong>Como o PySQA calcula:</strong> pela implementação do Modelo Auditivo de Sottek <Cite ids={['ecma418', 'lotinga']} />, que separa, em cada
            banda crítica, a parte tonal da parte de ruído. O PySQA usa uma versão reorganizada desse código, que dá o mesmo resultado (diferença
            abaixo de 1e-6) com cerca de um sexto da memória e um terço do tempo. Ainda é uma das métricas mais pesadas: num computador comum leva
            cerca de 1 s para cada segundo de áudio. No site hospedado, que tem uma só CPU, leva cerca de 2,5 s por segundo (mais 1,5 s fixos) e o
            servidor aceita trechos de até uns 23 s dessa métrica. Ela usa cerca de 55 MB de memória por segundo de áudio. Para arquivos longos, selecione um trecho.
          </P>
          <P>
            Na aba Métricas (e na barra do cálculo em lote) o seletor <strong>Precisão da tonalidade</strong> escolhe entre <strong>Exato</strong>, o padrão,
            e <strong>Rápido</strong>. O Rápido usa uma transformada mais curta na janela de atraso e interpola o pico: leva de 55% a 65% do tempo do Exato (no site, cerca de
            1,5 s por segundo de áudio), com o valor
            global a até 0,2% do exato e a frequência do tom a cerca de 1 Hz. Os dois resultados ficam guardados separados, e a escolha vale também para a
            exportação.
          </P>
        </Section>

        <Section id="m-tonality-aures" title="Tonalidade – Aures (1985)" level={3}>
          <P>
            <strong>O que é:</strong> a tonalidade de Aures <Cite ids={['aures1985']} />, o modelo clássico de quanto um som soa como tom, anterior ao da ECMA-418-2 e usado nos modelos de incômodo
            de More e de Di et al. (veja o Lote). Unidade: <strong>t.u.</strong>; um tom puro de 1 kHz a <strong>60 dB</strong> vale 1 t.u. (a ECMA-418-2 usa outra referência, 1 kHz a 40 dB:
            os dois números não se comparam).
          </P>
          <P>
            <em>K = C · w<sub>T</sub><sup>0,29</sup> · w<sub>Gr</sub><sup>0,79</sup></em>, com <em>w<sub>T</sub> = √Σ(w₁′·w₂′·w₃′)²</em> somado sobre os componentes tonais e
            <em> w<sub>Gr</sub> = 1 − N<sub>ruído</sub>/N</em>.
          </P>
          <UL>
            <li>O sinal é dividido em quadros de 250 ms (janela de Hann, 50 % de sobreposição, resolução de 4 Hz). Em cada quadro os componentes tonais são achados pelo critério de Terhardt <Cite ids={['terhardt1982']} /> (um pico 7 dB acima das raias a 25 e 37,5 Hz de cada lado, de 20 Hz a 5 kHz) e as regiões mais estreitas que uma banda crítica com as bandas vizinhas 7 dB abaixo, como pede Aures (geometria de Hastings, 2004).</li>
            <li>w₁ pesa a largura de banda de cada componente (um tom puro tem w₁ = 1), w₂ a frequência (máximo perto de 700 Hz) e w₃ o excesso de nível sobre o mascaramento pelo ruído, pelos outros tons e pelo limiar de audição (Terhardt).</li>
            <li>w<sub>Gr</sub> compara a loudness estacionária ISO 532-1 do quadro com e sem os componentes tonais: um ruído sem tons dá w<sub>Gr</sub> ≈ 0, logo K ≈ 0. O <K>Tipo de campo</K> vale para essa loudness.</li>
            <li>O <strong>valor global</strong> é a média de K(t); o cartão traz também K5, K10, K50 e o máximo. O gráfico de barras mostra os componentes do quadro mais tonal e o excesso de nível de cada um.</li>
          </UL>
          <P>
            O código é um porte para NumPy do <code>Tonality_Aures1985.m</code> do SQAT <Cite ids={['sqat']} /> (GPL-3.0, compatível com a licença do PySQA; o cabeçalho do arquivo diz o que mudou).
            A constante C = 1,1055 vem do SQAT e dá 1,000 t.u. para o tom de referência (Documentação &gt; Validação). Precisa de pelo menos 0,5 s; leva cerca de 0,2 s por segundo de áudio.
          </P>
        </Section>

        <Section id="m-audibility" title="Audibilidade tonal – ISO/TS 20065" level={3}>
          <P>
            <strong>O que é:</strong> o método de engenharia da ISO/TS 20065 <Cite ids={['iso20065']} /> (vindo da DIN 45681) para dizer quanto um tom se destaca do ruído que o mascara, em dB.
            ΔL &gt; 0 quer dizer que o tom é audível. É a base de penalidades tonais de normas de ruído ambiental.
          </P>
          <UL>
            <li>Espectros de banda estreita com janela de Hann e espaçamento de 2,93 Hz (a norma pede de 1,9 a 4 Hz), médios em blocos de 3 s.</li>
            <li>Banda crítica em torno do tom: <em>Δf<sub>c</sub> = 25 + 75·(1 + 1,4·(f<sub>T</sub>/1000)²)<sup>0,69</sup></em> Hz, posicionada geometricamente.</li>
            <li>Nível do ruído mascarante L<sub>S</sub>: média energética das raias da banda crítica, repetida tirando as raias mais de 6 dB acima da média até ela mudar menos de 0,005 dB; nível da banda crítica <em>L<sub>G</sub> = L<sub>S</sub> + 10·lg(Δf<sub>c</sub>/Δf)</em>.</li>
            <li>Uma raia 6 dB acima de L<sub>S</sub> é tom; as vizinhas entram enquanto estão a menos de 10 dB do máximo e mais de 6 dB acima de L<sub>S</sub>. Tons da mesma banda crítica se somam em L<sub>T</sub>.</li>
            <li><em>ΔL = L<sub>T</sub> − L<sub>G</sub> − a<sub>v</sub></em>, com o índice de mascaramento <em>a<sub>v</sub> = −2 − lg(1 + (f<sub>T</sub>/502)<sup>2,5</sup>)</em> dB. Cada espectro dá a sua audibilidade decisiva (a maior); o <strong>valor global</strong> é a média energética delas.</li>
          </UL>
          <Callout kind="warn" title="O que ainda não está implementado">
            O critério de nitidez do tom (inclinação das bordas e largura limite Δf<sub>R</sub>) e a incerteza da cláusula 6 não são aplicados; o resultado diz quantos espectros entraram na média
            (a norma pede uns 12 para ±1,5 dB) e quantos tinham tom. Um espectro sem tom não entra na média. A fórmula de a<sub>v</sub> é a da DIN 45681 e da ISO 1996-2; ela não foi conferida no texto integral
            da ISO/TS 20065, por isso os casos de validação estão marcados como fonte não verificada. Tons abaixo de 50 Hz não são procurados (a norma não os validou).
          </Callout>
        </Section>

        <Section id="m-tnr-pr" title="Razão tom-ruído e razão de proeminência – ECMA-74" level={3}>
          <P>
            <strong>O que são:</strong> duas formas clássicas de dizer o quanto um tom se destaca. A <strong>TNR</strong> compara o nível do tom com o ruído da sua própria banda crítica; a
            <strong> PR</strong> compara a banda crítica que contém o tom com as duas bandas vizinhas. As duas são em <strong>dB</strong> e seguem o Anexo D da ECMA-74. Um tom é
            <em> proeminente</em> quando o valor passa um limite que depende da frequência, definido na norma.
          </P>
          <P>
            <strong>Como ler o gráfico:</strong> uma linha vertical para cada tom proeminente, na sua frequência, com o seu valor; os tons achados que não são proeminentes aparecem como pontos cinza.
            O valor <strong>global</strong> é o maior TNR/PR entre os tons encontrados, proeminente ou não, e o cartão mostra a frequência desse tom; assim um tom logo abaixo do critério continua visível (antes o global valia 0 quando nenhum tom era proeminente). Quando não há tom, aparece “—”. A <strong>soma dos proeminentes</strong> (10·log₁₀ da soma de 10<sup>x/10</sup>, o global da MoSQITo) aparece ao lado, e a linha tracejada no gráfico é o critério da ECMA-74: acima dela o tom é proeminente. O cálculo usa o espectro do trecho inteiro, então serve para sons <em>estacionários</em>: para um som que muda, use um trecho curto ou a
            tonalidade da ECMA-418-2. São razões, por isso não precisam de calibração, e não dependem do tipo de campo. Levam cerca de um segundo para 30 s de áudio.
          </P>
          <P>
            <strong>Como o PySQA calcula:</strong> com o método da MoSQITo <Cite ids={['eomys']} /> (busca dos tons, bandas do Anexo D), numa cópia com duas correções
            (<code>psychoacoustics/ecma74_tonal.py</code>). Comparada com tons em ruído branco, cujo TNR e PR saem direto da definição, a versão 1.2.1 da MoSQITo errava em dois casos:
          </P>
          <ul className="list-disc pl-6 space-y-1 text-sm">
            <li><strong>TNR:</strong> quando aparecia outro pico candidato longe do tom, ela media o tom por uma única raia do espectro. O resto da energia do tom virava ruído, e um tom de
              500 Hz com TNR de 19,3 dB saía com 2,8 dB. Agora o tom é sempre a soma das raias do seu pico.</li>
            <li><strong>TNR e PR:</strong> as bandas eram somadas no espectro cortado em 89,1 Hz (o limite da busca de tons). Para tons graves, a banda inferior perdia parte do ruído ou ficava
              vazia: o PR de um tom de 125 Hz saía uns 3 dB alto. Agora as bandas usam o espectro inteiro.</li>
          </ul>
          <P>
            Com isso, TNR e PR ficam a menos de 0,5 dB da definição de 125 Hz a 3 kHz (Documentação &gt; Validação). As bordas das bandas vizinhas do PR vêm das equações que a MoSQITo cita
            e ainda não foram conferidas no texto da ECMA-74; para ruído largo elas mudam o PR em poucos décimos de dB.
          </P>
        </Section>

        <Section id="m-sii" title="Índice de inteligibilidade da fala (SII) – ANSI S3.5" level={3}>
          <P>
            <strong>O que é:</strong> um número de 0 a 1 que diz que fração da informação da fala continua audível acima da gravação tomada como <em>ruído de fundo</em>. A fala é o espectro
            padrão da ANSI S3.5 <Cite ids={['ansi_s35']} /> para esforço vocal <em>normal</em>, e o cálculo é feito em 18 bandas de 1/3 de oitava (160 Hz a 8 kHz, Tabela 3 da norma), cada uma ponderada pela sua importância para entender a fala. Como regra prática,
            acima de cerca de 0,75 a inteligibilidade é boa e abaixo de cerca de 0,45 é ruim.
          </P>
          <P>
            <strong>O que exige:</strong> o arquivo precisa estar <strong>calibrado</strong> (sensibilidade do microfone na coluna da esquerda), porque o nível do ruído em dB SPL é comparado com o
            nível da fala; sem calibração o resultado não tem significado, por isso o cálculo é recusado e a mensagem pede a calibração. A taxa de amostragem deve ser de pelo menos 16 kHz. O gráfico mostra a contribuição de cada uma das 18 bandas
            e o tipo de campo não se aplica. É rápido (menos de um segundo para 30 s de áudio). O ouvinte é tomado com audição normal (limiar de 0 dB HL).
          </P>
          <P>
            <strong>Como o PySQA calcula:</strong> o nível espectral do ruído de cada banda (dB por Hz, o que a norma chama de <em>nível espectral equivalente do ruído</em>) é a densidade
            espectral de potência média na banda (Welch, janela de Hann, segmentos de 1 s). Daí em diante, o procedimento da cláusula 4: automascaramento da fala, espalhamento do
            mascaramento para as bandas acima, ruído interno, fator de distorção de nível e audibilidade. O resultado bate com os dois casos de teste do programa de referência do
            grupo de trabalho da ASA (SII 0,445 e 0,438) <Cite ids={['googlesii']} />.
          </P>
          <Callout kind="info" title="Mudou depois da versão 0.6.0">
            Até a versão 0.6.0 o SII vinha da MoSQITo, que compara o nível do ruído <em>na banda</em> com o espectro da fala em dB <em>por Hz</em>: o ruído contava 16 a 30 dB a mais e o SII saía
            muito baixo (um ruído branco de 20 dB/Hz dava 0,04 em vez de 0,50). Resultados de SII calculados antes disso devem ser refeitos.
          </Callout>
        </Section>

        <Section id="m-levels" title="Níveis com ponderação temporal – IEC 61672-1 (LAF e LAS)" level={3}>
          <P>
            <strong>O que é:</strong> o que um medidor de nível sonoro mostra. O sinal recebe a ponderação A e passa pela <strong>ponderação temporal exponencial</strong> da norma <Cite ids={['iec61672']} />:
            a média quadrática da pressão com memória que esquece com constante de tempo τ = <strong>125 ms (F, Fast)</strong> ou <strong>1 s (S, Slow)</strong>,
          </P>
          <P><em>p²<sub>τ</sub>(t) = (1/τ) ∫ p²<sub>A</sub>(ξ) e<sup>−(t−ξ)/τ</sup> dξ,   L<sub>AF</sub>(t) = 10·log₁₀(p²<sub>τ</sub>(t) / p₀²)</em></P>
          <P>
            <strong>Como ler:</strong> a vista no tempo traz a curva LAF(t) ou LAS(t) (lida a cada 10 ms, como o mostrador do medidor) e, em degraus pontilhados, o <strong>LAeq por intervalo</strong>
            (1 s, ou 0,125 s para sons de menos de 5 s). A outra vista é a <strong>distribuição estatística</strong>: o nível excedido em N % do tempo, de L1 a L99, que é o gráfico clássico de ruído ambiental.
            O cartão de resultado mostra o <strong>LAeq</strong> (média de energia, a mesma em F e S), LAFmax e LAFmin, L10, L50, L90, o <strong>LCpeak</strong>, o nível de exposição sonora
            <strong> LAE (SEL)</strong> = LAeq + 10·log₁₀(T/1 s) e o LCeq. O LN é o percentil da curva: L10 é o nível ultrapassado 10 % do tempo (picos), L90 o nível de fundo.
          </P>
          <UL>
            <li>O medidor começa como se já estivesse ligado antes da gravação (o estado inicial é a média quadrática do primeiro τ): a curva, o mínimo e os LN usam o arquivo inteiro, e um som estacionário lê o seu nível com qualquer duração. O máximo vem do medidor ligado junto com o som (do zero), para que um evento no início não conte duas vezes.</li>
            <li>Em silêncio digital o nível com ponderação temporal cai sem fim (34,7 dB/s em F); a curva, o mínimo e os LN param em −20 dB, muito abaixo do limiar de audição e do ruído próprio de qualquer microfone.</li>
            <li>A média aritmética de valores em dB não tem sentido físico, então a tabela de estatísticas desta métrica não a mostra: a média é o LAeq.</li>
            <li>A ponderação em frequência é aplicada em fase zero (pela resposta exata da norma); num som muito impulsivo o pico pode diferir um pouco do de um medidor causal.</li>
            <li>Sem calibração, os níveis saem em <strong>dBFS</strong>: um seno em fundo de escala tem LAeq de 0 dBFS (a 1 kHz), e os picos (LCpeak, LZpeak) são relativos à maior amostra possível. Com a calibração, voltam a dB re 20 µPa. No Lote, a coluna mostra o LAeq, L5, L10 ou o máximo da curva.</li>
          </UL>
          <P>
            Para ver a ponderação temporal em ação, abra as <strong>rajadas de 4 kHz</strong> da biblioteca de sons de referência (Documentação &gt; Validação): com F, uma rajada de 100 ms chega a 2,6 dB
            abaixo do nível do tom contínuo; com S, a cerca de 10 dB abaixo. A resposta a rajadas e as taxas de decaimento (34,7 dB/s em F e 4,3 dB/s em S) estão na página de Validação.
          </P>
        </Section>

        <Section id="m-modulation" title="Espectro de modulação por banda crítica" level={3}>
          <P>
            <strong>O que é:</strong> o quanto o envelope de cada banda crítica oscila, em função da frequência de modulação. É o diagnóstico por trás da <strong>roughness</strong>
            (modulações perto de 70 Hz) e da <strong>fluctuation strength</strong> (perto de 4 Hz): mostra <em>qual banda</em> está modulada, <em>em que ritmo</em> e <em>com que profundidade</em>
            <Cite ids={['fastl2007', 'dau1997']} />. É uma análise, não uma métrica normalizada.
          </P>
          <UL>
            <li>Cada uma das 24 bandas críticas de Zwicker <Cite ids={['zwicker1961']} /> é isolada por <strong>demodulação complexa</strong>: o sinal é multiplicado por e<sup>−j2πf<sub>c</sub>t</sup> e passa por um passa-baixa de 4ª ordem com corte na metade da largura da banda crítica, o que equivale a um passa-banda de uma banda crítica centrado em f<sub>c</sub>. O módulo do resultado é o envelope de Hilbert da banda.</li>
            <li>O envelope é reamostrado a 1 kHz e o seu espectro de amplitude é tomado com janela flat-top em blocos de 4 s (50 % de sobreposição) e dividido pela média do envelope. Para uma banda modulada em amplitude, A·(1 + m·cos 2πf<sub>m</sub>t), o valor em f<sub>m</sub> é a <strong>profundidade de modulação m</strong> (0 a 1 para AM; pode passar de 1 em sons de envelope muito irregular).</li>
            <li>O <strong>mapa</strong> mostra m por banda (eixo vertical, em Bark) e por frequência de modulação (eixo horizontal, 0,5 a 300 Hz, logarítmico). Bandas mais de 40 dB abaixo da mais forte ficam em branco: o envelope delas é só ruído.</li>
            <li>O <strong>valor global</strong> é o pico da profundidade de modulação do sinal inteiro, a média das bandas ponderada pela potência de cada uma, e vem com a frequência do pico. O cartão traz também a banda mais modulada e o m dela. Uma banda na saia de um tom forte vê a portadora e uma banda lateral desiguais e lê uma modulação maior do que a do sinal; a média ponderada não se engana com isso, o pico de uma banda pode se enganar.</li>
            <li>O filtro tem a largura de uma banda crítica, como o do ouvido: uma modulação mais rápida que cerca de metade da largura de banda (acima de uns 50 Hz abaixo de 500 Hz) tem as bandas laterais atenuadas e lê menos. Um ruído aleatório tem um espectro de modulação próprio (o envelope dele oscila): cerca de 0,2 por banda para ruído branco, o patamar sobre o qual uma modulação se destaca.</li>
          </UL>
          <P>
            Precisa de pelo menos 1 s de áudio; abaixo de 8 s, a resolução em f<sub>m</sub> é a do trecho inteiro. Não depende da calibração nem do tipo de campo. Com arquivos comparados, o gráfico mostra
            a curva do sinal inteiro de cada arquivo (e o modo Δ); com um arquivo só, o mapa. Os sons de 1 asper e 1 vacil da biblioteca de sons de referência são bons primeiros exemplos.
          </P>
        </Section>

        <Section id="m-binaural" title="Loudness e roughness binaurais – ECMA-418-2" level={3}>
          <P>
            Para uma gravação binaural (cabeça artificial), a ECMA-418-2 <Cite ids={['ecma418']} /> calcula cada ouvido e combina os dois <em>banda a banda e instante a instante</em>:
            <em> X′<sub>B</sub>(l, z) = √((X′<sub>L</sub>(l, z)² + X′<sub>R</sub>(l, z)²)/2)</em> (loudness: 8.1.5, fórmula 118; roughness: 7.1.11, fórmula 112), e depois integra e faz a média como num canal só.
            Ouvidos iguais dão o valor de um ouvido; um ouvido em silêncio dá 1/√2 do outro. A tonalidade da norma não tem forma binaural.
          </P>
          <P>
            Com a loudness ou a roughness ECMA-418-2 escolhida e um arquivo de dois canais ou mais, a aba Métricas (e a barra do Lote) mostra <K>Binaural (L+R)</K>: os canais 1 e 2 são
            o ouvido esquerdo e o direito. O cartão traz o valor binaural e o de cada ouvido; a exportação diz que o cálculo foi binaural. Custa o dobro de tempo e de memória, e os limites do site contam os dois ouvidos.
          </P>
        </Section>

        <Section id="m-ipm" title="IPM – Impulsive Prominence Metric" level={3}>
          <P>
            <strong>O que é:</strong> uma medida de quanto sons <em>impulsivos</em> (estalos, batidas, partidas de compressor) se destacam do restante.
            O PySQA usa o modelo de Silveira e colegas, desenvolvido na tese de doutorado do autor do PySQA <Cite ids={['silveira2024tese', 'silveira2024', 'silveira2026']} />, que estende o método Nordtest NT ACOU 112
            <Cite ids={['nordtest']} /> para as bandas críticas.
          </P>
          <UL>
            <li>O sinal vai para 48 kHz e passa pelos <strong>53 filtros auditivos da ECMA-418-2</strong> (0,5 a 26,5 Bark<sub>HMS</sub>, passo de meio Bark); o envelope de cada banda é o módulo da saída complexa.</li>
            <li>O histórico de nível de cada banda usa blocos de 2,5 ms. O <strong>nível estacionário</strong> é a mediana do histórico nos 3 s em volta do pico, sem o próprio evento (de 0,25 s antes a 1 s depois). O <strong>LDI</strong> é o pico menos esse nível estacionário, e a <strong>taxa de subida</strong> (OR, em dB/s) vem do tempo de subida de 10 a 90 %, contado a partir do nível estacionário.</li>
            <li>Em cada banda, os seis picos mais altos acima do nível local são candidatos, e vale o de maior proeminência. Um candidato só é <strong>evento</strong> se passar nestes critérios: (1) estar pelo menos 6 desvios robustos (da própria parte estacionária) e 3 dB acima do nível estacionário; (2) <strong>decair</strong>: em até 1 s o nível cai pelo menos 30 % do LDI (e 3 dB), senão é um degrau (máquina que liga, tom que começa) e não um impulso; (3) <strong>partir do nível estacionário</strong>: nos 0,5 s antes do pico o nível voltou perto dele, senão é um solavanco sobre o ombro de outro som; (4) <strong>as bandas concordam</strong>: os picos das bandas com evento ficam a até 0,15 s da mediana deles, e a banda que picou em outro instante é descartada.</li>
            <li>Ruído estacionário, zumbido, tom contínuo e degraus não geram evento, qualquer que seja a duração. Cada evento recebe ainda a marca de <strong>confiável</strong>: parte estacionária encontrada em volta, decaimento verificado (o registro não acaba logo após o pico) e pelo menos 10 desvios acima do nível estacionário.</li>
            <li>A proeminência é <em>P = 3·log₁₀(OR) + 2·log₁₀(LDI) − 6</em>, como no NT ACOU 112 e nas tabelas da tese; a banda sem evento tem P = 0.</li>
            <li>Uma curva de ponderação psicoacústica, derivada de limiares de percepção (Tabela 24 da tese), é somada a cada banda. <strong>MPI &gt; 5 dB em alguma banda</strong> indica sinal impulsivo.</li>
            <li>O <strong>valor global</strong> soma, como amplitudes, só as bandas que têm evento e MPI acima de 0: 20·log₁₀(Σ 10<sup>MPI/20</sup>), em dB; sem evento, vale 0. Cresce com a proeminência e com a parte do espectro que o impulso ocupa (uma banda com MPI de 8 dB dá 8 dB; as 53 bandas dão cerca de 41 dB). É uma proposta do PySQA: a tese não traz a fórmula do global dela (16,6 a 77,9 dB), então a escala não é a da Tabela 41. A soma de amplitudes reproduz o 32,5 dB que a tese imprime para a Fig. 68.</li>
          </UL>
          <P>O gráfico mostra o IPM por banda (em Bark<sub>HMS</sub>) e uma linha tracejada no <strong>limiar de impulsividade de 5 dB</strong>. Precisa de pelo menos 0,5 s de áudio e taxa de amostragem de 16 kHz ou mais.
            A versão anterior (21 bandas de 1/3 de oitava, sem medir o início do evento) foi substituída em outubro de 2026 e continua no código como <code>mpi_legacy.py</code>.</P>
          <Figure n={16} title="O IPM de um estalo que vai diminuindo, de 40 dB até 0 dB acima do ruído de fundo."
            note="Arraste o controle: com o estalo grande, todas as bandas têm evento e o MPI passa de 5 dB; ao diminuir, primeiro somem as bandas graves (o estalo é de ruído branco, e as bandas agudas respondem mais depressa), depois o MPI cai abaixo do limiar, e por fim não há evento e o valor global é 0.">
            <IpmEventDemo />
          </Figure>
          <Figure n={17} title="O IPM de um estalo do mesmo tamanho (28 dB acima do ruído de fundo) que vai ficando mais longo, de 1 ms a 200 ms de subida."
            note="Quanto mais curto o evento, mais impulsivo: com subida de até 20 ms quase todas as bandas têm evento e o MPI passa de 6 dB; com 40 e 80 ms o MPI cai para perto do limiar de 5 dB (5,9 e 5,2) e faltam bandas; a partir de 120 ms fica abaixo de 5 dB (4,2 e, com 200 ms, 3,9): o som cresce devagar demais para ser impulsivo. Abaixo de uns 5 ms o MPI muda pouco (8,3 a 8,0), porque o filtro auditivo das bandas graves já suaviza a subida.">
            <IpmDurationDemo />
          </Figure>
        </Section>
      </Section>

      {/* ── 8 ── */}
      <Section id="campo" title="Campo livre ou difuso">
        <P>
          Um microfone mede a pressão num ponto; o ouvido, porém, recebe o som de forma diferente conforme o ambiente. Em <strong>campo livre</strong>,
          o som vem de uma direção (sala anecoica, ar livre); em <strong>campo difuso</strong>, chega igualmente de todas as direções (sala reverberante).
          Os modelos corrigem a resposta do ouvido de acordo com essa escolha. Na aba Métricas, <K>Tipo de campo</K> aparece ao lado das métricas que o usam: loudness ISO 532-1,
          sharpness (DIN, Aures, Bismarck e Fastl), loudness ECMA-418-2, roughness ECMA-418-2, fluctuation strength ECMA-418-2, tonalidade ECMA-418-2 e tonalidade de Aures (na loudness do w<sub>Gr</sub>). As demais métricas (roughness D&amp;W, IPM, TNR, PR, SII, audibilidade tonal ISO/TS 20065, níveis LAF/LAS e espectro de modulação)
          não dependem do campo. O padrão é campo livre.
        </P>
      </Section>

      {/* ── 9 ── */}
      <Section id="lote" title="Análise em lote e incômodo">
        <AccountNote />
        <AccountItemsNote />
        <P>
          <K>Lote</K> calcula várias métricas em vários arquivos e junta tudo numa tabela. É uma página própria (item <K>Lote</K> do menu, ou o botão <K>Lote</K>
          do Pós-processamento), que compartilha com o Pós-processamento os arquivos, as calibrações e os trechos; o último resultado fica guardado enquanto você
          visita outras páginas. Marque os arquivos na coluna da esquerda, escolha as colunas
          e clique em <K>Calcular</K>. A linha <K>Colunas</K> mostra só o que vai virar coluna da tabela (métricas em verde, índices de incômodo e modelos
          próprios em âmbar), cada uma com um × para tirar. <K>Adicionar coluna</K> abre um painel com as métricas por grupo (loudness, sharpness, flutuação
          rápida e lenta, nível sonoro, tonalidade, outras), cada uma com a unidade e uma dica, os índices de incômodo (com as métricas que cada um usa e as que
          serão calculadas junto) e os seus modelos; há uma busca (por nome, norma ou unidade, sem precisar de acento) e <strong>conjuntos prontos</strong>
          (psicoacústica clássica N, S, R, F; incômodo Zwicker–Fastl; tonalidade; nível sonoro; ECMA-418-2), que acrescentam as suas colunas às já escolhidas.
          <K>Esc</K> ou um clique fora fecha o painel; no celular ele ocupa a tela. O cálculo é feito um arquivo e uma métrica por vez, com barra de progresso, estimativa de tempo e botão para cancelar
          (o que já foi calculado é mantido). Se um arquivo tem um trecho selecionado, só ele entra no cálculo. Cálculos que o servidor recusa por falta de
          memória aparecem numa lista de avisos. O resultado pode ser exportado em XLSX ou virar um relatório (botão <K>Relatório</K>: a tabela com as marcas de aprovação, a aprovação por limite, o ranking, os gráficos, a correlação, a regressão com o júri, as fórmulas e os cálculos que faltaram, ver <a href="#exportacao">Exportação</a>).
        </P>
        <P>
          <strong>Estatística de cada coluna.</strong> Sob o nome de cada métrica que varia no tempo há um seletor com <em>global</em> (o valor da métrica para o trecho todo),
          <em> N5</em> e <em>N10</em> (os valores excedidos em 5 % e 10 % do tempo) e <em>máx.</em> (o maior valor da curva). O padrão é o valor global em todas as métricas, exceto a
          loudness ISO 532-1, cujo padrão é o <strong>N5</strong>, que a norma recomenda para sons variáveis no tempo. O nome da coluna e a planilha dizem qual estatística foi usada, e trocar o seletor não
          exige calcular de novo. A coluna de incômodo SIL usa sempre os valores globais (loudness estacionária ISO 532-1, sharpness DIN, roughness D&W global e IPM global), porque a regressão da tese foi ajustada com esses valores (confirmado pelo autor), qualquer que seja a estatística mostrada nas colunas; o incômodo de Zwicker e Fastl usa sempre o N5.
        </P>
        <P>
          Colunas opcionais combinam métricas num único número de <strong>incômodo</strong>, e os dados necessários são adicionados automaticamente:
        </P>
        <Eq n={4} where={<>N em sone (ISO 532-1, a estatística da coluna de loudness: N5 por padrão), S em acum, R em asper (Daniel e Weber) e IPM em dB. É uma regressão linear múltipla, ajustada a julgamentos subjetivos de incômodo, desenvolvida na tese de Silveira <Cite ids={['silveira2024tese']} />.</>}>
          Incômodo SIL = −25,95 + 10,24·N + 13,29·S + 7,75·R + 0,13·IPM
        </Eq>
        <Eq n={5} where={<>Modelo de incômodo psicoacústico de Zwicker e Fastl <Cite ids={['fastl2007']} />, com F em vacil: a fluctuation strength da ECMA-418-2 (seu valor global, o percentil 90), que exige pelo menos 1 s de áudio e é mais lenta; num arquivo ou trecho mais curto a célula do incômodo ZWK fica vazia, com o aviso. N é o N<sub>5</sub> (a loudness ISO 532-1 excedida em 5 % do tempo), como na definição; o Lote o toma da curva N(t), qualquer que seja a estatística mostrada na coluna de loudness.</>}>
          <span>PA = N · [ 1 + √( w<sub>S</sub>² + w<sub>FR</sub>² ) ]</span><br />
          <span>w<sub>S</sub> = (S − 1,75) · 0,25 · log₁₀(N + 10), se S &gt; 1,75, senão 0</span><br />
          <span>w<sub>FR</sub> = 2,18 / N<sup>0,4</sup> · (0,4·F + 0,6·R)</span>
        </Eq>
        <Callout kind="info" title="Origem do modelo SIL">
          O modelo vem da tese <Cite ids={['silveira2024tese']} text="(SILVEIRA, 2024)" />, em que a percepção de incômodo de ruídos de refrigeradores foi medida em testes
          com ouvintes e relacionada às métricas Loudness, Sharpness, Roughness e MPI (o IPM deste PySQA). A tese apresenta um ajuste para sinais impulsivos
          (R² ajustado de 0,933) e outro para sinais estacionários (R² ajustado de 0,890). Os coeficientes da equação (4) são os implementados no PySQA; para
          reproduzir exatamente um dos ajustes publicados, consulte a Tabela 54 e a Tabela 57 da tese. O modelo foi calibrado com sons de refrigeradores: fora desse tipo
          de fonte, trate-o como índice de comparação.
        </Callout>
        <P>
          Mais dois modelos estendem o de Zwicker e Fastl com um termo de <strong>tonalidade</strong> K (a tonalidade de Aures), ambos usando os valores excedidos em 5 % do tempo N<sub>5</sub>, R<sub>5</sub>, F<sub>5</sub> e K<sub>5</sub>
          (a sharpness DIN entra com o valor global, porque aqui ela não tem curva no tempo), com w<sub>S</sub> e w<sub>FR</sub> como acima:
        </P>
        <UL>
          <li><strong>More (2010)</strong> <Cite ids={['more2010']} />: <em>PA = N<sub>5</sub>·[1 + √(γ₀ + γ₁·w<sub>S</sub>² + γ₂·w<sub>FR</sub>² + γ₃·w<sub>T</sub>²)]</em>, <em>w<sub>T</sub> = (1 − e<sup>−γ₄·N₅</sup>)·(1 − e<sup>−γ₅·K₅</sup>)</em>, com γ₀ = −0,16, γ₁ = 11,48, γ₂ = 0,84, γ₃ = 1,25, γ₄ = 0,29 e γ₅ = 5,49. Quando o termo sob a raiz fica negativo (som quase sem sharpness, roughness ou tonalidade), o modelo não é definido e o Lote usa o de Zwicker e Fastl, como More fez. Ajustado em <strong>ruído de aeronaves</strong> <Cite ids={['boucher2024']} />.</li>
          <li><strong>Di et al. (2016)</strong> <Cite ids={['di2016']} />: <em>PA = N<sub>5</sub>·[1 + √(w<sub>S</sub>² + w<sub>FR</sub>² + w<sub>T</sub>²)]</em>, <em>w<sub>T</sub> = 6,41·K<sub>5</sub>/N<sub>5</sub><sup>0,52</sup></em>. Ajustado em <strong>ruído de transformadores</strong> (tonal).</li>
        </UL>
        <Callout kind="warn" title="Domínio de validade">
          Cada modelo de incômodo foi ajustado a julgamentos de ouvintes para um tipo de som (refrigeradores no SIL, aeronaves no More, transformadores no Di). Fora desse tipo, use-os para comparar sons entre si, não
          como um valor absoluto de incômodo. A tela do Lote repete este aviso sob a tabela (e no nome de cada coluna), e o XLSX o traz nas notas e na aba Metadata. As colunas More e Di ficam vazias quando falta um valor (a fluctuation strength precisa de pelo menos 1 s, a tonalidade de Aures de 0,5 s).
        </Callout>
        <Section id="l-juri" title="Júri e regressão" level={3}>
          <P>
            Abaixo dos gráficos, o painel <K>Júri e regressão</K> traz as notas de um teste de júri como uma coluna <K>Júri</K> da tabela. A fonte é um teste da página
            {' '}<K>Teste de júri</K> deste navegador (só as sessões concluídas contam) ou um CSV com o nome de cada som e a sua nota por linha (<K>nome;nota</K>), de um teste
            feito em outro lugar. A nota pode usar vírgula decimal com <K>;</K> ou tabulação (<K>som;3,5</K>), ou entre aspas com vírgula (<K>som,"3,5"</K>);
            uma linha como <K>som,3,5</K> é ambígua (3,5 ou 3 e mais uma coluna) e fica de fora com um aviso que diz a linha, como toda linha sem número. Os sons são casados com os arquivos do Lote pelo nome, sem extensão, maiúsculas nem separadores; <K>Conferir correspondência</K> mostra e
            permite corrigir cada par. Na comparação pareada, a nota é <em>ln π</em> da escala de Bradley–Terry: é a escala intervalar do modelo, porque
            {' '}<em>ln π<sub>i</sub> − ln π<sub>j</sub></em> é o logit da probabilidade de i ser escolhido contra j (também dá para usar π, a escala que a página do teste mostra,
            e deixar de fora os avaliadores com ζ &lt; 0,5). Na escala de 0 a 10 a nota é a média entre avaliadores; no diferencial semântico, a média de um par de adjetivos.
            A coluna entra nos gráficos e na correlação como as outras.
          </P>
          <P>
            Escolhidas as métricas que explicam o júri, o PySQA ajusta por mínimos quadrados <em>y = b<sub>0</sub> + b<sub>1</sub>·x<sub>1</sub> + … + b<sub>k</sub>·x<sub>k</sub></em>
            {' '}<Cite ids={['montgomery2012']} />, com os arquivos que têm a nota e todas as métricas. Para cada termo: coeficiente, erro padrão, t, p bilateral e intervalo
            de 95 % de Student com n − k − 1 graus de liberdade, o coeficiente padronizado <em>β = b·s<sub>x</sub>/s<sub>y</sub></em> e o fator de inflação da variância
            {' '}<em>VIF = 1/(1 − R<sub>j</sub>²)</em> (acima de 5 o painel avisa que as métricas se confundem). Para o modelo: R², R² ajustado, o teste F, o erro padrão
            residual s e a validação cruzada deixa-um-fora, sem reajustar, pela matriz chapéu: <em>PRESS = Σ [e<sub>i</sub>/(1 − h<sub>ii</sub>)]²</em>
            {' '}<Cite ids={['allen1974']} />, <em>Q² = 1 − PRESS/SQT</em> e o RMSE deixa-um-fora. O gráfico mostra a nota observada contra a prevista, no ajuste e deixando
            cada som de fora. Os números são conferidos contra o statsmodels em <K>dev-tests/test_stats.js</K>.
          </P>
          <P>
            Cada métrica entra com a estatística que a sua coluna mostra (global, N5, N10 ou máximo). <K>Salvar como modelo</K> cria um modelo próprio com a constante, os
            pesos e essas estatísticas: ele vira uma coluna do Lote, entra na configuração salva e pode ser aplicado a sons novos. A planilha exportada ganha a aba
            {' '}<K>Regressão júri</K> com os coeficientes e o resumo do ajuste.
          </P>
          <Callout kind="warn" title="Poucos sons, muitas métricas">
            Com menos de cinco sons por métrica o modelo tende a se ajustar ao acaso: o R² fica alto e o Q² cai. Compare os dois antes de confiar na equação. Como o SIL,
            ajustado em refrigeradores, o modelo vale para sons parecidos com os do teste e dentro da faixa de valores medida; uma correlação alta não diz qual métrica causa o incômodo.
          </Callout>
        </Section>
        <Section id="l-fluxo" title="Fluxo de processamento" level={3}>
          <P>
            A aba <K>Fluxo de processamento</K> da página Lote aplica a mesma <strong>cadeia de blocos</strong> a todos os arquivos marcados e compara os resultados
            como <strong>curvas</strong>, não só como números. Os blocos de processamento são <K>Recorte</K>, <K>Ganho</K>, <K>Ponderação</K> (A ou C exata da
            IEC 61672-1), <K>Filtro</K> (Butterworth de fase zero: passa-alta, passa-baixa, passa-banda, rejeita-banda) e <K>Janela</K> (Tukey com rampas, Hann, Hamming,
            Blackman); as análises são <K>Espectro (Welch)</K>, <K>Espectro 1/3 de oitava</K>, <K>Espectro da envoltória</K> (profundidade de modulação em %: uma
            AM com m = 0,9 lê 90 %, qualquer que seja o nível; as linhas abaixo de 1 Hz, vizinhas do DC, ficam de fora; <K>Modulação até</K> limita a
            busca, 500 Hz por padrão), <K>Mapa de ordens</K> (cortes de ordem
            × RPM) e qualquer <K>Métrica</K> do Pós-processamento (valor global, curva no tempo e curva específica, por exemplo N&apos;(z) contra Bark).
          </P>
        <Figure n={18} title="Um fluxo de exemplo: tronco comum e dois ramos. Os pontos mostram cada arquivo percorrendo a cadeia."
          source={<>PySQA.</>}
          note="Esquema. Uma análise recebe o tronco e os blocos de processamento acima dela no seu ramo.">
          <FlowDiagram />
        </Figure>
          <P>
            O fluxo tem um <strong>tronco comum</strong> (blocos que valem para tudo) e um ou mais <strong>ramos</strong>. Dentro de um ramo, cada análise recebe o tronco e
            os blocos de processamento que estão acima dela: por exemplo, tronco <K>Passa-alta 10 Hz</K>; ramo 1 <K>Ponderação A</K> → <K>Mapa de ordens</K>; ramo 2
            <K> Loudness ZWK</K> (sem ponderação). Toque em <K>+</K> entre dois blocos para inserir um, e no bloco para configurá-lo, subir, descer ou
            remover. O canal analisado é o da métrica de cada arquivo (Pós-processamento &gt; Canais); para o mapa de ordens com tacômetro, escolha o
            <K> Canal do tacômetro</K> em <K>Arquivos do lote</K>: esse canal não passa pelos filtros (só pelo recorte), então a RPM continua certa depois de uma ponderação.
          </P>
          <P>
            <K>Executar fluxo</K> calcula arquivo por arquivo, uma análise de cada vez (a estimativa de tempo aparece ao lado do botão; <K>Cancelar</K> para no próximo
            cálculo e mantém o que já terminou). Nada é gravado na lista de arquivos: os sinais processados existem só durante o cálculo, e a mesma cadeia num mesmo
            arquivo é processada uma vez e reaproveitada pelas análises seguintes. O andamento mostra uma grade arquivo × análise; uma célula vermelha diz por que
            aquele cálculo não foi feito (arquivo curto demais para a métrica, falta de tacômetro, limite do servidor...).
          </P>
          <P>
            Em <K>Resultados</K>, escolha a curva: as de todos os arquivos aparecem sobrepostas, com as mesmas letras e cores da comparação do Pós-processamento.
            <K> Δ vs A</K> desenha a diferença de cada arquivo em relação ao arquivo de referência (o A, ou outro escolhido ao lado do botão), no eixo dele
            (interpolação linear; fora da faixa comum, sem valor); com níveis em dB a diferença é em dB. Os arquivos podem ser ocultados um a um, e <K>CSV</K> baixa a
            curva mostrada com uma coluna por arquivo e a cadeia no cabeçalho. Os <strong>valores únicos</strong> de cada análise (nível total, pico, máximo de cada
            corte de ordem e a RPM dele; de uma métrica, o global e as estatísticas com o símbolo dela: N5, S5, R5, LAF5, máximo) aparecem numa tabela e, com
            <K> Valores na tabela</K> marcado, viram colunas da <K>Tabela de métricas</K>, onde podem ser ordenados, correlacionados com as métricas, comparados com
            limites e exportados. O nome que você der a um ramo aparece nos títulos, nas colunas, no Excel e no relatório.
          </P>
          <P>
            <strong>Run-ups.</strong> O bloco <K>Mapa de ordens</K> também devolve os <strong>mapas de cada arquivo</strong>: ordem × RPM e RPM × frequência
            (Campbell, com as ordens cortadas desenhadas como linhas f = ordem × RPM / 60), no cartão <K>Mapas por arquivo</K>, com a mesma escala de cores
            para o lote todo (do nível mais alto até 80 dB abaixo); o relatório traz um mapa por arquivo. No bloco <K>Métrica</K>, <K>Também × RPM</K>
            agrupa a curva no tempo da métrica por passos de RPM (do tacômetro ou do som), com média energética para dB e média simples para as outras
            unidades, e dá a RPM do máximo: loudness, agudeza ou tonalidade × RPM, como no Pós-processamento.
          </P>
          <P>
            <strong>Arquivos longos.</strong> Antes de calcular, o fluxo confere quais métricas não cabem neste servidor com o arquivo inteiro (descontados os
            recortes da cadeia) e oferece <K>Calcular esses no primeiro trecho que cabe</K>: só essas células usam o trecho do início; o resto do fluxo usa o
            arquivo inteiro. Rodando o PySQA no seu computador não há limite.
          </P>
          <P>
            <strong>Lote inteiro: estatística e limites.</strong> Dois blocos trabalham sobre todos os arquivos de uma vez e entram num ramo depois de
            uma análise. <K>Estatística do lote</K> desenha, ponto a ponto, a média (energética para níveis em dB, aritmética para as outras unidades),
            a faixa de ± um desvio-padrão (dos valores em dB) e a envoltória mín./máx.; com grupos, uma média por grupo. <K>Limite / alvo</K> dá
            aprovado ou reprovado por arquivo contra uma máscara (linhas <code>x; máximo; mínimo</code>, coladas ou lidas de um CSV; com ponto e
            vírgula, a vírgula decimal é aceita), contra a referência do lote ou de um grupo ± uma tolerância, ou contra uma unidade de referência
            (golden, achada pelo nome exato do arquivo) ± uma tolerância, ou ainda sobre um valor único da análise (LAeq ≤ x, N5 ≤ y, máximo da
            ordem 2 ≤ z); a margem é a menor distância ao limite na faixa x escolhida (negativa: o limite foi excedido) e o pior ponto diz onde.
            Contra o lote, a referência é por padrão a <strong>mediana</strong> ponto a ponto (ou a média aritmética ou energética, à escolha), com os
            valores a mais de 3 MAD da mediana deixados de fora: algumas peças ruins no lote não deslocam a referência, nem fazem uma peça ruim passar ou
            uma boa reprovar. Cada arquivo é comparado com a referência dos <em>outros</em>, para uma peça ruim não puxar o próprio limite, e um arquivo
            com aviso de configuração não entra na referência nem na estatística do lote. O <K>Grupo de referência</K> (ex. <code>ok</code>) limita a
            referência às peças desse grupo. A unidade golden não conta entre os aprovados do próprio limite. Aprovado, margem
            e pior ponto viram colunas da tabela do Lote, do Excel e do relatório, e uma coluna <K>Veredito</K> junta todos os limites: reprovado se um
            limite reprovou, aprovado só se todos verificaram o arquivo e aprovaram, senão <em>não avaliado</em>, com o motivo. O veredito nunca dá
            aprovado por engano: um arquivo cuja análise deu um aviso de configuração (RPM do tacômetro fora da faixa, canal analisado igual ao do
            tacômetro) fica não avaliado (ou reprovado, se o limite pedir), um limite absoluto (máscara ou valor em dB) num arquivo sem calibração
            fica não avaliado, um arquivo não avaliado não mostra margem nem pior ponto (a margem bruta fica só na dica), a RPM tirada do som é
            conferida (crista fraca, presa no limite da faixa, saltos, ou uma linha forte na metade da frequência: aviso de configuração), e os pontos
            da curva fora da faixa x da máscara são contados e avisados (ou reprovam, se o limite pedir). A
            estatística, os limites e a exportação usam a curva na resolução pedida: o gráfico mostra o máximo de cada faixa quando há mais de 2000
            pontos, para nenhum pico sumir, e diz isso. Os valores calculados num trecho menor que o arquivo (primeiro trecho que cabe) levam *. Os <K>Grupos pelo nome</K> (ex. <code>base, var</code>)
            põem cada arquivo no primeiro grupo cujo texto aparece no nome; a coluna Grupo dos valores corrige à mão. Esses blocos e os grupos são
            calculados no navegador com as curvas que já chegaram: mudá-los não exige rodar de novo. Arquivos em outra unidade ou calibração ficam
            fora da estatística e não são verificados contra uma referência de outra escala.
          </P>
        <Figure n={19} title="Por que a referência padrão é a mediana. Ponha peças ruins no lote e compare quem passa e quem reprova em cada referência."
          source={<>PySQA (cálculo nesta página).</>}
          note="Valores ilustrativos de N5; a referência de cada peça é calculada sem ela, com a mesma função que o Lote usa. Marcador × = peça ruim; laranja = reprovada. Com quase metade do lote ruim, nem a mediana resiste: use então um grupo de referência ou um golden.">
          <RobustReferenceDemo />
        </Figure>
          <P>
            <strong>Peças que destoam e faixas incompletas.</strong> Antes de qualquer bloco o servidor mede o canal analisado (RMS e pico em dBFS,
            0 dBFS = senoide de fundo de escala) e avisa quando há amostras presas no fundo de escala (saturação). Com 3 arquivos ou mais (por
            grupo, quando há grupos), um canal 30 dB ou mais abaixo da mediana do lote (microfone mudo ou desconectado) e uma RPM máxima ou mínima
            do tacômetro a mais de 20 % da mediana (corrida interrompida, pulsos por volta errados) viram avisos: o arquivo fica fora da referência
            e da estatística e não é avaliado. Um limite só aprova um arquivo cuja curva cobre a faixa do limite (<K>Cobertura mínima</K>, 95 % por
            padrão): uma aceleração que parou no meio ou um corte de ordem cheio de buracos fica não avaliado com a cobertura medida (o que já
            excedeu o limite na parte medida continua reprovado). A referência do lote precisa de um mínimo de arquivos (<K>Mínimo de arquivos na
            referência</K>, 5 por padrão), e a tolerância pode ser <K>k · σ robusto do lote</K>: k vezes 1,4826 × MAD dos outros arquivos em cada
            ponto, nunca menos que a tolerância mínima. Um valor único pode ser limitado em relação à mediana do lote ou ao golden (ex.
            N5 ≤ mediana + 2 sone). A <K>Estatística do lote</K> mostra por padrão a mediana e a faixa P10–P90, que uma ou duas peças altas não puxam.
            Notas que não bloqueiam o veredito (ex. a razão entre a ordem de referência e uma linha forte do espectro, quando a RPM vem do som)
            aparecem à parte. O Excel ganha a aba <K>Fluxo</K> com todos os parâmetros de cada bloco e as colunas <K>Avisos</K> e <K>Notas</K> por
            arquivo; o relatório traz o mesmo, e o motivo do veredito repete o aviso.
          </P>
          <P>
            <strong>Variantes, avisos da gravação e ruído de linha.</strong> Um limite com grupo de referência julga só as peças desse grupo
            (<K>Aplicar aos grupos</K>: vazio = o grupo de referência, <K>*</K> = todas, ou uma lista): o limite da variante A não reprova as
            peças B. O golden pode ser um por grupo (<K>A_ok, B_ok</K>), e cada peça é comparada com o da sua variante; o limite de valor relativo à
            mediana usa a mediana do grupo de referência. Um arquivo sem nenhum limite que se aplique a ele não é aprovado. Avisos sobre a
            gravação (saturação, RPM do tacômetro fora da faixa, canal analisado = tacômetro, canal mudo, corrida diferente do lote) valem em
            todos os ramos: a peça fica não avaliada em todos os limites, não só no da análise que avisou, e o aviso aparece uma vez. Para curvas
            com ruído de linha, <K>Suavizar a curva em n pontos</K> (média de energia para dB) e <K>Reprovar só com n pontos seguidos fora</K>
            evitam que um único ponto reprove a peça. Com σ robusto estimado de menos de 10 arquivos o limite avisa que a tolerância é grosseira.
            Os campos cujo padrão serve à maioria das linhas ficam em <K>Avançado</K>; a aba <K>Fluxo</K> do Excel lista só os campos que o modo
            do limite usa. Um medidor de nível (LAF/LAS) depois de um bloco de ponderação A pondera duas vezes: a unidade sai dB(A+A).
            A suíte <K>test_flow_truth</K> (um lote sintético com o veredito certo de cada peça) roda na integração contínua.
          </P>
          <P>
            <strong>Unidades e calibração.</strong> Cada arquivo leva a sua unidade: um espectro, um corte de ordem ou um 1/3 de oitava depois de um bloco de
            ponderação sai em dB(A) ou dB(C) (dBFS(A) num arquivo sem calibração), e um arquivo sem calibração fica marcado <K>não cal.</K> na legenda, na tabela, no
            Excel (coluna <K>Calibrado</K>) e no relatório. O Δ só é desenhado entre arquivos na mesma escala: um arquivo sem calibração não tem Δ contra um
            calibrado. A <K>Global</K> da Loudness ZWK é a loudness estacionária do registro inteiro (<K>N estacionária</K>); para sons que variam, como um run-up,
            a ISO 532-1 manda usar N5. Com o tacômetro, a RPM medida é conferida com a faixa esperada do bloco: fora dela (ou acima de 20 000 rpm) o resultado
            traz um aviso, em geral de pulsos por rotação ou canal errados.
          </P>
          <Callout kind="tip" title="Mesmos números do Pós-processamento">
            Cada bloco usa a mesma função do Pós-processamento: uma cadeia no fluxo dá o mesmo valor que aplicar os mesmos blocos em Processamento e calcular
            a análise no arquivo novo (conferido por <K>dev-tests/test_flow.py</K>).
          </Callout>
          <Callout kind="warn" title="Quando ponderar">
            Não ponha <K>Ponderação</K> antes de uma <K>Métrica</K>. Os modelos psicoacústicos (loudness ISO 532-1 e ECMA-418-2, agudeza, flutuação rápida, flutuação
            lenta, tonalidade) já incluem o filtro do ouvido externo e médio e esperam o sinal sem ponderação, em Pa; o NPS (LAF, LAS) aplica a ponderação A por
            conta própria; TNR, PR, SII e audibilidade tonal leem o espectro sem ponderação. Ponderar antes aplica a correção duas vezes: num ruído com graves, a
            loudness sai bem menor do que a real. A ponderação serve para os espectros e o mapa de ordens em dB(A); no <K>Espectro 1/3 de oitava</K>, use a
            ponderação do próprio bloco. O fluxo avisa quando uma ponderação vem antes de uma métrica ou de um espectro já ponderado. Para tirar DC e
            infrassom sem mexer nas bandas da loudness, use um passa-alta baixo (10 Hz), como no fluxo de exemplo. O filtro é de fase zero, com −3 dB na frequência
            de corte (Butterworth). Uma janela Hann, Hamming ou Blackman no arquivo inteiro baixa o nível das pontas
            (cerca de 3 a 4 dB nos níveis, e o início e o fim de um run-up): o fluxo também avisa; para tirar cliques, use Tukey.
          </Callout>
          <P>
            <strong>Canvas e lista.</strong> No computador o fluxo aparece como um <strong>canvas</strong>: a paleta de blocos à esquerda, as caixas ligadas no meio (o
            tronco em cima, um ramo por linha embaixo) e os parâmetros do bloco selecionado à direita. Arraste um bloco da paleta para o espaço entre duas caixas
            (ou clique nele para pôr depois do bloco selecionado), arraste uma caixa para movê-la, inclusive para outro ramo, e use <K>Delete</K> para remover a
            selecionada. Uma análise não entra no tronco. O botão <K>Lista</K> volta à lista vertical, que é a forma usada no celular.
          </P>
          <P>
            <strong>Vold-Kalman.</strong> O bloco <K>Vold-Kalman</K> (grupo Ordens e RPM) é o rastreamento de ordens do Pós-processamento (extração conjunta, 1 ou 2 polos,
            largura de banda de −3 dB) como etapa da cadeia: <K>Manter ordens</K> deixa só as ordens indicadas, <K>Remover ordens</K> tira essas ordens do sinal, e as
            análises seguintes recebem o resultado. Por exemplo, <K>Vold-Kalman</K> removendo a ordem 1 seguido de <K>Loudness ZWK</K> mostra quanto a loudness cai
            sem o desbalanceamento. É um bloco pesado: o tempo cresce com o número de ordens, e a RPM vem do tacômetro ou do som, como no mapa de ordens.
          </P>
          <P>
            <strong>Salvar e exportar.</strong> <K>Salvar fluxo</K> baixa um arquivo <K>.pysqa-fluxo</K> com os blocos (sem os resultados), para abrir de novo em outro
            lote ou passar para outra pessoa; o fluxo também é guardado neste navegador e vai dentro do projeto <K>.pysqa</K> (com o último resultado, quando o
            projeto guarda resultados). <K>Excel</K> grava uma aba por gráfico (uma coluna por arquivo), uma aba com os valores únicos e a aba de metadados com a
            cadeia de cada análise; <K>Relatório</K> faz o HTML ou PDF com a cadeia, os valores e todos os gráficos. O relatório da <K>Tabela de métricas</K> também
            inclui o fluxo quando ele foi executado.
          </P>
        </Section>
        <Section id="l-limites" title="Limites de aprovação" level={3}>
          <P>
            Sob o nome de cada coluna da tabela há dois campos, <K>mín</K> e <K>máx</K>. Digite um limite em uma das métricas (ou nas colunas de incômodo) e cada arquivo
            passa a ser comparado com ele: um valor <strong>abaixo do mínimo</strong> ou <strong>acima do máximo</strong> reprova. A célula que passa ganha ✓ e fundo verde;
            a que reprova ganha ✗ e fundo vermelho. Os símbolos existem para que a leitura não dependa só da cor.
          </P>
          <P>
            Uma coluna <K>Resultado</K> resume cada arquivo: <strong>Aprovado</strong> se todos os limites passam, <strong>Reprovado</strong> se algum falha,
            <strong> Não avaliado</strong> se há um valor que não pode ser comparado com o limite (veja abaixo) e <strong>Sem valor</strong> se há limite mas o cálculo
            não devolveu número. Nos dois últimos casos o arquivo não é dado como aprovado. Acima da tabela aparece a contagem, e <K>Limpar limites</K> apaga todos.
            O valor comparado é o mostrado na tabela (e do trecho, se houve seleção); o PySQA não define limites por conta própria, eles vêm da sua norma, do seu
            requisito ou do seu estudo.
          </P>
          <Callout kind="warn" title="Arquivo sem calibração não é julgado por um limite absoluto">
            Sem calibração o valor está numa escala arbitrária: o arquivo aparece como <strong>Não avaliado</strong>, nunca como aprovado nem reprovado. Para
            julgá-lo, calibre no Pós-processamento (mV/Pa ou gravação do calibrador) e calcule de novo. Vale para o limite digitado e para o de um conjunto de metas,
            na tabela, na contagem, no gráfico de barras, no XLSX e no relatório.
            <ul>
              <li><strong>Níveis (LAeq):</strong> se <em>todos</em> os arquivos da tabela estão sem calibração, a coluna está em dBFS e o limite digitado nela é lido em dBFS
                (a tabela escreve <K>limite em dBFS</K>). Um número acima do fundo de escala, como 66, só pode ser dB SPL: nesse caso os arquivos aparecem como <strong>Não avaliado</strong>. Num lote misto a coluna é em dB SPL e
                os arquivos sem calibração não são avaliados.</li>
              <li><strong>Não dependem do nível</strong>, e por isso são julgadas também sem calibração: audibilidade tonal (ISO/TS 20065), profundidade de modulação e IPM
                (o mesmo sinal com outro ganho dá o mesmo valor, conferido nos testes do PySQA). Um modelo próprio que só usa essas métricas também, assim como a nota do júri.
                TNR e PR não entram: só acham um tom acima do limiar de audição.</li>
              <li><strong>Todas as outras</strong> (loudness, agudeza, flutuação rápida, flutuação lenta, tonalidade, TNR, PR, modelos de incômodo) precisam de calibração.
                Numa coluna do fluxo, vale a calibração com que o fluxo calculou aquele arquivo; frequências, rpm e porcentagens são sempre julgadas.</li>
            </ul>
          </Callout>
          <P>
            No XLSX, as células que passam ou reprovam saem coloridas, a coluna <K>Resultado</K> acompanha e duas linhas abaixo da tabela registram os limites usados e a contagem.
            Os limites também entram na configuração salva (veja a próxima seção).
          </P>
        </Section>

        <Section id="l-metas" title="Conjuntos de metas por produto" level={3}>
          <P>
            Quem compara sempre o mesmo produto pode guardar as metas dele como um <K>conjunto de metas</K>: nome, descrição e, para cada limite, a métrica, a
            estatística (global, N5, N10 ou máximo), o mínimo e/ou o máximo e a unidade em que foi escrito. O conjunto também leva os blocos de limite do fluxo de
            processamento que são <strong>absolutos</strong> (máscaras de curva, com eixo e unidade, e mínimo/máximo de um valor único). Limites relativos ao lote ou
            à peça golden e limites em colunas de modelo próprio, do júri ou do fluxo ficam fora, e o PySQA diz quais ao salvar.
          </P>
          <P>
            O botão <K>Metas</K>, acima da tabela e do fluxo, abre os conjuntos. <K>Salvar o que está na tela</K> cria um conjunto e permite <K>Baixar arquivo</K>
            (<code>.pysqa-metas</code>, para passar a um colega) ou, com uma conta gratuita, <K>Salvar na conta</K>. <K>Abrir arquivo…</K> funciona sem conta; o arquivo
            é lido e conferido no navegador, e um conjunto salvo por uma versão mais nova do PySQA é recusado com essa explicação. Os conjuntos da conta também aparecem
            em <K>Minha conta</K>, onde dá para renomear, apagar, baixar e importar; eles entram na exportação dos seus dados e são apagados com a conta.
          </P>
          <P>
            Antes de aplicar, o PySQA mostra o que vai mudar: limites digitados que serão substituídos ou apagados, colunas cuja estatística muda e metas sem coluna.
            Aplicar apenas preenche os mesmos campos e blocos que você digitaria; o resultado é calculado do mesmo jeito. Os valores são <strong>copiados</strong>: mudar
            ou apagar o conjunto depois não altera o que já está na tela, no arquivo exportado ou no projeto. O nome do conjunto e a data em que foi salvo aparecem na
            tabela, no XLSX, no relatório e no arquivo de projeto; se um limite for alterado à mão, aparece <K>modificado à mão</K>.
          </P>
          <Callout kind="warn" title="Um conjunto nunca aprova por omissão">
            Um arquivo aparece como <strong>Não avaliado</strong>, nunca como aprovado, enquanto algum limite do conjunto não for conferido e nenhum reprovar: métrica sem coluna (use <K>Adicionar colunas</K> e calcule), análise
            que o fluxo não tem (<K>Adicionar ao fluxo</K>), estatística que a métrica não tem, arquivo sem calibração ou outra escala. Um valor que o cálculo não
            devolveu aparece como <strong>Sem valor</strong>. Um limite em dB SPL nunca é comparado com valores em dBFS. A regra de calibração é a mesma dos limites
            digitados (seção <K>Limites de aprovação</K>); um conjunto com limite em dBFS julga arquivos sem calibração.
          </Callout>
        </Section>

        <Section id="l-modelos" title="Modelos próprios (índice com pesos)" level={3}>
          <P>
            Além do SIL e do ZWK, você pode montar o seu índice em <K>Modelos próprios</K> &gt; <K>Novo modelo</K>. O modelo é <strong>linear</strong>: o resultado é uma
            <strong> constante</strong> mais a soma de <strong>peso × valor global</strong> de cada métrica do lote. Dê um nome e, se quiser, uma unidade; escreva a constante e
            os pesos (deixe em branco ou 0 as métricas que não entram). A fórmula aparece escrita sob os campos, para conferir. <K>Partir do SIL</K> preenche os campos com a equação
            do SIL (equação 4), um bom ponto de partida para ajustar com os seus próprios dados.
          </P>
          <P>
            O modelo vira uma coluna âmbar na tabela, como os modelos de incômodo. Só as métricas com peso diferente de zero são calculadas, e elas são adicionadas ao lote sozinhas. Se uma
            delas não tiver valor para um arquivo, o resultado desse arquivo fica vazio, em vez de um número parcial. A coluna aceita <strong>limites de aprovação</strong> como as demais,
            sai no XLSX e o modelo vai no arquivo de configuração. Pode-se ter até 20 modelos; o botão do nome liga e desliga o modelo na tabela e o lápis abre a edição.
          </P>
          <Callout kind="warn" title="Os pesos são seus">
            O PySQA calcula a conta, mas <strong>não valida os coeficientes</strong>: um índice só vale para o tipo de som e o grupo de ouvintes com que foi ajustado.
            Descreva o modelo (a equação e a origem dos pesos) no método do seu estudo.
          </Callout>
        </Section>

        <Section id="l-graficos" title="Gráficos, ranking e correlação" level={3}>
          <P>
            Sob a tabela, a área <K>Gráficos</K> usa os mesmos números da tabela (a estatística escolhida em cada coluna, os modelos de incômodo e os seus modelos),
            então o que se vê é o que se exporta. Para ordenar a tabela, clique no nome de uma coluna (maior primeiro, depois menor primeiro, depois sem ordem); aparece
            então a coluna <K>#</K> com a posição de cada arquivo (1 é a primeira linha; valores iguais dividem a posição, e células vazias ficam sem posição). Os gráficos seguem a ordem da tabela.
          </P>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Barras.</strong> Uma barra por arquivo para a coluna escolhida. Se a coluna tem limites de aprovação, as barras que passam mantêm a cor e as que reprovam ficam vermelhas <em>e hachuradas</em>, com linhas tracejadas nos limites.</li>
            <li><strong>Dispersão.</strong> Escolha as colunas X e Y (qualquer métrica, modelo de incômodo ou modelo seu). Cada ponto é um arquivo, com o nome ao passar o mouse (ou escrito sobre o ponto, se marcar). O <K>Ajuste linear</K> traça a reta de mínimos quadrados e escreve a equação, o R², os coeficientes r e ρ e o número de arquivos n.</li>
            <li><strong>Correlação.</strong> Matriz com todas as colunas calculadas, com o valor em cada célula, em <em>Pearson</em> ou <em>Spearman</em>. Cada par usa os arquivos que têm os dois valores (o n aparece ao passar o mouse); um traço indica que não há coeficiente (coluna com o mesmo valor em todos os arquivos ou menos de dois arquivos).</li>
          </ul>
          <Eq n={6} where={<>x<sub>i</sub> e y<sub>i</sub> são os valores de duas colunas para o arquivo i, e x̄ e ȳ as médias, em n arquivos. r vai de −1 a +1 e mede a associação <em>linear</em>.</>}>
            r = Σ (x<sub>i</sub> − x̄)(y<sub>i</sub> − ȳ) / √[ Σ (x<sub>i</sub> − x̄)² · Σ (y<sub>i</sub> − ȳ)² ]
          </Eq>
          <Eq n={7} where={<>O coeficiente de Spearman é o r da equação (6) aplicado aos <em>postos</em> dos valores (1 para o menor); valores iguais recebem a média dos postos que ocupam. Por isso capta qualquer relação monotônica, não só a reta, e sofre menos com um arquivo extremo.</>}>
            ρ = r( posto(x), posto(y) )
          </Eq>
          <Eq n={8} where={<>Mínimos quadrados ordinários. R² é a parcela da variância de y explicada pela reta (com uma só variável explicativa, R² = r²).</>}>
            y = a·x + b,  a = Σ (x<sub>i</sub> − x̄)(y<sub>i</sub> − ȳ) / Σ (x<sub>i</sub> − x̄)²,  b = ȳ − a·x̄,  R² = 1 − Σ (y<sub>i</sub> − a·x<sub>i</sub> − b)² / Σ (y<sub>i</sub> − ȳ)²
          </Eq>
          <Eq n={9} where={<>Valor-p bilateral de "sem correlação", pela distribuição t de Student com n − 2 graus de liberdade (n = arquivos com os dois valores). Para o ρ de Spearman a mesma fórmula é a aproximação usual (a do scipy), grosseira abaixo de uns 10 arquivos; empates não são corrigidos.</>}>
            t = r · √[ (n − 2) / (1 − r²) ],  p = P( |T<sub>n−2</sub>| ≥ |t| )
          </Eq>
          <Eq n={10} where={<>Intervalo de confiança de 95 % do r de Pearson pela transformada z de Fisher (precisa de n ≥ 4). O ρ de Spearman não tem intervalo, porque a transformada só é exata para Pearson.</>}>
            z = atanh(r),  EP = 1 / √(n − 3),  r<sub>inf,sup</sub> = tanh( z ∓ 1,96 · EP )
          </Eq>
          <P>
            O gráfico de dispersão mostra p e o intervalo ao lado de r (e p ao lado de ρ). Na matriz, as células com <strong>p ≥ 0,05 aparecem esmaecidas</strong>, e passar o mouse mostra n, p e, no Pearson, o intervalo.
          </P>
          <Callout kind="warn" title="Poucos arquivos, muitos pares, e correlação não é causa">
            Com poucos arquivos a correlação diz pouco: com 4 arquivos sem nenhuma relação, |r| &gt; 0,8 aparece por acaso em cerca de 1 caso em 5. Por isso o PySQA
            avisa quando há menos de 5 arquivos: use a matriz para <em>procurar</em> relações e confirme-as com mais amostras. <strong>Comparações múltiplas:</strong> uma matriz de k colunas
            testa k(k−1)/2 pares de uma vez, e com p &lt; 0,05 cerca de 1 par em 20 parece significativo por acaso mesmo sem relação nenhuma. A matriz informa o número de pares e o limite de Bonferroni
            (0,05 dividido pelo número de pares; rigoroso, mas seguro); ela não ajusta o esmaecimento, então leia as células esmaecidas como um primeiro filtro, não como prova. Uma correlação alta entre duas métricas também pode vir de elas medirem quase a mesma coisa (por exemplo, o SIL contém a loudness, a sharpness e a roughness)
            ou de uma terceira causa; ela não mostra que uma grandeza causa a outra.
          </Callout>
          <P>
            O XLSX do Lote ganha a aba <K>Correlação</K> (Pearson, Spearman, o número de arquivos de cada par, os valores-p e o intervalo de 95 % do r de Pearson) quando há pelo menos 3 arquivos e 2 colunas com valores, além da aba <K>Metadata</K>.
          </P>
        </Section>
      </Section>

      <Section id="configuracao" title="Configuração e projeto">
        <P>
          Para repetir uma análise com os mesmos ajustes, use <K>Salvar</K> em <K>Configuração da análise</K>, na coluna da esquerda. O PySQA baixa um arquivo
          <K>.json</K> com a vista e a métrica escolhidas, o tipo de campo, a precisão da tonalidade, as opções do espectrograma, do envelope e da ponderação de 1/3 de oitava, as
          métricas e os modelos de incômodo do lote, os limites de aprovação, os modelos próprios e, <strong>para cada arquivo, a calibração (sensibilidade em mV/Pa e tensão de fundo de escala) e o trecho selecionado</strong>, além da comparação em curso (o arquivo A, os arquivos comparados e o modo Δ; arquivos antigos, com um só arquivo comparado, continuam sendo lidos). Os arquivos de uma configuração antiga, sem a tensão de fundo de escala, são lidos como 1 V.
          <K>Carregar</K> lê esse arquivo de volta e aplica tudo.
        </P>
        <UL>
          <li><strong>Os áudios não vão no arquivo.</strong> Só os ajustes. Envie os mesmos arquivos WAV e carregue a configuração: a calibração e o trecho vão para os arquivos
            de <strong>mesmo nome</strong>. Se algum arquivo da configuração não está na lista, o PySQA avisa quantos faltam.</li>
          <li><strong>O que o arquivo não menciona fica como está.</strong> Carregar não remove uma calibração que você já tenha posto em um arquivo.</li>
          <li><strong>O processamento não é salvo.</strong> Filtros, janelas, ponderação e ajuste de loudness geram um arquivo novo; refaça esse passo, envie o arquivo já processado ou salve um <strong>projeto</strong> (abaixo).</li>
          <li>Um arquivo que não é JSON, que não é do PySQA ou que foi salvo por uma versão mais nova é recusado com uma mensagem, sem alterar nada.</li>
        </UL>
        <P>
          Guarde a configuração junto com os dados do estudo e cite a versão do PySQA no método: é o que permite a outra pessoa repetir a análise.
        </P>
        <P>
          <strong>Projeto (.pysqa).</strong> Para guardar o trabalho inteiro, use <K>Salvar projeto</K>, no mesmo lugar. O projeto leva a configuração acima e também
          <strong> os arquivos</strong> (os processados como a lista de etapas que os gerou, refeitas a partir do original ao abrir), a calibração, o trecho e os canais de cada um,
          o arquivo A e os comparados, <strong>os resultados já calculados</strong> (as métricas que apareceram na tela e o resultado do Lote, com as notas do júri). Duas opções:
        </P>
        <UL>
          <li><K>Incluir os áudios</K> (padrão): o arquivo fica do tamanho dos áudios, mas abre sozinho em qualquer computador. Sem eles, o projeto guarda o nome e o tamanho de
            cada original, e ao abrir você escolhe esses arquivos (o botão <K>Abrir</K> só fica ativo quando todos foram encontrados).</li>
          <li><K>Incluir os resultados calculados</K> (padrão): as métricas voltam sem novo cálculo, o que poupa minutos nas métricas ECMA-418-2. Sem eles, cada métrica é calculada de novo quando aparecer.</li>
        </UL>
        <P>
          <K>Abrir projeto</K> (também na tela inicial do Pós-processamento, antes de importar um áudio) <strong>substitui os arquivos da lista</strong> pelos do projeto e põe a tela
          como estava: vista, métrica, opções, comparação, calibração, trechos, Lote. O projeto passa a ser a cópia do navegador, então recarregar a página também o mantém. É um arquivo ZIP
          (<code>project.json</code> e a pasta <code>audio/</code>), lido só no navegador; um arquivo danificado, de outro programa ou de uma versão mais nova do PySQA é recusado sem
          mudar nada. Os resultados guardados são os da versão que os calculou (ela aparece ao abrir): depois de atualizar o PySQA, refaça o cálculo se um número mudou no <K>CHANGELOG</K>.
        </P>
      </Section>

      {/* ── 10 ── */}
      <Section id="exportacao" title="Exportação">
        <UL>
          <li><strong>WAV:</strong> baixa o arquivo (o original ou o processado). Arquivos processados são salvos em ponto flutuante de 32 bits, sem perdas.</li>
          <li><strong>XLSX:</strong> planilha com as tabelas dos dados exibidos, uma aba por tabela (por exemplo, forma de onda, espectro e métricas). O resumo da métrica traz o mesmo valor principal do cartão de resultado (N5 da loudness ISO 532-1 variável no tempo, com a N estacionária ao lado; senão o valor global), se o arquivo está calibrado, e a aba <K>Estatísticas</K> com média, mínimo, máximo e L5…L95 da curva no tempo.</li>
          <li><strong>CSV:</strong> uma tabela por vez, gerada no próprio navegador, sem limite de tamanho. Se o trecho foi selecionado, o nome do arquivo o indica.</li>
          <li><strong>Relatório (HTML / PDF):</strong> um documento pronto para enviar ou arquivar, com título, autor, organização, observações e o seu logotipo (PNG, JPEG, GIF ou WebP de até 400 kB; autor, organização e logotipo ficam guardados no navegador para os próximos relatórios). Ele traz os <strong>resultados</strong> (valor global de cada arquivo com a norma, as estatísticas N5 … N95 ou L5 … L95 e, no medidor de nível, LAeq, LCpeak, SEL e os demais), os <strong>gráficos da tela</strong> redesenhados em fundo branco (com a legenda dos arquivos comparados), as tabelas pequenas (as longas, como as curvas no tempo, ficam para o XLSX) e a <strong>proveniência</strong> (as mesmas linhas da aba <K>Metadata</K>). <K>Baixar HTML</K> salva um arquivo único, sem dependências, que abre em qualquer navegador; <K>Baixar PDF</K> gera o arquivo PDF no próprio navegador, sem a janela de impressão, e funciona igual no celular: página A4, texto de verdade (selecionável e pesquisável), tabelas longas que continuam na página seguinte repetindo o cabeçalho, gráficos como imagem e “Página x / y” no rodapé; <K>Imprimir</K> abre a impressão do navegador, para quem prefere imprimir direto. O relatório é montado no navegador: nada é enviado a outro serviço. No Lote, o botão <K>Relatório</K> monta o relatório da análise em lote: a <strong>tabela de resultados</strong> (com as marcas de aprovação), a <strong>aprovação por limite</strong> (quantos arquivos passam e quais reprovam em cada coluna com limite), o <strong>ranking</strong> pela coluna em que a tabela está ordenada, um <strong>gráfico de barras por coluna</strong> com os limites (feito para o papel, mesmo que os gráficos estejam fechados na tela), a <strong>correlação entre as colunas</strong> (r de Pearson com p e intervalo de 95 %, ρ de Spearman com p), a regressão com o júri, as <strong>fórmulas</strong> dos modelos de incômodo e dos seus modelos próprios usados nas colunas, os <strong>cálculos que não foram feitos</strong> com o motivo, e a proveniência com uma linha por arquivo.</li>
          <li><strong>Vários arquivos comparados:</strong> a exportação inclui todos eles. Cada tabela tem o eixo (frequência, tempo, banda) e <strong>uma coluna por arquivo</strong>, com a letra e o nome no título; um arquivo que não divide o eixo (outra taxa de amostragem ou duração) traz o seu próprio eixo. O resumo de uma métrica tem uma linha por arquivo, e os metadados listam cada arquivo com a sua calibração e o seu trecho. O espectrograma é exportado só para o A. O modo Δ não é exportado: subtraia as colunas na planilha.</li>
        </UL>
        <P>
          <strong>Rastreabilidade.</strong> Todo XLSX (exportação de um arquivo e do Lote) tem uma aba <K>Metadata</K>, e todo CSV começa com linhas iniciadas por <code>#</code>, com: a versão do
          PySQA Web e das bibliotecas (NumPy, SciPy, MoSQITo, Sottek Hearing Model, soundfile, Python), a data e a hora (UTC), o arquivo, a taxa de amostragem, os canais, a calibração
          (mV/Pa e tensão de fundo de escala, ou “não calibrado”), o trecho, o tipo de campo, a métrica com a norma que ela implementa, a estatística ou o método
          (estacionário, N5), os parâmetros do espectro (escala, Δf, janela, médias, sobreposição) e o método de 1/3 de oitava, e o <strong>histórico de processamento</strong> de um arquivo processado (cada filtro com tipo, ordem e corte, janela, ponderação, ganho do ajuste de loudness). Os CSV da análise de sistemas e da aquisição também levam a versão e a data.
          A mesma versão aparece no rodapé do aplicativo e em <K>Sobre</K>; cite-a ao publicar resultados.
        </P>
      </Section>

      {/* ── 11 ── */}
      <Section id="limites" title="Limites e boas práticas">
        <UL>
          <li><strong>Calibre sempre que possível.</strong> Sem calibração, as métricas servem apenas para comparar arquivos gravados da mesma forma.</li>
          <li><strong>Um canal por vez nas métricas.</strong> Estéreo e multicanal usam o canal escolhido em <K>Canais</K> (o primeiro, se você não escolher); os gráficos mostram até dois.</li>
          <li><strong>Trechos estacionários ou curtos.</strong> As métricas lentas (as três ECMA-418-2, a loudness ISO 532-1 e a roughness de Daniel e Weber) consomem muito tempo; o site hospedado recusa na hora um cálculo que levaria mais de 75 s ou que não cabe na memória e diz qual trecho cabe. Selecione um trecho e calcule de novo.</li>
          <li><strong>Taxa de amostragem.</strong> Frequências acima da metade da taxa de amostragem não existem no arquivo; para as métricas, 44,1 e 48 kHz são adequados.</li>
          <li><strong>Filtros de fase zero</strong> preservam a forma de onda; o corte é o ponto de −3 dB (Butterworth) ou −6 dB (Linkwitz-Riley).</li>
          <li><strong>Sessões.</strong> Seus arquivos ficam na memória do servidor durante a sessão; o navegador guarda uma cópia e reenvia sozinho se o servidor reiniciar.</li>
        </UL>
        <P>
          O site hospedado roda num servidor de 2 GB de memória e uma só CPU, e um cálculo pesado de cada vez. A tabela mostra, para cada análise, quanto
          tempo ela leva e o maior trecho que o servidor aceita quando está livre. Cada arquivo pode ter até 240 s. Numa instalação local não há esses limites.
        </P>
        <Table
          head={['Análise', 'Tempo no site (s por s de áudio)', 'Trecho máximo no site']}
          widths={['44%', '28%', '28%']}
          rows={[
            ['Tonalidade ECMA-418-2 (Exato / Rápido)', '2,3 / 1,5', 'cerca de 23 s'],
            ['Loudness ECMA-418-2', '2,2', 'cerca de 22 s'],
            ['Roughness ECMA-418-2', 'cerca de 1 (estimado)', 'cerca de 60 s'],
            ['Loudness ISO 532-1', '2,4', 'cerca de 28 s'],
            ['Roughness (Daniel e Weber)', '2,4', 'cerca de 30 s'],
            ['Fluctuation strength ECMA-418-2', '1,5', 'cerca de 48 s'],
            ['IPM', '0,15', 'o arquivo inteiro (até 240 s)'],
            ['Sharpness DIN 45692', '0,04', 'o arquivo inteiro (até 240 s)'],
            ['Espectro, espectrograma, 1/3 de oitava e envelope', 'menos de 0,05', 'o arquivo inteiro (até 240 s)'],
          ]}
        />
        <Callout kind="info">
          Com outros arquivos abertos na sessão o servidor tem menos memória livre, e o trecho máximo pode ser menor. Quando um cálculo não cabe, o PySQA
          recusa na hora, sem gastar tempo, e diz o trecho que cabe.
        </Callout>
        <Section id="l-cabe" title="O que cabe, dito antes de calcular" level={3}>
          <P>
            Em vez de esperar a recusa, o site <strong>avisa antes</strong>. O servidor publica o seu modelo de memória e de tempo (<code>GET /api/limits/table</code>, e
            <code> /api/limits/estimate</code> para uma pergunta só) e o navegador o aplica a cada arquivo e trecho, com as mesmas contas da recusa: o tempo esperado de
            um cálculo não pode passar do teto do servidor (75 s) e a memória que ele precisa tem de caber na que está livre naquele momento. Numa instalação local não há limite,
            e nada disso aparece.
          </P>
          <UL>
            <li><strong>Pós-processamento.</strong> Se o arquivo (ou o trecho) selecionado é mais longo do que a métrica escolhida aceita, em vez de começar e falhar o gráfico mostra
            “esta métrica cabe cerca de X s deste arquivo neste servidor”, com o motivo (tempo ou memória), o botão <K>Selecionar os primeiros X s</K> e <K>Tentar assim mesmo</K>
            (a estimativa é cautelosa e a memória livre muda; quem decide é o servidor). Sob o seletor de métrica aparece a mesma informação em uma linha e, para as métricas lentas, o tempo estimado.</li>
            <li><strong>Lote.</strong> Antes de <K>Calcular</K>, uma tabela marca com ⚠ as células (arquivo × métrica) que seriam recusadas, com o trecho que cada métrica aceita, e a opção de
            calcular esses arquivos no primeiro trecho que cabe em todas as suas métricas (a tabela diz qual trecho foi usado). Ao lado do botão <K>Calcular</K> vai o tempo estimado do lote.</li>
          </UL>
          <P>
            O tempo estimado é a média das últimas execuções reais naquele servidor, quando existe, ou o modelo cauteloso dele (medido numa CPU, com margem). É uma estimativa: serve para decidir, não para prometer.
          </P>
        </Section>
      </Section>

      {/* ── 12 ── */}
      <Section id="agradecimentos" title="Agradecimentos">
        <P>
          Boa parte do que o PySQA calcula só existe porque outras pessoas decidiram compartilhar seu trabalho como código aberto. Agradecemos em especial:
        </P>
        <UL>
          <li>
            à equipe da <strong>MoSQITo</strong> (Eomys Engineering e Green Forge Coop) <Cite ids={['eomys', 'mosqito']} />, que reuniu em uma biblioteca livre as métricas
            da ISO 532-1, DIN 45692, Daniel e Weber e ECMA-418-2 (modelo de Sottek), e a todos que contribuem com ela;
          </li>
          <li>
            a <strong>Mike Lotinga</strong> <Cite ids={['lotinga']} />, pela implementação em Python do Modelo Auditivo de Sottek, e a <strong>Roland Sottek</strong> <Cite ids={['sottek2016']} />,
            autor do modelo;
          </li>
          <li>às comunidades do <strong>NumPy</strong> e do <strong>SciPy</strong> <Cite ids={['harris2020', 'virtanen2020']} />.</li>
        </UL>
      </Section>

      <Section id="referencias" title="Referências">
        <Bibliography />
      </Section>
    </article>
  )
}
