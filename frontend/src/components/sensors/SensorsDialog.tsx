import { useState } from 'react'
import Modal from '../account/Modal'
import SensorsManager from './SensorsManager'
import { useT } from '../../i18n'

export default function SensorsDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  return (
    <Modal title={t(form === 'new' ? 'sens.add' : form === 'edit' ? 'sens.editTitle' : 'sens.title')} onClose={onClose} testId="sensors-dialog">
      <SensorsManager onForm={setForm} />
    </Modal>
  )
}
