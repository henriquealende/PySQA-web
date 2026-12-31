import { useAccount } from '../../store/useAccount'
import { Link } from 'react-router'
import { Callout, P, Section, UL } from './ui'
import { useLang } from '../../i18n'
import { useVersionInfo, librariesText } from '../../api/provenance'
import { PRIVACY_EMAIL } from '../../utils/privacy'

function VersionBlock({ lang }: { lang: 'pt' | 'en' }) {
  const v = useVersionInfo()
  if (!v) return <P>{lang === 'pt' ? 'Versão indisponível: o servidor não respondeu.' : 'Version unavailable: the server did not answer.'}</P>
  return (
    <>
      <P><strong>PySQA Web {v.version}</strong></P>
      <P>{lang === 'pt' ? 'Bibliotecas que decidem os números' : 'Libraries that decide the numbers'}: {librariesText(v)}.</P>
      <P>{lang === 'pt'
        ? 'Toda exportação (XLSX, CSV) leva estas versões, a data, o arquivo, a calibração e a norma de cada métrica numa planilha “Metadata” ou em linhas iniciadas por #. Cite a versão ao publicar resultados.'
        : 'Every export (XLSX, CSV) carries these versions, the date, the file, the calibration and the standard of each metric in a "Metadata" sheet or in lines starting with #. Quote the version when you publish results.'}</P>
    </>
  )
}

export const ABOUT_TOC = {
  pt: [
    { id: 'jornada', title: 'A jornada' },
    { id: 'hoje', title: 'O PySQA hoje' },
    { id: 'agradecimentos', title: 'Agradecimentos' },
    { id: 'contribuir', title: 'Venha construir junto' },
    { id: 'versao', title: 'Versão' },
    { id: 'contato', title: 'Contato' },
  ],
  en: [
    { id: 'jornada', title: 'The journey' },
    { id: 'hoje', title: 'PySQA today' },
    { id: 'agradecimentos', title: 'Acknowledgements' },
    { id: 'contribuir', title: 'Build it with us' },
    { id: 'versao', title: 'Version' },
    { id: 'contato', title: 'Contact' },
  ],
}

const REPO = 'https://github.com/henriquealende/PySQA-web'

function Timeline({ items }: { items: { when: string; what: string }[] }) {
  return (
    <ol className="flex flex-col gap-0 max-w-[72ch] border-l border-border ml-2">
      {items.map((it, i) => (
        <li key={i} className="relative pl-6 pb-5 last:pb-0">
          <span className="absolute -left-[6px] top-1.5 w-3 h-3 rounded-full bg-teal border-2 border-dark" aria-hidden="true" />
          <p className="text-teal text-sm font-semibold">{it.when}</p>
          <p className="text-sm text-fg leading-relaxed">{it.what}</p>
        </li>
      ))}
    </ol>
  )
}

const Mail = () => <a href={`mailto:${PRIVACY_EMAIL}`} className="text-teal underline">{PRIVACY_EMAIL}</a>
const Repo = () => <a href={REPO} target="_blank" rel="noreferrer" className="text-teal underline">github.com/henriquealende/PySQA-web</a>

