import { notify } from '@/components/common/notify';
import { API_ENDPOINT } from '@/services/ApiEndPoints';
import CommonService from '@/services/CommonService';
import { useCallback, useEffect, useState } from 'react';
import { LuCopy, LuLink, LuTrash2 } from 'react-icons/lu';
import { store } from '../store';
import styles from './ShareLinks.module.css';

interface Share {
  id: string;
  token: string;
  expires_at: string;
}

export interface ShareContent {
  model: Blob;
  pdf: Blob;
  total: number;
  company: string;
}

const linkFor = (token: string) => `${window.location.origin}/share/${token}`;

/** "Client link": create, copy and turn off the public links of this design. */
export default function ShareLinks({
  designId,
  disabled,
  build,
}: {
  designId: string;
  disabled: boolean;
  build: () => Promise<ShareContent>;
}) {
  const [shares, setShares] = useState<Share[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await CommonService.get(API_ENDPOINT.DESIGN_SHARES(designId)).catch(() => null);
    if (res?.status === 200) setShares(res.data);
  }, [designId]);

  useEffect(() => {
    load();
  }, [load]);

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(linkFor(token));
      notify('Link copied.', 'success');
    } catch {
      notify('Could not copy. Select the link and copy it.');
    }
  };

  const create = async () => {
    if (store.getState().data.isQuickHideActive) {
      notify('Turn off Quick Hide first, then create the link.');
      return;
    }
    setBusy(true);
    try {
      const content = await build();
      const form = new FormData();
      form.append('model', content.model, 'design.glb');
      form.append('pdf', content.pdf, 'quotation.pdf');
      form.append('total', content.total.toFixed(2));
      form.append('company', content.company);
      const res = await CommonService.post(API_ENDPOINT.DESIGN_SHARES(designId), form);
      if (res?.status !== 201) throw new Error(res?.data?.detail || 'share failed');
      await load();
      await copy(res.data.token);
    } catch (err) {
      console.error('Share link failed:', err);
      notify('Could not create the link. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    const res = await CommonService.delete(API_ENDPOINT.DELETE_DESIGN_SHARE(id)).catch(() => null);
    if (res?.status !== 204) notify('Could not turn the link off. Try again.');
    await load();
  };

  return (
    <div className={styles.share}>
      <button type="button" className={styles.create} onClick={create} disabled={disabled || busy}>
        <LuLink aria-hidden="true" /> {busy ? 'Creating link…' : 'Create client link'}
      </button>
      <p>
        Anyone with the link sees the 3D design, total and quotation for 30 days. Later changes are
        not shown.
      </p>
      {shares.map((share) => (
        <div key={share.id} className={styles.row}>
          <input readOnly value={linkFor(share.token)} onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => copy(share.token)} title="Copy link">
            <LuCopy aria-hidden="true" />
          </button>
          <button type="button" onClick={() => remove(share.id)} title="Turn this link off">
            <LuTrash2 aria-hidden="true" />
          </button>
          <span>Works until {new Date(share.expires_at).toLocaleDateString()}</span>
        </div>
      ))}
    </div>
  );
}
