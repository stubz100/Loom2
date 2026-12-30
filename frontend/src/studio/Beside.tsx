// proto05 wave 2, step 2f (D295): a form of the making bar's at the right, in every view of the room: it stays until it is closed.
import { ClayForm } from './ClayForm'
import { CountForm } from './CountForm'
import { LookForm } from './LookForm'
import { LookRedoForm } from './LookRedoForm'
import { useStudio } from './studioStore'

export function Beside() {
  const which = useStudio((s) => s.beside), close = () => useStudio.getState().set({ beside: null })
  return <div className="st-panel">{which === 'clay' ? <ClayForm close={close} /> : which === 'count' ? <CountForm close={close} /> : which === 'look' ? <LookForm close={close} /> : which === 'lookRedo' ? <LookRedoForm close={close} /> : null}</div>
}
