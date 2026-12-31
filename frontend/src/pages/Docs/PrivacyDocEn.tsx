import { Callout, P, Section, UL } from './ui'
import { PRIVACY_CONTROLLER, PRIVACY_EMAIL, PRIVACY_IS_DRAFT, PRIVACY_VERSION } from '../../utils/privacy'

const A = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-teal underline">{children}</a>
)

/** Privacy policy, English. Keep in step with PrivacyDoc.tsx and with what the code does (utils/privacy.ts). */
export default function PrivacyDocEn() {
  const controller = PRIVACY_CONTROLLER || '[controller to be decided]'
  const email = PRIVACY_EMAIL || '[contact e-mail to be decided]'
  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Privacy policy</h1>
        <p className="text-xs text-muted">Version {PRIVACY_VERSION}{PRIVACY_IS_DRAFT && ' · draft'}</p>
        {PRIVACY_IS_DRAFT && (
          <Callout kind="warn" title="Draft under review">
            This text is not in force yet: who answers for the data and the contact e-mail are still to be decided.
          </Callout>
        )}
        <P>
          This page says what happens to your data on the PySQA Web site. Whoever installs PySQA on their own computer or server looks after the data of
          that installation.
        </P>
      </header>

      <Section id="resumo" title="In short">
        <UL>
          <li>The account is optional: the analyses need no sign-up, name or e-mail.</li>
          <li>If you sign in with Google, PySQA keeps your name and e-mail. You can download that data or delete the account whenever you want.</li>
          <li>The files you upload go to the server to be calculated and stay there for a short time.</li>
          <li>Preferences, recordings and listening tests stay in your browser.</li>
          <li>The only cookies of PySQA are those of the sign-in. There are no usage statistics or advertising tools.</li>
          <li>The server and the database of the accounts are in the United States.</li>
        </UL>
      </Section>

      <Section id="responsavel" title="Who answers for the data">
        <P>Controller: <strong>{controller}</strong>. Contact: <strong>{email}</strong>.</P>
      </Section>

      <Section id="arquivos" title="Audio and files sent to the server">
        <P>
          The server receives the files you upload to Post-Processing and Batch (including a recording you take there from Data Acquisition), the
          measurements of System Analysis and the files of Audio Preparation (HRTF, room responses, headphone measurements). Details such as file name,
          calibration and calculation options go with them. To build an Excel sheet, the exported values also pass through the server.
        </P>
        <P>The calculations are done on the server, which keeps these files in memory or on a temporary disk:</P>
        <UL>
          <li>Removing an audio file from the list deletes its copy on the server.</li>
          <li>The audio of an unused session is discarded after about 30 minutes, or sooner if the server needs memory.</li>
          <li>A restart or an update of the server deletes everything.</li>
          <li>
            Some working copies may last longer than 30 minutes (Batch flow, System Analysis measurements and the support files of Audio Preparation): until
            other uploads replace or discard them, or the server restarts.
          </li>
        </UL>
        <P>
          A session is identified by a random code made by the browser, not by your name, and the files are not linked to your account. With them the server may
          keep a code calculated from the contents, which only serves to recognise the example sounds of the site and goes away with the file. A recording may hold voices or other personal information: only
          upload what you are allowed to send to a server outside Brazil.
        </P>
      </Section>

      <Section id="navegador" title="What stays in your browser">
        <UL>
          <li>
            <strong>Copies to recover the session:</strong> the files sent to Post-Processing, what was done with them and the calibration. If the server
            forgets the session, the browser sends them again. Copies of sessions untouched for more than 7 days are deleted when PySQA is opened again.
          </li>
          <li><strong>Recordings</strong> of Data Acquisition and <strong>listening tests</strong> (tests, sounds and answers): kept until you delete them.</li>
          <li>
            <strong>Preferences and work in progress:</strong> language, theme, microphone calibrations (with the device name), the copy of the sensors used in files and recordings (with the serial number, which also goes into the exports, reports and projects you make), flows and chains, author,
            organisation and logo of reports, progress of the learning paths and the event log (up to 500 lines, which may name files).
          </li>
          <li>
            <strong>Copy of the screen while signing in:</strong> settings and results, so you come back to the same point. It is deleted on the way back; if you
            do not come back, it is no longer used after 1 hour and is deleted on a later visit.
          </li>
        </UL>
        <P>
          Clearing this site's data in the browser deletes all of it. On a shared computer, other people using the same browser can see what was kept.
        </P>
        <P>
          The microphone is only opened with your permission, and a recording does not leave the browser until you send it to Post-Processing. In the
          listening test, the test and the answers are not sent to the server; a sound picked from the Post-Processing files had already been uploaded
          there. Whoever runs the test answers for the listeners' data.
        </P>
      </Section>

      <Section id="relatos" title="Bug reports">
        <P>When you use <strong>Report a bug</strong>, this is sent:</P>
        <UL>
          <li>the text you wrote and, if you wish, a contact;</li>
          <li>the page, language, browser, window size and session code;</li>
          <li>the open file (name, channels, rate and duration), the view and the metric, without the audio;</li>
          <li>the event log, while its box is checked. It starts checked; you can look at the contents and uncheck it.</li>
        </UL>
        <P>
          The report is kept in a file on the server's temporary disk and may be forwarded to whoever maintains PySQA by e-mail or a messaging service. PySQA
          does not delete those forwarded copies automatically, and no deletion period has been set yet.
        </P>
      </Section>

      <Section id="registros" title="Server logs and IP address">
        <P>
          The server and the hosting provider record requests (address requested, result, time and network address), to run the service and look into
          failures. The address requested may hold the random codes of the session and the file. PySQA has set no retention period of its own for these
          logs. When reports are sent, the IP address also serves to limit abuse: it stays in the server's memory only and is not part of the report.
        </P>
      </Section>

      <Section id="terceiros" title="Other services involved">
        <UL>
          <li><strong>Render</strong> (hosting): the site, the calculations and the database of the accounts are on its servers, in the USA.</li>
          <li><strong>Google:</strong> only if you sign in with it (see <em>Account</em>).</li>
          <li><strong>GitHub:</strong> the Roadmap page asks GitHub directly from your browser.</li>
          <li><strong>YouTube:</strong> the video in Audio Preparation is only loaded if you click to watch it.</li>
          <li><strong>Links to other sites</strong> (some say you came from PySQA): after the click, each site's own policy applies.</li>
        </UL>
      </Section>

      <Section id="fora-do-brasil" title="Data outside Brazil">
        <P>
          The server is in the United States (Oregon region). What you send to the site leaves Brazil and is processed there; the services listed above may
          also process data outside Brazil.
        </P>
      </Section>

      <Section id="contas" title="Account (optional)">
        <P>
          The account is free and optional. You sign in with Google; PySQA has no password of its own and does not see your Google password. Without an
          account the analyses work; Batch and some advanced tools ask for one to compute on your files, and so does creating a listening test. Google only learns about it when you press
          <strong> Sign in with Google</strong>, and its own policy then applies as well. Sign-in only works at pysqa.com.
        </P>
        <P>The account keeps, in a database at Render, in the USA:</P>
        <UL>
          <li>
            <strong>To know who signed in:</strong> the name, e-mail and account identifier that Google gives. PySQA does not keep the photo and does not ask
            for access to Gmail, the calendar or files.
          </li>
          <li><strong>Profile:</strong> language and, if you want to give them, company, sector and use.</li>
          <li><strong>To take to another computer:</strong> the Batch models, processing flows, target sets and preferences you save in the account. A target
            set takes the name and description you give it, and the limits. A flow or a target set takes along the names you wrote in it, such as that of
            the reference part or of a group of files.</li>
          <li><strong>Sensors you register:</strong> name, maker, model, serial number, sensitivity, calibration date and validity. You can delete them, one by one or with the account; they are part of the JSON file of <strong>My account</strong>.</li>
          <li>
            <strong>To keep you signed in and record your acceptance:</strong> a code derived from the session cookie, the version of this policy you accepted
            and the dates.
          </li>
        </UL>
        <P>
          Audio, results, passwords and IP addresses do not go into that database. Account data is not sold or used for advertising. When you sign in, the IP
          address stays in the server's memory for about 10 minutes, to limit excessive attempts.
        </P>
        <P>
          The data stays while the account exists. In <strong>My account</strong> you see and edit the profile, download everything as JSON and delete the
          account. Deleting it removes the data from the database at once; Render's backup copies, used only to recover the database, are gone within 7 days.
          Deleting the PySQA account does not change your Google account, where you can also withdraw PySQA's access.
        </P>
      </Section>

      <Section id="cookies" title="Cookies">
        <P>PySQA only creates cookies for signing in, none for statistics or advertising. Whoever does not use the account gets none of them.</P>
        <UL>
          <li>
            <strong>__Host-pysqa_login:</strong> created when you start signing in, to check the way back from Google. It lasts up to 10 minutes and is deleted
            on the way back.
          </li>
          <li><strong>__Host-pysqa_session:</strong> keeps you signed in for up to 30 days. It is deleted when you sign out or delete the account.</li>
        </UL>
      </Section>

      <Section id="direitos" title="Your rights (LGPD)">
        <P>Brazil's General Data Protection Law (Law 13,709/2018) lets you ask, among other things, for:</P>
        <UL>
          <li>confirmation that there is data about you, and access to it;</li>
          <li>correction, anonymisation, blocking or deletion;</li>
          <li>portability;</li>
          <li>information on whom it was shared with;</li>
          <li>withdrawal of a consent, and information on what happens if you do not consent.</li>
        </UL>
        <P>
          What is in the browser you delete yourself, and the account data is in <strong>My account</strong>. For other requests and for what is on the server or in a report you sent, write to <strong>{email}</strong>, saying what you
          ask for and something that helps find the data (the date of the report, for instance). You may also complain to the Brazilian data protection
          authority, <A href="https://www.gov.br/anpd">ANPD</A>.
        </P>
      </Section>

      <Section id="mudancas" title="Changes to this policy">
        <P>
          When the way data is handled changes, this text changes first and gets a new version; whoever has an account is asked to read and accept it. Its history is in the{' '}
          <A href="https://github.com/henriquealende/PySQA-web">project's public code</A>.
        </P>
      </Section>
    </>
  )
}
