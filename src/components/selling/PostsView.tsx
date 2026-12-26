'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, Copy, Download, Megaphone, RefreshCw } from 'lucide-react'
import { Button, EmptyState, TabBar, TabPanel } from '@thefairies/design-system/components'

import { ownerCopy } from '@/lib/copy/owner'
import type { SellerPosts } from '@/lib/posts-data'
import type { MarketplaceSlot } from '@/lib/posts'
import { cn } from '@/lib/utils'

import styles from './PostsView.module.css'

const copy = ownerCopy.posts

type Tab = 'craigslist' | 'marketplace'

/** A read-only block of post text with its copy button. */
function CopyBlock({ label, text, buttonLabel, multiline }: {
  label: string
  text: string
  buttonLabel: string
  multiline: boolean
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      window.setTimeout(() => setState('idle'), 2000)
    } catch {
      setState('failed')
    }
  }, [text])

  return (
    <div className={styles.copyBlock}>
      <div className={styles.copyHead}>
        <span className={styles.copyLabel}>{label}</span>
        <Button variant="secondary" size="sm" onClick={handleCopy}>
          <Copy size={14} aria-hidden="true" />
          {state === 'copied' ? copy.copied : buttonLabel}
        </Button>
      </div>
      <div className={multiline ? styles.textBody : styles.textTitle}>{text}</div>
      <p className={styles.copyStatus} role="status">
        {state === 'failed' ? copy.copyFailed : ''}
      </p>
    </div>
  )
}

function SlotCard({ slot, version, onRegenerate }: {
  slot: MarketplaceSlot
  version: number
  onRegenerate: () => void
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const src = `/api/posts/marketplace/${slot.slot}?v=${version}`

  return (
    <li className={styles.slot}>
      <div className={cn(styles.slotFrame, slot.aspect === '1:1' ? styles.square : styles.landscape)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG from our own route */}
        <img
          key={src}
          src={src}
          alt={copy.photoAlt(slot.slot, slot.header)}
          className={styles.slotImage}
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('failed')}
        />
        {status !== 'ready' ? (
          <p className={styles.slotState} role="status">
            {status === 'loading' ? copy.photoLoading : copy.photoFailed}
          </p>
        ) : null}
      </div>
      <p className={styles.slotCaption}>{copy.photoCaption(slot.slot, slot.header, slot.items.length)}</p>
      <div className={styles.slotActions}>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setStatus('loading')
            onRegenerate()
          }}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {copy.regenerate}
        </Button>
        <a className={styles.downloadLink} href={`${src}&download=1`} download>
          <Download size={14} aria-hidden="true" />
          {copy.download}
        </a>
      </div>
    </li>
  )
}

export function PostsView({ posts }: { posts: SellerPosts | null }) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('craigslist')
  // Bumping a slot's version fetches it again; "Regenerate all" also rebuilds
  // the post text from the latest listings.
  const [versions, setVersions] = useState<Record<number, number>>({})
  const [allVersion, setAllVersion] = useState(0)

  const regenerateAll = () => {
    setAllVersion((v) => v + 1)
    router.refresh()
  }

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <Link href="/selling" className={styles.back}>
          <ChevronLeft size={16} aria-hidden="true" />
          {copy.backToSelling}
        </Link>
        <h1 className={styles.heading}>{copy.heading}</h1>
        <p className={styles.intro}>{copy.intro}</p>
      </header>

      {posts === null ? (
        <section className={styles.notice} role="alert">
          <h2 className={styles.noticeHeading}>{copy.loadFailedHeading}</h2>
          <p>{copy.loadFailedBody}</p>
        </section>
      ) : posts.itemCount === 0 ? (
        <EmptyState
          variant="branded"
          icon={<Megaphone size={32} aria-hidden="true" />}
          heading={copy.emptyHeading}
          description={copy.emptyDescription}
          ctaLabel={copy.backToSelling}
          onCtaClick={() => router.push('/selling')}
        />
      ) : (
        <>
          <TabBar
            className={styles.tabs ?? ''}
            tabs={[
              { key: 'craigslist', label: `${copy.craigslistTab} (${posts.craigslist.length})` },
              { key: 'marketplace', label: `${copy.marketplaceTab} (${posts.marketplace.slots.length} photos)` },
            ]}
            activeTab={tab}
            onTabChange={(key) => setTab(key as Tab)}
          />

          <TabPanel tabKey="craigslist" active={tab === 'craigslist'}>
              <ul className={styles.postList}>
                {posts.craigslist.map((post) => (
                  <li key={post.id} className={styles.post}>
                    <div className={styles.postHead}>
                      <h2 className={styles.postHeading}>{post.header}</h2>
                      <span className={styles.badge}>
                        {post.kind === 'bundle' ? copy.bundle(post.itemNumbers.length) : copy.single}
                      </span>
                    </div>
                    <CopyBlock label={copy.titleLabel} text={post.title} buttonLabel={copy.copyTitle} multiline={false} />
                    <CopyBlock label={copy.bodyLabel} text={post.body} buttonLabel={copy.copyBody} multiline />
                  </li>
                ))}
              </ul>
          </TabPanel>
          <TabPanel tabKey="marketplace" active={tab === 'marketplace'} className={styles.marketplace ?? ''}>
              <div className={styles.post}>
                <CopyBlock
                  label={copy.titleLabel}
                  text={posts.marketplace.title}
                  buttonLabel={copy.copyTitle}
                  multiline={false}
                />
                <CopyBlock
                  label={copy.bodyLabel}
                  text={posts.marketplace.body}
                  buttonLabel={copy.copyBody}
                  multiline
                />
              </div>

              <div className={styles.photosHead}>
                <div>
                  <h2 className={styles.postHeading}>{copy.photosHeading}</h2>
                  <p className={styles.photosHint}>{copy.photosHint}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={regenerateAll}>
                  <RefreshCw size={14} aria-hidden="true" />
                  {copy.regenerateAll}
                </Button>
              </div>
              <ul className={styles.slots}>
                {posts.marketplace.slots.map((slot) => (
                  <SlotCard
                    key={`${slot.slot}-${allVersion}`}
                    slot={slot}
                    version={allVersion * 1000 + (versions[slot.slot] ?? 0)}
                    onRegenerate={() =>
                      setVersions((v) => ({ ...v, [slot.slot]: (v[slot.slot] ?? 0) + 1 }))
                    }
                  />
                ))}
              </ul>
          </TabPanel>
        </>
      )}
    </div>
  )
}
