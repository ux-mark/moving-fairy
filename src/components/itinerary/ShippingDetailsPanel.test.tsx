import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShippingDetailsPanel } from './ShippingDetailsPanel'

const SAVED_PROFILE = {
  id: 'profile-1',
  full_name: 'Ada Byrne',
  from_address: '12 Elm St, Boston MA',
  to_address: null,
  mover_reference: null,
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('ShippingDetailsPanel', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fills the form from the saved profile', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, profile: SAVED_PROFILE }))
    render(<ShippingDetailsPanel open onClose={() => {}} />)

    expect(await screen.findByLabelText('Full name')).toHaveValue('Ada Byrne')
    expect(screen.getByLabelText('From address')).toHaveValue('12 Elm St, Boston MA')
    expect(screen.getByLabelText('To address')).toHaveValue('')
    expect(screen.getByLabelText('Mover reference')).toHaveValue('')
    expect(fetchMock).toHaveBeenCalledWith('/api/profile')
  })

  it('saves all four fields and hands back the updated profile', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ ok: true, profile: SAVED_PROFILE }))
      .mockResolvedValueOnce(
        jsonResponse({ ok: true, profile: { ...SAVED_PROFILE, to_address: '3 Quay Rd, Cork', mover_reference: 'MV-4471' } }),
      )
    render(<ShippingDetailsPanel open onClose={() => {}} onSaved={onSaved} />)

    await user.type(await screen.findByLabelText('To address'), '3 Quay Rd, Cork')
    await user.type(screen.getByLabelText('Mover reference'), 'MV-4471')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[1]!
    expect(url).toBe('/api/profile')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual({
      full_name: 'Ada Byrne',
      from_address: '12 Elm St, Boston MA',
      to_address: '3 Quay Rd, Cork',
      mover_reference: 'MV-4471',
    })
    expect(await screen.findByText('Shipping details saved')).toBeInTheDocument()
  })

  it('keeps Save off while loading and while a save is in flight', async () => {
    const user = userEvent.setup()
    let finishLoad: (r: Response) => void = () => {}
    let finishSave: (r: Response) => void = () => {}
    fetchMock
      .mockReturnValueOnce(new Promise<Response>((resolve) => { finishLoad = resolve }))
      .mockReturnValueOnce(new Promise<Response>((resolve) => { finishSave = resolve }))
    render(<ShippingDetailsPanel open onClose={() => {}} />)

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    finishLoad(jsonResponse({ ok: true, profile: SAVED_PROFILE }))
    await screen.findByLabelText('Full name')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Save' }))
    const saving = await screen.findByRole('button', { name: 'Saving...' })
    expect(saving).toBeDisabled()
    await user.click(saving)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    finishSave(jsonResponse({ ok: true, profile: SAVED_PROFILE }))
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled()
  })

  it("shows the server's refusal and stays open", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ ok: true, profile: SAVED_PROFILE }))
      .mockResolvedValueOnce(jsonResponse({ ok: false, error: 'full_name must be 120 characters or fewer' }, 400))
    render(<ShippingDetailsPanel open onClose={onClose} />)

    await screen.findByLabelText('Full name')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('full_name must be 120 characters or fewer')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('says so when the saved details cannot be loaded', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, error: 'Not authenticated' }, 401))
    render(<ShippingDetailsPanel open onClose={() => {}} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your shipping details.')
  })
})