function AboutPt() {
  const accounts = useAccount((s) => s.status === 'on')
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Sobre o PySQA</h1>
        <P>Uma ferramenta de qualidade sonora que cresceu junto com uma pesquisa, e agora quer chegar a quem precisa dela.</P>
      </header>

      <Section id="jornada" title="A jornada">
        <P>
          Tudo começou em 2018, quando eu tentava entender como funcionam as interfaces gráficas. No dia em que consegui fazer um clique de botão escrever
          “Hello world!” na tela, fiquei eufórico. Era um protótipo em MATLAB, feito antes do doutorado, e a ideia era simples: ter uma ferramenta para calcular e
          comparar métricas de qualidade sonora sem refazer o mesmo script a cada ensaio.
        </P>
        <P>
          Durante o doutorado na UFSC, sob orientação do Prof. Erasmo Vergara, estudei a qualidade sonora de sinais impulsivos de refrigeradores, e a ferramenta
          cresceu junto com a pesquisa. Como eu estudava psicoacústica, ela se chamava <strong>Psychobox</strong>. Cada ideia que fazia sentido para o meu trabalho,
          ou que automatizava uma etapa repetitiva, virava funcionalidade. O PySQA foi usado nas análises da minha tese, defendida em 2024.
        </P>
        <P>
          No fim de 2021 veio a primeira grande mudança. Eu estava estudando Python e escolhi o Psychobox como cobaia: traduzi todos os códigos <code className="text-teal">.mat</code> para{' '}
          <code className="text-teal">.py</code> e comecei a construir a parte de aquisição de sinais. As métricas passaram a viver em Python, e o nome mudou junto:{' '}
          <strong>PySQA</strong>, de <em>Python</em> e <em>Sound Quality Analyzer</em>.
        </P>
        <Timeline items={[
          { when: '2018', what: 'Protótipo em MATLAB. O primeiro botão que escreve “Hello world!”.' },
          { when: 'Doutorado na UFSC', what: 'O Psychobox cresce com a pesquisa sobre sinais impulsivos de refrigeradores.' },
          { when: 'Fim de 2021', what: 'Tradução de .mat para .py e início da aquisição de sinais: nasce o PySQA.' },
          { when: '2024', what: 'Defesa da tese, com o PySQA nas análises.' },
          { when: 'Hoje', what: 'O PySQA no navegador, com documentação, aberto a quem quiser usar e contribuir.' },
        ]} />
      </Section>

      <Section id="hoje" title="O PySQA hoje">
        <P>
          Agora o PySQA chega ao navegador. A ideia é torná-lo acessível a quem precisa dele, {accounts ? 'sem instalação, com as análises sem cadastro (o Lote e as ferramentas avançadas, com os seus arquivos, pedem uma conta gratuita),' : 'sem instalação e sem cadastro,'} em seis ferramentas:
        </P>
        <UL>
          <li><Link to="/data-acquisition" className="text-teal underline"><strong>Aquisição de dados</strong></Link>: grava pelo microfone (até 8 canais), calibra em dB SPL, dispara por nível e mostra nível e espectrograma ao vivo.</li>
          <li><Link to="/post-processing" className="text-teal underline"><strong>Pós-processamento</strong></Link>: visualizações, processamento com prévia, métricas de qualidade sonora, análise de ordens, comparação de arquivos, relatório e projeto.</li>
          <li><Link to="/batch" className="text-teal underline"><strong>Lote</strong></Link>: as mesmas métricas em muitos arquivos, modelos de incômodo, fluxo de processamento com limites de aprovação e regressão sobre um teste de júri.</li>
          <li><Link to="/system-analysis" className="text-teal underline"><strong>Análise de sistemas</strong></Link>: funções de resposta em frequência, coerência, modos, amortecimento e análise modal MDOF.</li>
          <li><Link to="/auralization" className="text-teal underline"><strong>Preparação de áudios</strong></Link>: dá direção, sala, ruído, fone e nível a um som, para o teste de escuta.</li>
          <li><Link to="/listening-test" className="text-teal underline"><strong>Teste de júri</strong></Link>: monta e aplica o teste no laboratório e entrega a estatística.</li>
        </UL>
        <P>
          A <Link to="/" className="text-teal underline">página inicial</Link> mostra esses módulos em cartões, os passos de um estudo de qualidade sonora e as grandezas
          com os sons de referência para ouvir. No alto de cada página, o cabeçalho diz onde você está, quantos arquivos estão abertos e calibrados, o estado do
          microfone e do servidor, leva à documentação da página e troca o idioma (PT/EN). O resto está em <strong>um só menu</strong> à direita (a engrenagem ou, com a
          conta conectada, a sua inicial): Configurações, atalhos de teclado, tutorial da página e registro de eventos; no celular, no menu ☰. Em <strong>Configurações</strong> ficam
          o idioma, o <strong>tema</strong> (claro, escuro ou o mesmo do sistema do aparelho, que é o padrão), as animações (reduzidas para quem prefere menos movimento), a página que o site
          abre e a largura do menu; essas escolhas ficam neste navegador. No tema claro os gráficos têm fundo branco e as curvas mantêm o significado das cores
          (teal = tempo, laranja = frequência, âmbar = envelope) em tons mais fundos, para ter contraste; as cores dos arquivos comparados formam outra paleta,
          verificada para daltonismo como a do tema escuro.
        </P>
        <P>
          Na primeira vez em cada ferramenta (Pós-processamento, Lote, Análise de sistemas, Aquisição de dados, Preparação de áudios e Teste de júri),
          alguns <strong>cartões de tutorial</strong> dizem o que ela faz e quais são os passos. Depois eles somem; <strong>Tutorial desta página</strong>, no
          menu, abre os cartões de novo, e em Configurações você pode desligá-los ou mostrá-los outra vez.
        </P>
        <P>
          Todo botão mostra o que faz: no computador, ao passar o mouse por cima; no celular ou tablet, ao <strong>segurar o dedo</strong> sobre ele por um
          instante (o toque longo só mostra a dica, não aperta o botão).
        </P>
        <P>
          Cada recurso está explicado nas páginas desta Documentação, com demonstrações gráficas e referências em ABNT:{' '}
          <Link to="/docs/data-acquisition" className="text-teal underline">Aquisição de dados</Link>,{' '}
          <Link to="/docs/post-processing" className="text-teal underline">Pós-processamento</Link> e{' '}
          <Link to="/docs/system-analysis" className="text-teal underline">Análise de sistemas</Link>.
        </P>
      </Section>

      <Section id="agradecimentos" title="Agradecimentos">
        <P>O PySQA só existe porque muita gente compartilha o que sabe. Agradeço:</P>
        <UL>
          <li>ao <strong>Prof. Erasmo Vergara</strong>, meu orientador, e ao <strong>Prof. Arcanjo Lenzi</strong>;</li>
          <li>à <strong>UFSC</strong>, ao <strong>POSMEC</strong> e ao <strong>LVA</strong>, onde a ferramenta cresceu;</li>
          <li>a <strong>Ricardo Brum</strong>, colega, pela amizade e pela contribuição na plataforma;</li>
          <li>a <strong>Jucélio Tavares</strong> e <strong>Taiana Barbosa</strong>, bolsistas neste projeto, pela dedicação;</li>
          <li>à comunidade da <strong>MoSQITo</strong> (Eomys Engineering e Green Forge Coop) e do <strong>Sottek Hearing Model</strong> (Mike Lotinga e Roland Sottek), cujas bibliotecas abertas sustentam boa parte dos cálculos;</li>
          <li>às comunidades do NumPy e do SciPy.</li>
        </UL>
      </Section>

      <Section id="contribuir" title="Venha construir junto">
        <P>Esta é uma ferramenta em crescimento, e o convite é para você crescer com ela. Há lugar para:</P>
        <UL>
          <li><strong>Código e novas métricas:</strong> implementar ou validar métricas, corrigir e melhorar.</li>
          <li><strong>Testes e validação:</strong> comparar os resultados com os seus dados, calibradores e outros softwares.</li>
          <li><strong>Documentação e tradução:</strong> revisar textos, acrescentar exemplos, traduzir.</li>
          <li><strong>Casos de uso:</strong> contar como você usa o PySQA no ensino, na indústria ou na pesquisa.</li>
        </UL>
        <P>O código está em <Repo />.</P>
        <P>
          O PySQA é software livre, sob a licença GNU AGPL v3.0: você pode usar, estudar, modificar e redistribuir, desde que mantenha a mesma licença e,
          se oferecer uma versão modificada como serviço na internet, disponibilize o código dela aos usuários. A tonalidade ECMA-418-2 usa código do
          Sottek Hearing Model (Lotinga, Universidade de Salford), também AGPL.
        </P>
        <Callout kind="tip" title="Encontrou algo estranho?">
          Um resultado que não bate, um botão confuso, um texto que não ficou claro: conte. É assim que a ferramenta melhora. Use o botão <strong>Reportar um bug</strong>, no fim da coluna da esquerda de qualquer página: o texto chega até nós junto com a tela, o arquivo aberto e o navegador (o áudio não é enviado).
        </Callout>
        <P>
          <strong>Avisos e registro de eventos.</strong> Todo aviso tem um <strong>×</strong> que o fecha nesta aba; ele volta se o que diz mudar (outro arquivo, outro cálculo). Avisos só informativos têm também <em>Não mostrar de novo</em>, que vale para este navegador; em <strong>Configurações</strong>, <em>Mostrar de novo os avisos fechados ou ocultos</em> traz todos de volta. Nada se perde: o <strong>Registro de eventos</strong>, no menu (o botão do menu mostra um número quando há erros ou avisos novos), guarda as notificações, inclusive as que somem sozinhas, os erros do servidor e do navegador, cada cálculo de métrica com o valor e o tempo, o resumo de cada Lote e os avisos fechados. Dá para filtrar (erros, avisos, cálculos, info), copiar, baixar em .txt e limpar. O registro fica só neste navegador (os últimos 500 eventos); ao reportar um bug, ele vai junto apenas se a caixa <em>Anexar o registro de eventos</em> estiver marcada, e dá para ver antes o que será enviado.
        </P>
        <P>
          O que vem a seguir está na página <Link to="/roadmap" className="text-teal underline">Roadmap</Link> (menu lateral, acima da Documentação): as fases do projeto, o que está em andamento agora e, para cada tarefa, a issue no GitHub onde ela é discutida. Para sugerir uma funcionalidade ou relatar um número que não bate com a norma, abra uma issue pelo formulário certo; o passo a passo está no <a href={`${REPO}/blob/main/CONTRIBUTING.md`} target="_blank" rel="noreferrer" className="text-teal underline">guia de contribuição</a>.
        </P>
      </Section>

      <Section id="versao" title="Versão">
        <VersionBlock lang="pt" />
        <Callout kind="warn" title="Versão 0.3.0: a fluctuation strength própria foi removida">
          A métrica própria (inspirada em Fastl e Zwicker) concordava com a ECMA-418-2 só perto do ponto de calibração: não variava com o nível (0,991 vacil de 40 a 80 dB,
          contra 0,61 a 1,63 da ECMA) e dava valores 4 a 30 vezes maiores em ruído, FM e cliques. Agora a única é a ECMA-418-2 (cláusula 9), também no incômodo ZWK do Lote
          (que passa a exigir pelo menos 1 s de áudio). Configurações salvas e modelos do usuário são migrados ao carregar; resultados antigos mudam.
          Detalhes em Pós-processamento, “Fluctuation strength”.
        </Callout>
      </Section>

      <Section id="contato" title="Contato">
        <P>Henrique Alende da Silveira, Universidade Federal de Santa Catarina (UFSC).</P>
        <P>E-mail: <Mail /></P>
      </Section>
    </article>
  )
}

