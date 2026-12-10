import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronRight, ClipboardCheck, RefreshCcw, ShieldCheck, X } from 'lucide-react';
import { messageRequest, request, type AdminClaim } from '../api';
import { Badge, Banner, PageHeading } from '../components/Layout';

export function AdminClaimsPage() {
  const [claims, setClaims] = useState<AdminClaim[]>([]);
  const [selected, setSelected] = useState<AdminClaim | null>(null);
  const [verificationNote, setVerificationNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await request<{ claims: AdminClaim[] }>('/admin/claims/queue');
      setClaims(data.claims);
      if (selected) {
        const next = data.claims.find(claim => claim.id === selected.id);
        if (!next) setSelected(null);
      }
    } catch (reason) {
      setError((reason as Error).message || 'Unable to load pending claims.');
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => { void load(); }, [load]);

  async function selectClaim(id: string) {
    setDetailLoading(true);
    setError('');
    setVerificationNote('');
    setRejectionReason('');
    try {
      const data = await request<{ claim: AdminClaim }>(`/admin/claims/${encodeURIComponent(id)}`);
      setSelected(data.claim);
    } catch (reason) {
      setError((reason as Error).message || 'Unable to load claim details.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function perform(action: 'verify' | 'approve' | 'reject') {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const body = action === 'verify' ? { verificationNote } : action === 'reject' ? { reason: rejectionReason } : {};
      const message = await messageRequest(`/admin/claims/${encodeURIComponent(selected.id)}/${action}`, {
        method: 'POST', body: JSON.stringify(body)
      });
      setInfo(message);
      setSelected(null);
      setVerificationNote('');
      setRejectionReason('');
      await load();
    } catch (reason) {
      setError((reason as Error).message || `Unable to ${action} claim.`);
    } finally {
      setBusy(false);
    }
  }

  return <section className="shell content-page claims-admin-page">
    <div className="heading-row">
      <PageHeading eyebrow="SPRINT 2 · CLFR-66–69" title="Pending Claims" subtitle="Compare each claimant's private evidence with the identifying attributes recorded for the found item." />
      <button className="button button-ghost" onClick={() => void load()} disabled={loading}><RefreshCcw size={17}/> Refresh</button>
    </div>
    {error && <Banner tone="error">{error}</Banner>}
    {info && <Banner tone="success">{info}</Banner>}
    <div className="admin-overview">
      <div><span>CLAIMS REQUIRING ACTION</span><strong>{claims.length}</strong><p>Pending verification or final approval</p></div>
      <div className="admin-summary-icon"><ShieldCheck size={35}/></div>
    </div>
    <div className="claims-admin-grid">
      <div className="panel claims-queue-panel">
        <div className="panel-heading"><h2>Claim queue</h2><span className="status status-pending">{claims.length} active</span></div>
        {loading ? <p>Loading claims...</p> : claims.length === 0 ? <div className="small-empty"><ClipboardCheck size={34}/><h3>All claims reviewed</h3><p>There are no pending or verified claims.</p></div> : claims.map(claim => <button type="button" key={claim.id} className={`admin-list-row ${selected?.id === claim.id ? 'admin-row-selected' : ''}`} onClick={() => void selectClaim(claim.id)}>
          <span className="admin-list-glyph">{claim.status === 'VERIFIED' ? '✓' : '•'}</span>
          <span className="admin-list-text"><strong>{claim.report.title}</strong><small>{claim.claimant.fullName} · {claim.status} · {new Date(claim.createdAt).toLocaleDateString()}</small></span>
          <ChevronRight size={18}/>
        </button>)}
      </div>
      <aside className="panel claims-review-panel">
        {detailLoading ? <p role="status">Loading claim evidence...</p> : !selected ? <div className="admin-placeholder"><ClipboardCheck size={42}/><h3>Select a claim</h3><p>Review submitted evidence and private item attributes before recording a decision.</p></div> : <>
          <div className="claim-review-heading">
            <div><span className="eyebrow">CLAIM REVIEW</span><h2>{selected.report.title}</h2></div>
            <Badge status={selected.status}/>
          </div>
          <div className="review-meta claim-review-meta">
            <span>Claimant: {selected.claimant.fullName}</span>
            <span>Email: {selected.claimant.email}</span>
            <span>Location: {selected.report.location.name}</span>
            <span>Submitted: {new Date(selected.createdAt).toLocaleString()}</span>
          </div>
          <div className="claim-evidence-block">
            <h3>Claimant's private evidence</h3>
            <p>{selected.ownershipEvidence}</p>
          </div>
          <div className="claim-evidence-block claim-private-attributes">
            <h3>Private identifying attributes recorded by the finder</h3>
            <p>{selected.report.privateDetails?.secretAttributes || 'No identifying attribute was supplied with this report. Do not verify this claim without a reliable independent check.'}</p>
          </div>
          {selected.verificationNote && <div className="claim-evidence-block"><h3>Verification note</h3><p>{selected.verificationNote}</p></div>}
          {selected.status === 'PENDING' && <label className="claim-action-label">Verification note <span>*</span>
            <textarea rows={3} minLength={10} maxLength={1000} value={verificationNote} onChange={event => setVerificationNote(event.target.value)} placeholder="Explain how the claim evidence was compared with the private identifying attributes." />
            <small>At least 10 characters. This note is recorded in the audit trail.</small>
          </label>}
          {(selected.status === 'PENDING' || selected.status === 'VERIFIED') && <label className="claim-action-label">Rejection reason
            <textarea rows={2} minLength={5} maxLength={500} value={rejectionReason} onChange={event => setRejectionReason(event.target.value)} placeholder="Explain why the submitted evidence is insufficient..." />
          </label>}
          <div className="claim-admin-actions">
            {selected.status === 'PENDING' && <button type="button" className="button" disabled={busy || verificationNote.trim().length < 10} onClick={() => void perform('verify')}><ShieldCheck size={17}/> Verify evidence</button>}
            {selected.status === 'VERIFIED' && <button type="button" className="button" disabled={busy} onClick={() => void perform('approve')}><Check size={17}/> Approve &amp; close item</button>}
            {(selected.status === 'PENDING' || selected.status === 'VERIFIED') && <button type="button" className="button button-danger" disabled={busy || rejectionReason.trim().length < 5} onClick={() => void perform('reject')}><X size={17}/> Reject claim</button>}
          </div>
          <p className="claim-admin-warning">Approval closes the found-item report, rejects competing active claims and releases collection details only to this claimant.</p>
        </>}
      </aside>
    </div>
  </section>;
}
