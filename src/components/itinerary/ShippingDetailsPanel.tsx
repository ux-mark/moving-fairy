'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, EditPanel, Spinner } from '@thefairies/design-system/components'

import { ownerCopy } from '@/lib/copy/owner'
import type { UserProfile } from '@/types/database'
import styles from './ShippingDetailsPanel.module.css'

const copy = ownerCopy.itinerary

interface ShippingDetailsPanelProps {
  open: boolean
  onClose: () => void
  /** Receives the updated profile so the caller can refresh its hint state. */
  onSaved?: (profile: UserProfile) => void
  triggerRef?: React.RefObject<HTMLElement | null>
}

export function ShippingDetailsPanel({
  open,
  onClose,
  onSaved,
  triggerRef,
}: ShippingDetailsPanelProps) {
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const [fullName, setFullName] = useState('')
  const [fromAddress, setFromAddress] = useState('')
  const [toAddress, setToAddress] = useState('')
  const [moverReference, setMoverReference] = useState('')

  // Load current profile when panel opens
  useEffect(() => {
    if (!open) return

    setIsLoading(true)
    setError(null)
    setSuccess(false)

    fetch('/api/profile')
      .then((res) => res.json())
      .then((data) => {
        if (!data.ok || !data.profile) {
          setError(copy.shippingLoadError)
          return
        }
        const p = data.profile as UserProfile
        setFullName(p.full_name ?? '')
        setFromAddress(p.from_address ?? '')
        setToAddress(p.to_address ?? '')
        setMoverReference(p.mover_reference ?? '')
      })
      .catch(() => setError(copy.shippingLoadError))
      .finally(() => setIsLoading(false))
  }, [open])

  const handleSave = useCallback(async () => {
    setIsSaving(true)
    setError(null)
    setSuccess(false)

    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName,
          from_address: fromAddress,
          to_address: toAddress,
          mover_reference: moverReference,
        }),
      })

      const data = await res.json()
      if (!res.ok || !data.ok) {
        setError(data.error ?? copy.shippingSaveError)
        return
      }

      setSuccess(true)
      onSaved?.(data.profile as UserProfile)

      // Auto-close after a brief moment so the user sees confirmation
      setTimeout(() => {
        onClose()
        setSuccess(false)
      }, 1200)
    } catch {
      setError(copy.shippingSaveError)
    } finally {
      setIsSaving(false)
    }
  }, [fullName, fromAddress, toAddress, moverReference, onClose, onSaved])

  return (
    <EditPanel
      isOpen={open}
      onClose={onClose}
      title={copy.shippingPanelTitle}
      // The installed EditPanel's built-in footer cannot disable Save, so the
      // panel draws its own: Save stays off while loading, saving and saved.
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            disabled={isLoading || isSaving || success}
          >
            {isSaving ? 'Saving...' : success ? 'Saved' : 'Save'}
          </Button>
        </>
      }
      {...(triggerRef ? { triggerRef } : {})}
    >
      {isLoading ? (
        <div className={styles.loadingWrapper}>
          <Spinner size="md" />
        </div>
      ) : (
        <div className={styles.form}>
          <p className={styles.helper}>{copy.shippingPanelHelper}</p>

          <div className={styles.fieldGroup}>
            <label htmlFor="shipping-full-name" className={styles.label}>
              {copy.shippingFullName}
            </label>
            <input
              id="shipping-full-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={120}
              placeholder="e.g. Mark Whooley"
              className={styles.input}
              autoComplete="name"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="shipping-from-address" className={styles.label}>
              {copy.shippingFromAddress}
            </label>
            <textarea
              id="shipping-from-address"
              value={fromAddress}
              onChange={(e) => setFromAddress(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="The address you're moving from"
              className={styles.textarea}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="shipping-to-address" className={styles.label}>
              {copy.shippingToAddress}
            </label>
            <textarea
              id="shipping-to-address"
              value={toAddress}
              onChange={(e) => setToAddress(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="The address you're moving to"
              className={styles.textarea}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="shipping-mover-reference" className={styles.label}>
              {copy.shippingMoverReference}
            </label>
            <input
              id="shipping-mover-reference"
              value={moverReference}
              onChange={(e) => setMoverReference(e.target.value)}
              maxLength={255}
              placeholder="Reference number from your moving company"
              className={styles.input}
            />
          </div>

          {error && (
            <div className={styles.errorBanner} role="alert">
              <p className={styles.errorText}>{error}</p>
            </div>
          )}

          {success && (
            <div className={styles.successBanner} role="status">
              <p className={styles.successText}>{copy.shippingSaved}</p>
            </div>
          )}
        </div>
      )}
    </EditPanel>
  )
}
