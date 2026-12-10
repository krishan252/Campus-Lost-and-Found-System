import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, LockKeyhole, MapPin, RefreshCcw } from 'lucide-react';
import { request, type Claim, type ClaimCollectionDetails } from '../api';
import { Badge, Banner, PageHeading } from '../components/Layout';
import { useAuth } from '../context/AuthContext';

export function MyClaimsPage() {
  const { user } = useAuth();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [collections, setCollections] = useState<Record<string, ClaimCollectionDetails['collectionDetails']>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await request<{ claims: Claim[] }>('/claims/mine');
      setClaims(data.claims);
      const approved = data.claims.filter(claim => claim.status === 'APPROVED');
      const results = await Promise.all(approved.map(async claim => {
        try {
          const details = await request<ClaimCollectionDetails>(`/claims/${encodeURIComponent(claim.id)}/collection-details`);
          return [claim.id, details.collectionDetails] as const;
        } catch {
          return [claim.id, null] as const;
        }
      }));
      const collectionMap: Record<string, ClaimCollectionDetails['collectionDetails']> = {};
      for (const [claimId, details] of results) {
        if (details) collectionMap[claimId] = details;
      }
      setCollections(collectionMap);
    } catch (reason) {
      setError((reason as Error).message || 'Unable to load your claims.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <section className="shell content-page claims-page">
    <div className="heading-row">
      <PageHeading eyebrow="SPRINT 2 · CLFR-65" title="My Claims" subtitle={`Track ownership claims submitted from your ${user?.role === 'USER' ? 'student or staff' : 'account'} account.`} />
      <button className="button button-ghost" onClick={() => void load()} disabled={loading}><RefreshCcw size={17}/> Refresh</button>
    </div>
    {error && <Banner tone="error">{error}</Banner>}
    {loading ? <p role="status">Loading your claims...</p> : claims.length === 0 ? <div className="empty-state">
      <Clock3 size={42}/><h2>No claims submitted yet</h2>
      <p>When you submit an ownership claim for an approved found item, its status will appear here.</p>
      <Link to="/" className="button">Browse found items <ArrowRight size={17}/></Link>
    </div> : <div className="claims-list">
      {claims.map(claim => {
        const collection = collections[claim.id];
        return <article className="panel claim-card" key={claim.id}>
          <div className="claim-card-heading">
            <div>
              <span className="eyebrow">CLAIM REFERENCE</span>
              <code>{claim.id}</code>
            </div>
            <Badge status={claim.status}/>
          </div>
          <div className="claim-item-heading">
            <span className="type-pill type-found">FOUND ITEM</span>
            <h2>{claim.report.title}</h2>
          </div>
          <p className="claim-item-description">{claim.report.publicDescription}</p>
          <div className="claim-meta-row">
            <span><MapPin size={15}/> {claim.report.location.name}</span>
            <span><CalendarDays size={15}/> Submitted {new Date(claim.createdAt).toLocaleString()}</span>
          </div>
          {claim.status === 'PENDING' && <Banner>Awaiting administrator review. Your evidence remains private.</Banner>}
          {claim.status === 'VERIFIED' && <Banner tone="success">Your evidence has been verified. The campus administrator must complete final approval.</Banner>}
          {claim.status === 'REJECTED' && <Banner tone="error"><strong>Claim rejected:</strong> {claim.rejectionReason || 'Please contact the campus office for further guidance.'}</Banner>}
          {claim.status === 'APPROVED' && <div className="claim-collection-panel">
            <div className="claim-collection-title"><CheckCircle2 size={19}/><strong>Claim approved — collection information</strong></div>
            {collection ? <>
              <p><strong>Collection location</strong><br/>{collection.storageLocation || 'Please contact the campus security office.'}</p>
              <p><strong>Contact / collection instructions</strong><br/>{collection.finderContact || 'Please contact the campus security office.'}</p>
              <p className="muted"><LockKeyhole size={14}/> These details are visible only to the approved claimant.</p>
            </> : <p>Collection details are not available yet. Contact the campus security office using the official university contact channel.</p>}
          </div>}
          {claim.verificationNote && claim.status !== 'PENDING' && <p className="claim-note"><strong>Verification record:</strong> {claim.verificationNote}</p>}
        </article>;
      })}
    </div>}
  </section>;
}
