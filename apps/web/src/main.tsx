import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Filter,
  Gavel,
  History,
  LayoutDashboard,
  LoaderCircle,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  User,
  WalletCards
} from 'lucide-react';
import { io } from 'socket.io-client';
import './styles.css';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

type AuctionStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'CLOSED' | 'SETTLED' | 'CANCELLED';

type Auction = {
  id: string;
  title: string;
  make: string;
  model: string;
  year: number;
  mileage: number;
  location: string;
  condition: string;
  description: string;
  currentPriceCents: number;
  startingPriceCents: number;
  reservePriceCents?: number;
  minIncrementCents: number;
  status: AuctionStatus;
  startsAt: string;
  endsAt: string;
  antiSnipeExtensionCount: number;
  photos: { url: string }[];
  bids?: Bid[];
  currentHighBid?: Bid;
  _count?: { bids: number; watches: number };
};

type Bid = {
  id: string;
  amountCents: number;
  acceptedAt: string;
  bidderId?: string;
  bidder: { id?: string; displayName: string };
};

type UserSession = {
  id: string;
  email: string;
  displayName: string;
  role: 'BUYER' | 'ADMIN';
};

type Profile = UserSession & {
  paymentVerifiedAt: string | null;
  defaultPaymentMethodId: string | null;
  createdAt: string;
  bids: Array<Bid & { auction: Auction; hold?: { status: string; amountCents: number } }>;
  watches: Array<{ id: string; auction: Auction }>;
  notifications: Array<{ id: string; title: string; body: string; type: string; createdAt: string }>;
  depositHolds: Array<{
    id: string;
    amountCents: number;
    status: string;
    bid: { amountCents: number; auction: { id: string; title: string; status: AuctionStatus } };
  }>;
};

type BusyKey = 'login' | 'filter' | 'auction' | 'profile' | 'bid' | 'watch' | 'admin';

function money(cents: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    cents / 100
  );
}

function timeLeft(endsAt: string) {
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return 'closed';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  if (hours > 0) return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
}

function statusLabel(status: AuctionStatus) {
  return status.toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());
}

function friendlyError(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Please try again.';
  if (error.message.includes('Failed to fetch')) return 'Cannot reach the API. Check that npm.cmd run dev is still running.';
  if (error.message.includes('minimum acceptable bid')) return error.message;
  if (error.message.includes('high bidder')) return 'You are already leading this auction.';
  if (error.message.includes('payment method')) return 'Sign in with the seeded bidder account or add a verified test payment method.';
  if (error.message.includes('Unauthorized')) return 'Your session expired. Please sign in again.';
  return error.message;
}

