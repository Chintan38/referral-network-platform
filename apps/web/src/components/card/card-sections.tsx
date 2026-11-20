'use client';

/* eslint-disable @next/next/no-img-element */
import {
  LEVEL_LABELS,
  appointmentSlots,
  buildVCard,
  upiPayUrl,
  videoEmbed,
  type CardEventType,
  type CardSectionId,
  type PublicCardView,
} from '@rnp/shared';
import {
  BadgeCheck,
  CalendarClock,
  Copy,
  Download,
  FileText,
  Globe,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Phone,
  Share2,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

export interface CardContextValue {
  view: PublicCardView;
  /** False for demo cards and the owner's preview: no leads, bookings or counted taps. */
  interactive: boolean;
  track: (type: CardEventType) => void;
}

export const SECTION_TITLES: Record<CardSectionId, string> = {
  header: 'Profile',
  about: 'About',
  contact: 'Contact',
  services: 'Services',
  products: 'Products',
  gallery: 'Gallery',
  video: 'Video',
  testimonials: 'What people say',
  badges: 'Memberships',
  social: 'Follow',
  payment: 'Pay',
  leadForm: 'Send a message',
  appointment: 'Book a meeting',
  qr: 'Share this card',
};

export function fileUrl(view: PublicCardView, id: string | undefined): string | null {
  return id ? (view.files[id] ?? null) : null;
}

/** Whether a section has anything to show for this card. */
export function hasContent(id: CardSectionId, ctx: CardContextValue): boolean {
  const { content, owner } = ctx.view;
  switch (id) {
    case 'header':
      return true;
    case 'about':
      return Boolean(content.about);
    case 'contact':
      return Object.values(content.contact).some(Boolean);
    case 'services':
      return content.services.length > 0;
    case 'products':
      return content.products.length > 0 || Boolean(content.catalogFileId);
    case 'gallery':
      return content.gallery.length > 0;
    case 'video':
      return Boolean(content.videoUrl && videoEmbed(content.videoUrl));
    case 'testimonials':
      return content.show.testimonials && owner.testimonials.length > 0;
    case 'badges':
      return (
        (content.show.badges && owner.badges.some((b) => b.verified)) ||
        (content.show.level && owner.level !== null) ||
        owner.verified
      );
    case 'social':
      return content.social.length > 0;
    case 'payment':
      return Boolean(content.payment.upiId || content.payment.bank);
    case 'leadForm':
      return content.leadForm.enabled;
    case 'appointment':
      return content.appointment.enabled && content.appointment.days.length > 0;
    case 'qr':
      return true;
  }
}

function Ico({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="crd-ico" aria-hidden="true">
      <Icon />
    </span>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: CardSectionId;
  title?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="crd-section crd-reveal"
      data-section={id}
      aria-label={title ?? SECTION_TITLES[id]}
    >
      {title !== '' ? <h2>{title ?? SECTION_TITLES[id]}</h2> : null}
      {children}
    </section>
  );
}

function digits(phone: string): string {
  return phone.replace(/[^0-9]/g, '');
}

function vcardHref(ctx: CardContextValue): string {
  return ctx.view.demo
    ? `data:text/vcard;charset=utf-8,${encodeURIComponent(buildVCard({ content: ctx.view.content, url: ctx.view.url }))}`
    : `/v1/public/cards/${ctx.view.username}/vcard`;
}

/** Call, WhatsApp, email, SMS, directions, website and save contact. */
export function ContactActions({
  ctx,
  compact = false,
}: {
  ctx: CardContextValue;
  compact?: boolean;
}) {
  const c = ctx.view.content.contact;
  const directions =
    c.mapsUrl ??
    (c.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`
      : null);
  const actions: Array<{
    key: string;
    label: string;
    href: string;
    icon: LucideIcon;
    event: CardEventType;
    external?: boolean;
  }> = [];
  if (c.phone)
    actions.push({
      key: 'call',
      label: 'Call',
      href: `tel:${c.phone.replace(/[^+0-9]/g, '')}`,
      icon: Phone,
      event: 'CALL',
    });
  if (c.whatsapp)
    actions.push({
      key: 'wa',
      label: 'WhatsApp',
      href: `https://wa.me/${digits(c.whatsapp)}`,
      icon: MessageCircle,
      event: 'WHATSAPP',
      external: true,
    });
  if (c.email)
    actions.push({
      key: 'email',
      label: 'Email',
      href: `mailto:${c.email}`,
      icon: Mail,
      event: 'EMAIL',
    });
  if (c.phone)
    actions.push({
      key: 'sms',
      label: 'SMS',
      href: `sms:${c.phone.replace(/[^+0-9]/g, '')}`,
      icon: MessageSquareText,
      event: 'SMS',
    });
  if (directions)
    actions.push({
      key: 'map',
      label: 'Directions',
      href: directions,
      icon: MapPin,
      event: 'DIRECTIONS',
      external: true,
    });
  if (c.website)
    actions.push({
      key: 'web',
      label: 'Website',
      href: c.website,
      icon: Globe,
      event: 'WEBSITE',
      external: true,
    });
  return (
    <div className="crd-actions">
      {actions.map((a) => (
        <a
          key={a.key}
          className="crd-btn"
          href={a.href}
          onClick={() => ctx.track(a.event)}
          {...(a.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          <Ico icon={a.icon} />
          {a.label}
        </a>
      ))}
      {!compact ? (
        <a
          className="crd-btn crd-btn--quiet"
          href={vcardHref(ctx)}
          download={`${ctx.view.username}.vcf`}
          onClick={() => ctx.track('SAVE_CONTACT')}
        >
          <Ico icon={Download} />
          Save contact
        </a>
      ) : null}
    </div>
  );
}

function ContactSection({ ctx }: { ctx: CardContextValue }) {
  const c = ctx.view.content.contact;
  return (
    <Section id="contact">
      <ContactActions ctx={ctx} />
      {c.address || c.email || c.phone ? (
        <dl className="crd-kv" style={{ marginTop: 14 }}>
          {c.phone ? (
            <>
              <dt className="crd-muted">Phone</dt>
              <dd style={{ margin: 0 }}>{c.phone}</dd>
            </>
          ) : null}
          {c.email ? (
            <>
              <dt className="crd-muted">Email</dt>
              <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{c.email}</dd>
            </>
          ) : null}
          {c.address ? (
            <>
              <dt className="crd-muted">Address</dt>
              <dd style={{ margin: 0 }}>{c.address}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </Section>
  );
}

function ServicesSection({ ctx }: { ctx: CardContextValue }) {
  return (
    <Section id="services">
      <ul className="crd-services" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {ctx.view.content.services.map((s, i) => (
          <li key={i} className="crd-service">
            <span className="crd-service-icon" aria-hidden="true">
              <BadgeCheck size={18} />
            </span>
            <div>
              <div className="crd-service-title">
                <span>{s.title}</span>
                {s.price ? <span className="crd-price">{s.price}</span> : null}
              </div>
              {s.description ? <p className="crd-muted">{s.description}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ProductsSection({ ctx }: { ctx: CardContextValue }) {
  const { content } = ctx.view;
  const catalog = fileUrl(ctx.view, content.catalogFileId);
  return (
    <Section id="products">
      {content.products.length > 0 ? (
        <div className="crd-products">
          {content.products.map((p, i) => {
            const image = fileUrl(ctx.view, p.imageFileId);
            return (
              <article key={i} className="crd-product">
                {image ? <img src={image} alt="" loading="lazy" /> : null}
                <div className="crd-product-body">
                  <strong>{p.title}</strong>
                  {p.price ? <span className="crd-price">{p.price}</span> : null}
                  {p.description ? (
                    <p className="crd-muted" style={{ fontSize: '0.88em' }}>
                      {p.description}
                    </p>
                  ) : null}
                  {p.link ? (
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '0.88em' }}
                    >
                      View details
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      {catalog ? (
        <a
          className="crd-btn"
          href={catalog}
          target="_blank"
          rel="noopener noreferrer"
          style={{ marginTop: 12, width: '100%' }}
        >
          <Ico icon={FileText} />
          Download catalogue (PDF)
        </a>
      ) : null}
    </Section>
  );
}

function GallerySection({
  ctx,
  variant,
}: {
  ctx: CardContextValue;
  variant: 'grid' | 'carousel' | 'masonry';
}) {
  const items = ctx.view.content.gallery
    .map((g) => ({ src: fileUrl(ctx.view, g.fileId), caption: g.caption }))
    .filter((g): g is { src: string; caption: string | undefined } => Boolean(g.src));
  const className =
    variant === 'carousel'
      ? 'crd-carousel'
      : variant === 'masonry'
        ? 'crd-gallery-masonry'
        : 'crd-gallery-grid';
  return (
    <Section id="gallery">
      <div
        className={className}
        {...(variant === 'carousel'
          ? { tabIndex: 0, 'aria-label': 'Gallery, scroll sideways' }
          : {})}
      >
        {items.map((g, i) => (
          <figure key={i} style={{ margin: 0 }}>
            <img src={g.src} alt={g.caption ?? `Gallery picture ${i + 1}`} loading="lazy" />
            {g.caption && variant !== 'grid' ? <figcaption>{g.caption}</figcaption> : null}
          </figure>
        ))}
      </div>
    </Section>
  );
}

function VideoSection({ ctx }: { ctx: CardContextValue }) {
  const embed = ctx.view.content.videoUrl ? videoEmbed(ctx.view.content.videoUrl) : null;
  if (!embed) return null;
  return (
    <Section id="video">
      <div className="crd-video">
        {embed.kind === 'iframe' ? (
          <iframe
            src={embed.src}
            title="Video"
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <video src={embed.src} controls preload="metadata" />
        )}
      </div>
    </Section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="crd-stars" aria-label={`${value} out of 5`}>
      {'★'.repeat(Math.round(value))}
      <span style={{ opacity: 0.3 }}>{'★'.repeat(5 - Math.round(value))}</span>
    </span>
  );
}

function TestimonialsSection({
  ctx,
  variant,
}: {
  ctx: CardContextValue;
  variant: 'slider' | 'list';
}) {
  const { testimonials, rating } = ctx.view.owner;
  return (
    <Section id="testimonials">
      {rating?.average ? (
        <p style={{ marginBottom: 10 }}>
          <Stars value={rating.average} />{' '}
          <span className="crd-muted">
            {rating.average.toFixed(1)} from {rating.count}{' '}
            {rating.count === 1 ? 'review' : 'reviews'}
          </span>
        </p>
      ) : null}
      <div
        className={variant === 'slider' ? 'crd-carousel' : 'crd-quotes-list'}
        {...(variant === 'slider'
          ? { tabIndex: 0, 'aria-label': 'Testimonials, scroll sideways' }
          : {})}
      >
        {testimonials.map((t, i) => (
          <blockquote key={i} className="crd-quote">
            <Stars value={t.rating} />
            <p style={{ margin: '6px 0' }}>{t.text}</p>
            <footer className="crd-muted">— {t.author}</footer>
          </blockquote>
        ))}
      </div>
    </Section>
  );
}

function BadgesSection({ ctx }: { ctx: CardContextValue }) {
  const { owner, content } = ctx.view;
  return (
    <Section id="badges">
      <div className="crd-chips">
        {owner.verified ? (
          <span className="crd-chip">
            <BadgeCheck size={16} aria-hidden="true" /> Verified member
          </span>
        ) : null}
        {content.show.level && owner.level ? (
          <span className="crd-chip">
            <Star size={16} aria-hidden="true" /> {LEVEL_LABELS[owner.level]} level
            {owner.points !== null ? ` · ${owner.points} points` : ''}
          </span>
        ) : null}
        {content.show.badges
          ? owner.badges
              .filter((b) => b.verified)
              .map((b) => (
                <span key={b.groupId} className="crd-chip">
                  {b.logoUrl ? <img src={b.logoUrl} alt="" /> : null}
                  {b.groupName}
                  {b.chapterName ? ` · ${b.chapterName}` : b.cityName ? ` · ${b.cityName}` : ''}
                </span>
              ))
          : null}
      </div>
    </Section>
  );
}

function SocialSection({ ctx }: { ctx: CardContextValue }) {
  return (
    <Section id="social">
      <div className="crd-actions">
        {ctx.view.content.social.map((s, i) => (
          <a
            key={i}
            className="crd-btn crd-btn--quiet"
            href={s.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => ctx.track('SOCIAL')}
          >
            <Ico icon={Link2} />
            {s.label}
          </a>
        ))}
      </div>
    </Section>
  );
}

/** A QR code image for `value`, drawn in the browser. */
export function QrImage({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('qrcode')
      .then((qr) => qr.toDataURL(value, { margin: 1, width: 400, errorCorrectionLevel: 'M' }))
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [value]);
  return src ? (
    <img src={src} alt={label} width={200} height={200} />
  ) : (
    <div
      style={{ width: 200, height: 200, borderRadius: 12, background: '#fff', opacity: 0.6 }}
      aria-hidden="true"
    />
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="crd-btn crd-btn--quiet"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        });
      }}
    >
      <Ico icon={Copy} />
      {copied ? 'Copied' : label}
    </button>
  );
}

function PaymentSection({ ctx }: { ctx: CardContextValue }) {
  const p = ctx.view.content.payment;
  const name = p.payeeName ?? ctx.view.content.displayName;
  return (
    <Section id="payment">
      {p.upiId ? (
        <div className="crd-qr">
          <QrImage value={upiPayUrl(p.upiId, name)} label={`UPI QR code for ${p.upiId}`} />
          <p>
            UPI: <strong>{p.upiId}</strong>
          </p>
          <div className="crd-actions" style={{ width: '100%' }}>
            <a className="crd-btn" href={upiPayUrl(p.upiId, name)}>
              Pay with a UPI app
            </a>
            <CopyButton value={p.upiId} label="Copy UPI ID" />
          </div>
        </div>
      ) : null}
      {p.bank ? (
        <dl className="crd-kv" style={{ marginTop: p.upiId ? 16 : 0 }}>
          <dt className="crd-muted">Account name</dt>
          <dd style={{ margin: 0 }}>{p.bank.accountName}</dd>
          <dt className="crd-muted">Account no.</dt>
          <dd style={{ margin: 0 }}>{p.bank.accountNumber}</dd>
          <dt className="crd-muted">IFSC</dt>
          <dd style={{ margin: 0 }}>{p.bank.ifsc}</dd>
          <dt className="crd-muted">Bank</dt>
          <dd style={{ margin: 0 }}>{p.bank.bankName}</dd>
        </dl>
      ) : null}
    </Section>
  );
}

function absoluteUrl(url: string): string {
  if (/^https?:\/\//.test(url) || typeof window === 'undefined') return url;
  return `${window.location.origin}${url}`;
}

export function ShareButton({ ctx }: { ctx: CardContextValue }) {
  const [copied, setCopied] = useState(false);
  const url = absoluteUrl(ctx.view.url);
  async function share() {
    ctx.track('SHARE');
    const title = ctx.view.content.displayName ?? 'Digital card';
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
    } catch {
      return; // Cancelled.
    }
    await navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <button type="button" className="crd-btn" onClick={() => void share()}>
      <Ico icon={Share2} />
      {copied ? 'Link copied' : 'Share'}
    </button>
  );
}

function QrSection({ ctx }: { ctx: CardContextValue }) {
  const url = absoluteUrl(ctx.view.url);
  return (
    <Section id="qr">
      <div className="crd-qr">
        <QrImage
          value={`${url}${url.includes('?') ? '&' : '?'}src=qr`}
          label="QR code that opens this card"
        />
        <p className="crd-muted" style={{ fontSize: '0.88em', overflowWrap: 'anywhere' }}>
          {url}
        </p>
        <div className="crd-actions" style={{ width: '100%' }}>
          <ShareButton ctx={ctx} />
          <a
            className="crd-btn crd-btn--quiet"
            href={vcardHref(ctx)}
            download={`${ctx.view.username}.vcf`}
            onClick={() => ctx.track('SAVE_CONTACT')}
          >
            <Ico icon={Download} />
            Save contact
          </a>
        </div>
      </div>
    </Section>
  );
}

function DemoNote() {
  return <p className="crd-note">This is a preview: messages and bookings are not sent.</p>;
}

function LeadFormSection({ ctx }: { ctx: CardContextValue }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ctx.interactive) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const phone = String(data.get('phone') ?? '').trim();
    if (!email && !phone) {
      setError('Add an email address or a phone number so they can reply.');
      return;
    }
    setState('sending');
    setError(null);
    try {
      await api.post(
        `/v1/public/cards/${ctx.view.username}/leads`,
        {
          name: String(data.get('name') ?? ''),
          email: email || undefined,
          phone: phone || undefined,
          message: String(data.get('message') ?? '') || undefined,
          website: String(data.get('website') ?? '') || undefined,
        },
        { auth: false },
      );
      setState('sent');
    } catch (err) {
      setError(errorMessage(err));
      setState('idle');
    }
  }
  return (
    <Section id="leadForm">
      {state === 'sent' ? (
        <p className="crd-note" role="status">
          Thank you. Your message was sent.
        </p>
      ) : (
        <form className="crd-form" onSubmit={(e) => void submit(e)}>
          {!ctx.interactive ? <DemoNote /> : null}
          <label>
            Your name
            <input
              className="crd-input"
              name="name"
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
            />
          </label>
          <label>
            Email
            <input
              className="crd-input"
              name="email"
              type="email"
              maxLength={254}
              autoComplete="email"
            />
          </label>
          <label>
            Phone
            <input
              className="crd-input"
              name="phone"
              type="tel"
              maxLength={20}
              autoComplete="tel"
            />
          </label>
          <label>
            Message
            <textarea className="crd-input" name="message" maxLength={1000} />
          </label>
          <div className="crd-trap" aria-hidden="true">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          {error ? (
            <p className="crd-note crd-note--error" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            className="crd-btn"
            disabled={!ctx.interactive || state === 'sending'}
          >
            {state === 'sending' ? 'Sending…' : 'Send message'}
          </button>
        </form>
      )}
    </Section>
  );
}

/** Today's date in India (bookings are in IST). */
function todayIst(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function AppointmentSection({ ctx }: { ctx: CardContextValue }) {
  const config = ctx.view.content.appointment;
  const [date, setDate] = useState(todayIst());
  const [slots, setSlots] = useState<{ date: string; times: string[] } | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!ctx.interactive) {
      // Previews show the working hours without asking the server.
      const weekday = new Date(`${date}T12:00:00+05:30`).getUTCDay();
      const preview = { date, times: appointmentSlots(config, weekday, []) };
      queueMicrotask(() => {
        if (!cancelled) setSlots(preview);
      });
      return () => {
        cancelled = true;
      };
    }
    api
      .get<{ date: string; times: string[] }>(
        `/v1/public/cards/${ctx.view.username}/slots`,
        { date },
        { auth: false },
      )
      .then((result) => {
        if (!cancelled) setSlots(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.interactive, ctx.view.username, date, config]);

  const shownSlots = slots?.date === date ? slots.times : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ctx.interactive || !time) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const phone = String(data.get('phone') ?? '').trim();
    if (!email && !phone) {
      setError('Add an email address or a phone number.');
      return;
    }
    setState('sending');
    setError(null);
    try {
      await api.post(
        `/v1/public/cards/${ctx.view.username}/appointments`,
        {
          name: String(data.get('name') ?? ''),
          email: email || undefined,
          phone: phone || undefined,
          note: String(data.get('note') ?? '') || undefined,
          website: String(data.get('website') ?? '') || undefined,
          date,
          time,
        },
        { auth: false },
      );
      setState('sent');
    } catch (err) {
      setError(errorMessage(err));
      setState('idle');
    }
  }

  if (state === 'sent') {
    return (
      <Section id="appointment">
        <p className="crd-note" role="status">
          Requested for {date} at {time} (IST). You will hear back to confirm.
        </p>
      </Section>
    );
  }
  return (
    <Section id="appointment">
      <form className="crd-form" onSubmit={(e) => void submit(e)}>
        {!ctx.interactive ? <DemoNote /> : null}
        <label>
          Date
          <input
            className="crd-input"
            type="date"
            value={date}
            min={todayIst()}
            onChange={(e) => {
              setDate(e.target.value || todayIst());
              setTime(null);
              setError(null);
            }}
          />
        </label>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 600, fontSize: '0.9em', marginBottom: 6 }}>
            <CalendarClock size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> Time
            (IST)
          </legend>
          {shownSlots === null ? (
            <p className="crd-muted">Loading times…</p>
          ) : shownSlots.length === 0 ? (
            <p className="crd-muted">No free times on this day. Try another date.</p>
          ) : (
            <div className="crd-slots">
              {shownSlots.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="crd-slot"
                  aria-pressed={time === t}
                  onClick={() => setTime(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </fieldset>
        {time ? (
          <>
            <label>
              Your name
              <input
                className="crd-input"
                name="name"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
              />
            </label>
            <label>
              Phone
              <input
                className="crd-input"
                name="phone"
                type="tel"
                maxLength={20}
                autoComplete="tel"
              />
            </label>
            <label>
              Email
              <input
                className="crd-input"
                name="email"
                type="email"
                maxLength={254}
                autoComplete="email"
              />
            </label>
            <label>
              Note
              <textarea className="crd-input" name="note" maxLength={500} />
            </label>
            <div className="crd-trap" aria-hidden="true">
              <input name="website" tabIndex={-1} autoComplete="off" />
            </div>
          </>
        ) : null}
        {error ? (
          <p className="crd-note crd-note--error" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          className="crd-btn"
          disabled={!ctx.interactive || !time || state === 'sending'}
        >
          {state === 'sending' ? 'Booking…' : time ? `Request ${time}` : 'Pick a time'}
        </button>
      </form>
    </Section>
  );
}

function AboutSection({ ctx }: { ctx: CardContextValue }) {
  return (
    <Section id="about">
      <p style={{ whiteSpace: 'pre-line' }}>{ctx.view.content.about}</p>
    </Section>
  );
}

/** Renders one non-header section, or nothing when it has no content. */
export function CardSection({ id, ctx }: { id: CardSectionId; ctx: CardContextValue }) {
  if (id === 'header' || !hasContent(id, ctx)) return null;
  const components = ctx.view.theme.components;
  switch (id) {
    case 'about':
      return <AboutSection ctx={ctx} />;
    case 'contact':
      return <ContactSection ctx={ctx} />;
    case 'services':
      return <ServicesSection ctx={ctx} />;
    case 'products':
      return <ProductsSection ctx={ctx} />;
    case 'gallery':
      return <GallerySection ctx={ctx} variant={components.gallery} />;
    case 'video':
      return <VideoSection ctx={ctx} />;
    case 'testimonials':
      return <TestimonialsSection ctx={ctx} variant={components.testimonials} />;
    case 'badges':
      return <BadgesSection ctx={ctx} />;
    case 'social':
      return <SocialSection ctx={ctx} />;
    case 'payment':
      return <PaymentSection ctx={ctx} />;
    case 'leadForm':
      return <LeadFormSection ctx={ctx} />;
    case 'appointment':
      return <AppointmentSection ctx={ctx} />;
    case 'qr':
      return <QrSection ctx={ctx} />;
  }
}
