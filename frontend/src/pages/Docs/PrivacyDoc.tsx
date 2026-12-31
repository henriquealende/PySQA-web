import { Callout, P, Section, UL } from './ui'
import { PRIVACY_CONTROLLER, PRIVACY_EMAIL, PRIVACY_IS_DRAFT, PRIVACY_VERSION } from '../../utils/privacy'

const A = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-teal underline">{children}</a>
)

/** Privacy policy, Portuguese. Keep in step with PrivacyDocEn.tsx and with what the code does (utils/privacy.ts). */
export default function PrivacyDoc() {
  const controller = PRIVACY_CONTROLLER || '[responsável a definir]'
  const email = PRIVACY_EMAIL || '[e-mail de contato a definir]'
  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Política de privacidade</h1>
        <p className="text-xs text-muted">Versão {PRIVACY_VERSION}{PRIVACY_IS_DRAFT && ' · rascunho'}</p>
        {PRIVACY_IS_DRAFT && (
          <Callout kind="warn" title="Rascunho em revisão">
            Este texto ainda não está em vigor: falta definir quem responde pelos dados e o e-mail de contato.
          </Callout>
        )}
        <P>
          Esta página diz o que acontece com os seus dados no site do PySQA Web. Quem instala o PySQA no próprio computador ou servidor cuida dos dados
          da sua instalação.
        </P>
      </header>

      <Section id="resumo" title="Em poucas linhas">
        <UL>
          <li>A conta é opcional: as análises funcionam sem cadastro, nome nem e-mail.</li>
          <li>Se você entrar com o Google, o PySQA guarda o seu nome e e-mail. Você pode baixar esses dados ou excluir a conta quando quiser.</li>
          <li>Os arquivos que você envia vão ao servidor para o cálculo e ficam lá por pouco tempo.</li>
          <li>Preferências, gravações e testes de júri ficam no seu navegador.</li>
          <li>Os únicos cookies do PySQA são os do login. Não há ferramentas de estatística de uso nem de publicidade.</li>
          <li>O servidor e o banco de dados das contas ficam nos Estados Unidos.</li>
        </UL>
      </Section>

      <Section id="responsavel" title="Quem responde pelos dados">
        <P>Responsável: <strong>{controller}</strong>. Contato: <strong>{email}</strong>.</P>
      </Section>

      <Section id="arquivos" title="Áudios e arquivos enviados ao servidor">
        <P>
          Vão ao servidor os arquivos que você envia ao Pós-processamento e ao Lote (inclusive uma gravação que você leva da Aquisição de dados), as
          medições da Análise de Sistemas e os arquivos da Preparação de áudios (HRTF, respostas de sala, medições de fone). Junto vão dados como nome do
          arquivo, calibração e opções de cálculo. Para montar uma planilha Excel, os valores da exportação também passam pelo servidor.
        </P>
        <P>Os cálculos são feitos no servidor, que guarda esses arquivos na memória ou em disco temporário:</P>
        <UL>
          <li>Remover um áudio da lista apaga a cópia dele no servidor.</li>
          <li>Os áudios de uma sessão sem uso são descartados depois de cerca de 30 minutos, ou antes, se o servidor precisar de memória.</li>
          <li>Um reinício ou uma atualização do servidor apaga tudo.</li>
          <li>
            Algumas cópias de trabalho podem durar mais que 30 minutos (fluxo do Lote, medições da Análise de Sistemas e arquivos de apoio da Preparação de
            áudios): até serem substituídas ou descartadas por outros envios, ou até o servidor reiniciar.
          </li>
        </UL>
        <P>
          Uma sessão é identificada por um código aleatório criado pelo navegador, não pelo seu nome, e os arquivos não são ligados à sua conta. Junto deles o
          servidor pode guardar um código calculado do conteúdo, que serve só para reconhecer os sons de exemplo do site e some com o arquivo. Uma gravação pode conter vozes ou outras informações
          pessoais: envie só o que você pode mandar para um servidor fora do Brasil.
        </P>
      </Section>

      <Section id="navegador" title="O que fica no seu navegador">
        <UL>
          <li>
            <strong>Cópias para recuperar a sessão:</strong> os arquivos enviados ao Pós-processamento, o que foi feito com eles e a calibração. Se o
            servidor esquecer a sessão, o navegador reenvia. Cópias de sessões paradas há mais de 7 dias são apagadas quando o PySQA é aberto de novo.
          </li>
          <li><strong>Gravações</strong> da Aquisição de dados e <strong>testes de júri</strong> (testes, sons e respostas): ficam até você apagar.</li>
          <li>
            <strong>Preferências e trabalho em andamento:</strong> idioma, tema, calibrações do microfone (com o nome do aparelho), a cópia dos sensores usados em arquivos e gravações (com o número de série, que também vai nas exportações, relatórios e projetos que você gera), fluxos e cadeias, autor,
            organização e logotipo dos relatórios, progresso das trilhas e o registro de eventos (até 500 linhas, que podem citar nomes de arquivos).
          </li>
          <li>
            <strong>Cópia da tela durante o login:</strong> ajustes e resultados, para você voltar ao mesmo ponto. É apagada na volta; se você não voltar, deixa
            de valer em 1 hora e é apagada em uma visita seguinte.
          </li>
        </UL>
        <P>
          Apagar os dados deste site no navegador apaga tudo isso. Em um computador compartilhado, outras pessoas que usem o mesmo navegador podem ver o que
          ficou guardado.
        </P>
        <P>
          O microfone só é aberto com a sua permissão, e a gravação não sai do navegador até você enviá-la ao Pós-processamento. No teste de júri, o teste e
          as respostas não vão para o servidor; um som escolhido entre os arquivos do Pós-processamento já tinha sido enviado por lá. Quem aplica o teste
          responde pelos dados dos avaliadores.
        </P>
      </Section>

      <Section id="relatos" title="Relatos de problema">
        <P>Ao usar <strong>Reportar um bug</strong>, são enviados:</P>
        <UL>
          <li>o texto que você escreveu e, se quiser, um contato;</li>
          <li>a página, o idioma, o navegador, o tamanho da janela e o código da sessão;</li>
          <li>o arquivo aberto (nome, canais, taxa e duração), a vista e a métrica, sem o áudio;</li>
          <li>o registro de eventos, enquanto a caixa dele estiver marcada. Ela vem marcada; você pode ver o conteúdo e desmarcar.</li>
        </UL>
        <P>
          O relato fica em um arquivo no disco temporário do servidor e pode ser encaminhado a quem mantém o PySQA por e-mail ou por um serviço de mensagens.
          O PySQA não apaga automaticamente essas cópias encaminhadas, e ainda não há um prazo definido para isso.
        </P>
      </Section>

      <Section id="registros" title="Registros do servidor e endereço IP">
        <P>
          O servidor e o provedor de hospedagem registram as requisições (endereço pedido, resultado, horário e endereço de rede), para manter o serviço e
          investigar falhas. O endereço pedido pode conter os códigos aleatórios da sessão e do arquivo. O PySQA não definiu um prazo próprio para esses
          registros. No envio de relatos, o endereço IP também serve para limitar abusos: fica só na memória do servidor, não entra no relato.
        </P>
      </Section>

      <Section id="terceiros" title="Outros serviços envolvidos">
        <UL>
          <li><strong>Render</strong> (hospedagem): o site, os cálculos e o banco de dados das contas ficam nos servidores dele, nos EUA.</li>
          <li><strong>Google:</strong> só se você entrar com ele (veja <em>Conta</em>).</li>
          <li><strong>GitHub:</strong> a página Roadmap consulta o GitHub direto do seu navegador.</li>
          <li><strong>YouTube:</strong> o vídeo da Preparação de áudios só é carregado se você clicar para assistir.</li>
          <li>
            <strong>Links para outros sites</strong> (alguns informam que você veio do PySQA): depois do clique, vale a política de cada um.
          </li>
        </UL>
      </Section>

      <Section id="fora-do-brasil" title="Dados fora do Brasil">
        <P>
          O servidor fica nos Estados Unidos (região Oregon). O que você envia ao site sai do Brasil e é tratado lá; os serviços da lista acima também podem
          tratar dados fora do Brasil.
        </P>
      </Section>

      <Section id="contas" title="Conta (opcional)">
        <P>
          A conta é gratuita e opcional. Você entra com o Google; o PySQA não tem senha própria e não vê a senha do Google. Sem conta, as análises
          funcionam; o Lote e algumas ferramentas avançadas pedem a conta para calcular com os seus arquivos, e criar um teste de júri também. O Google só fica sabendo quando você toca em
          <strong> Entrar com o Google</strong>, e então vale também a política dele. O login só funciona no endereço pysqa.com.
        </P>
        <P>A conta guarda, em um banco de dados no Render, nos EUA:</P>
        <UL>
          <li>
            <strong>Para saber quem entrou:</strong> o nome, o e-mail e o identificador da sua conta que o Google informa. O PySQA não guarda a foto nem pede
            acesso ao Gmail, à agenda ou a arquivos.
          </li>
          <li><strong>Perfil:</strong> idioma e, se você quiser informar, empresa, setor e uso.</li>
          <li><strong>Para levar a outro computador:</strong> os modelos do Lote, fluxos de processamento, conjuntos de metas e preferências que você salvar
            na conta. Um conjunto de metas leva o nome e a descrição que você der a ele e os limites. Um fluxo ou um conjunto de metas leva junto os nomes
            que você escreveu nele, como o da peça de referência ou o de um grupo de arquivos.</li>
          <li><strong>Sensores que você cadastrar:</strong> nome, fabricante, modelo, número de série, sensibilidade, data e validade da calibração. Você pode excluí-los, um a um ou com a conta; eles vão junto no arquivo JSON de <strong>Minha conta</strong>.</li>
          <li>
            <strong>Para manter a entrada e registrar o aceite:</strong> um código derivado do cookie de sessão, a versão desta política que você aceitou e as
            datas.
          </li>
        </UL>
        <P>
          Áudios, resultados, senhas e endereço IP não vão para esse banco de dados. Os dados da conta não são vendidos nem usados para publicidade. Ao
          entrar, o endereço IP fica por cerca de 10 minutos na memória do servidor, para limitar tentativas em excesso.
        </P>
        <P>
          Os dados ficam enquanto a conta existir. Em <strong>Minha conta</strong> você vê e edita o perfil, baixa tudo em JSON e exclui a conta. A
          exclusão apaga os dados do banco na hora; as cópias de segurança do Render, usadas só para recuperar o banco, somem em até 7 dias. Excluir a conta
          no PySQA não muda a sua conta no Google, onde você também pode retirar o acesso do PySQA.
        </P>
      </Section>

      <Section id="cookies" title="Cookies">
        <P>O PySQA só cria cookies para o login, nenhum de estatística ou publicidade. Quem não usa a conta não recebe nenhum deles.</P>
        <UL>
          <li>
            <strong>__Host-pysqa_login:</strong> criado quando você começa a entrar, para conferir a volta do Google. Dura até 10 minutos e é apagado na volta.
          </li>
          <li><strong>__Host-pysqa_session:</strong> mantém você dentro da conta por até 30 dias. É apagado quando você sai ou exclui a conta.</li>
        </UL>
      </Section>

      <Section id="direitos" title="Seus direitos (LGPD)">
        <P>A Lei Geral de Proteção de Dados (Lei 13.709/2018) permite pedir, entre outras coisas:</P>
        <UL>
          <li>confirmação de que há dados seus e acesso a eles;</li>
          <li>correção, anonimização, bloqueio ou eliminação;</li>
          <li>portabilidade;</li>
          <li>informação sobre com quem foram compartilhados;</li>
          <li>revogação de um consentimento e informação sobre o que acontece se você não consentir.</li>
        </UL>
        <P>
          O que está no navegador você mesmo apaga, e os dados da conta estão em <strong>Minha conta</strong>. Para outros pedidos e para o que estiver no servidor ou em um relato enviado, escreva para <strong>{email}</strong>, dizendo o
          que pede e algo que ajude a encontrar os dados (data do relato, por exemplo). Você também pode reclamar à{' '}
          <A href="https://www.gov.br/anpd">Autoridade Nacional de Proteção de Dados (ANPD)</A>.
        </P>
      </Section>

      <Section id="mudancas" title="Mudanças nesta política">
        <P>
          Quando o tratamento dos dados mudar, este texto muda antes e ganha uma nova versão; quem tem conta é convidado a ler e aceitar. O histórico fica no{' '}
          <A href="https://github.com/henriquealende/PySQA-web">código público do projeto</A>.
        </P>
      </Section>
    </>
  )
}
