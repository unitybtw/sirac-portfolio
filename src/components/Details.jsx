import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

// Current time in Istanbul, so people writing from elsewhere know when a reply is likely.
export function LocalTime({ tr }) {
  const fmt = () =>
    new Intl.DateTimeFormat(tr ? 'tr-TR' : 'en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Istanbul',
    }).format(new Date());
  const [time, setTime] = useState(fmt);

  useEffect(() => {
    setTime(fmt());
    const id = window.setInterval(() => setTime(fmt()), 20000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tr]);

  return (
    <span className="local-time">{tr ? `Şu an ${time}` : `Now ${time}`}</span>
  );
}

export function CopyEmail({ email, tr }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
    } catch {
      window.location.href = `mailto:${email}`;
    }
  };

  return (
    <button type="button" className={`copy-btn${copied ? ' is-copied' : ''}`} onClick={copy}>
      {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      <span aria-live="polite">{copied ? (tr ? 'Kopyalandı' : 'Copied') : (tr ? 'Kopyala' : 'Copy')}</span>
    </button>
  );
}
