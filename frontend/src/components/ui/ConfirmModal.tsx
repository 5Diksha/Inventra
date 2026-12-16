import { AlertTriangle } from 'lucide-react'
import { Modal } from './Modal'
import { InteractiveButton } from './MotionPrimitives'

interface ConfirmModalProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  title: string
  description: string
  confirmLabel?: string
  loading?: boolean
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm Delete',
  loading = false,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="sm">
      <div className="space-y-4">
        <div
          className="flex items-start gap-3 p-3.5 rounded-xl text-xs border"
          style={{
            background: 'rgba(182, 100, 72, 0.12)',
            borderColor: 'rgba(182, 100, 72, 0.30)',
            color: 'var(--ink-primary)',
          }}
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" style={{ color: 'var(--accent-terracotta)' }} />
          <p className="leading-relaxed">{description}</p>
        </div>
        <div className="flex justify-end gap-2.5 pt-1">
          <InteractiveButton type="button" variant="glass" onClick={onClose} disabled={loading}>
            Cancel
          </InteractiveButton>
          <InteractiveButton type="button" variant="danger" loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </InteractiveButton>
        </div>
      </div>
    </Modal>
  )
}