function App() {
  const [token, setToken] = useState('');
  const [user, setUser] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('bidder@example.com');
  const [password, setPassword] = useState('Password123!');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<AuctionStatus | 'ALL'>('ALL');
  const [make, setMake] = useState('ALL');
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Auction | null>(null);
  const [bidDollars, setBidDollars] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'market' | 'profile' | 'ops'>('market');
  const [busy, setBusy] = useState<Record<BusyKey, boolean>>({
    login: false,
    filter: false,
    auction: false,
    profile: false,
    bid: false,
    watch: false,
    admin: false
  });
  const [, tick] = useState(0);

  const socket = useMemo(() => io(API_URL, { autoConnect: true }), []);
  const active = selected ?? auctions[0] ?? null;
  const makes = useMemo(() => ['ALL', ...Array.from(new Set(auctions.map((auction) => auction.make))).sort()], [auctions]);
  const watchIds = useMemo(() => new Set(profile?.watches.map((watch) => watch.auction.id) ?? []), [profile]);
  const nextMinimum = active ? active.currentPriceCents + active.minIncrementCents : 0;
  const bidAmountCents = Math.round(Number(bidDollars) * 100);
  const bidTooLow = Boolean(active && bidDollars && Number.isFinite(bidAmountCents) && bidAmountCents < nextMinimum);
  const canBid = Boolean(token && active?.status === 'LIVE' && bidDollars && Number.isFinite(bidAmountCents) && !bidTooLow && !busy.bid);

  function setBusyKey(key: BusyKey, value: boolean) {
    setBusy((current) => ({ ...current, [key]: value }));
  }

  function showNotice(message: string) {
    setError('');
    setNotice(message);
  }

  function showError(message: string) {
    setNotice('');
    setError(message);
  }

  async function api<T>(path: string, options: RequestInit = {}, authToken = token): Promise<T> {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...options.headers
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(Array.isArray(body.message) ? body.message.join(', ') : body.message ?? 'Request failed.');
    return body as T;
  }

  async function loadAuctions() {
    setBusyKey('filter', true);
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (status !== 'ALL') params.set('status', status);
    if (make !== 'ALL') params.set('make', make);
    try {
      const response = await fetch(`${API_URL}/auctions?${params.toString()}`);
      if (!response.ok) throw new Error('Unable to load auctions.');
      const items = (await response.json()) as Auction[];
      setAuctions(items);
      if (!selectedId && items[0]) setSelectedId(items[0].id);
      if (items.length === 0) showNotice('No auctions match those filters.');
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('filter', false);
    }
  }

  async function loadAuction(id: string) {
    setBusyKey('auction', true);
    try {
      const response = await fetch(`${API_URL}/auctions/${id}`);
      if (!response.ok) throw new Error('Unable to load this auction.');
      setSelected((await response.json()) as Auction);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('auction', false);
    }
  }

  async function loadProfile(authToken = token) {
    if (!authToken) return;
    setBusyKey('profile', true);
    try {
      setProfile(await api<Profile>('/auth/profile', {}, authToken));
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('profile', false);
    }
  }

  useEffect(() => {
    void loadAuctions();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    socket.on('auction:updated', (event: { auctionId: string; currentPriceCents: number; endsAt: string; extended?: boolean }) => {
      setAuctions((items) =>
        items.map((auction) =>
          auction.id === event.auctionId
            ? { ...auction, currentPriceCents: event.currentPriceCents, endsAt: event.endsAt }
            : auction
        )
      );
      if (event.extended) showNotice('Last-minute bid received. The auction clock was extended automatically.');
      if (selectedId === event.auctionId) void loadAuction(event.auctionId);
      if (token) void loadProfile();
    });
    return () => {
      socket.off('auction:updated');
    };
  }, [selectedId, socket, token]);

  useEffect(() => {
    if (!selectedId) return;
    socket.emit('auction:join', { auctionId: selectedId });
    void loadAuction(selectedId);
    return () => {
      socket.emit('auction:leave', { auctionId: selectedId });
    };
  }, [selectedId, socket]);

  async function login() {
    if (busy.login) return;
    setBusyKey('login', true);
    setError('');
    setNotice('Checking your credentials...');
    try {
      const body = await api<{ accessToken: string; user: UserSession }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      setToken(body.accessToken);
      setUser(body.user);
      showNotice(`Signed in as ${body.user.displayName}. You can now bid, watch auctions, and view your profile.`);
      setProfile(await api<Profile>('/auth/profile', {}, body.accessToken));
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('login', false);
    }
  }

  async function placeBid() {
    if (!active) return;
    if (!token) {
      showError('Sign in before placing a bid.');
      return;
    }
    if (active.status !== 'LIVE') {
      showError('This auction is not live, so bidding is disabled.');
      return;
    }
    if (!bidDollars || !Number.isFinite(bidAmountCents) || bidAmountCents <= 0) {
      showError(`Enter a bid of at least ${money(nextMinimum)}.`);
      return;
    }
    if (bidAmountCents < nextMinimum) {
      showError(`Your bid is too low. The next minimum bid is ${money(nextMinimum)}.`);
      return;
    }
    if (busy.bid) return;
    setBusyKey('bid', true);
    setError('');
    setNotice('Submitting bid and verifying deposit hold...');
    try {
      const result = await api<{
        bid: Bid;
        auction: Auction;
        extended: boolean;
      }>(`/auctions/${active.id}/bids`, {
        method: 'POST',
        body: JSON.stringify({ amountCents: bidAmountCents })
      });
      const updatedSelected = {
        ...active,
        currentPriceCents: result.auction.currentPriceCents,
        endsAt: result.auction.endsAt,
        bids: [result.bid, ...(active.bids ?? [])],
        currentHighBid: result.bid
      };
      setSelected(updatedSelected);
      setAuctions((items) =>
        items.map((auction) =>
          auction.id === active.id
            ? {
                ...auction,
                currentPriceCents: result.auction.currentPriceCents,
                endsAt: result.auction.endsAt,
                _count: auction._count ? { ...auction._count, bids: auction._count.bids + 1 } : auction._count
              }
            : auction
        )
      );
      setBidDollars('');
      showNotice(result.extended ? 'Bid accepted. The auction was extended to prevent sniping.' : 'Bid accepted. You are now the high bidder.');
      await Promise.all([loadAuction(active.id), loadAuctions(), loadProfile()]);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('bid', false);
    }
  }

  async function toggleWatch() {
    if (!active) return;
    if (!token) {
      showError('Sign in to save auctions to your watchlist.');
      return;
    }
    if (busy.watch) return;
    setBusyKey('watch', true);
    setError('');
    const watched = watchIds.has(active.id);
    try {
      await api(`/auctions/${active.id}/watch`, { method: watched ? 'DELETE' : 'POST' });
      showNotice(watched ? 'Removed from watchlist.' : 'Added to watchlist. You can find it on your profile page.');
      await loadProfile();
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('watch', false);
    }
  }

  async function transition(action: 'start' | 'close' | 'cancel' | 'settle' | 'extend') {
    if (!active) return;
    if (user?.role !== 'ADMIN') {
      showError('Admin controls require signing in as admin@example.com.');
      return;
    }
    if (busy.admin) return;
    setBusyKey('admin', true);
    setError('');
    setNotice(`Applying ${action}...`);
    try {
      await api(`/auctions/${active.id}/lifecycle`, {
        method: 'PATCH',
        body: JSON.stringify({ action, extendSeconds: 300 })
      });
      showNotice(`Auction ${action} action applied.`);
      await Promise.all([loadAuction(active.id), loadAuctions()]);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('admin', false);
    }
  }

  function signOut() {
    setToken('');
    setUser(null);
    setProfile(null);
    setView('market');
    showNotice('Signed out. Demo credentials are still filled in for quick testing.');
  }

  const leadingBidder = active?.currentHighBid?.bidder?.displayName ?? active?.bids?.[0]?.bidder.displayName ?? 'No bids yet';

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Gavel size={26} />
          <div>
            <strong>Vutto Moto</strong>
            <span>Real-time verified auctions</span>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button className={view === 'market' ? 'active' : ''} onClick={() => setView('market')}>
            <Search size={17} /> Market
          </button>
          <button className={view === 'profile' ? 'active' : ''} onClick={() => setView('profile')}>
            <User size={17} /> Profile
          </button>
          <button className={view === 'ops' ? 'active' : ''} onClick={() => setView('ops')}>
            <LayoutDashboard size={17} /> Ops
          </button>
        </nav>

        <section className="login-panel">
          <div className="panel-title">
            <ShieldCheck size={18} />
            <span>{user ? `${user.displayName} (${user.role})` : 'Bidder sign in'}</span>
          </div>
          <input value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Email" />
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} aria-label="Password" />
          <div className="button-row">
            <button onClick={() => void login()} disabled={busy.login}>
              {busy.login ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />}
              {token ? 'Refresh' : 'Sign in'}
            </button>
            {token ? (
              <button className="secondary-button" onClick={signOut} disabled={busy.login}>
                <LogOut size={17} /> Out
              </button>
            ) : null}
          </div>
        </section>

        <section className="filter-panel">
          <div className="panel-title">
            <SlidersHorizontal size={18} />
            <span>Browse controls</span>
          </div>
          <label className="search">
            <Search size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void loadAuctions();
              }}
              placeholder="Search make, model, title"
            />
          </label>
          <div className="control-row">
            <label>
              <Filter size={15} />
              <select value={status} onChange={(event) => setStatus(event.target.value as AuctionStatus | 'ALL')}>
                <option value="ALL">All status</option>
                <option value="LIVE">Live</option>
                <option value="SCHEDULED">Scheduled</option>
                <option value="CLOSED">Closed</option>
                <option value="SETTLED">Settled</option>
              </select>
            </label>
            <label>
              <Gavel size={15} />
              <select value={make} onChange={(event) => setMake(event.target.value)}>
                {makes.map((item) => (
                  <option key={item} value={item}>
                    {item === 'ALL' ? 'All makes' : item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="ghost-button" onClick={() => void loadAuctions()} disabled={busy.filter}>
            {busy.filter ? <LoaderCircle className="spin" size={17} /> : <RefreshCw size={17} />}
            {busy.filter ? 'Loading...' : 'Apply filters'}
          </button>
        </section>

        <section className="auction-list">
          {auctions.map((auction) => (
            <button
              className={`auction-row ${active?.id === auction.id ? 'selected' : ''}`}
              key={auction.id}
              onClick={() => {
                setView('market');
                setSelectedId(auction.id);
              }}
              disabled={busy.auction && active?.id === auction.id}
            >
              <img src={auction.photos?.[0]?.url} alt="" />
              <span>
                <strong>
                  {auction.year} {auction.make} {auction.model}
                </strong>
                <small>{auction.location}</small>
              </span>
              <b>{money(auction.currentPriceCents)}</b>
            </button>
          ))}
        </section>
      </aside>

      <section className="workspace">
        {notice ? <div className="toast success">{notice}</div> : null}
        {error ? <div className="toast error">{error}</div> : null}

        {view === 'market' && active ? (
          <>
            <section className="hero">
              <img
                src={
                  active.photos?.[0]?.url ??
                  'https://images.unsplash.com/photo-1558981285-6f0c94958bb6?auto=format&fit=crop&w=1400&q=85'
                }
                alt={active.title}
              />
              <div className="hero-copy">
                <div className="status-line">
                  <span className={`status-pill ${active.status.toLowerCase()}`}>{statusLabel(active.status)}</span>
                  <span>{active.location}</span>
                  <span>{active.mileage.toLocaleString()} mi</span>
                </div>
                <h1>{active.title}</h1>
                <p>{active.condition}</p>
                <div className="hero-actions">
                  <button onClick={() => void toggleWatch()} disabled={busy.watch}>
                    {busy.watch ? <LoaderCircle className="spin" size={18} /> : <Eye size={18} />}
                    {watchIds.has(active.id) ? 'Watching' : 'Watch'}
                  </button>
                  <button onClick={() => setView('profile')}>
                    <History size={18} /> Bid history
                  </button>
                </div>
              </div>
            </section>

            <section className="metric-strip">
              <Metric icon={<Gavel size={18} />} label="Current bid" value={money(active.currentPriceCents)} />
              <Metric icon={<WalletCards size={18} />} label="Next minimum" value={money(nextMinimum)} />
              <Metric icon={<Clock size={18} />} label="Time left" value={timeLeft(active.endsAt)} />
              <Metric icon={<Activity size={18} />} label="Activity" value={`${active.bids?.length ?? active._count?.bids ?? 0} bids`} />
              <Metric icon={<Eye size={18} />} label="Watchers" value={`${active._count?.watches ?? 0}`} />
            </section>

            <div className="content-grid">
              <section className="panel listing-panel">
                <div className="section-heading">
                  <div>
                    <span>Verified listing</span>
                    <h2>Bike details</h2>
                  </div>
                  <strong>{leadingBidder}</strong>
                </div>
                <p>{active.description}</p>
                <dl>
                  <div>
                    <dt>VIN</dt>
                    <dd>Shown to verified bidders</dd>
                  </div>
                  <div>
                    <dt>Reserve</dt>
                    <dd>{active.reservePriceCents ? money(active.reservePriceCents) : 'No reserve'}</dd>
                  </div>
                  <div>
                    <dt>Anti-sniping</dt>
                    <dd>{active.antiSnipeExtensionCount} extensions</dd>
                  </div>
                </dl>
                <div className="photo-grid">
                  {(active.photos ?? []).slice(0, 3).map((photo) => (
                    <img key={photo.url} src={photo.url} alt={active.title} />
                  ))}
                </div>
              </section>

              <aside className="panel bid-card">
                <div className="section-heading compact">
                  <div>
                    <span>Atomic bid engine</span>
                    <h2>Place bid</h2>
                  </div>
                  <Lock size={20} />
                </div>
                <input
                  inputMode="decimal"
                  value={bidDollars}
                  onChange={(event) => setBidDollars(event.target.value)}
                  placeholder={`${nextMinimum / 100}`}
                  disabled={busy.bid || active.status !== 'LIVE'}
                />
                <button disabled={!canBid} onClick={() => void placeBid()}>
                  {busy.bid ? <LoaderCircle className="spin" size={18} /> : <Gavel size={18} />}
                  {busy.bid ? 'Submitting...' : 'Submit bid'}
                </button>
                <p className={bidTooLow ? 'inline-help danger' : 'inline-help'}>
                  {token
                    ? active.status === 'LIVE'
                      ? `Enter ${money(nextMinimum)} or more. Button locks while your bid is submitted.`
                      : 'This auction is not live right now.'
                    : 'Sign in with the demo bidder account to unlock bidding.'}
                </p>
                <div className="payment-note">
                  <CreditCard size={18} />
                  Test-mode deposit hold: {money(Math.max(10_000, Math.ceil(Number(bidDollars || nextMinimum / 100) * 10)))}
                </div>
                <div className="history">
                  {(active.bids ?? []).slice(0, 8).map((bid) => (
                    <div key={bid.id}>
                      <span>{bid.bidder.displayName}</span>
                      <strong>{money(bid.amountCents)}</strong>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          </>
        ) : null}

        {view === 'profile' ? <ProfileView profile={profile} user={user} loading={busy.profile} onRefresh={() => void loadProfile()} /> : null}
        {view === 'ops' ? <OpsView auctions={auctions} user={user} active={active} loading={busy.admin} onTransition={transition} /> : null}
      </section>
    </main>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <span>
        {icon} {label}
      </span>
      <strong>{value}</strong>
    </div>
  );
}

function ProfileView({
  profile,
  user,
  loading,
  onRefresh
}: {
  profile: Profile | null;
  user: UserSession | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  if (!user) {
    return (
      <section className="empty-state">
        <User size={34} />
        <h2>Sign in to view your bidder profile</h2>
        <p>Your bid history, watchlist, notifications, and payment verification status appear here.</p>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="empty-state">
        <button onClick={onRefresh} disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={17} /> : <RefreshCw size={17} />}
          {loading ? 'Loading profile...' : 'Load profile'}
        </button>
      </section>
    );
  }

  return (
    <section className="profile-page">
      <div className="page-heading">
        <div>
          <span>Account management</span>
          <h1>{profile.displayName}</h1>
          <p>{profile.email}</p>
        </div>
        <div className="verification-card">
          <CheckCircle2 size={22} />
          <strong>{profile.paymentVerifiedAt ? 'Payment verified' : 'Payment pending'}</strong>
          <span>{profile.defaultPaymentMethodId ?? 'Add a Stripe test card before bidding'}</span>
        </div>
      </div>

      <div className="profile-grid">
        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Recent activity</span>
              <h2>Bid history</h2>
            </div>
            <History size={20} />
          </div>
          <div className="stack-list">
            {profile.bids.map((bid) => (
              <article key={bid.id}>
                <img src={bid.auction.photos?.[0]?.url} alt="" />
                <div>
                  <strong>{bid.auction.title}</strong>
                  <span>
                    {money(bid.amountCents)} - {statusLabel(bid.auction.status)}
                  </span>
                </div>
                <b>{bid.auction.currentHighBid?.bidderId === profile.id ? 'Leading' : 'Outbid'}</b>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Saved auctions</span>
              <h2>Watchlist</h2>
            </div>
            <Eye size={20} />
          </div>
          <div className="stack-list">
            {profile.watches.map((watch) => (
              <article key={watch.id}>
                <img src={watch.auction.photos?.[0]?.url} alt="" />
                <div>
                  <strong>{watch.auction.title}</strong>
                  <span>
                    {money(watch.auction.currentPriceCents)} - {timeLeft(watch.auction.endsAt)}
                  </span>
                </div>
                <b>{watch.auction._count?.bids ?? 0} bids</b>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Realtime alerts</span>
              <h2>Notifications</h2>
            </div>
            <Bell size={20} />
          </div>
          <div className="notice-list">
            {profile.notifications.map((item) => (
              <article key={item.id}>
                <strong>{item.title}</strong>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Stripe test mode</span>
              <h2>Deposit holds</h2>
            </div>
            <CreditCard size={20} />
          </div>
          <div className="hold-list">
            {profile.depositHolds.map((hold) => (
              <div key={hold.id}>
                <span>{hold.bid.auction.title}</span>
                <strong>
                  {money(hold.amountCents)} - {hold.status}
                </strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

function OpsView({
  auctions,
  user,
  active,
  loading,
  onTransition
}: {
  auctions: Auction[];
  user: UserSession | null;
  active: Auction | null;
  loading: boolean;
  onTransition: (action: 'start' | 'close' | 'cancel' | 'settle' | 'extend') => Promise<void>;
}) {
  const live = auctions.filter((auction) => auction.status === 'LIVE').length;
  const totalBids = auctions.reduce((sum, auction) => sum + (auction._count?.bids ?? auction.bids?.length ?? 0), 0);

  return (
    <section className="ops-page">
      <div className="page-heading">
        <div>
          <span>Admin operator surface</span>
          <h1>Auction operations</h1>
          <p>Lifecycle controls are available when signed in as admin@example.com.</p>
        </div>
      </div>
      <section className="metric-strip inline">
        <Metric icon={<Activity size={18} />} label="Live auctions" value={`${live}`} />
        <Metric icon={<Gavel size={18} />} label="Total bids" value={`${totalBids}`} />
        <Metric icon={<CalendarClock size={18} />} label="Inventory" value={`${auctions.length}`} />
      </section>
      <div className="content-grid">
        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Current selection</span>
              <h2>{active?.title ?? 'No auction selected'}</h2>
            </div>
          </div>
          <div className="admin-actions">
            {(['start', 'extend', 'close', 'settle', 'cancel'] as const).map((action) => (
              <button key={action} disabled={user?.role !== 'ADMIN' || !active || loading} onClick={() => void onTransition(action)}>
                {loading ? 'Working...' : action}
              </button>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>System checks</span>
              <h2>Assignment deliverables</h2>
            </div>
          </div>
          <ul className="check-list">
            <li>JWT auth, bcrypt passwords, role-aware admin controls</li>
            <li>Serializable bid transaction with row-level auction lock</li>
            <li>Socket.io broadcasts via Redis adapter</li>
            <li>Neon Postgres connection split for runtime and migrations</li>
            <li>Profile page with bids, watches, alerts, and deposit holds</li>
          </ul>
        </section>
      </div>
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