function AboutEn() {
  const accounts = useAccount((s) => s.status === 'on')
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">About PySQA</h1>
        <P>A sound quality tool that grew alongside a research project, and now wants to reach the people who need it.</P>
      </header>

      <Section id="jornada" title="The journey">
        <P>
          It all began in 2018, when I was trying to understand how graphical interfaces work. The day I got a button click to write “Hello world!” on the
          screen, I was thrilled. It was a MATLAB prototype, built before my PhD, with a simple idea: a tool to calculate and compare sound quality metrics
          without rewriting the same script for every test.
        </P>
        <P>
          During my PhD at UFSC, supervised by Prof. Erasmo Vergara, I studied the sound quality of impulsive signals from refrigerators, and the tool grew along
          with the research. Since I was studying psychoacoustics, it was called <strong>Psychobox</strong>. Every idea that made sense for my work, or that
          automated a repetitive step, became a feature. PySQA was used in the analyses of my thesis, defended in 2024.
        </P>
        <P>
          At the end of 2021 came the first big change. I was learning Python and picked Psychobox as my guinea pig: I translated all the <code className="text-teal">.mat</code> code into{' '}
          <code className="text-teal">.py</code> and started building the signal acquisition side. The metrics now lived in Python, and the name changed with them:{' '}
          <strong>PySQA</strong>, for <em>Python</em> and <em>Sound Quality Analyzer</em>.
        </P>
        <Timeline items={[
          { when: '2018', what: 'MATLAB prototype. The first button that writes “Hello world!”.' },
          { when: 'PhD at UFSC', what: 'Psychobox grows with the research on impulsive sounds from refrigerators.' },
          { when: 'End of 2021', what: 'From .mat to .py and the start of signal acquisition: PySQA is born.' },
          { when: '2024', what: 'Thesis defense, with PySQA in the analyses.' },
          { when: 'Today', what: 'PySQA in the browser, with documentation, open to anyone who wants to use and contribute.' },
        ]} />
      </Section>

      <Section id="hoje" title="PySQA today">
        <P>
          Now PySQA comes to the browser. The idea is to make it accessible to the people who need it, {accounts ? 'with no installation and analyses without signing up (Batch and the advanced tools ask for a free account to compute on your own files),' : 'with no installation and no sign-up,'} in six tools:
        </P>
        <UL>
          <li><Link to="/data-acquisition" className="text-teal underline"><strong>Data Acquisition</strong></Link>: records from the microphone (up to 8 channels), calibrates in dB SPL, triggers on level and shows level and spectrogram live.</li>
          <li><Link to="/post-processing" className="text-teal underline"><strong>Post-Processing</strong></Link>: views, processing with a preview, sound quality metrics, order analysis, file comparison, report and project file.</li>
          <li><Link to="/batch" className="text-teal underline"><strong>Batch</strong></Link>: the same metrics on many files, annoyance models, a processing flow with pass/fail limits and regression on a listening test.</li>
          <li><Link to="/system-analysis" className="text-teal underline"><strong>System Analysis</strong></Link>: frequency response functions, coherence, modes, damping and MDOF modal analysis.</li>
          <li><Link to="/auralization" className="text-teal underline"><strong>Audio Preparation</strong></Link>: gives a sound a direction, a room, noise, a headphone and a level, for a listening test.</li>
          <li><Link to="/listening-test" className="text-teal underline"><strong>Listening test</strong></Link>: builds and runs the test in the laboratory and delivers the statistics.</li>
        </UL>
        <P>
          The <Link to="/" className="text-teal underline">home page</Link> shows these modules as cards, the steps of a sound quality study and the quantities with
          their reference sounds to play. At the top of every page, the header says where you are, how many files are open and calibrated, the state of the
          microphone and the server, links to the page's documentation and switches the language (PT/EN). The rest is in <strong>one menu</strong> on the right (the gear or, when
          signed in, your initial): Settings, keyboard shortcuts, the page's tutorial and the event log; on a phone, in the ☰ menu. <strong>Settings</strong> hold the
          language, the <strong>theme</strong> (light, dark or the device's, which is the default), the animations (reduced for those who prefer less motion), the page the site opens on
          and the width of the menu; these choices are kept in this browser. In the light theme the charts have a white background and the curves keep the
          meaning of their colours (teal = time, orange = frequency, amber = envelope) in deeper shades, for contrast; the colours of the compared files are
          another palette, checked for colour blindness like the dark one.
        </P>
        <P>
          The first time you open each tool (Post-Processing, Batch, System Analysis, Data Acquisition, Audio Preparation and Listening test), a few
          <strong> tutorial cards</strong> say what it does and what the steps are. Then they go away; <strong>Tutorial of this page</strong>, in the menu, opens
          the cards again, and Settings can turn them off or show them once more.
        </P>
        <P>
          Every button says what it does: on a computer when the mouse rests on it; on a phone or tablet when you <strong>rest a finger</strong> on it
          for a moment (the long touch only shows the tip, it does not press the button).
        </P>
        <P>
          Every feature is explained in the pages of this Documentation, with graphical demonstrations and references:{' '}
          <Link to="/docs/data-acquisition" className="text-teal underline">Data Acquisition</Link>,{' '}
          <Link to="/docs/post-processing" className="text-teal underline">Post-Processing</Link> and{' '}
          <Link to="/docs/system-analysis" className="text-teal underline">System Analysis</Link>.
        </P>
      </Section>

      <Section id="agradecimentos" title="Acknowledgements">
        <P>PySQA exists because many people share what they know. My thanks go to:</P>
        <UL>
          <li><strong>Prof. Erasmo Vergara</strong>, my supervisor, and <strong>Prof. Arcanjo Lenzi</strong>;</li>
          <li><strong>UFSC</strong>, <strong>POSMEC</strong> and <strong>LVA</strong>, where the tool grew;</li>
          <li><strong>Ricardo Brum</strong>, a colleague, for the friendship and the contributions to the platform;</li>
          <li><strong>Jucélio Tavares</strong> and <strong>Taiana Barbosa</strong>, scholarship researchers on this project, for their dedication;</li>
          <li>the <strong>MoSQITo</strong> community (Eomys Engineering and Green Forge Coop) and the <strong>Sottek Hearing Model</strong> (Mike Lotinga and Roland Sottek), whose open libraries support a large part of the calculations;</li>
          <li>the NumPy and SciPy communities.</li>
        </UL>
      </Section>

      <Section id="contribuir" title="Build it with us">
        <P>This is a growing tool, and the invitation is to grow with it. There is room for:</P>
        <UL>
          <li><strong>Code and new metrics:</strong> implement or validate metrics, fix and improve.</li>
          <li><strong>Tests and validation:</strong> compare the results with your own data, calibrators and other software.</li>
          <li><strong>Documentation and translation:</strong> review texts, add examples, translate.</li>
          <li><strong>Use cases:</strong> tell us how you use PySQA in teaching, industry or research.</li>
        </UL>
        <P>The code is at <Repo />.</P>
        <P>
          PySQA is free software under the GNU AGPL v3.0: you can use, study, modify and redistribute it, as long as you keep the same license and,
          if you offer a modified version as a web service, give its users the source code. ECMA-418-2 tonality uses code from the Sottek Hearing
          Model (Lotinga, University of Salford), also AGPL.
        </P>
        <Callout kind="tip" title="Found something odd?">
          A result that does not add up, a confusing button, a text that is not clear: tell us. That is how the tool gets better. Use the <strong>Report a bug</strong> button at the bottom of the left column on any page: your text reaches us together with the current page, the open file and your browser (the audio itself is not sent).
        </Callout>
        <P>
          <strong>Notices and event log.</strong> Every notice has a <strong>×</strong> that closes it in this tab; it comes back when what it says changes (another file, another calculation). Notices that only inform also have <em>Don't show again</em>, which holds in this browser; in <strong>Settings</strong>, <em>Show closed or hidden notices again</em> brings them all back. Nothing is lost: the <strong>Event log</strong>, in the menu (the menu button shows a number when there are new errors or warnings), keeps the notifications, also the ones that fade away, server and browser errors, every metric calculation with its value and time, the summary of each Batch and the notices you closed. You can filter it (errors, warnings, calculations, info), copy it, download it as .txt and clear it. The log stays in this browser (the last 500 events); a bug report carries it only while the box <em>Attach the event log</em> is checked, and you can see beforehand what will be sent.
        </P>
        <P>
          What comes next is on the <Link to="/roadmap" className="text-teal underline">Roadmap</Link> page (side menu, above Documentation): the phases of the project, what is being worked on now and, for each task, the GitHub issue where it is discussed. To suggest a feature or report a number that does not match the standard, open an issue with the right form; the steps are in the <a href={`${REPO}/blob/main/CONTRIBUTING.md`} target="_blank" rel="noreferrer" className="text-teal underline">contributing guide</a>.
        </P>
      </Section>

      <Section id="versao" title="Version">
        <VersionBlock lang="en" />
        <Callout kind="warn" title="Version 0.3.0: the in-house fluctuation strength was removed">
          The in-house metric (inspired by Fastl and Zwicker) agreed with ECMA-418-2 only near its calibration point: it did not vary with level (0.991 vacil from 40 to 80 dB,
          against 0.61 to 1.63 for ECMA) and gave values 4 to 30 times larger for noise, FM and clicks. The only one now is ECMA-418-2 (clause 9), also in the Batch ZWK annoyance
          (which now needs at least 1 s of audio). Saved setups and user models are migrated when loaded; old results change.
          Details in Post-Processing, “Fluctuation strength”.
        </Callout>
      </Section>

      <Section id="contato" title="Contact">
        <P>Henrique Alende da Silveira, Federal University of Santa Catarina (UFSC), Brazil.</P>
        <P>E-mail: <Mail /></P>
      </Section>
    </article>
  )
}

export default function AboutDoc() {
  const lang = useLang((s) => s.lang)
  return lang === 'pt' ? <AboutPt /> : <AboutEn />
}
