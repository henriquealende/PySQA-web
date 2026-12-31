import Modal from '../account/Modal'
import SensorsManager from './SensorsManager'
import { useT } from '../../i18n'

export default function SensorsDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <Modal title={t('sens.title')} onClose={onClose} testId="sensors-dialog">
      <SensorsManager />
    </Modal>
  )
}
