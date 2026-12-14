import { Callout, P, Section } from './ui'
import { useLang } from '../../i18n'
import ExampleSounds from '../../components/ExampleSounds'

/** Documentation > Example sounds (#116): how to use the bank, then the bank itself (`components/ExampleSounds.tsx`). */
export default function ExamplesDoc() {
  const L = useLang((s) => s.lang) === 'pt'
  return (
    <div className="flex flex-col gap-6">
      <Section id="como-usar" title={L ? 'Como usar' : 'How to use it'}>
        <P>
          {L
            ? 'Sons prontos para experimentar o PySQA sem ter uma gravação. Em cada escala, uma única grandeza física cresce (o nível, a frequência, a profundidade da modulação, o nível de um tom): ouça os três e perceba o que muda na sensação.'
            : 'Ready-made sounds to try PySQA without a recording of your own. In each scale a single physical quantity grows (the level, the frequency, the modulation depth, the level of a tone): listen to the three and notice how the sensation changes.'}
        </P>
        <Callout kind="info" title={L ? 'Abrir os três e comparar' : 'Open the three and compare'}>
          {L
            ? 'Leva os três arquivos para o Pós-Processamento já calibrados, com o “baixo” como referência A, os outros comparados e a métrica da escala escolhida: o valor de cada um aparece lado a lado.'
            : 'Takes the three files to Post-Processing already calibrated, with “low” as reference A, the others compared and the metric of the scale chosen: the value of each one appears side by side.'}
        </Callout>
      </Section>
      <Section id="banco" title={L ? 'Banco de sons' : 'Sound bank'}>
        <ExampleSounds />
      </Section>
    </div>
  )
}
